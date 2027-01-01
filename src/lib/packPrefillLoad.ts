import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isMissingSchemaError } from "@/lib/countSchema";
import { loadCountingSettings } from "@/lib/countingSettingsLoad";
import { isRealWasteLog } from "@/lib/shiftCycle";
import { computePackPrefills, type PackPrefill } from "@/lib/packPrefill";

/** Зөвхөн уншина. Баглаагаар тоолдог бараа байхгүй бол хоосон. Алдаа гарвал хоосон (хуучин дэлгэц). */
export async function loadPackPrefills(clientId: string, now = new Date()): Promise<Record<string, PackPrefill>> {
  try {
    const { settings } = await loadCountingSettings(clientId);
    const ids = Object.keys(settings.gramPacks || {});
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
      supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId).in("ingredient_id", ids).limit(5000),
    ]);
    if (counts.error && isMissingSchemaError(counts.error)) return {};
    if (ings.error || counts.error || logs.error || sales.error || recipes.error) return {};
    const units: Record<string, string | null> = {};
    for (const row of ings.data || []) units[row.id] = row.unit;
    const logsRows = (logs.data || []) as any[];
    return computePackPrefills({
      gramPacks: settings.gramPacks,
      units,
      counts: (counts.data || []) as any[],
      purchases: logsRows.filter((r) => r.type === "purchase"),
      wasteLogs: logsRows.filter((r) => r.type !== "purchase"),
      sales: sales.data || [],
      recipes: recipes.data || [],
      isWaste: isRealWasteLog,
      now,
    });
  } catch {
    return {};
  }
}
