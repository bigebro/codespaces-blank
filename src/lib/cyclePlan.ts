import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateMatchScore } from "@/lib/autoReconcile";
import { countStreak, gapRecountRemaining, newestCount, sumBetween, type CycleItem } from "@/lib/shiftCycle";
import { movedSinceLastCount, recipeUsageEvents } from "@/lib/betweenCounts";
import { isMissingSchemaError } from "@/lib/countSchema";
import { lastPurchaseQtyByIngredient } from "@/lib/roughCount";
import { bottledDrinkIdsByCategory, partitionBottledDrinks } from "@/lib/countGroups";
import { loadCountingSettings } from "@/lib/countingSettingsLoad";
import { loadPackPrefills } from "@/lib/packPrefillLoad";
import { isCoffeeOrMilk, missedCountReminder, planForToday, rankByValue, type PlanKind } from "@/lib/countingSettings";
import { ubDay } from "@/lib/ubDate";

type CountRow = {
  id: string;
  ingredient_id: string;
  quantity: number;
  date: string;
  created_at?: string | null;
  shift_id?: string | null;
  worker_name?: string | null;
  incident_type?: string | null;
  notes?: string | null;
};

function clean(value: string) {
  return String(value || "").replace(/[\u00a0\s]+/g, " ").trim().toLowerCase();
}

async function fetchRows(
  build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>,
) {
  const rows: any[] = [];
  for (let offset = 0; offset < 6000; offset += 1000) {
    const { data, error } = await build(offset, offset + 999);
    if (error) throw new Error(error.message);
    const page = data || [];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

function isCloseCount(row: CountRow) {
  return row.incident_type === "daily_cycle_count" || String(row.notes || "").startsWith("[CYCLE]");
}

export async function buildCyclePlan(clientId: string, activeShiftId?: string | null, now = new Date()) {
  const since30 = new Date(now.getTime() - 30 * 86400000).toISOString();
  const since180 = new Date(now.getTime() - 180 * 86400000).toISOString();
  const nowIso = now.toISOString();

  const [ingredients, purchases, counts, shifts] = await Promise.all([
    (async () => {
      try {
        return await fetchRows((from, to) =>
          supabaseAdmin
            .from("ingredients")
            .select("id, name, unit, unit_price, current_stock, bottle_count_enabled, density_g_per_ml, par_level, allow_rough_count, is_critical, last_counted_at")
            .eq("client_id", clientId)
            .order("name", { ascending: true })
            .range(from, to),
        );
      } catch (err: any) {
        if (!isMissingSchemaError({ message: err?.message, code: err?.code })) throw err;
        return await fetchRows((from, to) =>
          supabaseAdmin
            .from("ingredients")
            .select("id, name, unit, unit_price")
            .eq("client_id", clientId)
            .order("name", { ascending: true })
            .range(from, to),
        );
      }
    })(),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("ingredient_id, total_cost")
        .eq("client_id", clientId)
        .eq("type", "purchase")
        .gte("date", since30)
        .lte("date", nowIso)
        .range(from, to),
    ),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("id, ingredient_id, quantity, date, created_at, shift_id, worker_name, incident_type, notes")
        .eq("client_id", clientId)
        .eq("type", "count")
        .gte("date", since180)
        .lte("date", nowIso)
        .order("date", { ascending: false })
        .range(from, to),
    ) as Promise<CountRow[]>,
    fetchRows((from, to) =>
      supabaseAdmin
        .from("shifts")
        .select("id, is_active, end_time, start_time")
        .eq("client_id", clientId)
        .order("start_time", { ascending: false })
        .range(from, to),
    ),
  ]);

  const purchaseValue = new Map<string, number>();
  for (const row of purchases) {
    if (!row.ingredient_id) continue;
    purchaseValue.set(row.ingredient_id, (purchaseValue.get(row.ingredient_id) || 0) + (Number(row.total_cost) || 0));
  }

  const closeGroups = new Map<string, { at: number; created: number; ids: string[] }>();
  for (const row of counts) {
    if (!row.ingredient_id || !row.shift_id || !isCloseCount(row)) continue;
    const at = new Date(row.date).getTime();
    const created = new Date(row.created_at || row.date).getTime();
    const group = closeGroups.get(row.shift_id) || { at: 0, created: 0, ids: [] };
    if (!group.ids.includes(row.ingredient_id)) group.ids.push(row.ingredient_id);
    if (at > group.at || (at === group.at && created > group.created)) {
      group.at = at;
      group.created = created;
    }
    closeGroups.set(row.shift_id, group);
  }
  const closeShifts = [...closeGroups.entries()].sort((a, b) => b[1].at - a[1].at || b[1].created - a[1].created);

  // Бүх идэвхтэй барааны сүүлийн тооллого (ямар ч төрлийн). Хөдөлгөөнийг түүнээс хойш хайна.
  const lastCountAt = new Map<string, string>();
  for (const row of counts) {
    if (!row.ingredient_id || !row.date) continue;
    const seen = lastCountAt.get(row.ingredient_id);
    if (!seen || new Date(row.date).getTime() > new Date(seen).getTime()) lastCountAt.set(row.ingredient_id, row.date);
  }
  // Нэг удаагийн багц татлага: хамгийн эртний сүүлийн тооллогоос (дээд тал нь 30 хоног) хойш.
  const lastDates = [...lastCountAt.values()].map((date) => new Date(date).getTime()).filter(Number.isFinite);
  const moveFromMs = lastDates.length ? Math.max(Math.min(...lastDates), new Date(since30).getTime()) : null;
  const moveFrom = moveFromMs == null ? null : new Date(moveFromMs).toISOString();

  const [moveLogs, moveSales, allRecipes, gapPurchases, gapSales, gapLogs] = await Promise.all([
    moveFrom
      ? fetchRows((from, to) =>
          supabaseAdmin
            .from("inventory_logs")
            .select("ingredient_id, type, quantity, notes, incident_type, date")
            .eq("client_id", clientId)
            .neq("type", "count")
            .not("ingredient_id", "is", null)
            .gt("date", moveFrom)
            .lte("date", nowIso)
            .range(from, to),
        )
      : Promise.resolve([] as any[]),
    moveFrom
      ? fetchRows((from, to) =>
          supabaseAdmin
            .from("sales_logs")
            .select("product_name, quantity_sold, date")
            .eq("client_id", clientId)
            .gt("date", moveFrom)
            .lte("date", nowIso)
            .range(from, to),
        )
      : Promise.resolve([] as any[]),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("recipes")
        .select("product_name, ingredient_id, amount")
        .eq("client_id", clientId)
        .range(from, to),
    ),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("ingredient_id, quantity, date")
        .eq("client_id", clientId)
        .eq("type", "purchase")
        .gte("date", since180)
        .lte("date", nowIso)
        .range(from, to),
    ),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("product_name, quantity_sold, date")
        .eq("client_id", clientId)
        .gte("date", since180)
        .lte("date", nowIso)
        .range(from, to),
    ),
    fetchRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("ingredient_id, date, shift_id")
        .eq("client_id", clientId)
        .eq("incident_type", "unexplained_gap")
        .gte("date", since180)
        .lte("date", nowIso)
        .range(from, to),
    ),
  ]);
  const moved = movedSinceLastCount({
    lastCountAt,
    purchases: moveLogs
      .filter((row) => row.type === "purchase" && row.date)
      .map((row) => ({ ingredient_id: row.ingredient_id, qty: Number(row.quantity) || 0, date: row.date })),
    usage: recipeUsageEvents(moveSales, allRecipes),
    wasteLogs: moveLogs.filter((row) => row.type !== "purchase" && row.date),
    now: nowIso,
  });

  const gapUsage = recipeUsageEvents(gapSales, allRecipes);
  const closeRowsByIngredient = new Map<string, CountRow[]>();
  const allRowsByIngredient = new Map<string, CountRow[]>();
  for (const row of counts) {
    if (!row.ingredient_id) continue;
    const all = allRowsByIngredient.get(row.ingredient_id) || [];
    all.push(row);
    allRowsByIngredient.set(row.ingredient_id, all);
    if (!isCloseCount(row)) continue;
    const list = closeRowsByIngredient.get(row.ingredient_id) || [];
    list.push(row);
    closeRowsByIngredient.set(row.ingredient_id, list);
  }

  // Өнөөдрийн 20%: нийт идэвхтэй барааны 20% (хамгийн багадаа 3). Хэзээ ч тоологдоогүй нь эхэнд, дараа нь хамгийн эрт тоологдсон нь.
  const lastSeen = (row: any) => {
    const col = row.last_counted_at ? new Date(row.last_counted_at).getTime() : NaN;
    const log = lastCountAt.get(row.id);
    const lg = log ? new Date(log).getTime() : NaN;
    // 2000-01-01 нь өгөгдлийн сангийн анхны утга: хэзээ ч тоолоогүй.
    const vals = [col, lg].filter((v) => Number.isFinite(v) && v > Date.UTC(2000, 0, 1));
    return vals.length ? Math.max(...vals) : null;
  };
  const activeRows = ingredients.filter((row) => row.id && row.name);
  // Шилэн/лаазтай ундаа тусдаа «Ундаа» бүлэгт: өдрийн 20% зөвхөн бусад бараанаас сонгогдоно.
  let drinkCategoryIds = new Set<string>();
  try {
    const { data: drinkProducts } = await supabaseAdmin.from("products").select("name, category").eq("client_id", clientId).limit(5000);
    drinkCategoryIds = bottledDrinkIdsByCategory(drinkProducts || [], allRecipes || []);
  } catch {
    drinkCategoryIds = new Set<string>();
  }
  const { drinks: drinkRows, others: regularRows } = partitionBottledDrinks(activeRows, drinkCategoryIds);
  const dailyOrder = [...regularRows].sort((a, b) => {
    const la = lastSeen(a);
    const lb = lastSeen(b);
    if (la == null && lb != null) return -1;
    if (la != null && lb == null) return 1;
    if (la != null && lb != null && la !== lb) return la - lb;
    return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id));
  });
  const dailySize = Math.min(dailyOrder.length, Math.min(5, Math.max(3, Math.ceil(dailyOrder.length * 0.2))));
  // Өдрийн тооллогыг 3–5 бараагаар хязгаарлана (Гол бараа эхэндээ орно).
  const keyRows = dailyOrder.filter((row) => row.is_critical);
  // Кофе, сүү үргэлж орно. Дараа нь «Гол» бараа, дараа нь хамгийн удаан тоологдоогүй нь. Дээд тал нь 5,
  // гэхдээ кофе, сүү дангаараа 5-аас олон бол бүгдийг нь оруулна.
  const coffeeMilkRows = dailyOrder.filter((row) => isCoffeeOrMilk(row.name));
  const dailyLimit = Math.max(dailySize, coffeeMilkRows.length);
  const dailyPick: typeof dailyOrder = [];
  const dailyPickIds = new Set<string>();
  const addDaily = (row: (typeof dailyOrder)[number]) => {
    if (dailyPick.length >= dailyLimit || dailyPickIds.has(row.id)) return;
    dailyPick.push(row);
    dailyPickIds.add(row.id);
  };
  coffeeMilkRows.forEach(addDaily);
  keyRows.forEach(addDaily);
  dailyOrder.forEach(addDaily);
  const dailyRows = dailyOrder.filter((row) => dailyPickIds.has(row.id));
  let pickedIds = dailyRows.map((row) => row.id);

  // Эзний тооллогын сонголт (features.counting). Сонгоогүй бол хуучин 3–5 бараа хэвээр.
  const { settings, features: countingFeatures } = await loadCountingSettings(clientId);
  const packPrefills = Object.keys(settings.gramPacks || {}).length ? await loadPackPrefills(clientId, now) : {};
  const trainingReference = (countingFeatures as any)?.training?.showReferenceStock === true;
  const today = ubDay(now);
  const perDay = new Map<string, Set<string>>();
  for (const row of counts) {
    if (!row.ingredient_id || !row.date) continue;
    const d = ubDay(row.date);
    const set = perDay.get(d) || new Set<string>();
    set.add(row.ingredient_id);
    perDay.set(d, set);
  }
  const fullNeed = Math.max(1, Math.ceil(activeRows.length * 0.8));
  const scheduleCounts = [...perDay.entries()].map(([day, ids]) => ({ day, full: ids.size >= fullNeed }));
  const closedShiftDays = shifts
    .filter((shift) => shift && shift.is_active === false)
    .map((shift) => ubDay(shift.end_time || shift.start_time || now));
  const schedule = planForToday(settings, today, scheduleCounts);
  const planKind: PlanKind = schedule.kind;
  let planLabel = "";
  if (planKind === "daily") {
    // Өдөр тутмын тооллого: кофе, сүү үргэлж орно, дараа нь Гол бараа, нийт 3–5 бараа (кофе/сүү олон бол илүү).
    // Дээрх dailyRows: кофе/сүү эхэнд, дараа нь «Гол», дараа нь удаан тоологдоогүй нь.
    pickedIds = dailyRows.map((row) => row.id);
    planLabel = "Өнөөдрийн тооллого (" + pickedIds.length + " бараа)";
  } else if (planKind === "weekly") {
    const ranked = rankByValue(regularRows.map((row) => ({
      id: row.id as string,
      name: String(row.name),
      unitPrice: Number(row.unit_price) > 0 ? Number(row.unit_price) : null,
      qty: row.current_stock == null ? null : Number(row.current_stock),
      purchaseValue: purchaseValue.get(row.id) || 0,
    })));
    pickedIds = ranked.slice(0, Math.min(ranked.length, 15)).map((row) => row.id);
    planLabel = "7 хоногийн тооллого (" + pickedIds.length + " бараа)";
  } else if (planKind === "month_full") {
    pickedIds = activeRows.map((row) => row.id);
    planLabel = "Сарын эцсийн тооллого: бүх бараа (" + pickedIds.length + ")";
  } else if (planKind === "none") {
    pickedIds = [];
    planLabel = settings.frequency === "weekly" ? "Өнөөдөр 7 хоногийн тооллого хийхгүй" : "Өнөөдөр тооллого хийхгүй";
  }
  const pickedSet = new Set(pickedIds);
  const reminder = missedCountReminder(settings, today, scheduleCounts, closedShiftDays);
  const startingDue = !settings.startingDone && counts.length === 0;

  const closedShifts = [...shifts]
    .filter((shift) => shift && shift.is_active === false)
    .sort((a, b) => new Date(b.end_time || b.start_time || 0).getTime() - new Date(a.end_time || a.start_time || 0).getTime());
  const countedShiftIds = new Set(closeShifts.map((group) => group[0]));
  const streak = countStreak(closedShifts.map((shift) => ({ closed: true, hadCount: countedShiftIds.has(shift.id) })));

  const byIngredient = new Map<string, CountRow[]>();
  for (const row of counts) {
    if (!row.ingredient_id) continue;
    const list = byIngredient.get(row.ingredient_id) || [];
    list.push(row);
    byIngredient.set(row.ingredient_id, list);
  }

  const lastCloseId = closeShifts[0]?.[0] || null;
  const lastCloseRows = counts.filter((row) => row.shift_id && row.shift_id === lastCloseId && isCloseCount(row));
  const openingIds = [...new Set(lastCloseRows.map((row) => row.ingredient_id).filter(Boolean))];
   const lastCloseAt = closeShifts[0]?.[1].at || 0;
  const alreadyOpened = counts.some(
    (row) => row.incident_type === "opening_recount" && new Date(row.date).getTime() > lastCloseAt,
  );

  // «Бүх бараа» горимд ч өмнөх тооллого, хөдөлгөөнийг харуулахын тулд бүх барааны суурийг тооцно.
  const focusIds = [...new Set([...activeRows.map((row) => row.id), ...(alreadyOpened ? [] : openingIds)])];
  const baselines = focusIds.map((id) => {
    const history = (byIngredient.get(id) || []).map((row) => ({
      ...row,
      qty: Number(row.quantity) || 0,
    }));
    const previous = newestCount(history);
    return { id, previous };
  });
  const earliest = baselines
    .map((row) => row.previous?.date)
    .filter((date): date is string => Boolean(date))
    .sort()[0];

  const [purchaseRows, sales, recipes] = earliest
    ? await Promise.all([
        fetchRows((from, to) =>
          supabaseAdmin
            .from("inventory_logs")
            .select("ingredient_id, quantity, date")
            .eq("client_id", clientId)
            .eq("type", "purchase")
            .gt("date", earliest)
            .lte("date", nowIso)
            .range(from, to),
        ),
        fetchRows((from, to) =>
          supabaseAdmin
            .from("sales_logs")
            .select("product_name, quantity_sold, date")
            .eq("client_id", clientId)
            .gt("date", earliest)
            .lte("date", nowIso)
            .range(from, to),
        ),
        Promise.resolve(allRecipes.filter((recipe) => focusIds.includes(recipe.ingredient_id))),
      ])
    : [[], [], []];

  let bottleSizeRows: any[] = [];
  try {
    bottleSizeRows = await fetchRows((from, to) =>
      supabaseAdmin
        .from("ingredient_bottle_sizes")
        .select("id, ingredient_id, label, full_ml, empty_weight_g")
        .eq("client_id", clientId)
        .order("label", { ascending: true })
        .range(from, to),
    );
  } catch (err: any) {
    if (!isMissingSchemaError({ message: err?.message, code: err?.code })) throw err;
  }
  const bottleSizesByIngredient = new Map<string, { id: string; label: string; fullMl: number; emptyWeightG: number }[]>();
  for (const row of bottleSizeRows) {
    if (!row.ingredient_id) continue;
    const list = bottleSizesByIngredient.get(row.ingredient_id) || [];
    list.push({
      id: row.id,
      label: row.label || `${row.full_ml} мл`,
      fullMl: Number(row.full_ml) || 0,
      emptyWeightG: Number(row.empty_weight_g) || 0,
    });
    bottleSizesByIngredient.set(row.ingredient_id, list);
  }

  const lastPurchaseQty = lastPurchaseQtyByIngredient(
    [...purchaseRows, ...gapPurchases].map((row) => ({
      ingredient_id: row.ingredient_id,
      quantity: row.quantity,
      date: row.date,
    })),
  );

  const ingredientById = new Map(ingredients.map((row) => [row.id, row]));

  function usageSince(ingredientId: string, from: string | null) {
    if (!from) return 0;
    const mine = recipes.filter((recipe) => recipe.ingredient_id === ingredientId);
    return sales.reduce((sum, sale) => {
      if (!sale.date) return sum;
      const at = new Date(sale.date).getTime();
      if (at <= new Date(from).getTime() || at > now.getTime()) return sum;
      const sold = Number(sale.quantity_sold) || 0;
      const exact = mine.find((recipe) => clean(recipe.product_name) === clean(sale.product_name));
      if (exact) return sum + sold * (Number(exact.amount) || 0);
      // Энэ бараа өөрийн жортой бол энэ орцыг хэрэглэдэггүй гэсэн үг: өөр жороос зээлэхгүй.
      if (recipes.some((recipe) => clean(recipe.product_name) === clean(sale.product_name))) return sum;
      let best = 0;
      let score = 0;
      for (const recipe of mine) {
        const next = calculateMatchScore(String(sale.product_name || ""), String(recipe.product_name || ""));
        if (next >= 0.8 && next > score) {
          score = next;
          best = Number(recipe.amount) || 0;
        }
      }
      return sum + sold * best;
    }, 0);
  }

  function toItem(id: string, closeRow?: CountRow | null): CycleItem | null {
    const ing = ingredientById.get(id);
    if (!ing) return null;
    const previous = baselines.find((row) => row.id === id)?.previous || null;
    const price = Number(ing.unit_price);
    const closeMatch = closeRow || lastCloseRows.find((row) => row.ingredient_id === id) || null;
    return {
      id,
      name: ing.name,
      unit: ing.unit || "",
      unitPrice: Number.isFinite(price) && price > 0 ? price : null,
      previousQty: previous ? Number(previous.qty) : null,
      previousAt: previous?.date || null,
      previousStaff: previous?.worker_name || null,
      purchasesSince: previous
        ? sumBetween(
            purchaseRows
              .filter((row) => row.ingredient_id === id)
              .map((row) => ({ qty: Number(row.quantity) || 0, date: row.date })),
            previous.date,
            nowIso,
          )
        : 0,
      recipeUsageSince: usageSince(id, previous?.date || null),
      closeQty: closeMatch ? Number(closeMatch.quantity) || 0 : null,
      closeStaff: closeMatch?.worker_name || null,
      bottleCountEnabled: Boolean(ing.bottle_count_enabled),
      densityGPerMl: ing.density_g_per_ml == null || ing.density_g_per_ml === "" ? null : Number(ing.density_g_per_ml),
      bottleSizes: bottleSizesByIngredient.get(id) || [],
      allowRoughCount: Boolean(ing.allow_rough_count),
      parLevel: Number(ing.par_level) || 0,
      lastPurchaseQty: lastPurchaseQty.get(id) ?? null,
      isKey: Boolean(ing.is_critical),
      gramPack: settings.gramPacks[id] || null,
      packPrefill: settings.gramPacks[id] ? packPrefills[id] || null : null,
      referenceStock: trainingReference && ing.current_stock != null ? Number(ing.current_stock) : null,
    };
  }

  const closeItems = pickedIds
    .map((id) => toItem(id))
    .filter((row): row is CycleItem => Boolean(row))
    .sort((a, b) => Number(Boolean(b.isKey)) - Number(Boolean(a.isKey)));
  const openingItems = alreadyOpened || !lastCloseId
    ? []
    : openingIds.map((id) => toItem(id, lastCloseRows.find((row) => row.ingredient_id === id))).filter((row): row is CycleItem => Boolean(row));

  const allItems = [...activeRows].sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)))
    .map((row) => toItem(row.id))
    .filter((row): row is CycleItem => Boolean(row))
    .sort((a, b) => Number(Boolean(b.isKey)) - Number(Boolean(a.isKey)));

  const drinksItems = drinkRows
    .map((row) => toItem(row.id))
    .filter((row): row is CycleItem => Boolean(row));
  const drinkSeen = drinkRows.map((row) => lastSeen(row));
  const anyDrinkNever = drinkSeen.some((seen) => seen == null);
  const drinksOldestMs = anyDrinkNever || drinkSeen.length === 0 ? null : Math.min(...(drinkSeen as number[]));
  const drinksOldestDays = drinksOldestMs == null ? null : Math.floor((now.getTime() - drinksOldestMs) / 86_400_000);
  const drinksDue = drinksItems.length > 0 && (anyDrinkNever || (drinksOldestDays ?? 0) >= 7);

  const noCountToday = planKind === "none";
  return {
    streak,
    planKind,
    planLabel,
    frequency: settings.frequency,
    skipCount: noCountToday,
    precheck: planKind === "weekly" || planKind === "month_full",
    missedReminder: reminder.missed ? reminder.text : null,
    startingDue,
    drinksItems: noCountToday ? [] : drinksItems,
    drinksDue,
    drinksOldestDays,
    allItems,
    dailyCount: closeItems.filter((item) => pickedSet.has(item.id)).length,
    closeItems: closeItems.filter((item) => pickedSet.has(item.id)),
    opening: openingItems.length
      ? { shiftId: lastCloseId, staffName: openingItems.find((item) => item.closeStaff)?.closeStaff || null, items: openingItems }
      : null,
  };
}
