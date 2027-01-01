import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { STARTER_DRINKS, STARTER_INGREDIENTS } from "@/lib/starterCafeTemplate";

export const dynamic = "force-dynamic";

function norm(v: string | null | undefined) {
  return String(v || "").replace(/[\u00a0\s]+/g, " ").trim().toLowerCase();
}

export async function POST(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  if (session.role !== "owner") {
    return NextResponse.json({ ok: false, message: "Зөвхөн эзэн стандарт цэс ачаалах эрхтэй." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const requestedIds = Array.isArray(body.drinkIds) ? new Set(body.drinkIds.map(String)) : null;
  const drinks = requestedIds ? STARTER_DRINKS.filter((d) => requestedIds.has(d.id)) : STARTER_DRINKS;
  if (drinks.length === 0) {
    return NextResponse.json({ ok: false, message: "Ядаж нэг ундаа сонгоно уу." }, { status: 400 });
  }

  const clientId = session.clientId;
  try {
    const neededIngNames = new Set<string>();
    for (const d of drinks) {
      for (const v of d.variants) {
        for (const r of v.recipe) neededIngNames.add(r.ingredientName);
      }
    }

    const [existingIngRes, existingProdRes, existingRecRes] = await Promise.all([
      supabaseAdmin.from("ingredients").select("id, name").eq("client_id", clientId).limit(5000),
      supabaseAdmin.from("products").select("id, name").eq("client_id", clientId).limit(5000),
      supabaseAdmin.from("recipes").select("product_name, ingredient_id").eq("client_id", clientId).limit(10000),
    ]);
    if (existingIngRes.error) throw new Error(existingIngRes.error.message);
    if (existingProdRes.error) throw new Error(existingProdRes.error.message);
    if (existingRecRes.error) throw new Error(existingRecRes.error.message);

    const ingIdByNorm = new Map<string, string>();
    for (const row of existingIngRes.data || []) {
      ingIdByNorm.set(norm(row.name), row.id);
    }

    const toInsertIngs = STARTER_INGREDIENTS.filter(
      (ing) => neededIngNames.has(ing.name) && !ingIdByNorm.has(norm(ing.name)),
    ).map((ing) => ({
      client_id: clientId,
      name: ing.name,
      unit: ing.unit,
      unit_price: 0,
      current_stock: 0,
      par_level: 0,
    }));

    let addedIngredients = 0;
    if (toInsertIngs.length > 0) {
      const insIng = await supabaseAdmin.from("ingredients").insert(toInsertIngs).select("id, name");
      if (insIng.error) throw new Error(insIng.error.message);
      for (const row of insIng.data || []) {
        ingIdByNorm.set(norm(row.name), row.id);
        addedIngredients += 1;
      }
    }

    const existingProdNorm = new Set((existingProdRes.data || []).map((p) => norm(p.name)));
    const toInsertProds: { client_id: string; name: string; category: string; selling_price: number }[] = [];
    let skippedProducts = 0;
    for (const d of drinks) {
      for (const v of d.variants) {
        if (existingProdNorm.has(norm(v.productName))) {
          skippedProducts += 1;
          continue;
        }
        existingProdNorm.add(norm(v.productName));
        toInsertProds.push({
          client_id: clientId,
          name: v.productName,
          category: d.category,
          selling_price: 0,
        });
      }
    }

    let addedProducts = 0;
    if (toInsertProds.length > 0) {
      const insProd = await supabaseAdmin.from("products").insert(toInsertProds).select("id");
      if (insProd.error) throw new Error(insProd.error.message);
      addedProducts = (insProd.data || []).length;
    }

    const existingRecKeys = new Set(
      (existingRecRes.data || []).map((r) => norm(r.product_name) + "|" + String(r.ingredient_id)),
    );
    const toInsertRecipes: { client_id: string; product_name: string; ingredient_id: string; amount: number }[] = [];
    for (const d of drinks) {
      for (const v of d.variants) {
        for (const line of v.recipe) {
          const ingId = ingIdByNorm.get(norm(line.ingredientName));
          if (!ingId) continue;
          const key = norm(v.productName) + "|" + ingId;
          if (existingRecKeys.has(key)) continue;
          existingRecKeys.add(key);
          toInsertRecipes.push({
            client_id: clientId,
            product_name: v.productName,
            ingredient_id: ingId,
            amount: line.amount,
          });
        }
      }
    }

    let addedRecipes = 0;
    if (toInsertRecipes.length > 0) {
      const insRec = await supabaseAdmin.from("recipes").insert(toInsertRecipes).select("id");
      if (insRec.error) throw new Error(insRec.error.message);
      addedRecipes = (insRec.data || []).length;
    }

    return NextResponse.json({
      ok: true,
      addedIngredients,
      addedProducts,
      addedRecipes,
      skippedProducts,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Стандарт цэс ачаалж чадсангүй." },
      { status: 500 },
    );
  }
}
