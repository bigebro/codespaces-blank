import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { evaluateMenuItemEconomics } from "@/core/synapses/menu.synapse";
import { getProcurementForecastPackage } from "@/core/packages/pkg_inventory";
import { readAllRows, checkedRow } from "@/lib/aiReadAll";
import { matchRecipeNames } from "@/lib/aiNameMatch";
import { ubDay } from "@/lib/ubDate";

/** Observed Mongolian public holidays used as demand multipliers. Lunar dates included for the current seasons. */
const HOLIDAYS = new Set([
  "01-01",
  "03-08",
  "06-01",
  "07-11",
  "07-12",
  "07-13",
  "07-14",
  "07-15",
  "11-26",
  "12-29",
  "2026-02-18",
  "2026-02-19",
  "2026-02-20",
  "2027-02-07",
  "2027-02-08",
  "2027-02-09",
]);

const UB_TIMEZONE = "Asia/Ulaanbaatar";

function ubCalendar(input: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: UB_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(input);
  const read = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(read("weekday"));
  return {
    dow: dow < 0 ? 0 : dow,
    hour: Number(read("hour")) || 0,
    date: `${read("year")}-${read("month")}-${read("day")}`,
  };
}

function isHoliday(date: Date): boolean {
  const iso = ubCalendar(date).date;
  const md = iso.slice(5);
  return HOLIDAYS.has(iso) || HOLIDAYS.has(md);
}

export async function forecastDemand(clientId: string) {
  const since = new Date(Date.now() - 56 * 24 * 60 * 60 * 1000).toISOString();
  const [sales, recipes, products] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("date, product_name, quantity_sold")
        .eq("client_id", clientId)
        .gte("date", since)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("recipes")
        .select("product_name, ingredient_id, amount")
        .eq("client_id", clientId)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin.from("products").select("name, category").eq("client_id", clientId).order("id", { ascending: true }).range(from, to),
    ),
  ]);

  // Нэг өдрийн борлуулалтыг эхлээд өдрөөр нэгтгэнэ (нэг өдөрт олон мөр байж болно).
  // Дараа нь тухайн гарагт кафе борлуулалт бүртгэсэн өдрүүдийн дунджийг авна: тухайн бараа
  // зарагдаагүй өдөр 0 гэж орно. Борлуулалт огт бүртгэгдээгүй өдөр (оруулаагүй байж болно) тооцогдохгүй.
  const perProductDay = new Map<string, Map<string, number>>();
  const recordedDays = new Map<string, number>();
  for (const row of sales || []) {
    const name = String(row.product_name || "").trim();
    if (!name || !row.date) continue;
    const day = ubDay(row.date);
    recordedDays.set(day, ubCalendar(new Date(row.date)).dow);
    if (!perProductDay.has(name)) perProductDay.set(name, new Map());
    const byDate = perProductDay.get(name)!;
    byDate.set(day, (byDate.get(day) || 0) + (Number(row.quantity_sold) || 0));
  }
  const openDaysByDow = new Map<number, string[]>();
  for (const [day, dow] of recordedDays) {
    openDaysByDow.set(dow, [...(openDaysByDow.get(dow) || []), day]);
  }

  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + (i + 1) * 24 * 60 * 60 * 1000));

  const byProduct = Array.from(perProductDay.entries()).map(([product, byDate]) => {
    const daily = days.map((date) => {
      const cal = ubCalendar(date);
      const openDays = openDaysByDow.get(cal.dow) || [];
      const avg = openDays.length
        ? openDays.reduce((sum, day) => sum + (byDate.get(day) || 0), 0) / openDays.length
        : 0;
      const units = Math.max(0, Math.round(avg * (isHoliday(date) ? 1.35 : 1)));
      return { date: cal.date, units, holiday: isHoliday(date) };
    });
    return {
      product,
      category: products?.find((p) => p.name === product)?.category || null,
      daily,
      totalUnits: daily.reduce((s, d) => s + d.units, 0),
    };
  });

  const prep = new Map<string, number>();
  const recipeNameList = [...new Set((recipes || []).map((r) => String(r.product_name || "")))];
  const ambiguousProducts: string[] = [];
  for (const product of byProduct) {
    const hit = matchRecipeNames(product.product, recipeNameList);
    if (hit.ambiguous) {
      ambiguousProducts.push(`${product.product}: ${hit.names.join(", ")}`);
      continue;
    }
    const lines = (recipes || []).filter((r) => hit.names.includes(String(r.product_name || "")));
    for (const line of lines) {
      const add = product.totalUnits * (Number(line.amount) || 0);
      prep.set(line.ingredient_id, (prep.get(line.ingredient_id) || 0) + add);
    }
  }

  const ingredientIds = Array.from(prep.keys());
  const ingredients = ingredientIds.length
    ? await readAllRows<{ id: string; name: string; unit: string }>((from, to) =>
        supabaseAdmin
          .from("ingredients")
          .select("id, name, unit")
          .eq("client_id", clientId)
          .in("id", ingredientIds)
          .order("id", { ascending: true })
          .range(from, to),
      )
    : [];

  const prepQuantities = (ingredients || []).map((ing) => ({
    ingredientId: ing.id,
    name: ing.name,
    unit: ing.unit,
    quantity: Math.round((prep.get(ing.id) || 0) * 100) / 100,
  }));

  return {
    horizonDays: 7,
    byProduct,
    prepQuantities,
    ...(ambiguousProducts.length
      ? { ambiguous_recipe_names: ambiguousProducts, ambiguous_recipe_note: "Эдгээр барааны нэр хэд хэдэн жорын нэртэй таарсан тул бэлтгэлийн тооцоонд оруулаагүй. Аль жор болохыг тодруулна уу." }
      : {}),
  };
}

export async function menuMatrix(clientId: string) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [products, recipes, ingredients, sales, settings] = await Promise.all([
    readAllRows((from, to) => supabaseAdmin.from("products").select("id, name, category, selling_price").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("sales_logs").select("product_name, quantity_sold").eq("client_id", clientId).gte("date", since).order("id", { ascending: true }).range(from, to)),
    supabaseAdmin.from("client_settings").select("category_margins").eq("client_id", clientId).maybeSingle().then(checkedRow),
  ]);

  // Борлуулалтын нэрийг цэсний нэртэй тулгана: яг ижил нь түрүүнд, дараа нь том/жижиг үсэг, зай, латин/кирилл ялгахгүй.
  const salesMap: Record<string, number> = {};
  const productNames = (products || []).map((p) => String(p.name || ""));
  const productKeys = new Map<string, string[]>();
  for (const saleName of new Set((sales || []).map((row) => String(row.product_name || "")))) {
    const hit = matchRecipeNames(saleName, productNames);
    productKeys.set(saleName, hit.ambiguous ? [] : hit.names.map((n) => n.toLowerCase().trim()));
  }
  for (const row of sales || []) {
    const saleName = String(row.product_name || "");
    const keys = productKeys.get(saleName) || [];
    const targets = keys.length ? keys : [saleName.toLowerCase().trim()];
    for (const key of new Set(targets)) {
      salesMap[key] = (salesMap[key] || 0) + (Number(row.quantity_sold) || 0);
    }
  }

  const economics = evaluateMenuItemEconomics(
    (products || []).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category || "GENERAL",
      selling_price: Number(p.selling_price) || 0,
    })),
    recipes || [],
    (ingredients || []).map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      unit_price: Number(i.unit_price) || 0,
    })),
    salesMap,
    (settings?.category_margins || {}) as Record<string, number>,
  );

  const withSales = economics.menuPerformance.filter((item) => item.sellingPrice > 0);
  const qtyMedian = median(withSales.map((i) => i.soldQty));
  const marginMedian = median(withSales.map((i) => i.grossMarginPct).filter((v): v is number => typeof v === "number"));

  const matrix = withSales.map((item) => {
    const popular = item.soldQty >= qtyMedian;
    // Жоргүй цэсийг ашигтай гэж ангилахгүй.
    const profitable = typeof item.grossMarginPct === "number" && item.grossMarginPct >= marginMedian;
    const klass = popular && profitable
      ? "star"
      : popular && !profitable
        ? "plowhorse"
        : !popular && profitable
          ? "puzzle"
          : "dog";
    return { ...item, klass };
  });

  return { qtyMedian, marginMedian, matrix, marginAlerts: economics.marginAlerts };
}

export async function proposeShiftPlan(clientId: string, laborTarget = 0.28) {
  const since = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString();
  const [sales, staff, shifts] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("date, total_revenue")
        .eq("client_id", clientId)
        .gte("date", since)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("profiles")
        .select("id, full_name, role, base_rate, salary_type")
        .eq("client_id", clientId)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("shifts")
        .select("character_role, start_time, end_time")
        .eq("client_id", clientId)
        .gte("start_time", since)
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  // Эхлээд өдөр бүрийн нийт борлуулалтыг гаргаад, дараа нь тухайн гарагийн өдрүүдийн дунджийг авна.
  const byDow = new Map<number, number[]>();
  const byHour = new Map<number, number>();
  const dayTotals = new Map<string, { dow: number; revenue: number }>();
  for (const row of sales || []) {
    if (!row.date) continue;
    const cal = ubCalendar(new Date(row.date));
    const prev = dayTotals.get(cal.date) || { dow: cal.dow, revenue: 0 };
    prev.revenue += Number(row.total_revenue) || 0;
    dayTotals.set(cal.date, prev);
  }
  for (const d of dayTotals.values()) byDow.set(d.dow, [...(byDow.get(d.dow) || []), d.revenue]);
  for (const row of sales || []) {
    const cal = ubCalendar(new Date(row.date));
    byHour.set(cal.hour, (byHour.get(cal.hour) || 0) + (Number(row.total_revenue) || 0));
  }

  const nextWeek = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() + (i + 1) * 24 * 60 * 60 * 1000);
    const cal = ubCalendar(d);
    const samples = byDow.get(cal.dow) || [];
    const revenue = samples.length ? samples.reduce((s, n) => s + n, 0) / samples.length : 0;
    return { date: cal.date, forecastRevenue: Math.round(revenue) };
  });
  const weekRevenue = nextWeek.reduce((s, d) => s + d.forecastRevenue, 0);
  const laborBudget = Math.round(weekRevenue * laborTarget);

  const peakHours = Array.from(byHour.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([hour]) => hour)
    .sort((a, b) => a - b);

  const people = (staff || [])
    .filter((p) => p.role !== "owner")
    .map((p) => ({
    id: p.id,
    name: p.full_name || "Ажилтан",
    role: p.role,
    hourlyRate: Number(p.base_rate) || 6500,
    salaryType: p.salary_type || "hourly",
  }));

  let spent = 0;
  const schedule = nextWeek.map((day) => {
    const shiftsForDay = people.slice(0, Math.min(2, people.length)).map((person, index) => {
      const hours = index === 0 ? 8 : 6;
      const cost = person.salaryType === "fixed" ? Math.round(person.hourlyRate / 30) : person.hourlyRate * hours;
      spent += cost;
      const open = peakHours[0] ?? 9;
      return {
        profileId: person.id,
        name: person.name,
        startHour: open,
        hours,
        estimatedCost: cost,
      };
    });
    return { ...day, shifts: shiftsForDay };
  });

  return {
    isDraft: true,
    note: "DRAFT SUGGESTION ONLY: first 2 non-owner staff, fixed 8h/6h from the busiest hour, staff availability not checked. Approving it does NOT create shifts; it only adds one review task.",
    laborTarget,
    weekRevenue,
    laborBudget,
    estimatedLaborCost: spent,
    withinTarget: spent <= laborBudget || laborBudget === 0,
    recentShiftCount: (shifts || []).length,
    schedule,
  };
}

export async function buildPurchaseProposal(clientId: string, supplierId?: string | null) {
  const forecast = await getProcurementForecastPackage(clientId);
  const lines = (forecast.procurementOrders || []).slice(0, 25).map((item) => ({
    ingredientId: item.id,
    name: item.name,
    unit: item.unit,
    quantity: item.suggestedOrder,
    unitPrice: item.unitPrice,
    lineCost: Math.round(item.suggestedOrder * item.unitPrice),
  }));
  const totalCost = lines.reduce((s, line) => s + line.lineCost, 0);

  let supplier: { id: string; name: string; phone: string | null; email: string | null } | null = null;
  if (supplierId) {
    supplier = checkedRow(
      await supabaseAdmin
        .from("suppliers")
        .select("id, name, phone, email")
        .eq("id", supplierId)
        .eq("client_id", clientId)
        .maybeSingle(),
    );
  }

  return { supplier, lines, totalCost };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
