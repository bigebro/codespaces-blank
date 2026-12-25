// src/core/packages/pkg_operations.ts
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateStaffPayroll, compileWorkerFraudMatrix } from "@/core/synapses/workforce.synapse";
import { applyCountPick, gradeIngredient } from "@/lib/analytics";
import { getCachedAnalytics } from "@/lib/analyticsCache";
import { stretchValue, type StretchGap } from "@/lib/countStretch";
import { ubDay } from "@/lib/ubDate";
import { formatUbDateTime } from "@/lib/formatUbTime";
import { missingHoursNote } from "@/lib/lateShiftClose";
import { addWasteLog, emptyWasteBuckets, isRealWasteLog, wasteLoggedTotal } from "@/lib/shiftCycle";
import { readAllRows } from "@/lib/aiReadAll";
import { matchRecipeNames } from "@/lib/aiNameMatch";
import { ubMonthStartIso } from "@/lib/ubDate";

export async function getFraudAndLeakagePackage(
  clientId: string,
  startDate?: string,
  endDate?: string
) {
  const now = new Date();
  const start = startDate || ubMonthStartIso(now);
  const end = endDate || now.toISOString();

  // 1. БҮХ шаардлагатай 4 хүснэгтийг зэрэг татах
  const [logs, ingredients, sales, recipes] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("inventory_logs").select("*").eq("client_id", clientId).gte("date", start).lte("date", end).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock, last_counted_at").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("sales_logs").select("product_name, quantity_sold").eq("client_id", clientId).gte("date", start).lte("date", end).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
  ]);

  const ingMap = new Map((ingredients || []).map((i) => [i.id, i]));
  const itemLossMap: Record<string, { name: string; unit: string; totalLossMnt: number; qty: number }> = {};
  const logged_spoilage_items: any[] = [];

  // 2. Ил бүртгэгдсэн хаягдлууд (Logged Spoilage)
  (logs || []).forEach((log) => {
    // Тайлбаргүй зөрүү (type=other, incident_type=unexplained_gap) бүртгэсэн хаягдалд орохгүй.
    if (["spoilage", "other"].includes(log.type) && isRealWasteLog(log)) {
      const ing = ingMap.get(log.ingredient_id);
      const name = ing ? ing.name : log.non_food_item || "Unknown";
      const unit = ing ? ing.unit : "ш";
      const stored = Math.abs(Number(log.total_cost) || 0);
      // Өртөг нь 0 эсвэл хоосон бол тоо × нэгжийн үнэ.
      const loss = stored > 0 ? stored : Math.abs(Number(log.quantity) || 0) * (Number(ing?.unit_price) || 0);

      if (!itemLossMap[name]) itemLossMap[name] = { name, unit, totalLossMnt: 0, qty: 0 };
      itemLossMap[name].totalLossMnt += loss;
      itemLossMap[name].qty += Math.abs(Number(log.quantity) || 0);

      if (log.type === "spoilage") {
        logged_spoilage_items.push({
          item: name,
          quantity: Math.abs(Number(log.quantity) || 0),
          unit: unit,
          worker: log.worker_name || "Үл мэдэгдэх",
          time: log.date ? new Date(log.date).toLocaleString("mn-MN", { timeZone: "Asia/Ulaanbaatar" }) : "",
          notes: log.notes || ""
        });
      }
    }
  });

  const topWasters = Object.values(itemLossMap).sort((a, b) => b.totalLossMnt - a.totalLossMnt).slice(0, 5);
  // Нийт дүн бүх барааг оруулна, жагсаалт л эхний 5.
  const totalLoggedWaste = Object.values(itemLossMap).reduce((acc, i) => acc + i.totalLossMnt, 0);
  const fraudMatrix = compileWorkerFraudMatrix(logs || []);

  // 3. Борлуулалтаас гарсан онолын зарлагыг (Theoretical Usage) тооцоолох
  const theoUsageMap = new Map<string, number>();
  const recipeNameList = [...new Set((recipes || []).map((r) => String(r.product_name || "")))];
  const ambiguousRecipeMatches = new Map<string, string>();
  (sales || []).forEach((sale) => {
    const pQty = Number(sale.quantity_sold) || 0;
    const hit = matchRecipeNames(sale.product_name, recipeNameList);
    if (hit.ambiguous) {
      ambiguousRecipeMatches.set(String(sale.product_name || ""), `${sale.product_name}: ${hit.names.join(", ")}`);
      return;
    }
    (recipes || []).forEach((r) => {
      if (hit.names.includes(String(r.product_name || ""))) {
        const prev = theoUsageMap.get(r.ingredient_id) || 0;
        theoUsageMap.set(r.ingredient_id, prev + pQty * (Number(r.amount) || 0));
      }
    });
  });

  // 4. Тайлбаргүй зөрүүг зөвхөн бодит эхлэл ба төгсгөлийн тооллоготой үед гаргана.
  // Самбарын selectCountBounds / gradeIngredient-той адил. Тооллого дутуу бол current_stock-оор бүү нөх.
  const startDay = ubDay(start);
  const endDay = ubDay(end);
  const historyFrom = new Date(new Date(start).getTime() - 180 * 86400000).toISOString();
  const afterLimit = new Date(new Date(end).getTime() + 45 * 86400000).toISOString();
  const countHistory = await readAllRows((from, to) => supabaseAdmin
    .from("inventory_logs")
    .select("id, date, ingredient_id, quantity, count_method")
    .eq("client_id", clientId)
    .eq("type", "count")
    .gte("date", historyFrom)
    .lte("date", afterLimit)
    .order("id", { ascending: true })
    .range(from, to));

  const countsByIngredient = new Map<string, Array<{ date: string; qty: number; id?: string; method?: string | null }>>();
  for (const row of countHistory || []) {
    if (!row.ingredient_id || !row.date) continue;
    const list = countsByIngredient.get(row.ingredient_id) || [];
    list.push({
      date: row.date,
      qty: Number(row.quantity) || 0,
      id: row.id,
      method: row.count_method || null,
    });
    countsByIngredient.set(row.ingredient_id, list);
  }

  // Тоологдоогүй өдрүүдтэй барааг самбартай ижлээр: нэг хугацаанд зөрүү оноохгүй.
  const stretched = new Map<string, string[]>();
  const board: any = await getCachedAnalytics(clientId, start, end);
  for (const row of (board?.stretch_gaps || []) as StretchGap[]) {
    stretched.set(row.ingredient_id, [...(stretched.get(row.ingredient_id) || []), stretchValue(row)]);
  }
  const boardRange = new Map<string, any>(
    (board?.grades || []).filter((row: any) => row.range_mode).map((row: any) => [row.ingredient_id, row]),
  );

  let totalUnexplainedWasteMNT = 0;
  const wasteAuditItems: any[] = [];
  const missingItems: Array<{ ingredient_id: string; name: string; unit: string; status: string; reason: string }> = [];

  (ingredients || []).forEach((ing) => {
    const theoUsage = theoUsageMap.get(ing.id) || 0;
    const unitPrice = Number(ing.unit_price) || 0;
    const ingLogs = (logs || []).filter((l) => l.ingredient_id === ing.id);

    const buckets = emptyWasteBuckets();
    for (const log of ingLogs) addWasteLog(buckets, log, ing.id);
    const knownWasteQty = wasteLoggedTotal(buckets);

    const purchaseRows = ingLogs
      .filter((l) => l.type === "purchase")
      .map((l) => ({
        id: l.id,
        qty: Math.abs(Number(l.quantity) || 0),
        cost: Math.abs(Number(l.total_cost) || 0),
        date: l.date,
        notes: l.notes || "",
      }));
    const purchasedQty = purchaseRows.reduce((sum, row) => sum + row.qty, 0);
    const history = countsByIngredient.get(ing.id) || [];
    const inPlay = theoUsage > 0 || purchasedQty > 0 || knownWasteQty > 0 || history.some((row) => ubDay(row.date) <= endDay);

    const item: any = {
      id: ing.id,
      name: ing.name,
      unit: ing.unit,
      purchased: purchasedQty,
      theoretical: theoUsage,
      purchase_value: purchaseRows.reduce((sum, row) => sum + row.cost, 0),
      purchases: purchaseRows,
      purchases_after: [],
      in_period_log: ingLogs.length > 0 || theoUsage > 0,
      future_log_id: ingLogs.find((l) => l.date && new Date(l.date).getTime() > Date.now() + 5 * 60 * 1000)?.id || null,
      no_price: purchaseRows.some((row) => row.qty > 0 && !(row.cost > 0)),
      has_start: false,
      has_end: false,
      partial: false,
    };
    applyCountPick(item, history, startDay, endDay, afterLimit);
    const grade = gradeIngredient(item, startDay, endDay, unitPrice);
    const realBounds = Boolean(item.has_start && item.has_end && !item.partial);

    // Олон өдрөөр хуваагдсан барааны дүнг самбараас шууд авна.
    const fromBoard = boardRange.get(ing.id);
    if (fromBoard?.status === "Verified") {
      const money = Math.max(0, Number(fromBoard.unexplained_money) || 0);
      const qty = Number(fromBoard.unexplained_qty) || 0;
      totalUnexplainedWasteMNT += money;
      if (knownWasteQty > 0 || money > 10) {
        wasteAuditItems.push({
          name: ing.name,
          unit: ing.unit,
          theo_usage: Math.round(theoUsage * 10) / 10,
          actual_usage: Math.round((Number(fromBoard.actual_qty) || 0) * 10) / 10,
          logged_waste_qty: Math.round(knownWasteQty * 10) / 10,
          logged_waste_amount: Math.round(knownWasteQty * unitPrice),
          unexplained_qty: Math.round(qty * 10) / 10,
          unexplained_amount: money,
          gap_qty: Math.round(qty * 10) / 10,
          loss_amount: money,
          cause: knownWasteQty > 0 && money > 0 ? "Бүртгэгдсэн хаягдал болон тайлбаргүй зөрүү тусдаа" : money > 0 ? "Тайлбаргүй зөрүү" : "Бүртгэгдсэн хаягдал",
        });
      }
      return;
    }

    const stretchText = stretched.get(ing.id);
    if (!realBounds || stretchText || fromBoard) {
      if (inPlay || grade || stretchText) {
        missingItems.push({
          ingredient_id: ing.id,
          name: ing.name,
          unit: ing.unit || "",
          status: "Мэдээлэл дутуу",
          reason: stretchText
            ? `Хэдэн өдрөөр хамт тооцсон: ${stretchText.join("; ")}`
            : (grade?.reasons || []).filter(Boolean).join(". ") || "Эхлэх ба төгсгөлийн тооллого алга",
        });
      }
      return;
    }

    const actual = Number(item.start) + purchasedQty - Number(item.end);
    const rawGap = actual - theoUsage;
    const unexplainedGap = Math.max(0, rawGap - knownWasteQty);
    const unexplainedCost = Math.round(unexplainedGap * unitPrice);
    // Самбар тайлбаргүй мөнгийг зөвхөн баталгаажсан мөрөөс авна.
    if (grade?.status === "Verified" && unexplainedCost > 0) {
      totalUnexplainedWasteMNT += unexplainedCost;
    }

    if (knownWasteQty > 0 || (grade?.status === "Verified" && unexplainedGap > 0.05 && unexplainedCost > 10)) {
      wasteAuditItems.push({
        name: ing.name,
        unit: ing.unit,
        theo_usage: Math.round(theoUsage * 10) / 10,
        actual_usage: Math.round(actual * 10) / 10,
        logged_waste_qty: Math.round(knownWasteQty * 10) / 10,
        logged_waste_amount: Math.round(knownWasteQty * unitPrice),
        unexplained_qty: grade?.status === "Verified" ? Math.round(unexplainedGap * 10) / 10 : null,
        unexplained_amount: grade?.status === "Verified" ? unexplainedCost : null,
        gap_qty: grade?.status === "Verified" ? Math.round(unexplainedGap * 10) / 10 : null,
        loss_amount: grade?.status === "Verified" ? unexplainedCost : null,
        cause: knownWasteQty > 0 && unexplainedGap > 0 && grade?.status === "Verified"
          ? "Бүртгэгдсэн хаягдал болон тайлбаргүй зөрүү тусдаа"
          : knownWasteQty > 0
            ? "Бүртгэгдсэн хаягдал"
            : "Тайлбаргүй зөрүү",
      });
    }
  });

  // 5. Цикл тооллогын явц (ABC Summary)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const countedItems = (ingredients || []).filter((i: any) => i.last_counted_at && i.last_counted_at >= thirtyDaysAgo).length;
  const uncountedItems = (ingredients || []).length - countedItems;

  return {
    totalLoggedWaste,
    totalUnexplainedWaste: totalUnexplainedWasteMNT,
    topWasters,
    crossShiftIncidents: fraudMatrix,
    logged_spoilage_items,
    waste_act_items: wasteAuditItems,
    missing_items: missingItems,
    data_missing: missingItems.length > 0,
    missing_note: missingItems.length
      ? "Мэдээлэл дутуу бараанд тайлбаргүй мөнгө байхгүй. Тооллого дутуу тул зөрүүг бүү тооц."
      : null,
    ...(ambiguousRecipeMatches.size
      ? { ambiguous_recipe_names: [...ambiguousRecipeMatches.values()], ambiguous_recipe_note: "Эдгээр борлуулалтын нэр хэд хэдэн жорын нэртэй таарсан тул онолын зарцуулалтад оруулаагүй. Аль жор болохыг тодруулна уу." }
      : {}),
    abc_summary: {
      total_items: (ingredients || []).length,
      counted_in_last_30_days: countedItems,
      uncounted: uncountedItems
    }
  };
}
export async function getStaffPerformancePackage(
  clientId: string,
  startDate?: string,
  endDate?: string
) {
  const now = new Date();
  const start = startDate || ubMonthStartIso(now);
  const end = endDate || now.toISOString();

  const [shifts, profiles, logs] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("shifts")
        .select("*")
        .eq("client_id", clientId)
        .gte("start_time", start)
        .lte("start_time", end)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) => supabaseAdmin.from("profiles").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("inventory_logs").select("*").eq("client_id", clientId).gte("date", start).lte("date", end).order("id", { ascending: true }).range(from, to)),
  ]);

  // Цалин: самбарын цалингийн хуудас, Excel-тэй ижил тоо (analytics payroll_summary).
  // Самбарын тоо гарсангүй бол хуучин тооцоо.
  let payroll: any[];
  let dashboardNote: string | null | undefined;
  try {
    const dash: any = await getCachedAnalytics(clientId, start, end);
    if (Array.isArray(dash?.payroll_summary)) {
      payroll = dash.payroll_summary;
      dashboardNote = dash.payroll_hours_note ?? null;
    } else {
      payroll = calculateStaffPayroll(shifts || [], profiles || []);
    }
  } catch (err) {
    console.error("[staff pay] dashboard payroll failed", err);
    payroll = calculateStaffPayroll(shifts || [], profiles || []);
  }
  const fraudMatrix = compileWorkerFraudMatrix(logs || []);

  const payrollHoursNote = dashboardNote !== undefined
    ? dashboardNote
    : missingHoursNote(payroll.reduce((n, p) => n + (p.missing_end_count || 0), 0));
  return { payroll, fraudMatrix, payroll_hours_note: payrollHoursNote };
}

export async function getShiftHandoversPackage(clientId: string, limit = 10) {
  // 1. Fetch recent shifts
  const shiftsResult = await supabaseAdmin
    .from("shifts")
    .select("id, character_role, start_time, end_time, is_active, pos_z_image_url, start_notes, closing_variance_score, daily_tasks_checklist, closing_checklist")
    .eq("client_id", clientId)
    .order("start_time", { ascending: false })
    .limit(limit);
  if (shiftsResult.error) throw new Error(`Мэдээллийг татаж чадсангүй. Энэ нь өгөгдөл байхгүй гэсэн үг биш. (${shiftsResult.error.message})`);
  const shifts = shiftsResult.data;

  if (!shifts || shifts.length === 0) return [];

  // 2. Fetch inventory counts for this client
  const countLogs = await readAllRows((from, to) => supabaseAdmin
    .from("inventory_logs")
    .select("id, date, ingredient_id, quantity, incident_type, notes, worker_name, ingredients(name, unit)")
    .eq("client_id", clientId)
    .eq("type", "count")
    .order("date", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to));

  // 3. Map over shifts and correlate counts
  const enrichedShifts = shifts.map((shift) => {
    const shiftStart = new Date(shift.start_time).getTime();
    // Хаагдсан боловч дуусах цаг нь тодорхойгүй ээлж: хаалтын тооллогын жинхэнэ оруулсан цаг (counted_at), үгүй бол ээлжийн өдрийн төгсгөл.
    const countedAt = (Array.isArray(shift.closing_checklist) ? shift.closing_checklist : [])
      .map((row: any) => new Date(row?.counted_at || "").getTime())
      .filter((t: number) => Number.isFinite(t));
    const shiftEnd = shift.end_time
      ? new Date(shift.end_time).getTime()
      : shift.is_active === false
        ? countedAt.length
          ? Math.max(...countedAt)
          : new Date(`${ubDay(shift.start_time)}T23:59:59.999+08:00`).getTime()
        : Date.now();

    // Correlate inventory_logs within shift timeframe + 1 hour buffer
    const logsInShift = (countLogs || [])
      .filter((log: any) => {
        const logTime = new Date(log.date).getTime();
        return (
          logTime >= shiftStart - 15 * 60 * 1000 &&
          logTime <= shiftEnd + 60 * 60 * 1000
        );
      })
      .map((log: any) => ({
        ingredient_id: log.ingredient_id,
        name: log.ingredients?.name || log.notes || "Тодорхойгүй бараа",
        quantity: Math.abs(parseFloat(log.quantity) || 0),
        unit: log.ingredients?.unit || "ш",
        count_category: log.incident_type || "random_count",
        counted_at: log.date,
      }));

    // Parse existing closing_checklist from shift record
    let savedChecklist = shift.closing_checklist;
    if (typeof savedChecklist === "string") {
      try {
        savedChecklist = JSON.parse(savedChecklist);
      } catch (e) {
        savedChecklist = [];
      }
    }

    const cycleItems = (Array.isArray(savedChecklist) ? savedChecklist : []).filter((item: any) => item && item.ingredient_id).map(
      (item: any) => ({
        ...item,
        count_category: "daily_cycle_count",
      })
    );

    // Merge cycle counts and other counts while avoiding duplicates
    const countedIds = new Set(cycleItems.map((c: any) => c.ingredient_id).filter(Boolean));
    const nonDuplicateLogs = logsInShift.filter(
      (log: any) => !countedIds.has(log.ingredient_id)
    );

    const mergedCounts = [...cycleItems, ...nonDuplicateLogs];

    return {
      id: shift.id,
      worker: shift.character_role || "Ажилтан",
      // AI-д очдог цаг: UTC биш, Улаанбаатарын цагаар.
      start_time: formatUbDateTime(shift.start_time),
      end_time: shift.end_time ? formatUbDateTime(shift.end_time) : (shift.is_active === false ? "—" : "Идэвхтэй (Хаагдаагүй)"),
      is_active: shift.is_active,
      pos_z_image_url: shift.pos_z_image_url,
      start_notes: shift.start_notes,
      sop_tasks_done: shift.daily_tasks_checklist,
      inventory_counts: mergedCounts,
      total_items_counted: mergedCounts.length,
    };
  });

  return enrichedShifts;
}

export async function getIngredientStock(clientId: string) {
  const id = clientId.trim();
  const data = await readAllRows((from, to) => supabaseAdmin
    .from("ingredients")
    .select("name, unit, unit_price, current_stock")
    .eq("client_id", id)
    .order("name")
    .order("id", { ascending: true })
    .range(from, to));
  return (data || []).map((i) => ({
    name: i.name,
    unit: i.unit,
    unitPrice: Number(i.unit_price) || 0,
    currentStock: Number(i.current_stock) || 0,
  }));
}

export async function getRecipes(clientId: string) {
  const id = clientId.trim();
  const [recipes, ingredients] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", id).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price").eq("client_id", id).order("id", { ascending: true }).range(from, to)),
  ]);
  const ingMap = new Map((ingredients || []).map((i) => [i.id, i]));
  const byProduct = new Map<string, { ingredientName: string; amount: number; unit: string; unitPrice: number }[]>();
  for (const r of recipes || []) {
    const ing = ingMap.get(r.ingredient_id);
    const list = byProduct.get(r.product_name) || [];
    list.push({
      ingredientName: ing?.name || "Unknown",
      amount: Number(r.amount) || 0,
      unit: ing?.unit || "",
      unitPrice: Number(ing?.unit_price) || 0,
    });
    byProduct.set(r.product_name, list);
  }
  return Array.from(byProduct.entries()).map(([productName, lines]) => ({ productName, lines }));
}

export async function getMenu(clientId: string) {
  const data = await readAllRows((from, to) => supabaseAdmin
    .from("products")
    .select("name, category, selling_price")
    .eq("client_id", clientId.trim())
    .order("name")
    .order("id", { ascending: true })
    .range(from, to));
  return (data || []).map((p) => ({
    name: p.name,
    category: p.category,
    sellingPrice: Number(p.selling_price) || 0,
  }));
}

export async function getOpeningCounts(clientId: string, asOfDate?: string) {
  const id = clientId.trim();
  const day = asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(asOfDate)
    ? asOfDate
    : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit" }).format(new Date()) + "-01";
  const cutoff = new Date(`${day}T00:00:00+08:00`).toISOString();

  const [ingredients, counts] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock").eq("client_id", id).order("name").order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("inventory_logs").select("ingredient_id, quantity, date").eq("client_id", id).eq("type", "count").lte("date", cutoff).order("date", { ascending: false }).order("id", { ascending: false }).range(from, to)),
  ]);
  const latest = new Map<string, { quantity: number; date: string }>();
  for (const row of counts || []) {
    if (row.ingredient_id && !latest.has(row.ingredient_id)) {
      latest.set(row.ingredient_id, { quantity: Number(row.quantity) || 0, date: row.date });
    }
  }
  return (ingredients || []).map((i) => ({
    name: i.name,
    unit: i.unit,
    unitPrice: Number(i.unit_price) || 0,
    openingQty: latest.get(i.id)?.quantity ?? null,
    openingDate: latest.get(i.id)?.date ?? null,
    currentStock: Number(i.current_stock) || 0,
  }));
}
/** Хугацааны татан авалтын мөрүүд (Import табын «татан авалт»-тай ижил: inventory_logs type=purchase). */
export async function getPurchases(clientId: string, startIso?: string, endIso?: string) {
  const id = clientId.trim();
  const rows = await readAllRows((from, to) => {
    let q = supabaseAdmin
      .from("inventory_logs")
      .select("ingredient_id, non_food_item, quantity, total_cost, date, payment_method")
      .eq("client_id", id)
      .eq("type", "purchase")
      .order("date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (startIso) q = q.gte("date", startIso);
    if (endIso) q = q.lte("date", endIso);
    return q;
  });
  const ids = Array.from(new Set((rows || []).map((r) => r.ingredient_id).filter(Boolean)));
  const names = new Map<string, { name: string; unit: string }>();
  if (ids.length > 0) {
    const ings = await readAllRows((from, to) => supabaseAdmin.from("ingredients").select("id, name, unit").in("id", ids).order("id", { ascending: true }).range(from, to));
    for (const i of ings || []) names.set(i.id, { name: i.name, unit: i.unit });
  }
  const lines = (rows || []).map((r) => {
    const ing = r.ingredient_id ? names.get(r.ingredient_id) : undefined;
    return {
      item: ing?.name || r.non_food_item || "—",
      unit: ing?.unit || null,
      quantity: Number(r.quantity) || 0,
      totalCost: Number(r.total_cost) || 0,
      date: r.date,
      paymentMethod: r.payment_method || null,
      nonFood: !r.ingredient_id,
    };
  });
  const totalCost = lines.reduce((sum, l) => sum + l.totalCost, 0);
  return { count: lines.length, totalCost, lines };
}
