import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import {
  DISMISSED_KEY, detectedPairs, fetchAll, loadDismissed, mainScore, norm, pairKey,
  type DupIngredient, type DupPair, type DupStats,
} from "@/lib/ingredientDuplicates";

export const dynamic = "force-dynamic";

async function owner(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return { error: NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 }) };
  if (session.role !== "owner") return { error: NextResponse.json({ ok: false, message: "Зөвхөн эзэн түүхий эд нэгтгэх эрхтэй." }, { status: 403 }) };
  return { session };
}

async function optional<T>(p: Promise<T>): Promise<T | null> {
  try { return await p; } catch { return null; }
}

export async function GET(request: Request) {
  const auth = await owner(request);
  if (!auth.session) return auth.error;
  const clientId = auth.session.clientId;
  try {
    const [ingredients, storage] = await Promise.all([
      fetchAll<DupIngredient>((a, b) => supabaseAdmin.from("ingredients").select("id, name, unit, created_at").eq("client_id", clientId).order("id").range(a, b)),
      loadDismissed(clientId),
    ]);
    const found = detectedPairs(ingredients, storage.dismissed);
    if (!found.length) return NextResponse.json({ ok: true, pairs: [] });

    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [logs, recipes, sales] = await Promise.all([
      optional(fetchAll<any>((a, b) => supabaseAdmin.from("inventory_logs").select("id, ingredient_id, type").eq("client_id", clientId).order("id").range(a, b))),
      optional(fetchAll<any>((a, b) => supabaseAdmin.from("recipes").select("id, ingredient_id, product_name").eq("client_id", clientId).order("id").range(a, b))),
      optional(fetchAll<any>((a, b) => supabaseAdmin.from("sales_logs").select("id, product_name, quantity_sold").eq("client_id", clientId).gte("date", since).order("id").range(a, b))),
    ]);

    const stats = new Map<string, DupStats>();
    for (const i of ingredients) {
      stats.set(i.id, { purchases: logs ? 0 : null, history: logs ? 0 : null, recipes: recipes ? 0 : null, recentSales: 0 });
    }
    for (const l of logs || []) {
      const s = stats.get(l.ingredient_id);
      if (!s) continue;
      if (l.type === "purchase") s.purchases = (s.purchases || 0) + 1;
      else s.history = (s.history || 0) + 1;
    }
    const sold = new Map<string, number>();
    for (const sale of sales || []) {
      const key = norm(sale.product_name);
      sold.set(key, (sold.get(key) || 0) + Math.max(0, Number(sale.quantity_sold) || 0));
    }
    const used = new Set<string>();
    for (const r of recipes || []) {
      const s = stats.get(r.ingredient_id);
      if (!s) continue;
      s.recipes = (s.recipes || 0) + 1;
      const product = norm(r.product_name);
      const key = r.ingredient_id + "|" + product;
      if (!used.has(key)) {
        used.add(key);
        s.recentSales += sold.get(product) || 0;
      }
    }

    const now = Date.now();
    const pairs: DupPair[] = found.map(({ a, b, key, similarity }) => {
      const sa = stats.get(a.id)!;
      const sb = stats.get(b.id)!;
      const diff = mainScore(a, sa, now) - mainScore(b, sb, now);
      const aWins = diff !== 0 ? diff > 0 : String(a.created_at || "").localeCompare(String(b.created_at || "")) <= 0;
      const item = (i: DupIngredient) => ({ ...i, purchases: stats.get(i.id)!.purchases, history: stats.get(i.id)!.history });
      return { key, similarity, main: item(aWins ? a : b), duplicate: item(aWins ? b : a) };
    });
    pairs.sort((x, y) => y.similarity - x.similarity || x.main.name.localeCompare(y.main.name) || x.key.localeCompare(y.key));
    return NextResponse.json({ ok: true, pairs });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Шалгаж чадсангүй." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await owner(request);
  if (!auth.session) return auth.error;
  const clientId = auth.session.clientId;
  const body = await request.json().catch(() => ({}));
  const ids = [String(body?.firstId || ""), String(body?.secondId || "")];
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (ids[0] === ids[1] || ids.some((id) => !uuid.test(id))) {
    return NextResponse.json({ ok: false, message: "Хоёр түүхий эд сонгоно уу." }, { status: 400 });
  }
  try {
    const { data, error } = await supabaseAdmin.from("ingredients").select("id").eq("client_id", clientId).in("id", ids);
    if (error) throw new Error(error.message);
    if ((data || []).length !== 2) return NextResponse.json({ ok: false, message: "Түүхий эд олдсонгүй." }, { status: 404 });

    const existingIds = new Set(
      (await fetchAll<{ id: string }>((a, b) => supabaseAdmin.from("ingredients").select("id").eq("client_id", clientId).order("id").range(a, b))).map((i) => i.id),
    );
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await loadDismissed(clientId);
      const next = new Set(Array.from(current.dismissed).filter((k) => k.split(":").every((id) => existingIds.has(id))));
      next.add(pairKey(ids[0], ids[1]));
      const values = { features: { ...current.features, [DISMISSED_KEY]: Array.from(next) }, updated_at: new Date().toISOString() };
      if (!current.data) {
        const res = await supabaseAdmin.from("client_settings").insert({ client_id: clientId, ...values });
        if (!res.error) return NextResponse.json({ ok: true });
        if (res.error.code === "23505") continue;
        throw new Error(res.error.message);
      }
      let q = supabaseAdmin.from("client_settings").update(values).eq("client_id", clientId);
      q = current.data.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", current.data.updated_at);
      const res = await q.select("client_id");
      if (res.error) throw new Error(res.error.message);
      if (res.data?.length) return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, message: "Тохиргоо зэрэг өөрчлөгдлөө. Дахин оролдоно уу." }, { status: 409 });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Хадгалж чадсангүй." }, { status: 500 });
  }
}
