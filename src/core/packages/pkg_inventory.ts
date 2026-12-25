// src/core/packages/pkg_inventory.ts
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { evaluateMenuItemEconomics } from "@/core/synapses/menu.synapse";
import {
  calculateDynamicParAndOrder,
  classifyAbcPareto,
} from "@/core/synapses/inventory.synapse";
import { readAllRows, checkedRow } from "@/lib/aiReadAll";
import { matchRecipeNames } from "@/lib/aiNameMatch";

export async function getPricingStrategyPackage(clientId: string) {
  const [products, recipes, ingredients, sales, settings] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("products").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("sales_logs").select("product_name, quantity_sold").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    supabaseAdmin.from("client_settings").select("category_margins").eq("client_id", clientId).maybeSingle().then(checkedRow),
  ]);

  const salesMap: Record<string, number> = {};
  (sales || []).forEach((s) => {
    const key = (s.product_name || "").toLowerCase().trim();
    salesMap[key] = (salesMap[key] || 0) + (s.quantity_sold || 0);
  });

  const targetMargins = settings?.category_margins || {};
  return evaluateMenuItemEconomics(
    products || [],
    recipes || [],
    ingredients || [],
    salesMap,
    targetMargins
  );
}

export async function getProcurementForecastPackage(clientId: string) {
  const [ingredients, recipes, sales] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("product_name, quantity_sold, date")
        .eq("client_id", clientId)
        .gte("date", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  const ingMap = new Map((ingredients || []).map((i) => [i.id, i]));
  const usageMap: Record<string, number> = {};
  const recipeNameList = [...new Set((recipes || []).map((r) => String(r.product_name || "")))];
  const ambiguousRecipeMatches = new Map<string, string>();

  (sales || []).forEach((sale) => {
    const hit = matchRecipeNames(sale.product_name, recipeNameList);
    // Өөр өөр хэд хэдэн жорын нэр таарвал чимээгүй сонгохгүй, нэр дэвшигчдийг нэрлэнэ.
    if (hit.ambiguous) {
      ambiguousRecipeMatches.set(String(sale.product_name || ""), `${sale.product_name}: ${hit.names.join(", ")}`);
      return;
    }
    const matched = (recipes || []).filter((r) => hit.names.includes(String(r.product_name || "")));
    matched.forEach((r) => {
      usageMap[r.ingredient_id] =
        (usageMap[r.ingredient_id] || 0) + (sale.quantity_sold || 0) * (r.amount || 0);
    });
  });

  const computedItems = (ingredients || []).map((ing) => {
    const theoreticalUsage = usageMap[ing.id] || 0;
    const { activePar, suggestedOrder } = calculateDynamicParAndOrder({
      id: ing.id,
      name: ing.name,
      unit: ing.unit,
      unitPrice: Number(ing.unit_price) || 0,
      startStock: 0,
      purchasedQty: 0,
      endStock: Number(ing.current_stock) || 0,
      currentStock: Number(ing.current_stock) || 0,
      theoreticalUsage,
      parLevel: Number(ing.par_level) || 0,
      leadTimeDays: ing.lead_time_days || 1,
      daysOfSupply: ing.days_of_supply || 3,
      isCritical: Boolean(ing.is_critical),
      spoilageLogged: 0,
      testingLogged: 0,
      staffMealLogged: 0,
      otherLogged: 0,
    });

    const totalSpendValue = theoreticalUsage * (Number(ing.unit_price) || 0);

    return {
      id: ing.id,
      name: ing.name,
      unit: ing.unit,
      unitPrice: Number(ing.unit_price) || 0,
      currentStock: Number(ing.current_stock) || 0,
      activePar,
      suggestedOrder,
      isCritical: Boolean(ing.is_critical),
      totalSpendValue,
    };
  });

  const paretoClassified = classifyAbcPareto(computedItems);
  return {
    procurementOrders: paretoClassified.filter((item) => item.suggestedOrder > 0),
    inventoryList: paretoClassified,
    ...(ambiguousRecipeMatches.size
      ? { ambiguous_recipe_names: [...ambiguousRecipeMatches.values()], ambiguous_recipe_note: "Эдгээр борлуулалтын нэр хэд хэдэн жорын нэртэй таарсан тул зарцуулалтад оруулаагүй. Аль жор болохыг тодруулна уу." }
      : {}),
  };
}