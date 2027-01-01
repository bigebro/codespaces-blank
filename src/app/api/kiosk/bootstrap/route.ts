import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireKioskDevice, requireKioskWorker } from "@/lib/kioskAuth";
import { isOwnerRole, markSharedDevice } from "@/lib/ownerKiosk";
import { ubDayStartIso, ubDay } from "@/lib/ubDate";
import { sortLogsNewestFirst } from "@/lib/logSort";
import { isMissingSchemaError } from "@/lib/countSchema";
import { lastPurchaseQtyByIngredient } from "@/lib/roughCount";
import { loadCountingSettings } from "@/lib/countingSettingsLoad";
import { loadPackPrefills } from "@/lib/packPrefillLoad";
import { parseClosingHour } from "@/lib/shiftAccountability";
import { bottledDrinkIdsByCategory } from "@/lib/countGroups";
import { computeShiftStatus } from "@/lib/shiftStatus";

export const dynamic = "force-dynamic";

// Өнөөдрийн бүртгэл: ажилтны id эсвэл одоогийн нэрээр. Үүрэг нэр солигдсон ч хуучин бүртгэл алга болохгүй.
async function loadTodayLogs(worker: { clientId: string; workerId: string; workerName: string }) {
  const today = ubDayStartIso(ubDay(new Date()));
  const name = worker.workerName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return supabaseAdmin
    .from("inventory_logs")
    .select("id, date, created_at, type, quantity, total_cost, notes, image_url, non_food_item, ingredient_id, ingredients(name, unit)")
    .eq("client_id", worker.clientId)
    .or(`created_by.eq.${worker.workerId},worker_name.eq."${name}"`)
    .gte("date", today)
    .order("created_at", { ascending: false })
    .order("date", { ascending: false })
    .limit(200);
}

async function loadKioskIngredients(clientId: string) {
  const full =
    "id, name, unit, current_stock, is_critical, last_counted_at, client_id, is_suspicious_promoted, promoted_until, unit_price, par_level, bottle_count_enabled, density_g_per_ml, allow_rough_count";
  const basic =
    "id, name, unit, current_stock, is_critical, last_counted_at, client_id, is_suspicious_promoted, promoted_until, unit_price";
  let result: { data: any[] | null; error: any } = await supabaseAdmin.from("ingredients").select(full).eq("client_id", clientId).order("name", { ascending: true });
  if (result.error && isMissingSchemaError(result.error)) {
    result = await supabaseAdmin.from("ingredients").select(basic).eq("client_id", clientId).order("name", { ascending: true });
  }
  const sizes = await supabaseAdmin
    .from("ingredient_bottle_sizes")
    .select("id, ingredient_id, label, full_ml, empty_weight_g")
    .eq("client_id", clientId)
    .order("label", { ascending: true });
  const byIngredient = new Map<string, any[]>();
  if (!sizes.error) {
    for (const row of sizes.data || []) {
      const list = byIngredient.get(row.ingredient_id) || [];
      list.push(row);
      byIngredient.set(row.ingredient_id, list);
    }
  } else if (!isMissingSchemaError(sizes.error)) {
    return { data: null, error: sizes.error };
  }
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const purchases = await supabaseAdmin
    .from("inventory_logs")
    .select("ingredient_id, quantity, date")
    .eq("client_id", clientId)
    .eq("type", "purchase")
    .gte("date", since)
    .order("date", { ascending: false })
    .limit(3000);
  const lastPurchase = lastPurchaseQtyByIngredient(purchases.error ? [] : (purchases.data || []));
  const { settings: counting } = await loadCountingSettings(clientId);
  const packPrefills = Object.keys(counting.gramPacks || {}).length ? await loadPackPrefills(clientId) : {};
  return {
    data: (result.data || []).map((row) => ({
      ...row,
      bottle_sizes: byIngredient.get(row.id) || [],
      last_purchase_qty: lastPurchase.get(row.id) ?? null,
      gram_pack: counting.gramPacks[row.id] || null,
      pack_prefill: counting.gramPacks[row.id] ? packPrefills[row.id] || null : null,
    })),
    error: result.error,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (body.only === "logs") {
      const w = await requireKioskWorker(body.deviceToken, body.workerToken);
      if (!w) return NextResponse.json({ ok: false, message: "Таблет нэвтрэлт хүчингүй." }, { status: 401 });
      const logs = await loadTodayLogs(w);
      const res = NextResponse.json({ ok: true, todayLogs: sortLogsNewestFirst(logs.data || []) });
      if (!isOwnerRole(w.role)) markSharedDevice(res);
      return res;
    }
    const device = await requireKioskDevice(body.deviceToken);
    if (!device) return NextResponse.json({ ok: false, message: "Төхөөрөмж идэвхгүй." }, { status: 401 });

    const [{ data: translations }, { data: staff }, worker, { data: recentShifts }] = await Promise.all([
      supabaseAdmin.from("learned_translations").select("original_text, translated_text").eq("client_id", device.clientId),
      supabaseAdmin.from("profiles").select("id, full_name, role, email, client_id, pin_code").eq("client_id", device.clientId).order("full_name", { ascending: true }),
      body.workerToken ? requireKioskWorker(body.deviceToken, body.workerToken, device) : Promise.resolve(null),
      supabaseAdmin
        .from("shifts")
        .select("character_role, start_time, end_time, is_active")
        .eq("client_id", device.clientId)
        .gte("start_time", new Date(Date.now() - 16 * 86400000).toISOString())
        .order("start_time", { ascending: false })
        .limit(500),
    ]);
    const base = {
      ok: true,
      clientId: device.clientId,
        staff: (staff || [])
        .filter((row) => row.role !== "owner" || Boolean(String(row.pin_code || "").trim()))
        .map((row) => ({
          id: row.id,
          full_name: row.full_name,
          role: row.role,
          email: row.email,
          client_id: row.client_id,
        })),
      translations: translations || [],
      shiftStatus: computeShiftStatus(recentShifts || []),
    };
    if (!worker) return NextResponse.json(base);
    const shared = !isOwnerRole(worker.role);

    const today = ubDayStartIso(ubDay(new Date()));
    const todayUtc = new Date(today).toISOString();
    const [ingredients, aliases, recipes, tasks, shift, todayLogs] = await Promise.all([
      loadKioskIngredients(worker.clientId),
      supabaseAdmin.from("learned_aliases").select("id, phrase, ingredient_id").eq("client_id", worker.clientId),
      supabaseAdmin
        .from("recipes")
        .select("product_name, amount, ingredient_id, ingredients(name, unit)")
        .eq("client_id", worker.clientId),
      supabaseAdmin.from("tasks").select("*").eq("client_id", worker.clientId).eq("is_active", true),
      supabaseAdmin
        .from("shifts")
        .select("id, daily_tasks_checklist, character_role, is_active, start_time")
        .eq("client_id", worker.clientId)
        .or(`start_time.gte."${todayUtc}",is_active.eq.true`),
      loadTodayLogs(worker),
    ]);

    const res = NextResponse.json({
      ...base,
      worker,
      sharedDevice: shared,
      ingredients: ingredients.data || [],
      aliases: aliases.data || [],
      recipes: recipes.data || [],
      tasks: tasks.data || [],
      todayShifts: shift.data || [],
      activeShift:
        (shift.data || []).find(
          (row: { is_active?: boolean; character_role?: string }) =>
            row.is_active && row.character_role === worker.workerName,
        ) || null,
      // Өөр ажилтны хаагдаагүй ээлж: дараагийн ажилтан тоолоод хааж болно.
      unfinishedShift:
        (shift.data || [])
          .filter(
            (row: { is_active?: boolean; character_role?: string; start_time?: string }) =>
              row.is_active && row.character_role !== worker.workerName,
          )
          .sort((a: { start_time?: string }, b: { start_time?: string }) => String(a.start_time || "").localeCompare(String(b.start_time || "")))[0] || null,
      closingHour: parseClosingHour((await loadCountingSettings(worker.clientId)).features),
      todayLogs: sortLogsNewestFirst(todayLogs.data || []),
      bottledDrinkIds: await (async () => {
        try {
          const { data: drinkProducts } = await supabaseAdmin.from("products").select("name, category").eq("client_id", worker.clientId).limit(5000);
          return [...bottledDrinkIdsByCategory(drinkProducts || [], recipes.data || [])];
        } catch {
          return [];
        }
      })(),
    });
    if (shared) markSharedDevice(res);
    return res;
  } catch (err) {
    console.error("[kiosk bootstrap]", err);
    return NextResponse.json({ ok: false, message: "Таблетын өгөгдөл татаж чадсангүй." }, { status: 500 });
  }
}
