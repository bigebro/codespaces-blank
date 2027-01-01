import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isMissingSchemaError } from "@/lib/countSchema";
import { loadCountingSettings } from "@/lib/countingSettingsLoad";
import { isRealWasteLog } from "@/lib/shiftCycle";
import { computeBottlePrefills, computePackPrefills, type PackPrefill, type PrefillBottle } from "@/lib/packPrefill";
import { isGramUnit } from "@/lib/packCount";

/** Зөвхөн уншина. Баглаа эсвэл лаазаар тоолдог бараа байхгүй бол хоосон. Алдаа гарвал хоосон (хуучин дэлгэц). */
export async function loadPackPrefills(clientId: string, now = new Date()): Promise<Record<string, PackPrefill>> {
  try {
    const [{ settings }, bottleIngs] = await Promise.all([
      loadCountingSettings(clientId),
      supabaseAdmin.from("ingredients").select("id, unit, density_g_per_ml").eq("client_id", clientId).eq("bottle_count_enabled", true),
    ]);
    const gramPacks = { ...(settings.gramPacks || {}) };
    const bottles: Record<string, PrefillBottle> = {};
    if (!bottleIngs.error && bottleIngs.data?.length) {
      const bIds = bottleIngs.data.map((r: any) => String(r.id));
      const sizeRes = await supabaseAdmin
        .from("ingredient_bottle_sizes")
        .select("id, ingredient_id, label, full_ml, empty_weight_g")
        .eq("client_id", clientId)
        .in("ingredient_id", bIds)
        .order("label", { ascending: true });
      if (!sizeRes.error) {
        for (const ing of bottleIngs.data as any[]) {
          const id = String(ing.id);
          const sizes = (sizeRes.data || [])
            .filter((r: any) => String(r.ingredient_id) === id)
            .map((r: any) => ({
              id: String(r.id),
              label: r.label || String(r.full_ml) + " мл",
              fullMl: Number(r.full_ml) || 0,
              emptyWeightG: Number(r.empty_weight_g) || 0,
            }));
          if (sizes.length && sizes.every((x) => x.fullMl > 0 && x.emptyWeightG > 0)) {
            bottles[id] = { density: ing.density_g_per_ml, sizes };
            if (!isGramUnit(ing.unit)) delete gramPacks[id];
          }
        }
      }
    }
    const ids = [...new Set([...Object.keys(gramPacks), ...Object.keys(bottles)])];
    if (!ids.length) return {};
    const since = new Date(now.getTime() - 120 * 86400000).toISOString();
    const nowIso = now.toISOString();
    const [ings, counts, logs, sales, recipes] = await Promise.all([
      supabaseAdmin.from("ingredients").select("id, unit").eq("client_id", clientId).in("id", ids),
      supabaseAdmin
        .from("inventory_logs")
        .select("ingredient_id, quantity, date, created_at, count_detail")
        .eq("client_id", clientId)
        .eq("type", "count")
        .in("ingredient_id", ids)
        .gte("date", since)
        .lte("date", nowIso)
        .order("date", { ascending: false })
        .limit(3000),
      supabaseAdmin
        .from("inventory_logs")
        .select("ingredient_id, type, quantity, notes, incident_type, date")
        .eq("client_id", clientId)
        .neq("type", "count")
        .in("ingredient_id", ids)
        .gte("date", since)
        .lte("date", nowIso)
        .limit(5000),
      supabaseAdmin
        .from("sales_logs")
        .select("product_name, quantity_sold, date")
        .eq("client_id", clientId)
        .gte("date", since)
        .lte("date", nowIso)
        .limit(20000),
      supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId).limit(5000),
    ]);
    if (counts.error && isMissingSchemaError(counts.error)) return {};
    if (ings.error || counts.error || logs.error || sales.error || recipes.error) return {};
    const units: Record<string, string | null> = {};
    for (const row of ings.data || []) units[row.id] = row.unit;
    const logsRows = (logs.data || []) as any[];
    const input = {
      units,
      counts: (counts.data || []) as any[],
      purchases: logsRows.filter((r) => r.type === "purchase"),
      wasteLogs: logsRows.filter((r) => r.type !== "purchase"),
      sales: sales.data || [],
      recipes: recipes.data || [],
      isWaste: isRealWasteLog,
      now,
    };
    // Нэг бараа граммын баглаа, мөн лаазаар тоолохоор тохируулагдсан бол дэлгэц бүр өөр байж болно.
    // Грамм нэгжтэй бол ээлж хаалтын дэлгэц граммын баглааг, бусад дэлгэц лаазыг харуулдаг тул хоёуланг нь хадгална.
    const out = computePackPrefills({ ...input, gramPacks });
    const bottleOut = computeBottlePrefills(input, bottles);
    for (const id of Object.keys(bottleOut)) {
      if (out[id]) out[id] = { ...out[id], bottlePrefill: bottleOut[id] };
      else out[id] = bottleOut[id];
    }
    return out;
  } catch {
    return {};
  }
}
