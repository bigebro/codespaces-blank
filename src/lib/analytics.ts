import { missingHoursNote, ownerCanFillEnd } from "./lateShiftClose";
import { supabaseAdmin } from './supabaseAdmin';
import { baselineIgnoredReason, baselineWindow, insideBaseline, isBaselineCount } from "./countBaseline";
import { calculateMatchScore, transliterate } from './autoReconcile';
import { findRecipeNameMatch } from './drinkSize';
import { recipeUsageEvents } from './betweenCounts';
import { analyticsPeriod, rangeCostMultiplier, ubDay } from './ubDate';
import { buildDataTrust } from './honestDashboard';
import { addWasteLog, wasteLoggedTotal, cleanLogNotes, cycleCountQuota, displayUnit, emptyWasteBuckets, isRealWasteLog, logTypeLabel, staffDisplayName } from './shiftCycle';
import { sortLogsNewestFirst } from './logSort';
import { formatUbTime } from './formatUbTime';
import { assemblePhase4 } from './phase4';
import { isMissingSchemaError } from './countSchema';
import { ROUGH_REASON, isRoughCountMethod } from './roughCount';
import { resolveCafeTax } from './taxMode';
import { anyBetween, applyRange, applyStretch, openTail, rangeSplit, splitStretch, stretchGap, type StretchGap } from './countStretch';

function addCalendarDays(day: string, days: number) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

async function fetchPaged(
  build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>,
) {
  const rows: any[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await build(offset, offset + 999);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return { data: rows };
}

async function fetchPagedWithSchemaFallback(
  build: (select: string, from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>,
  full: string,
  basic: string,
) {
  try {
    return await fetchPaged((from, to) => build(full, from, to));
  } catch (error) {
    if (!isMissingSchemaError(error as { message?: string; code?: string })) throw error;
    return await fetchPaged((from, to) => build(basic, from, to));
  }
}

const INVENTORY_LOG_SELECT = "id, date, created_at, type, quantity, total_cost, notes, non_food_item, ingredient_id, worker_name, staff_id, shift_id, payment_method, is_ebarimt, image_url, incident_type, reported_against_worker, count_method";
const INVENTORY_LOG_SELECT_BASIC = "id, date, created_at, type, quantity, total_cost, notes, non_food_item, ingredient_id, worker_name, staff_id, shift_id, payment_method, is_ebarimt, image_url, incident_type, reported_against_worker";
const AFTER_LOG_SELECT = "date, type, quantity, ingredient_id, incident_type, count_method";
const AFTER_LOG_SELECT_BASIC = "date, type, quantity, ingredient_id, incident_type";

function duplicatePurchase(rows: Array<{ id: string; qty: number; cost: number; date: string; notes: string }>) {
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const apart = Math.abs(new Date(rows[i].date).getTime() - new Date(rows[j].date).getTime());
      if (Math.abs(rows[i].qty - rows[j].qty) < 0.001 && apart <= 3 * 86400000) {
        return { a: rows[i], b: rows[j] };
      }
    }
  }
  return null;
}

function monthDay(day: string) {
  const iso = /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : ubDay(day);
  return iso.slice(5);
}

function qtyBetween(rows: Array<{ qty: number; date: string }> | undefined, from: string, to: string) {
  if (!from || !to) return 0;
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  return (rows || []).reduce((sum, row) => {
    if (!row?.date) return sum;
    const at = new Date(row.date).getTime();
    if (at > start && at <= end) return sum + (Number(row.qty) || 0);
    return sum;
  }, 0);
}

type CountSnap = { date: string; qty: number; id?: string; method?: string | null };

export function selectCountBounds(history: CountSnap[], startDay: string, endDay: string, afterLimit: string) {
  const limit = new Date(afterLimit).getTime();
  const at = (date: string) => new Date(date).getTime();
  const day = (date: string) => ubDay(date);
  const counts = (history || [])
    .filter((row) => row?.date && at(row.date) <= limit)
    .slice()
    .sort((a, b) => at(a.date) - at(b.date));

  // 00:00 тооллого нь тухайн өдрийн эхлэл: эхлэл нь эхний өдрийн 00:00-оос хойш биш, төгсгөл нь сүүлийн өдрийн 00:00-оос хойш байна.
  const startLimitMs = new Date(`${startDay}T00:00:00+08:00`).getTime();
  const endOpenMs = new Date(`${endDay}T00:00:00+08:00`).getTime();

  const laterEnd = (start: CountSnap) => {
    const startMs = at(start.date);
    return counts.find((row) => row !== start && at(row.date) > startMs && at(row.date) > endOpenMs) || null;
  };

  const startPool = counts.filter((row) => at(row.date) <= startLimitMs);
  for (let i = startPool.length - 1; i >= 0; i--) {
    const end = laterEnd(startPool[i]);
    if (end) return { mode: "full" as const, start: startPool[i], end };
  }

  // Хугацааны хоёр захын тооллого бүрэн биш үед [startDay, endDay] дотор >= 2 тооллоготой бол эхний → сүүлийн тооллогоор хэмжинэ.
  const insidePeriod = counts.filter((row) => day(row.date) >= startDay && day(row.date) <= endDay);
  if (insidePeriod.length >= 2) {
    const first = insidePeriod[0];
    const last = insidePeriod[insidePeriod.length - 1];
    // Нэг өдрийн ойролцоо давтан тооллогоор (12 цагаас бага, ижил өдөр) span үүсгэхгүй.
    if (at(last.date) - at(first.date) >= 12 * 3600 * 1000 || day(first.date) !== day(last.date)) {
      return { mode: "span" as const, start: first, end: last };
    }
  }

  if (startPool.length === 0) {
    const inside = counts.filter((row) => at(row.date) > startLimitMs && day(row.date) <= endDay);
    for (const candidate of inside) {
      const end = laterEnd(candidate);
      if (end) return { mode: "partial" as const, start: candidate, end };
    }
    const closing = counts.find((row) => at(row.date) > endOpenMs) || null;
    return { mode: "missing" as const, start: null, end: closing };
  }

  return { mode: "missing" as const, start: startPool[startPool.length - 1], end: null };
}

export function applyCountPick(item: any, history: CountSnap[], startDay: string, endDay: string, afterLimit: string) {
  const day = (date: string) => ubDay(date);
  const picked = selectCountBounds(history, startDay, endDay, afterLimit);
  item.partial = false;
  item.in_period_span = false;
  item.measured_from = null;
  item.measured_until = null;
  item.start_count_date = null;
  item.start_count_method = null;
  item.end_count_qty = null;
  item.end_count_method = null;
  item.next_count = null;

  if (picked.mode === "span" && picked.start && picked.end) {
    item.start = picked.start.qty;
    item.has_start = true;
    item.start_count_date = picked.start.date;
    item.start_count_method = picked.start.method || null;
    item.end = picked.end.qty;
    item.end_count_qty = picked.end.qty;
    item.has_end = true;
    item.end_count_date = picked.end.date;
    item.end_count_method = picked.end.method || null;
    item.in_period_span = true;
    item.measured_from = day(picked.start.date);
    item.measured_until = day(picked.end.date);
  } else if (picked.mode === "full" && picked.start && picked.end) {
    item.start = picked.start.qty;
    item.has_start = true;
    item.start_count_date = picked.start.date;
    item.start_count_method = picked.start.method || null;
    item.end = picked.end.qty;
    item.has_end = true;
    item.end_count_date = picked.end.date;
    item.end_count_method = picked.end.method || null;
    if (day(picked.end.date) > endDay) item.next_count = picked.end;
  } else if (picked.mode === "partial" && picked.start && picked.end) {
    item.start = picked.start.qty;
    item.has_start = false;
    item.partial = true;
    item.measured_from = day(picked.start.date);
    item.measured_until = day(picked.end.date);
    item.start_count_date = picked.start.date;
    item.start_count_method = picked.start.method || null;
    item.end = picked.end.qty;
    item.end_count_qty = picked.end.qty;
    item.has_end = true;
    item.end_count_date = picked.end.date;
    item.end_count_method = picked.end.method || null;
  } else if (picked.start) {
    item.start = picked.start.qty;
    item.has_start = true;
    item.start_count_date = picked.start.date;
    item.start_count_method = picked.start.method || null;
    item.end = null;
    item.has_end = false;
  } else if (picked.end) {
    item.start = null;
    item.has_start = false;
    item.end = picked.end.qty;
    item.has_end = true;
    item.end_count_date = picked.end.date;
    item.end_count_method = picked.end.method || null;
  } else {
    item.start = null;
    item.has_start = false;
    item.end = null;
    item.has_end = false;
  }
  return item;
}

export function gradeIngredient(item: any, startDay: string, endDay: string, price: number) {
  const inPeriod = item.stretch_only || Boolean(item.range_window) || item.in_period_log || item.purchased !== 0 || item.theoretical > 0 || (item.purchase_value || 0) > 0 || (item.has_start && item.has_end) || item.partial;
  if (!inPeriod) return null;
  const partial = Boolean(item.partial && item.measured_from && item.has_end);
  const reasons: string[] = [];
  if (partial) {
    reasons.push(`Хэмжсэн: ${monthDay(item.measured_from)} – ${monthDay(item.measured_until || item.end_count_date)}`);
  } else if (!item.stretch_only) {
    if (!item.has_start) {
      reasons.push(
        item.baseline_ignored_start
          ? baselineIgnoredReason(item.baseline_ignored_start)
          : `${startDay}-нд эсвэл түүнээс өмнө тооллого алга`,
      );
    }
    if (!item.has_end) reasons.push(`${endDay}-нд эсвэл түүнээс хойш тооллого алга`);
  }
  if (item.future_log_id) reasons.push("Ирээдүйн огноотой бүртгэл");
  if (item.no_price) reasons.push("Үнэгүй худалдан авалт");
  const duplicate = duplicatePurchase(item.purchases || []);
  if (duplicate) reasons.push("Давхардсан орлого байж болзошгүй");
  const lateEnd = Boolean(item.has_end && item.end_count_date && ubDay(item.end_count_date) > addCalendarDays(endDay, 7));
  if (lateEnd) reasons.push("Эцсийн тооллого хугацаа дууссанаас хойш 7 хоног өнгөрсний дараа хийгдсэн");

  let actualQty: number | null = null;
  let gapQty: number | null = null;
  let far = false;
  if (partial) {
    const bought = qtyBetween(item.purchases, item.start_count_date, item.end_count_date)
      + qtyBetween(item.purchases_after, item.start_count_date, item.end_count_date);
    actualQty = Number(item.start) + bought - Number(item.end_count_qty ?? item.end);
  } else if (item.has_start && item.has_end) {
    // range_mode: range_actual-д орлого, зөрүү, жор, бүртгэсэн хаягдал аль хэдийн орсон.
    const bought = item.in_period_span
      ? Number(
          item.span_purchased ??
            (qtyBetween(item.purchases, item.start_count_date, item.end_count_date) +
              qtyBetween(item.purchases_after, item.start_count_date, item.end_count_date)),
        )
      : Number(item.purchased);
    // Зах нээлттэй бол хоосон өдрүүдийн жорыг (edge) доорх 30%-ийн шалгалтын дараа өртөгт нэмнэ.
    const theo =
      item.in_period_span && item.span_theoretical !== undefined && item.span_theoretical !== null
        ? Number(item.span_theoretical)
        : Number(item.theoretical);
    actualQty = item.range_mode ? Number(item.range_actual) : Number(item.start) + bought - Number(item.end);
    gapQty = actualQty - theo;
    const scale = Math.max(Math.abs(theo), Math.abs(actualQty));
    if (scale > 0.5 && Math.abs(gapQty) / scale > 0.3) {
      if (isRoughCountMethod(item.start_count_method) || isRoughCountMethod(item.end_count_method)) {
        if (!reasons.includes(ROUGH_REASON)) reasons.push(ROUGH_REASON);
      } else {
        far = true;
        reasons.push("Тооллого хүлээгдэж байснаас 30%-иас их зөрсөн");
      }
    }
  }

  if ((isRoughCountMethod(item.start_count_method) || isRoughCountMethod(item.end_count_method)) && !reasons.includes(ROUGH_REASON)) {
    reasons.push(ROUGH_REASON);
  }

  const failingReasons = reasons.filter((reason) => reason !== ROUGH_REASON);
  let status: "Verified" | "Check" | "Missing" = "Verified";
  if (partial || item.stretch_only) status = "Check";
  else if (!item.has_start || !item.has_end) status = "Missing";
  else if (failingReasons.length > 0) status = "Check";

  let action: "count" | "price" | "duplicate" | "date" | null = null;
  if (status === "Missing") action = "count";
  else if (status !== "Verified") {
    if (item.future_log_id) action = "date";
    else if (item.no_price) action = "price";
    else if (duplicate) action = "duplicate";
    else if (!item.stretch_only) action = "count";
  }
  const fixable = !(action === "count" && endDay < ubDay(new Date()));

  const edgeTheo = item.in_period_span ? Number(item.edge_theoretical) || 0 : 0;
  if (actualQty !== null) actualQty += edgeTheo;
  const effectiveTheo =
    item.in_period_span && item.span_theoretical !== undefined && item.span_theoretical !== null
      ? Number(item.span_theoretical) + edgeTheo
      : Number(item.theoretical);
  const actualMoney = actualQty == null ? 0 : actualQty * price;
  const theoMoney = effectiveTheo * price;
  return {
    ingredient_id: item.id,
    name: item.name,
    unit: item.unit,
    status,
    reasons,
    action,
    fixable,
    purchase_value: Number(item.purchase_value) || 0,
    actual_qty: actualQty,
    theoretical_qty: effectiveTheo || 0,
    gap_qty: gapQty,
    gap_money: actualQty == null || partial ? null : actualMoney - theoMoney,
    actual_money: actualMoney,
    theo_money: theoMoney,
    price_log_id: item.price_log_id || null,
    future_log_id: item.future_log_id || null,
    duplicate,
    far,
    partial,
    measured_from: partial ? item.measured_from : null,
    measured_until: partial ? (item.measured_until || null) : null,
    stretch_only: Boolean(item.stretch_only),
    range_mode: Boolean(item.range_mode),
  };
}

function cleanString(str: string) {
  return String(str || "").replace(/[\u00a0\s]+/g, " ").trim();
}

function getSimilarity(s1: string, s2: string): number {
  let longer = s1.toLowerCase().trim();
  let shorter = s2.toLowerCase().trim();
  if (longer.length < shorter.length) {
    let temp = longer;
    longer = shorter;
    shorter = temp;
  }
  let longerLength = longer.length;
  if (longerLength === 0) return 1.0;
  let costs: number[] = [];
  for (let i = 0; i <= longer.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= shorter.length; j++) {
      if (i === 0) costs[j] = j;
      else if (j > 0) {
        let newValue = costs[j - 1];
        if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) {
          newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
        }
        costs[j - 1] = lastValue;
        lastValue = newValue;
      }
    }
    if (i > 0) costs[shorter.length] = lastValue;
  }
  return (longerLength - costs[shorter.length]) / parseFloat(longerLength.toString());
}

export async function getAnalyticsData(
  clientId: string = 'SF Coffee',
  startDate?: string,
  endDate?: string
) {
  const { startDay, endDay, todayDay, countEndDay, finalStartDate, finalEndDate } = analyticsPeriod(startDate, endDate);
    const afterLimit = new Date(new Date(finalEndDate).getTime() + 45 * 86400000).toISOString();
  // 1. ОГНООНЫ ШҮҮЛТҮҮРТЭЙ ДАТА ТАТАЛТ
// Replace the Promise.all at the top of getAnalyticsData with this optimized version:
  const [
    { data: rawIngredients },
    { data: rawRecipes },
    { data: rawInventoryLogs },
    { data: rawSales },
    { data: rawShifts },
    { data: rawProducts },
    { data: rawProfiles },
    { data: rawFixedAssets },
    { data: rawFixedOpex },
    { data: rawSettings },
    { data: rawAfterLogs },
    { data: rawAfterSales },
    { data: phase4Shifts },
    { data: rawFirstSale },
  ] = await Promise.all([
    // OPTIMIZATION: Select only needed columns to prevent Vercel Out-Of-Memory (OOM) errors
    supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock, is_critical, is_suspicious_promoted, promoted_until, last_counted_at, par_level, lead_time_days, days_of_supply").eq("client_id", clientId.trim()),
    supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId.trim()),
    fetchPagedWithSchemaFallback((select, from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select(select)
        .eq("client_id", clientId.trim())
        .gte("date", new Date(new Date(finalStartDate).getTime() - 180 * 86400000).toISOString())
        .lte("date", new Date(new Date(finalEndDate).getTime() + 14 * 3600 * 1000).toISOString())
        .order("date", { ascending: true })
        .range(from, to),
    INVENTORY_LOG_SELECT,
    INVENTORY_LOG_SELECT_BASIC,
    ),
    fetchPaged((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("date, product_name, quantity_sold, total_revenue, payment_method")
        .eq("client_id", clientId.trim())
        .gte("date", finalStartDate)
        .lte("date", finalEndDate)
        .order("date", { ascending: true })
        .range(from, to),
    ),
    supabaseAdmin
      .from("shifts")
      .select("id, character_role, start_time, end_time, is_active, daily_tasks_checklist, pos_z_image_url, start_evidence_image")
      .eq("client_id", clientId.trim())
      .gte("start_time", finalStartDate)
      .lte("start_time", finalEndDate)
      .order("start_time", { ascending: false })
      .limit(1000),
    supabaseAdmin.from("products").select("name, selling_price, category").eq("client_id", clientId.trim()),
    supabaseAdmin
      .from("profiles")
      .select("id, full_name, email, role, salary_type, base_rate")
      .eq("client_id", clientId.trim()),
    supabaseAdmin.from("fixed_assets").select("name, code, purchase_date, initial_cost, useful_months").eq("client_id", clientId.trim()),
    supabaseAdmin.from("fixed_opex").select("name, category, monthly_cost").eq("client_id", clientId.trim()).eq("is_active", true),
    supabaseAdmin.from("client_settings").select("initial_cash, initial_bank, tax_mode, category_margins, cup_check_enabled, cup_ingredient_ids, team_goal").eq("client_id", clientId.trim()).maybeSingle(),
    fetchPagedWithSchemaFallback((select, from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select(select)
        .eq("client_id", clientId.trim())
        .gt("date", finalEndDate)
        .lte("date", afterLimit)
        .in("type", ["count", "purchase"])
        .order("date", { ascending: true })
        .range(from, to),
    AFTER_LOG_SELECT,
    AFTER_LOG_SELECT_BASIC,
    ),
    fetchPaged((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("date, product_name, quantity_sold")
        .eq("client_id", clientId.trim())
        .gt("date", finalEndDate)
        .lte("date", afterLimit)
        .order("date", { ascending: true })
        .range(from, to),
    ),
    supabaseAdmin
      .from("shifts")
      .select("id, start_time, end_time, is_active, character_role")
      .eq("client_id", clientId.trim())
      .gte("start_time", new Date(new Date(finalEndDate).getTime() - 90 * 86400000).toISOString())
      .order("start_time", { ascending: false })
      .limit(400),
    supabaseAdmin.from("sales_logs").select("date").eq("client_id", clientId.trim()).order("date", { ascending: true }).limit(1),
  ]);

  if (!rawIngredients || !rawRecipes || !rawInventoryLogs || !rawSales) {
    throw new Error("Failed to fetch necessary database tables");
  }

  const salesByDay: Record<string, any[]> = {};
  rawSales.forEach((s: any) => {
    if (!s.date) return;
    const day = ubDay(s.date);
    if (!salesByDay[day]) salesByDay[day] = [];
    salesByDay[day].push(s);
  });

  let totalRevenue = 0;
  let cashRevenue = 0;
  let bankRevenue = 0;
  let rawActualCogs = 0;
  let totalTheoCogs = 0;
  let totalWasteLoss = 0;
  let totalSurplusSavings = 0;
  let totalLoggedSpoilage = 0;
  let totalLoggedSpill = 0;
  let totalLoggedTesting = 0;
  let totalLoggedStaffMeal = 0;
  let totalLoggedOther = 0;
  let totalUnexplainedWaste = 0;

  let totalPurchasesCashPaid = 0;
  let totalPurchasesBankPaid = 0;
  let totalPurchasesWithEbarimt = 0;
  let totalPurchasesNoEbarimt = 0;
  let totalOwnerDraws = 0;

  const opexDetails: { category: string; item: string; cost: number; date?: string }[] = [];
  let dynamicOpexTotal = 0;

  // Тогтмол зардал ба элэгдэл: сарын дүнг сонгосон хугацааны урттай тааруулна (1 сар = ×1, жил = ×12, бусад = хоног/30).
  // Үйл ажиллагааны зардлыг хувь тэнцүүлэх хугацааг [startDay, endDay] доторх борлуулалттай хамгийн сүүлийн УБ өдрөөр хязгаарлана.
  let lastSalesDay: string | null = null;
  let firstSalesDay: string | null = null;
  const salesDays = new Set<string>();
  for (const s of rawSales || []) {
    if (!s?.date) continue;
    if (!((Number(s.quantity_sold) || 0) > 0 || (Number(s.total_revenue) || 0) > 0)) continue;
    const d = ubDay(s.date);
    if (d < startDay || d > endDay) continue;
    if (!lastSalesDay || d > lastSalesDay) lastSalesDay = d;
    if (!firstSalesDay || d < firstSalesDay) firstSalesDay = d;
    salesDays.add(d);
  }
  const opexEndDay = lastSalesDay && lastSalesDay >= startDay ? lastSalesDay : endDay;
  // Дунд сард нэгдсэн кафе: үйл ажиллагааны зардлын эхлэлийг клиентийн хамгийн анхны борлуулалтын өдрөөр хязгаарлана.
  const earliestClientSaleDay: string | null = rawFirstSale?.[0]?.date ? ubDay(rawFirstSale[0].date) : firstSalesDay;
  const opexStartDay =
    earliestClientSaleDay && earliestClientSaleDay > startDay && earliestClientSaleDay <= opexEndDay ? earliestClientSaleDay : startDay;
  const costScale = rangeCostMultiplier(opexStartDay, opexEndDay);
  const fixedOpexBase = (rawFixedOpex || []).reduce((sum: number, fo: any) => sum + (parseFloat(fo.monthly_cost) || 0), 0);
  const fixedOpexScaled = Math.round(fixedOpexBase * costScale.multiplier);
  dynamicOpexTotal += fixedOpexScaled;

  (rawFixedOpex || []).forEach((fo: any) => {
    const cost = Math.round((parseFloat(fo.monthly_cost) || 0) * costScale.multiplier);
    opexDetails.push({
      category: fo.category || 'Тогтмол зардал',
      item: costScale.label ? `${fo.name} (${costScale.label})` : fo.name,
      cost: cost
    });
  });

  const productSales: Record<string, number> = {};
  const allRecipesMap: Record<string, Record<string, number>> = {};
  const master: Record<string, any> = {};
  const menuPerformance: any[] = []; 

  rawIngredients.forEach((ing: any) => {
    const nameKey = cleanString(ing.name);
    master[nameKey] = {
      id: ing.id,
      name: nameKey,
      start: 0,
      purchased: 0,
      end: parseFloat(ing.current_stock) || 0,
      live_stock: parseFloat(ing.current_stock) || 0, 
      is_critical: ing.is_critical || false, 
      is_suspicious_promoted: ing.is_suspicious_promoted || false,
      promoted_until: ing.promoted_until || null,
      last_counted_at: ing.last_counted_at || '2000-01-01T00:00:00Z',
      last_count_method: null,
      last_count_at: null,
      theoretical: 0,
      unit_price: parseFloat(ing.unit_price) || 0,
      unit: ing.unit,
      par_level: parseFloat(ing.par_level) || 0,
      lead_time_days: parseInt(ing.lead_time_days) || 1,
      days_of_supply: parseInt(ing.days_of_supply) || 3,
      has_start: false,
      has_end: false,
      purchase_value: 0,
      purchases: [],
      purchases_after: [],
      future_log_id: null,
      price_log_id: null,
      no_price: false,
      in_period_log: false,
      end_count_date: null,
      partial: false,
      measured_from: null,
    };
  });

  // startDay / endDay / countEndDay-г analyticsPeriod-оос авсан. Дуусаагүй сард эцсийн тооллогыг өнөөдрөөр хязгаарлана.

//fixed

// =========================================================================
  // АГУУЛАХЫН ТООЛЛОГЫГ ЦАГ ХУГАЦААНЫ ДАРААЛЛААР ЗӨВ ТАНИХ ШИНЭ ЛОГИК
  // =========================================================================
  const itemCountsHistory: Record<string, Array<{ date: string; qty: number; method?: string | null; id?: string }>> = {};

  rawInventoryLogs.forEach((log: any) => {
    const cost = parseFloat(log.total_cost) || 0;
    const qty = parseFloat(log.quantity) || 0; 
    const logDate = log.date ? ubDay(log.date) : '';
       if (log.ingredient_id && log.type !== "count" && logDate >= startDay && logDate <= endDay) {
      const touched = rawIngredients.find((i: any) => i.id === log.ingredient_id);
      const touchedKey = touched ? cleanString(touched.name) : "";
      if (touchedKey && master[touchedKey]) {
        master[touchedKey].in_period_log = true;
        if (log.date && new Date(log.date).getTime() > Date.now() + 5 * 60 * 1000) {
          master[touchedKey].future_log_id = log.id;
        }
      }
    }
    const noteText = (log.notes || "").toLowerCase();
    const isEbarimt = log.is_ebarimt !== false && !noteText.includes('баримтгүй') && !noteText.includes('зураг');
    const isCashPay = log.payment_method === 'cash' || noteText.includes('бэлэн');

    if (noteText.includes('эзний') || noteText.includes('хувийн') || noteText.includes('draw')) {
      totalOwnerDraws += cost > 0 ? cost : Math.abs(qty);
    }

    if (log.type === 'purchase') {
      if (isCashPay) totalPurchasesCashPaid += cost;
      else totalPurchasesBankPaid += cost;

      if (isEbarimt) totalPurchasesWithEbarimt += cost;
      else totalPurchasesNoEbarimt += cost;

      if (!log.ingredient_id) {
        if (logDate >= startDay && logDate <= endDay) {
          dynamicOpexTotal += cost;
          opexDetails.push({
            category: "Хүнсний бус зардал (OPEX)",
            item: `${log.non_food_item || 'Бусад зардал'} (${isEbarimt ? 'E-Barimt' : 'Баримтгүй'})`,
            cost: Math.round(cost),
            date: logDate
          });
        }
        return;
      }

      if (logDate >= startDay && logDate <= endDay) {
        const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
        if (ing) {
          const key = cleanString(ing.name);
          master[key].purchased += qty;
          master[key].purchase_value += cost;
          master[key].purchases.push({
            id: log.id,
            qty: Math.abs(qty),
            cost,
            date: log.date,
            notes: log.notes || "",
          });
          if (!(cost > 0) && qty !== 0) {
            master[key].no_price = true;
            if (!master[key].price_log_id) master[key].price_log_id = log.id;
          }
        }
      }
    }

    // Тооллогуудыг цуглуулах
    if (log.type === 'count' && log.ingredient_id) {
      const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
      if (ing) {
        const key = cleanString(ing.name);
        if (!itemCountsHistory[key]) itemCountsHistory[key] = [];
        itemCountsHistory[key].push({
          date: log.date,
          qty: qty,
          method: log.count_method || null,
          id: log.id,
        });
        const prevAt = master[key]?.last_count_at ? new Date(master[key].last_count_at).getTime() : -Infinity;
        if (master[key] && new Date(log.date).getTime() >= prevAt) {
          master[key].last_count_method = log.count_method || "exact";
          master[key].last_count_at = log.date;
        }
      }
    }
  });

  const afterCounts: Record<string, Array<{ date: string; qty: number; method?: string | null }>> = {};
  const afterPurchases: Record<string, Array<{ date: string; qty: number }>> = {};
  (rawAfterLogs || []).forEach((log: any) => {
    if (!log.ingredient_id || !log.date) return;
    const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
    if (!ing) return;
    const key = cleanString(ing.name);
    const row = { date: log.date, qty: parseFloat(log.quantity) || 0, method: log.count_method || null };
    if (log.type === "count") {
      if (!afterCounts[key]) afterCounts[key] = [];
      afterCounts[key].push(row);
      const prevAt = master[key]?.last_count_at ? new Date(master[key].last_count_at).getTime() : -Infinity;
      if (master[key] && new Date(log.date).getTime() >= prevAt) {
        master[key].last_count_method = log.count_method || "exact";
        master[key].last_count_at = log.date;
      }
    } else if (log.type === "purchase") {
      if (!afterPurchases[key]) afterPurchases[key] = [];
      afterPurchases[key].push(row);
    }
  });
  for (const key of Object.keys(afterCounts)) {
    afterCounts[key].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  // «Эхлэлийн тооллого»: тооллогын хос түүнийг давж хуучин тооллоготой харьцуулагдахгүй.
  const countBaseline = baselineWindow(
    [...(rawInventoryLogs || []), ...(rawAfterLogs || [])]
      .filter((log: any) => isBaselineCount(log) && log.date)
      .map((log: any) => log.date),
    countEndDay,
  );

  const purchaseRowsByKey: Record<string, Array<{ date: string; qty: number }>> = {};
  const addPurchaseRow = (log: any) => {
    if (log.type !== "purchase" || !log.ingredient_id || !log.date) return;
    const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
    if (!ing) return;
    (purchaseRowsByKey[cleanString(ing.name)] ||= []).push({ date: log.date, qty: parseFloat(log.quantity) || 0 });
  };
  const periodEndMs = new Date(finalEndDate).getTime();
  rawInventoryLogs.filter((log: any) => log.date && new Date(log.date).getTime() <= periodEndMs).forEach(addPurchaseRow);
  (rawAfterLogs || []).forEach(addPurchaseRow);

  const historyByKey: Record<string, Array<{ date: string; qty: number; method?: string | null; id?: string }>> = {};
  for (const key in master) {
    historyByKey[key] = insideBaseline((itemCountsHistory[key] || []).concat(afterCounts[key] || []), countBaseline).sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
  }

  // Өмнөх өдрөөс хуучин эхлэх тоотой бараа байвал л тэр тооллогоос хугацааны эхлэл хүртэлх борлуулалтыг нэмж уншина.
  // Өдөр бүр хаалтаа тоолдог кафед энэ хүсэлт гарахгүй.
  const periodStartMs = new Date(finalStartDate).getTime();
  const singleDay = startDay === endDay;
  const staleStarts: number[] = [];
  for (const key in historyByKey) {
    const history = historyByKey[key];
    const before = history.filter((row) => new Date(row.date).getTime() <= periodStartMs).pop();
    if (before && ubDay(before.date) < addCalendarDays(startDay, -1) && history.some((row) => new Date(row.date).getTime() > periodStartMs)) {
      staleStarts.push(new Date(before.date).getTime());
    }
  }
  const { data: priorSales } = staleStarts.length
    ? await fetchPaged((from, to) =>
        supabaseAdmin
          .from("sales_logs")
          .select("date, product_name, quantity_sold")
          .eq("client_id", clientId.trim())
          .gt("date", new Date(Math.min(...staleStarts)).toISOString())
          .lt("date", finalStartDate)
          .order("date", { ascending: true })
          .range(from, to),
      )
    : { data: [] as any[] };
  const allSales = [...priorSales, ...(rawSales || []), ...(rawAfterSales || [])].filter((sale: any) => sale.date);
  const saleTimes = allSales.filter((sale: any) => Number(sale.quantity_sold) > 0).map((sale: any) => new Date(sale.date).getTime());

for (const key in master) {
  const history = historyByKey[key];
  master[key].purchases_after = afterPurchases[key] || [];
  applyCountPick(master[key], history, startDay, countEndDay, afterLimit);
  const bounds = {
    history,
    picked: {
      start: history.find((row) => row.date === master[key].start_count_date) || null,
      end: history.find((row) => row.date === master[key].end_count_date) || null,
    },
    startDay,
    endDay: countEndDay,
    saleTimes,
    purchaseTimes: (purchaseRowsByKey[key] || []).map((row) => new Date(row.date).getTime()),
  };
  // Нэг өдөр: зөрүүг хасахгүй, огноотой харуулна. Олон өдөр: хаалтын тооллоготой хугацаанд нь хасна.
  if (singleDay) {
    const split = splitStretch({ ...bounds, afterLimit });
    if (split) applyStretch(master[key], split);
    master[key].open_tail = openTail(bounds);
    if (master[key].open_tail?.to) master[key].open_tail = null;
  } else {
    const split = rangeSplit(bounds);
    if (split) applyRange(master[key], split);
    master[key].open_tail = split?.tail || null;
  }
}

 

  rawRecipes.forEach((r: any) => {
    const pName = cleanString(r.product_name);
    const ing = rawIngredients.find((i: any) => i.id === r.ingredient_id);
    if (ing) {
      if (!allRecipesMap[pName]) allRecipesMap[pName] = {};
      allRecipesMap[pName][ing.name] = parseFloat(r.amount) || 0;
    }
  });

  rawSales.forEach((s: any) => {
    const rawPosName = s.product_name;
    const cleanPos = cleanString(rawPosName).toLowerCase();
    const revenue = parseFloat(s.total_revenue) || 0;
    const qty = parseInt(s.quantity_sold) || 0;

    totalRevenue += revenue;

    if (s.payment_method === 'cash') cashRevenue += revenue;
    else bankRevenue += revenue;

    // Жороо олох
    const matchedRecipeKey = findRecipeNameMatch(rawPosName, Object.keys(allRecipesMap), calculateMatchScore);

    const finalKey = matchedRecipeKey ? matchedRecipeKey.toLowerCase() : cleanPos;
    productSales[finalKey] = (productSales[finalKey] || 0) + qty;
  });

  if (cashRevenue === 0 && bankRevenue === 0 && totalRevenue > 0) {
    bankRevenue = Math.round(totalRevenue * 0.85);
    cashRevenue = Math.round(totalRevenue * 0.15);
  }

  rawRecipes.forEach((r: any) => {
    const pName = cleanString(r.product_name);
    const qtySold = productSales[pName.toLowerCase()] || 0;
    const ing = rawIngredients.find((i: any) => i.id === r.ingredient_id);

    if (ing && parseFloat(r.amount) > 0) {
      const key = cleanString(ing.name);
      master[key].theoretical += (qtySold * parseFloat(r.amount));
    }
  });

  const dayKey = (d: string) => ubDay(d);
  const recipeQty = (productName: string, ingredientName: string) => {
    const cleanPos = cleanString(productName).toLowerCase();
    const productKey = Object.keys(allRecipesMap).find((name) => name.toLowerCase() === cleanPos);
    if (!productKey) return 0;
    const recipe = allRecipesMap[productKey];
    const found = Object.keys(recipe).find((name) => cleanString(name) === ingredientName);
    return found ? recipe[found] : 0;
  };

  // Өмнөх тооллого нь зөвхөн эхлэлийн тооллогоор хасагдсан эсэх (шалтгааны текстэд л хэрэглэнэ, тоо өөрчлөхгүй).
  for (const key in master) {
    master[key].baseline_ignored_start = null;
    if (!countBaseline.cut || master[key].has_start) continue;
    const full = (itemCountsHistory[key] || []).concat(afterCounts[key] || []);
    const before = selectCountBounds(full, startDay, countEndDay, afterLimit);
    if (before.start && new Date(before.start.date).getTime() < new Date(countBaseline.cut).getTime()) {
      master[key].baseline_ignored_start = countBaseline.cut;
    }
  }

  for (const key in master) {
    const next = master[key].next_count;
    if (!next) continue;
    const countDay = dayKey(next.date);
    // Дараагийн тооллого хугацаанаас хойшхи анхны борлуулалтаас өмнө байвал нэмэх зарцуулалт алга.
    const soldBeforeCount = anyBetween(saleTimes, new Date(finalEndDate).getTime(), new Date(next.date).getTime());
    let usedAfter = 0;
    (soldBeforeCount ? rawAfterSales || [] : []).forEach((sale: any) => {
      if (!sale.date) return;
      const saleDay = dayKey(sale.date);
      if (saleDay <= endDay || saleDay > countDay) return;
      usedAfter += (parseInt(sale.quantity_sold) || 0) * recipeQty(sale.product_name, key);
    });
    const boughtAfter = (afterPurchases[key] || [])
      .filter((row) => {
        const purchaseDay = dayKey(row.date);
        return purchaseDay > endDay && purchaseDay <= countDay;
      })
      .reduce((sum, row) => sum + row.qty, 0);
    // Next count is lower by what was used after the period, and higher by later purchases.
    master[key].end = next.qty + usedAfter - boughtAfter;
    master[key].count_status = "дараагийн тооллого";
  }

  const allKnownProducts = Array.from(new Set([
    ...(rawProducts || []).map((p: any) => cleanString(p.name)),
    ...rawRecipes.map((r: any) => cleanString(r.product_name))
  ]));

  allKnownProducts.forEach((pName: any) => {
    const cleanP = cleanString(pName).toLowerCase();
    
    let qtySold = productSales[cleanP] || 0;
    if (qtySold === 0) {
      const matchKey = findRecipeNameMatch(pName, Object.keys(productSales), calculateMatchScore);
      if (matchKey) qtySold = productSales[matchKey];
    }

    let recipeItems = rawRecipes.filter((r: any) => cleanString(r.product_name).toLowerCase() === cleanP);
    if (recipeItems.length === 0) {
      const rMatch = findRecipeNameMatch(pName, new Set<string>(rawRecipes.map((r: any) => r.product_name)), calculateMatchScore);
      if (rMatch) {
        recipeItems = rawRecipes.filter((r: any) => cleanString(r.product_name).toLowerCase() === cleanString(rMatch).toLowerCase());
      }
    }

    let estCost = 0;
    const drinkRecipe = recipeItems.map((recipe: any) => {
      const ing = rawIngredients.find((i: any) => i.id === recipe.ingredient_id);
      const cost = ing ? parseFloat(recipe.amount) * (parseFloat(ing.unit_price) || 0) : 0;
      estCost += cost;
      return {
        ingredient: ing ? ing.name : 'Unknown',
        amount: parseFloat(recipe.amount),
        unit: ing ? ing.unit : '',
        cost_per_cup: Math.round(cost)
      };
    });

    const matchedProductName = findRecipeNameMatch(pName, (rawProducts || []).map((p: any) => String(p.name ?? "")), calculateMatchScore);
    const matchedProduct = matchedProductName === undefined
      ? undefined
      : rawProducts?.find((p: any) => String(p.name ?? "") === matchedProductName);
    const sellPrice = matchedProduct ? parseFloat(matchedProduct.selling_price) : 8000;
    const category = matchedProduct ? matchedProduct.category : 'General';

    menuPerformance.push({
      name: pName,
      category: category,
      sold: qtySold,
      profit: Math.round((sellPrice - estCost) * qtySold),
      unit_margin: sellPrice - estCost,
      food_cost_pct: sellPrice > 0 ? (estCost / sellPrice) * 100 : 0,
      gross_margin_pct: sellPrice > 0 ? ((sellPrice - estCost) / sellPrice) * 100 : 0,
      recipe: drinkRecipe,
      selling_price: sellPrice,           
      cost_per_item: Math.round(estCost), 
    });
  });

  const loggedEvents: Record<string, any> = {};
  Object.keys(master).forEach((name: string) => {
    loggedEvents[name] = { spoilage: 0, spill: 0, testing: 0, staff_meal: 0, other: 0, notes: [] };
  });

  rawInventoryLogs.forEach((log: any) => {
    if (log.type === 'purchase' && !log.ingredient_id) return;
    const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
    if (!ing) return;
    const nameKey = cleanString(ing.name);
    const qty = Math.abs(parseFloat(log.quantity)) || 0;
    const logDate = log.date ? ubDay(log.date) : '';

    if (!isRealWasteLog(log)) return;
    if (logDate < startDay || logDate > endDay) return;

    const buckets = emptyWasteBuckets();
    addWasteLog(buckets, log);
    loggedEvents[nameKey].spoilage += buckets.spoilage;
    loggedEvents[nameKey].spill += buckets.spill;
    loggedEvents[nameKey].testing += buckets.testing;
    loggedEvents[nameKey].staff_meal += buckets.staff_meal;
    loggedEvents[nameKey].other += buckets.other;

    if (log.notes && log.notes !== `${log.type} logged manually`) {
      loggedEvents[nameKey].notes.push(log.notes);
    }
  });

  // [startDay, endDay] доторх эхний → сүүлийн тооллогын хоорондох борлуулалтын орц зарцуулалт.
  const spanUsageByIng = new Map<string, Array<{ qty: number; date: string }>>();
  for (const ev of recipeUsageEvents(rawSales || [], rawRecipes || [])) {
    const list = spanUsageByIng.get(ev.ingredient_id) || [];
    list.push({ qty: ev.qty, date: ev.date });
    spanUsageByIng.set(ev.ingredient_id, list);
  }

  const allUsageByIng = new Map<string, Array<{ qty: number; date: string }>>();
  for (const ev of recipeUsageEvents(allSales, rawRecipes || [])) {
    const list = allUsageByIng.get(ev.ingredient_id) || [];
    list.push({ qty: ev.qty, date: ev.date });
    allUsageByIng.set(ev.ingredient_id, list);
  }

  const fullInventory: any[] = [];
  const grades: any[] = [];
  const stretchPending: Array<{ grade: any; item: any }> = [];
  const openRows: StretchGap[] = [];
  const periodEndForRange = new Date(finalEndDate).getTime();
  const wasteAuditItems: any[] = [];

  for (const key in master) {
    const m = master[key];

    let maxDailyUsage = 0;
    for (const day in salesByDay) {
      let usageForDay = 0;
      salesByDay[day].forEach((sale: any) => {
        const pName = cleanString(sale.product_name);
        const qtySold = parseInt(sale.quantity_sold) || 0;
        const recipeAmount = allRecipesMap[pName.toLowerCase()]?.[m.name] || 0;
        usageForDay += (qtySold * recipeAmount);
      });
      if (usageForDay > maxDailyUsage) maxDailyUsage = usageForDay;
    }

    const avgDailyUsage = m.theoretical / 30;
    const avgLeadTime = m.lead_time_days || 1;
    const maxLeadTime = avgLeadTime + 2;
    const safetyStock = (maxDailyUsage * maxLeadTime) - (avgDailyUsage * avgLeadTime);
    const dynamicParLevel = (avgDailyUsage * avgLeadTime) + Math.max(0, safetyStock);
    const activeParLevel = m.par_level > 0 ? m.par_level : dynamicParLevel;
    const suggestedOrder = (avgDailyUsage * m.days_of_supply) + activeParLevel - m.live_stock;
    const finalSuggestion = Math.max(0, Math.round(suggestedOrder * 100) / 100);

 let weightedPrice = m.unit_price;
    // Хараахан тоолоогүй төгсгөл: зөрүүний тоогүй, сүүлийн тооллогын огноотой.
    if (m.open_tail && !m.open_tail.to) {
      openRows.push({ kind: "open", ingredient_id: m.id, name: m.name, unit: m.unit, from: ubDay(m.open_tail.from.date), to: "", qty: 0, money: null });
    }
    const totalPurchaseCost = m.purchase_value || 0;
    const startQty = m.has_start || m.stretch_only ? Math.max(0, Number(m.price_start_qty ?? m.start) || 0) : 0;
    const totalAvailableQty = startQty + m.purchased;
    if (m.purchased > 0 && totalPurchaseCost > 0 && totalAvailableQty > 0) {
      weightedPrice =
        m.unit_price > 0 && startQty > 0
          ? ((startQty * m.unit_price) + totalPurchaseCost) / totalAvailableQty
          : totalPurchaseCost / m.purchased;
    }

    // Олон өдрийн тооцоо хугацаа бүрт нэг үнээр: зөрүү хуваагдсан ч нийлбэр таарна.
    let rangeWasteQty = 0;
    if (m.range_mode) {
      const logged = loggedEvents[m.name];
      rangeWasteQty = logged ? logged.spoilage + logged.spill + logged.testing + logged.staff_meal + logged.other : 0;
      if (m.range_window) {
        const from = m.range_window.from.date;
        const to = m.range_window.to.date;
        const inWindow = emptyWasteBuckets();
        for (const log of rawInventoryLogs) {
          const at = log.date ? new Date(log.date).getTime() : NaN;
          if (log.ingredient_id === m.id && at > new Date(from).getTime() && at <= new Date(to).getTime() && at <= periodEndForRange) addWasteLog(inWindow, log, m.id);
        }
        m.window_purchased = qtyBetween(purchaseRowsByKey[m.name], from, to);
        // зөрүү (эхний + орлого − эцсийн − жор − хаягдал, window дотор) + хугацааны жор + хугацааны хаягдал
        const difference = Number(m.start) + m.window_purchased - Number(m.end) - qtyBetween(allUsageByIng.get(m.id), from, to) - wasteLoggedTotal(inWindow);
        m.range_actual = from === to ? m.theoretical + rangeWasteQty : difference + m.theoretical + rangeWasteQty;
      }
    }
    if (m.in_period_span && m.start_count_date && m.end_count_date) {
      m.span_purchased =
        qtyBetween(m.purchases, m.start_count_date, m.end_count_date) +
        qtyBetween(m.purchases_after, m.start_count_date, m.end_count_date);
      m.span_theoretical = qtyBetween(spanUsageByIng.get(m.id), m.start_count_date, m.end_count_date);
      if (m.stretch_outside) m.edge_theoretical = Math.max(0, Number(m.theoretical) - m.span_theoretical);
    }
    const weightedForMoney = weightedPrice || m.unit_price || 0;
    const grade: any = gradeIngredient(m, startDay, countEndDay, weightedForMoney);
    if (!grade) continue;
    const waste = emptyWasteBuckets();
    const spanFromMs = m.in_period_span && m.start_count_date ? new Date(m.start_count_date).getTime() : null;
    const spanToMs = m.in_period_span && m.end_count_date ? new Date(m.end_count_date).getTime() : null;
    for (const log of rawInventoryLogs || []) {
      if (log.ingredient_id !== m.id || !log.date) continue;
      if (spanFromMs !== null && spanToMs !== null) {
        const atMs = new Date(log.date).getTime();
        if (!(atMs > spanFromMs && atMs <= spanToMs)) continue;
      } else {
        const day = ubDay(log.date);
        if (day < startDay || day > endDay) continue;
      }
      addWasteLog(waste, log, m.id);
    }
    grade.has_start = Boolean(m.has_start);
    grade.has_end = Boolean(m.has_end);
    grade.start_qty = m.has_start ? Number(m.start) : null;
    grade.end_qty = m.has_end ? Number(m.end) : null;
    grade.purchased_qty = Number(m.range_window ? m.window_purchased : m.in_period_span ? m.span_purchased : m.purchased) || 0;
    // Баталгаажаагүй мөрийн өртөг = жор + энэ хугацаанд бүртгэсэн хаягдал.
    if (m.range_mode) {
      grade.held_waste_money = rangeWasteQty * weightedForMoney;
      if (m.range_window) {
        grade.window_from = ubDay(m.range_window.from.date);
        grade.window_to = ubDay(m.range_window.to.date);
      }
    }
    grade.waste_spoilage = waste.spoilage;
    grade.waste_spill = waste.spill;
    grade.waste_testing = waste.testing;
    grade.waste_staff_meal = waste.staff_meal;
    grade.waste_other = waste.other;
    grade.unit_price = weightedForMoney;
    grade.price = weightedForMoney;
    grade.unexplained_qty = null;
    grade.unexplained_money = null;
    // Хугацааны сүүлийн өдрөөс өмнөх тооллогын тоо: сүүлийн өдөр 0 бол өнөөдрийн ганц тоо дараагийн сарын эхлэл.
    grade.prior_counts = (historyByKey[key] || []).filter((row) => row.date && ubDay(row.date) < endDay).length;
    // Хэзээ ч хэрэглэгдээгүй бараа: борлуулалт (жорын зарцуулалт), орлого, хаягдал, үлдэгдэл бүгд 0.
    const wasteTotal = waste.spoilage + waste.spill + waste.testing + waste.staff_meal + waste.other;
    grade.unused =
      !(Number(m.theoretical) > 0) &&
      !(Number(grade.purchased_qty) > 0) &&
      !(Number(m.purchased) > 0) &&
      !(wasteTotal > 0) &&
      !(Math.abs(Number(m.live_stock) || 0) > 0);
    grades.push(grade);
    if (m.stretch_outside || m.open_tail) stretchPending.push({ grade, item: m });

    if (grade.status === "Missing") {
      fullInventory.push({
        id: m.id,
        name: m.name,
        par_level: Math.round(activeParLevel * 100) / 100,
        suggested_order: finalSuggestion,
        theoretical: Math.round(m.theoretical * 100) / 100 || 0,
        gap: null,
        impact: 0,
        unit: m.unit,
        price: weightedForMoney,
        unit_price: weightedForMoney,
        is_waste: false,
        is_under: false,
        live_stock: m.live_stock,
        current_stock: m.live_stock,
        last_counted_at: m.last_counted_at,
        last_count_method: m.last_count_method || null,
        is_critical: m.is_critical,
        is_suspicious_promoted: m.is_suspicious_promoted,
        promoted_until: m.promoted_until,
        total_spend_value: grade.purchase_value,
        count_status: "Дутуу",
        grade: grade.status,
        reasons: grade.reasons,
      });
      continue;
    }

    const actual = m.stretch_only
      ? m.theoretical
      : m.partial || m.in_period_span || m.range_mode ? Number(grade.actual_qty) : Number(m.start) + m.purchased - Number(m.end);
    const safeActual = actual;
    const actualMoney = Math.round(grade.actual_money) || 0;
    const theoMoney = Math.round(grade.theo_money) || 0;

    if (grade.status === "Verified") {
      rawActualCogs += actualMoney;
      totalTheoCogs += theoMoney;
      if ((grade.gap_money || 0) > 1) totalWasteLoss += grade.gap_money || 0;
      else if ((grade.gap_money || 0) < -1) totalSurplusSavings += Math.abs(grade.gap_money || 0);
    }

    if (!m.partial && m.start === 0 && m.purchased === 0 && m.end === 0 && m.theoretical === 0) continue;

    const rawGap = m.partial || m.stretch_only ? 0 : m.in_period_span ? Number(grade.gap_qty) || 0 : actual - m.theoretical;
    const impact = Math.round(rawGap * weightedForMoney) || 0;
    const periodLogs = loggedEvents[m.name] || { spoilage: 0, spill: 0, testing: 0, staff_meal: 0, other: 0, notes: [] };
    // Зах нээлттэй мөрөнд: бүртгэсэн хаягдлын нийлбэр сонгосон хугацааныхаараа, зөрүүгээс хасах нь хэмжсэн хооронд нь.
    const itemLogs = m.in_period_span && !m.stretch_outside ? waste : periodLogs;
    const gapLogs = m.in_period_span ? waste : periodLogs;
    const unexplainedGap = Math.max(0, rawGap - gapLogs.spoilage - (gapLogs.spill || 0) - gapLogs.testing - gapLogs.staff_meal - gapLogs.other);
    const unexplainedImpact = Math.round(unexplainedGap * m.unit_price) || 0;
    // Эзэн баталбал «Шалгах» мөрийг яг ижил тоогоор баталгаажуулахын тулд хадгална.
    grade.confirm_raw_gap = rawGap;
    grade.confirm_unexplained_qty = Math.round(unexplainedGap * 100) / 100;
    grade.confirm_unexplained_money = unexplainedImpact;
    if (grade.status === "Verified") {
      totalUnexplainedWaste += unexplainedImpact;
      // Товч тайлан «Шаталсан Тайлан»-тай яг ижил нийлбэр харуулахын тулд мөр бүрийн хувь нэмрийг хадгална.
      grade.unexplained_qty = Math.round(unexplainedGap * 100) / 100;
      grade.unexplained_money = unexplainedImpact;
    }
    totalLoggedSpoilage += Math.round(itemLogs.spoilage * m.unit_price) || 0;
    totalLoggedSpill += Math.round((itemLogs.spill || 0) * m.unit_price) || 0;
    totalLoggedTesting += Math.round(itemLogs.testing * m.unit_price) || 0;
    totalLoggedStaffMeal += Math.round(itemLogs.staff_meal * m.unit_price) || 0;
    totalLoggedOther += Math.round(itemLogs.other * m.unit_price) || 0;

    const totalSpendValue = (m.theoretical > 0 ? m.theoretical : m.live_stock) * weightedPrice;

    fullInventory.push({
      id: m.id,
      name: m.name,
      par_level: Math.round(activeParLevel * 100) / 100, 
      suggested_order: finalSuggestion,
      theoretical: Math.round(m.theoretical * 100) / 100 || 0,
      gap: m.partial || m.stretch_only ? null : Math.round(rawGap * 100) / 100 || 0,
      impact: m.partial ? 0 : impact || 0,
      unit: m.unit,
      price: weightedPrice || m.unit_price || 0,
      unit_price: weightedPrice || m.unit_price || 0,
      is_waste: grade.status === "Verified" && rawGap > 0.1,
      is_under: grade.status === "Verified" && rawGap < -0.1,
      live_stock: m.live_stock,
      current_stock: m.live_stock,
      last_counted_at: m.last_counted_at,
      last_count_method: m.last_count_method || null,
      is_critical: m.is_critical,
      is_suspicious_promoted: m.is_suspicious_promoted,
      promoted_until: m.promoted_until,
      total_spend_value: totalSpendValue,
      count_status: grade.status === "Verified" ? "Баталгаажсан" : "Шалгах",
      grade: grade.status,
      reasons: grade.reasons,
    });

    if (itemLogs.spoilage > 0) {
      wasteAuditItems.push({
        name: m.name,
        theo_usage: Math.round(m.theoretical * 10) / 10,
        actual_usage: Math.round(safeActual * 10) / 10,
        gap_qty: Math.round(itemLogs.spoilage * 10) / 10,
        unit: m.unit,
        unit_price: m.unit_price,
        loss_amount: Math.round(itemLogs.spoilage * m.unit_price),
        cause: "Муудсан / Хугацаа дууссан (Бүртгэлтэй акт)"
      });
    }

    if ((itemLogs.spill || 0) > 0) {
      wasteAuditItems.push({
        name: m.name,
        theo_usage: Math.round(m.theoretical * 10) / 10,
        actual_usage: Math.round(safeActual * 10) / 10,
        gap_qty: Math.round(itemLogs.spill * 10) / 10,
        unit: m.unit,
        unit_price: m.unit_price,
        loss_amount: Math.round(itemLogs.spill * m.unit_price),
        cause: "Асгарсан/Алдаа (Бүртгэлтэй акт)"
      });
    }

    if (unexplainedGap > 0.05 && unexplainedImpact > 10) {
      wasteAuditItems.push({
        name: m.name,
        theo_usage: Math.round(m.theoretical * 10) / 10,
        actual_usage: Math.round(safeActual * 10) / 10,
        gap_qty: Math.round(unexplainedGap * 10) / 10,
        unit: m.unit,
        unit_price: m.unit_price,
        loss_amount: unexplainedImpact,
        cause: "Тээвэрлэлт, хадгалалт, хөргөлтийн ууршилт, технологийн хорогдол"
      });
    }
  }

  // Хугацааны захыг давсан хэсгийн зөрүү: хоёр бодит тооллогын хооронд бүтнээр нь, огноотой.
  const stretchRows: StretchGap[] = [];
  // Хугацааны дотор хаагдаагүй, дараа нь тоолсон хэсэг бүр: хоёр бодит тооллогын хооронд бүтнээр нь, огноотой.
  const listed = stretchPending.map(({ grade, item }) => ({
    grade,
    item,
    pairs: (item.stretch_outside || (item.open_tail?.to ? [item.open_tail] : [])) as any[],
  }));
  if (listed.length) {
    const lastMs = Math.max(0, ...listed.flatMap(({ pairs }) => pairs.map((pair: any) => new Date(pair.to.date).getTime())));
    const { data: laterWaste } = lastMs > periodEndMs
      ? await fetchPagedWithSchemaFallback(
          (select, from, to) =>
            supabaseAdmin
              .from("inventory_logs")
              .select(select)
              .eq("client_id", clientId.trim())
              .gt("date", finalEndDate)
              .lte("date", new Date(lastMs).toISOString())
              .not("type", "in", "(count,purchase)")
              .order("date", { ascending: true })
              .range(from, to),
          INVENTORY_LOG_SELECT,
          INVENTORY_LOG_SELECT_BASIC,
        )
      : { data: [] as any[] };
    const wasteLogs = [
      ...rawInventoryLogs.filter((log: any) => log.type !== "purchase" && log.date && new Date(log.date).getTime() <= periodEndMs),
      ...laterWaste,
    ];
    for (const { grade, item, pairs } of listed) {
      const rows = pairs.map((pair: any) =>
        stretchGap({
          item: { id: item.id, name: item.name, unit: item.unit, unit_price: item.unit_price },
          pair,
          purchases: purchaseRowsByKey[item.name] || [],
          usage: allUsageByIng.get(item.id) || [],
          wasteLogs,
          kind: singleDay ? "day" : "later",
        }),
      );
      const open = openRows.filter((row) => row.ingredient_id === item.id);
      grade.stretches = [...rows, ...open];
      stretchRows.push(...rows);
    }
  }
  stretchRows.push(...openRows);
  // Дүнтэй нь эхэндээ, хараахан тоолоогүй нь ард.
  stretchRows.sort((a, b) => Number(a.kind === "open") - Number(b.kind === "open") || Math.abs(b.money || 0) - Math.abs(a.money || 0) || a.name.localeCompare(b.name));

  // Эзэн «Бодит зөрүү мөн» гэж баталсан «Шалгах» барааг энэ хугацаанд баталгаажсан болгоно.
  let confirmedIds = new Set<string>();
  try {
    const { data: overrides, error: overridesError } = await supabaseAdmin
      .from("verified_gap_overrides")
      .select("ingredient_id")
      .eq("client_id", clientId.trim())
      .eq("period_start", startDay)
      .eq("period_end", endDay);
    if (!overridesError) confirmedIds = new Set((overrides || []).map((row: any) => String(row.ingredient_id)));
  } catch {
    confirmedIds = new Set<string>();
  }
  if (confirmedIds.size > 0) {
    for (const grade of grades) {
      if (grade.status !== "Check" || grade.gap_qty === null || grade.gap_qty === undefined) continue;
      if (!confirmedIds.has(String(grade.ingredient_id))) continue;
      grade.status = "Verified";
      grade.owner_confirmed = true;
      grade.action = null;
      const actualMoney = Math.round(grade.actual_money) || 0;
      const theoMoney = Math.round(grade.theo_money) || 0;
      rawActualCogs += actualMoney;
      totalTheoCogs += theoMoney;
      if ((grade.gap_money || 0) > 1) totalWasteLoss += grade.gap_money || 0;
      else if ((grade.gap_money || 0) < -1) totalSurplusSavings += Math.abs(grade.gap_money || 0);
      if (grade.confirm_unexplained_qty !== undefined) {
        totalUnexplainedWaste += grade.confirm_unexplained_money || 0;
        grade.unexplained_qty = grade.confirm_unexplained_qty;
        grade.unexplained_money = grade.confirm_unexplained_money;
      }
      const rawGap = Number(grade.confirm_raw_gap) || 0;
      for (const inv of fullInventory) {
        if (String(inv.id) !== String(grade.ingredient_id)) continue;
        inv.count_status = "Баталгаажсан";
        inv.grade = "Verified";
        inv.is_waste = rawGap > 0.1;
        inv.is_under = rawGap < -0.1;
      }
    }
  }
  for (const grade of grades) {
    delete grade.confirm_raw_gap;
    delete grade.confirm_unexplained_qty;
    delete grade.confirm_unexplained_money;
  }

  // ABC Эрэмбэлэлт
  fullInventory.sort((a, b) => b.total_spend_value - a.total_spend_value);
  const totalSpendSum = fullInventory.reduce((sum, item) => sum + item.total_spend_value, 0);

  let cumulativeSpend = 0;
  fullInventory.forEach((item) => {
    cumulativeSpend += item.total_spend_value;
    const cumulativePct = totalSpendSum > 0 ? (cumulativeSpend / totalSpendSum) * 100 : 100;
    const isTemporarilyPromoted = item.is_suspicious_promoted && item.promoted_until && new Date(item.promoted_until) > new Date();

    if (isTemporarilyPromoted || item.is_critical || (item.total_spend_value > 0 && cumulativePct <= 80)) {
      item.abc_class = 'A';
    } else if (item.total_spend_value > 0 && cumulativePct <= 95) {
      item.abc_class = 'B';
    } else {
      item.abc_class = 'C';
    }
  });

  const N = fullInventory.length;
  const thirtyDaysAgo = new Date(Date.now() - (30 * 24 * 60 * 60 * 1000)).toISOString();
  const countedInCycleCount = fullInventory.filter((i: any) => i.last_counted_at && i.last_counted_at >= thirtyDaysAgo).length;
  const uncountedInCycleCount = N - countedInCycleCount;
  const dailyCycleQuota = N === 0 ? 0 : Math.min(N, cycleCountQuota(N));

  const GLOBAL_CATEGORY_MARGINS: Record<string, number> = {
    'HOT_BEVERAGE': 65,
    'COLD_BEVERAGE': 78,
    'FOOD_PREP': 68,
    'BAKERY_DESSERT': 75,
    'RETAIL_FMCG': 50,
    'GENERAL': 72
  };

  const customMargins: Record<string, number> = rawSettings?.category_margins || {};

  const getTargetMarginPct = (categoryName: string): number => {
    const cat = (categoryName || 'GENERAL').trim();
    if (customMargins[cat] !== undefined && Number(customMargins[cat]) > 0) {
      return Number(customMargins[cat]);
    }
    return GLOBAL_CATEGORY_MARGINS[cat] || GLOBAL_CATEGORY_MARGINS['GENERAL'];
  };

  const marginAlerts: any[] = [];
  (rawProducts || []).forEach((prod: any) => {
    const productRecipes = (rawRecipes || []).filter(
      (r: any) => cleanString(r.product_name).toLowerCase() === cleanString(prod.name).toLowerCase()
    );
    let currentRecipeCost = 0;

    productRecipes.forEach((r: any) => {
      const ing = fullInventory.find(
        (i: any) => i.name.toLowerCase() === cleanString(r.product_name).toLowerCase() || i.id === r.ingredient_id
      );
      const ingPrice = ing ? ing.price : (rawIngredients?.find((i: any) => i.id === r.ingredient_id)?.unit_price || 0);
      currentRecipeCost += (parseFloat(r.amount) || 0) * (parseFloat(ingPrice) || 0);
    });

    const sellingPrice = parseFloat(prod.selling_price) || 0;
    if (sellingPrice > 0 && currentRecipeCost > 0) {
      const currentMarginPct = ((sellingPrice - currentRecipeCost) / sellingPrice) * 100;
      const targetMarginPct = getTargetMarginPct(prod.category || 'General');

      if (currentMarginPct < targetMarginPct) {
        const rawSuggestedPrice = currentRecipeCost / (1 - (targetMarginPct / 100));
        const suggestedPrice = Math.ceil(rawSuggestedPrice / 500) * 500;
        
        marginAlerts.push({
          product_name: prod.name,
          category: prod.category || 'General',
          selling_price: sellingPrice,
          cost_price: Math.round(currentRecipeCost),
          current_margin_pct: currentMarginPct.toFixed(1) + "%",
          target_margin_pct: targetMarginPct + "%",
          suggested_price: suggestedPrice,
          price_gap: suggestedPrice - sellingPrice
        });
      }
    }
  });

  const workerFraudMatrix: Record<string, { totalIncidents: number; totalLossAmount: number; incidents: any[] }> = {};
  (rawInventoryLogs || []).forEach((log: any) => {
    if (log.incident_type === 'previous_shift_damage' && log.reported_against_worker) {
      const targetWorker = log.reported_against_worker.trim();
      if (!workerFraudMatrix[targetWorker]) {
        workerFraudMatrix[targetWorker] = { totalIncidents: 0, totalLossAmount: 0, incidents: [] };
      }
      const loss = Math.abs(parseFloat(log.total_cost) || 0);
      workerFraudMatrix[targetWorker].totalIncidents += 1;
      workerFraudMatrix[targetWorker].totalLossAmount += loss;
      workerFraudMatrix[targetWorker].incidents.push({
        date: log.date,
        reporter: log.worker_name,
        notes: log.notes,
        image_url: log.image_url,
        loss_amount: loss
      });
    }
  });

  let totalMonthlyDepreciation = 0;
  let fixedAssetsPurchasedThisMonthBank = 0; 
  const currentDate = new Date(finalEndDate);

  const processedFixedAssets = (rawFixedAssets || []).map((fa: any) => {
    const cost = parseFloat(fa.initial_cost) || 0;
    const months = parseInt(fa.useful_months) || 60;
    const monthlyDep = months > 0 ? Math.round(cost / months) : 0;
    const pDate = new Date(fa.purchase_date || '2025-01-01');
    
    if (pDate >= new Date(startDay) && pDate <= new Date(endDay)) {
      fixedAssetsPurchasedThisMonthBank += cost;
    }

    if (currentDate >= pDate) {
      totalMonthlyDepreciation += monthlyDep;
    }

    const monthsPassed = Math.max(0, (currentDate.getFullYear() - pDate.getFullYear()) * 12 + (currentDate.getMonth() - pDate.getMonth()));
    const accumulatedDep = Math.min(cost, monthlyDep * monthsPassed);
    const bookValue = Math.max(0, cost - accumulatedDep);

    return {
      name: fa.name,
      code: fa.code || 'FA',
      purchaseDate: fa.purchase_date,
      initialCost: cost,
      usefulMonths: months,
      monthlyDep: monthlyDep,
      accDep: accumulatedDep,
      bookValue: bookValue
    };
  });

  const scaledMonthlyDepreciation = Math.round(totalMonthlyDepreciation * costScale.multiplier);
  const verifiedRows = grades.filter((row) => row.status === "Verified");
  const verifiedActual = verifiedRows.reduce((sum, row) => sum + (Number(row.actual_money) || 0), 0);
  const verifiedTheo = verifiedRows.reduce((sum, row) => sum + (Number(row.theo_money) || 0), 0);
  const unverifiedTheo = grades
    .filter((row) => row.status !== "Verified")
    .reduce((sum, row) => sum + (Number(row.theo_money) || 0) + (Number(row.held_waste_money) || 0), 0);
  const dataTrust = buildDataTrust(grades);
  // Зөвхөн олон өдрөөр тооцсон мөрөнд засах зүйл алга: тусдаа жагсаалтад харагдана.
  const fixList = grades
    .filter((row) => row.status !== "Verified" && !(row.stretch_only && !row.action))
    .sort((a, b) => (b.purchase_value || 0) - (a.purchase_value || 0));

  const adjustedCogs = verifiedActual + unverifiedTheo;
  const adjustedOpex = (dynamicOpexTotal + scaledMonthlyDepreciation) || 0;
  const annualizedRevenue = costScale.multiplier > 0
    ? (totalRevenue / costScale.multiplier) * 12
    : totalRevenue * 12;
  const cafeTax = resolveCafeTax({
  mode: rawSettings?.tax_mode,
  totalRevenue,
  annualizedRevenue,
  costs: adjustedCogs + adjustedOpex,
  asOfDate: endDay,
  annualizer: costScale.multiplier > 0 ? 12 / costScale.multiplier : 12,
  });
  const isAbove300M = cafeTax.isAbove300M;
  const netRevenue = cafeTax.netRevenue;
  const estimatedVat10Pct = cafeTax.estimatedVat10Pct;
  const simplifiedTax1Pct = cafeTax.simplifiedTax1Pct;
  const standardTax10Pct = cafeTax.standardTax10Pct;
  const activeTaxAmount = cafeTax.activeTaxAmount;
  const activeTaxPct = cafeTax.activeTaxPct;

  const cashInitial = parseFloat(rawSettings?.initial_cash) || 0;
  const bankInitial = parseFloat(rawSettings?.initial_bank) || 0;
  const cashOutOpexCash = Math.round(adjustedOpex * 0.20);
  const cashOutOpexBank = Math.round(adjustedOpex * 0.80);
  
  const cashEndBalance = cashInitial + cashRevenue - totalPurchasesCashPaid - cashOutOpexCash - Math.round(totalOwnerDraws * 0.3);
  const bankEndBalance = bankInitial + bankRevenue - totalPurchasesBankPaid - cashOutOpexBank - Math.round(totalOwnerDraws * 0.7) - fixedAssetsPurchasedThisMonthBank;

  const staffHoursMap: Record<string, { role: string; totalMinutes: number; shiftCount: number; missingEndCount?: number }> = {};

  (rawShifts || []).forEach((shift: any) => {
    // Хожуу хаагдсан, дуусах цаг нь тодорхойгүй ээлж: хүнийг жагсаалтад үлдээж, 0 минут нэмнэ.
    if (shift.start_time && !shift.end_time && shift.is_active === false) {
      const workerKey = shift.character_role || "Ажилтан";
      if (!staffHoursMap[workerKey]) staffHoursMap[workerKey] = { role: workerKey, totalMinutes: 0, shiftCount: 0 };
      staffHoursMap[workerKey].shiftCount += 1;
      // Цагийн хөлстэй хүний л цаг дутуу: эзэн дараа нь оруулна.
      if (ownerCanFillEnd(shift, rawProfiles || [])) {
        staffHoursMap[workerKey].missingEndCount = (staffHoursMap[workerKey].missingEndCount || 0) + 1;
      }
    }
    if (shift.start_time && shift.end_time) {
      const workerKey = shift.character_role || "Ажилтан";
      const durationMs = new Date(shift.end_time).getTime() - new Date(shift.start_time).getTime();
      const durationMins = Math.max(0, Math.floor(durationMs / (1000 * 60)));

      if (!staffHoursMap[workerKey]) {
        staffHoursMap[workerKey] = { role: workerKey, totalMinutes: 0, shiftCount: 0 };
      }
      staffHoursMap[workerKey].totalMinutes += durationMins;
      staffHoursMap[workerKey].shiftCount += 1;
    }
  });

  const payrollSummary = Object.keys(staffHoursMap).map((worker) => {
    const data = staffHoursMap[worker];
    const matchedProfile = (rawProfiles || []).find((p: any) => 
      (p.full_name && worker.includes(p.full_name)) || (p.email && worker.includes(p.email.split('@')[0]))
    );

    const isFixed = matchedProfile?.salary_type === 'fixed';
    const rate = parseFloat(matchedProfile?.base_rate) || (isFixed ? 1200000 : 6500);

    const hoursDecimal = Math.round((data.totalMinutes / 60) * 10) / 10;
    const baseSalary = isFixed ? Math.round(rate) : Math.round(hoursDecimal * rate);
    const grossSalary = baseSalary;
    
    const ndshDeduction = Math.round(grossSalary * 0.115); 
    const employerNdsh = Math.round(grossSalary * 0.125); 
    const hhoatRaw = Math.round((grossSalary - ndshDeduction) * 0.10);
    const hhoatDeduction = Math.max(0, hhoatRaw - 30000); 
    const netTakeHome = grossSalary - ndshDeduction - hhoatDeduction;

    return {
      worker_name: worker,
      shift_count: data.shiftCount,
      total_hours: hoursDecimal,
      salary_type: isFixed ? 'fixed' : 'hourly',
      hourly_rate: rate,
      base_salary: baseSalary,
      bonus: 0,
      gross_salary: grossSalary,
      ndsh_deduction: ndshDeduction,
      employer_ndsh: employerNdsh,
      hhoat_deduction: hhoatDeduction,
      advance_paid: 0,
      net_take_home: netTakeHome,
      missing_end_count: data.missingEndCount || 0,
      hours_note: isFixed ? null : missingHoursNote(data.missingEndCount || 0)
    };
  });

  const timelineLogs = rawInventoryLogs
    .filter((log: any) => {
      if (!log.date) return false;
      const day = ubDay(log.date);
      return day >= startDay && day <= endDay;
    })
    .map((log: any) => {
    const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
    return {
      date: log.date ? ubDay(log.date) : "",
      time: log.date ? formatUbTime(log.date) : "",
      created_at: log.created_at || log.date || null,
      logged_at: log.date || null,
      worker: staffDisplayName(log.worker_name || "Систем / Админ"),
      item: ing ? ing.name : (log.non_food_item || "Unknown"),
      qty: log.quantity,
      unit: ing ? ing.unit : 'ш',
      type: log.type,
      type_label: logTypeLabel(log.type, log.notes),
      payment_method: log.payment_method || 'bank',
      is_ebarimt: log.is_ebarimt !== false,
      image_url: log.image_url || null,
      incident_type: log.incident_type || 'normal',
      reported_against_worker: log.reported_against_worker || null,
      notes: cleanLogNotes(log.notes || "")
    };
  });

  const timelineNewest = sortLogsNewestFirst(timelineLogs);

  const formattedShifts = (rawShifts || []).slice(0, 50).map((s: any) => ({
    worker: s.character_role || "Ерөнхий ажилтан",
    start_time: s.start_time ? new Date(s.start_time).toLocaleString('mn-MN', { timeZone: 'Asia/Ulaanbaatar' }) : "-",
    end_time: s.end_time ? new Date(s.end_time).toLocaleString('mn-MN', { timeZone: 'Asia/Ulaanbaatar' }) : s.is_active === false ? "—" : "Хаагдаагүй (Идэвхтэй)",
    is_active: s.is_active,
    tasks_done: s.daily_tasks_checklist || [],
    pos_z_image_url: s.pos_z_image_url || null,
    start_evidence_image: s.start_evidence_image || null
  }));

  // ===========================================================================
  // УХААЛАГ ӨРТӨГ & МЕНЮТЭЙ 100% ЯГ ТААРДАГ ЖОРГҮЙ ЦЭСИЙН ТООЛОЛТ (ЯГ 7)
  // ===========================================================================
  const effectiveActualCogs = verifiedActual;
  const estimatedCogs = verifiedActual + unverifiedTheo;
  const effectiveNetRevenue = netRevenue;
  const effectiveGrossProfit = effectiveNetRevenue - estimatedCogs;
  const effectiveEbit = effectiveNetRevenue - estimatedCogs - adjustedOpex;
  const effectiveNetProfit = Math.round(effectiveEbit - activeTaxAmount);

  // 1. Жорын бүх нэрсийг Set болгох
  const recipeProductNamesSet = new Set(
    rawRecipes.map((r: any) => cleanString(r.product_name).toLowerCase())
  );

  // 2. Борлуулалт орсон ПОС нэрсийг цуглуулах
  const soldNamesSet = new Set(
    rawSales.map((s: any) => cleanString(s.product_name).toLowerCase())
  );
// 3. rawProducts (Меню) доторх бүтээгдэхүүнүүдээс:
  // Меню дээрхтэй 100% адилхан Крилл/Латин хөрвүүлэгчээр шалгана:
  const unmappedCount = (rawProducts || []).filter((prod: any) => {
    const pClean = cleanString(prod.name).toLowerCase();
    
    // Энэ цэс зарагдсан уу?
    const wasSold = soldNamesSet.has(pClean) || 
                    (productSales[pClean] || 0) > 0 ||
                    rawSales.some((s: any) => cleanString(s.product_name).toLowerCase() === pClean);
    if (!wasSold) return false;

    // Менюний хүснэгттэй яг адилхан шалгах:
    const pTrans = transliterate(pClean).replace(/\s+/g, "");
    const hasRecipe = (rawRecipes || []).some((r: any) => {
      const rClean = cleanString(r.product_name).toLowerCase();
      if (rClean === pClean) return true;
      const rTrans = transliterate(rClean).replace(/\s+/g, "");
      return rTrans === pTrans;
    });

    return !hasRecipe; // Жоргүй (Орц угсрах товчтой) цэсүүдийг тоолно!
  }).length;

  // Том/жижиг үсгийн ялгаатай ижил нэрийг (ж.нь "Ginger lemon Tea" / "Ginger Lemon Tea") нэг мөр болгоно.
  const unmatchedByKey = new Map<string, string>();
  const unmatchedRevenueByKey = new Map<string, number>();
  for (const sale of rawSales || []) {
    if (!((parseInt(sale.quantity_sold) || 0) > 0)) continue;
    const cleanPos = cleanString(sale.product_name).toLowerCase();
    const hasRecipe = findRecipeNameMatch(sale.product_name, Object.keys(allRecipesMap), calculateMatchScore) !== undefined;
    if (hasRecipe || !cleanPos) continue;
    if (!unmatchedByKey.has(cleanPos)) unmatchedByKey.set(cleanPos, cleanString(sale.product_name));
    unmatchedRevenueByKey.set(cleanPos, (unmatchedRevenueByKey.get(cleanPos) || 0) + (parseFloat(sale.total_revenue) || 0));
  }
  // Тогтвортой эрэмбэ: орлогоор буурахаар, тэнцвэл нэрээр (ижил огноотой мөрүүдийн санамсаргүй дарааллаас хамаарахгүй).
  const unmatchedSalesNames = Array.from(unmatchedByKey.entries())
    .sort(([keyA, nameA], [keyB, nameB]) =>
      (unmatchedRevenueByKey.get(keyB) || 0) - (unmatchedRevenueByKey.get(keyA) || 0) || nameA.localeCompare(nameB),
    )
    .map(([, name]) => name);
  const unmatchedSalesCount = unmatchedSalesNames.length;
  // Жоргүй зарагдсан POS мөрүүдийн орлого ба нийт орлогод эзлэх хувь (unmatchedSalesNames-тэй ижил шалгуур).
  const unmatchedSalesRevenue = Math.round(
    (rawSales || [])
      .filter((s: any) => (parseInt(s.quantity_sold) || 0) > 0)
      .filter((s: any) => findRecipeNameMatch(s.product_name, Object.keys(allRecipesMap), calculateMatchScore) === undefined)
      .reduce((sum: number, s: any) => sum + (parseFloat(s.total_revenue) || 0), 0),
  );
  const missingRecipeRevenuePct = totalRevenue > 0 ? (unmatchedSalesRevenue / totalRevenue) * 100 : null;

  const unexplainedGaps = (rawInventoryLogs || [])
    .filter((log: any) => log.incident_type === "unexplained_gap" && log.date && ubDay(log.date) >= startDay && ubDay(log.date) <= endDay)
    .map((log: any) => {
      const ing = (rawIngredients || []).find((row: any) => row.id === log.ingredient_id);
      const shift = (rawShifts || []).find((row: any) => row.id === log.shift_id);
      const cost = Number(log.total_cost);
      const money = Number.isFinite(cost) && cost > 0 ? Math.round(cost) : null;
      const stamp = (value: string) => new Date(value).toLocaleString("mn-MN", {
        timeZone: "Asia/Ulaanbaatar",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      let shiftLabel = log.date ? `Тоолсон цаг ${stamp(log.date)}` : "Ээлж алга";
      if (shift?.start_time) {
        const start = stamp(shift.start_time);
        shiftLabel = shift.end_time ? `${start} – ${stamp(shift.end_time)}` : shift.is_active === false ? `${start} – —` : start;
      }
      return {
        id: log.id,
        ingredientId: log.ingredient_id || null,
        staffId: log.staff_id || null,
        at: log.date,
        name: ing?.name || "Бараа",
        unit: displayUnit(ing?.unit || ""),
        qty: Number(log.quantity) || 0,
        money,
        staff: staffDisplayName(log.worker_name || "Ажилтан алга"),
        shift: shiftLabel,
      };
    });

  for (const grade of grades) {
    const rows = unexplainedGaps.filter((gap: any) => gap.ingredientId && gap.ingredientId === grade.ingredient_id);
    if (!rows.length) continue;
    const qtySum = rows.reduce((sum: number, row: any) => sum + (Number(row.qty) || 0), 0);
    const priced = rows.filter((row: any) => row.money != null && Number.isFinite(Number(row.money)));
    grade.unexplained_event_qty = qtySum;
    grade.unexplained_event_money = priced.length
      ? priced.reduce((sum: number, row: any) => sum + Number(row.money), 0)
      : null;
  }

  const phase4 = assemblePhase4({
    settings: rawSettings,
    ingredients: rawIngredients || [],
    recipes: rawRecipes || [],
    logs: rawInventoryLogs || [],
    sales: [...(rawSales || []), ...(rawAfterSales || [])],
    shifts: phase4Shifts || [],
    profiles: rawProfiles || [],
    gaps: unexplainedGaps,
     endDay: endDay > ubDay(new Date()) ? ubDay(new Date()) : endDay,
    today: ubDay(new Date()),
    salesCoverFrom: finalStartDate,
  });

  return {
    financial_ladder: {
      revenue: totalRevenue,
      net_revenue: netRevenue,
      actual_cogs: effectiveActualCogs,
      theo_cogs: verifiedTheo,
      unverified_theo: unverifiedTheo,
      est_cogs: estimatedCogs,
      gross_profit: effectiveGrossProfit,
      verified_count: verifiedRows.length,
      verified_gap: verifiedActual - verifiedTheo,
      data_trust: dataTrust,
      is_theoretical_mode: false,
      has_unmapped_recipes: unmappedCount > 0 || unmatchedSalesCount > 0,
      unmatched_sales_count: unmatchedSalesCount,
      unmatched_sales_names: unmatchedSalesNames,
      unmatched_sales_revenue: unmatchedSalesRevenue,
      missing_recipe_revenue_pct: missingRecipeRevenuePct,
      opex_days: costScale.days,
      opex_end_day: opexEndDay,
      sales_first_day: firstSalesDay,
      sales_last_day: lastSalesDay,
      sales_day_count: salesDays.size,
      unmapped_recipes_count: Math.max(unmappedCount, unmatchedSalesCount),
      gross_margin: effectiveNetRevenue > 0 ? ((effectiveGrossProfit / effectiveNetRevenue) * 100).toFixed(2) + "%" : "0%",
      opex: adjustedOpex,
      adjusted_opex: adjustedOpex,
      depreciation: scaledMonthlyDepreciation,
      fixed_opex: fixedOpexScaled,
      fixed_opex_monthly: fixedOpexBase,
      depreciation_monthly: totalMonthlyDepreciation,
      fixed_cost_multiplier: costScale.multiplier,
      fixed_cost_label: costScale.label,
      ebit: effectiveEbit,
      tax: activeTaxAmount,
      tax_pct: activeTaxPct,
      tax_mode: cafeTax.mode,
      tax_label: cafeTax.label,
      estimated_vat_10pct: estimatedVat10Pct,
      net_profit: effectiveNetProfit,
      net_margin: effectiveNetRevenue > 0 ? ((effectiveNetProfit / effectiveNetRevenue) * 100).toFixed(2) + "%" : "0%"
    },
    tax_summary: {
      is_above_300m: isAbove300M,
      tax_mode: cafeTax.label,
      simplified_1pct: simplifiedTax1Pct,
      standard_10pct: standardTax10Pct,
      active_tax_amount: activeTaxAmount,
      active_tax_pct: activeTaxPct,
      estimated_vat_10pct: estimatedVat10Pct
    },
    abc_summary: {
      a_count: fullInventory.filter((i: any) => i.abc_class === 'A').length,
      b_count: fullInventory.filter((i: any) => i.abc_class === 'B').length,
      c_count: fullInventory.filter((i: any) => i.abc_class === 'C').length,
      total_items: N,
      counted_in_cycle: countedInCycleCount,
      uncounted_in_cycle: uncountedInCycleCount,
      suggested_cycle_per_shift: dailyCycleQuota
    },
    margin_guard_alerts: marginAlerts,
    worker_fraud_matrix: workerFraudMatrix,
    purchases_summary: {
      total_purchases: totalPurchasesWithEbarimt + totalPurchasesNoEbarimt,
      with_ebarimt: totalPurchasesWithEbarimt,
      without_ebarimt: totalPurchasesNoEbarimt,
      fixed_assets_invested: fixedAssetsPurchasedThisMonthBank
    },
    cashflow_summary: {
      cash_in_total: totalRevenue,
      cash_in_cash: cashRevenue,
      cash_in_bank: bankRevenue,
      initial_cash: cashInitial,
      initial_bank: bankInitial,
      cash_out_purchases_cash: totalPurchasesCashPaid,
      cash_out_purchases_bank: totalPurchasesBankPaid,
      cash_out_opex_cash: cashOutOpexCash,
      cash_out_opex_bank: cashOutOpexBank,
      owner_draws: totalOwnerDraws,
      fixed_assets_paid: fixedAssetsPurchasedThisMonthBank,
      end_cash_balance: cashEndBalance,
      end_bank_balance: bankEndBalance,
      net_total_balance: cashEndBalance + bankEndBalance
    },
    payroll_summary: payrollSummary,
    payroll_hours_note: missingHoursNote(payrollSummary.reduce((n, p) => n + (p.missing_end_count || 0), 0)),
    fixed_assets: processedFixedAssets,
    waste_act_items: wasteAuditItems,
    top_wasters: fullInventory.filter(i => i.is_waste).sort((a,b) => b.impact - a.impact).slice(0, 3),
      //  Ажилтнуудын Kiosk-оор бүртгэсэн бодит хаягдлуудын нэгдсэн жагсаалт:
   // Ажилтны нэр (worker) болон ээлжийн тэмдэглэлтэй нь хамт гаргах:
logged_spoilage_items: (rawInventoryLogs || [])
  .filter((log: any) => log.type === 'spoilage' && (log.date ? ubDay(log.date) >= startDay && ubDay(log.date) <= endDay : true))
  .map((log: any) => {
    const ing = rawIngredients.find((i: any) => i.id === log.ingredient_id);
    return {
      item: ing ? ing.name : (log.non_food_item || "Unknown"),
      quantity: Math.abs(parseFloat(log.quantity) || 0),
      unit: ing ? ing.unit : "ш",
      worker: staffDisplayName(log.worker_name || "Үл мэдэгдэх"),
      time: log.date ? formatUbTime(log.date) : "",
      notes: log.notes || ""
    };
  }),
    top_expensive: fullInventory.sort((a,b) => b.price - a.price).slice(0, 3),
    all_inventory_data: fullInventory,
    wasted_only: fullInventory.filter(i => i.is_waste).sort((a,b) => b.impact - a.impact),
    underpoured_only: fullInventory.filter(i => i.is_under).sort((a,b) => b.impact - a.impact),
    menu_performance: menuPerformance.sort((a,b) => b.sold - a.sold),
    all_recipes: allRecipesMap,
    opex_details: opexDetails,
    all_timeline_logs: timelineNewest,
    recent_shifts: formattedShifts,
    recent_worker_logs: timelineNewest.slice(0, 40),
    grades,
    period_start: startDay,
    period_end: endDay,
    fix_list: fixList,
    stretch_gaps: stretchRows,
    data_trust: dataTrust,
    unexplained_gaps: phase4.gaps,
    cup_check: phase4.cup,
    scorecard: phase4.scorecard,
    team_goal: phase4.team,
    verified_gap: verifiedActual - verifiedTheo,
    total_waste_loss: totalWasteLoss || 0,
    total_unexplained_waste: totalUnexplainedWaste || 0,
    total_logged_spoilage: totalLoggedSpoilage || 0,
    total_logged_spill: totalLoggedSpill || 0,
    total_logged_testing: totalLoggedTesting || 0,
    total_logged_staff_meal: totalLoggedStaffMeal || 0,
    total_logged_other: totalLoggedOther || 0,
    total_surplus_savings: totalSurplusSavings || 0,
    efficiency: verifiedActual !== 0 ? ((verifiedTheo / verifiedActual) * 100).toFixed(2) + "%" : "0%"
  };
}