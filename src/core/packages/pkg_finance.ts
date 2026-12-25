// src/core/packages/pkg_finance.ts
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateDepreciation, calculatePnlLadder } from "@/core/synapses/pnl.synapse";
import { getCachedAnalytics } from "@/lib/analyticsCache";
import { reconcileCashflow } from "@/core/synapses/cashflow.synapse";
import { analyticsPeriod, rangeCostMultiplier } from "@/lib/ubDate";
import { applyProfitLockToToolPnl } from "@/lib/profitLock";
import { readAllRows, checkedRow } from "@/lib/aiReadAll";
import { matchRecipeNames } from "@/lib/aiNameMatch";
import { ubMonthStartIso } from "@/lib/ubDate";

export async function getProfitabilityPackage(
  clientId: string,
  startDate?: string,
  endDate?: string
) {
  const now = new Date();
  const start = startDate || ubMonthStartIso(now);
  const end = endDate || now.toISOString();

  const [sales, ingredients, recipes, inventoryLogs, fixedOpex, fixedAssets, settings] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("total_revenue, quantity_sold, product_name, payment_method")
        .eq("client_id", clientId)
        .gte("date", start)
        .lte("date", end)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) => supabaseAdmin.from("ingredients").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("recipes").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("*")
        .eq("client_id", clientId)
        .gte("date", start)
        .lte("date", end)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("fixed_opex")
        .select("monthly_cost, category, name")
        .eq("client_id", clientId)
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) => supabaseAdmin.from("fixed_assets").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    supabaseAdmin.from("client_settings").select("*").eq("client_id", clientId).maybeSingle().then(checkedRow),
  ]);

  const totalRevenue = (sales || []).reduce((acc, s) => acc + (Number(s.total_revenue) || 0), 0);
  const costPeriod = analyticsPeriod(startDate, endDate);
  const costMultiplier = rangeCostMultiplier(costPeriod.startDay, costPeriod.endDay).multiplier;
  const fixedOpexTotal = Math.round((fixedOpex || []).reduce((acc, o) => acc + (Number(o.monthly_cost) || 0), 0) * costMultiplier);

  // Theoretical recipe cost
  let totalTheoCogs = 0;
  const ingMap = new Map((ingredients || []).map((i) => [i.id, i]));
  const recipeNames = [...new Set((recipes || []).map((r) => String(r.product_name || "")))];
  const ambiguousRecipeMatches = new Map<string, string>();
  (sales || []).forEach((sale) => {
    const hit = matchRecipeNames(sale.product_name, recipeNames);
    // Өөр өөр хэд хэдэн жорын нэр таарвал чимээгүй сонгохгүй, өртөгт оруулахгүй.
    if (hit.ambiguous) {
      ambiguousRecipeMatches.set(String(sale.product_name || ""), `${sale.product_name}: ${hit.names.join(", ")}`);
      return;
    }
    const matched = (recipes || []).filter((r) => hit.names.includes(String(r.product_name || "")));
    matched.forEach((r) => {
      const ing = ingMap.get(r.ingredient_id);
      totalTheoCogs += (sale.quantity_sold || 0) * (r.amount || 0) * (Number(ing?.unit_price) || 0);
    });
  });

  let totalLoggedSpoilage = 0;
  let totalLoggedTesting = 0;
  let totalLoggedStaffMeal = 0;
  let totalLoggedOther = 0;

  (inventoryLogs || []).forEach((log) => {
    const cost = Math.abs(Number(log.total_cost) || 0);
    if (log.type === "spoilage") totalLoggedSpoilage += cost;
    else if (log.type === "testing") totalLoggedTesting += cost;
    else if (log.type === "staff_meal") totalLoggedStaffMeal += cost;
    else if (log.type === "other") totalLoggedOther += cost;
  });

  const { totalMonthlyDepreciation } = calculateDepreciation(
    (fixedAssets || []).map((fa) => ({
      name: fa.name,
      initial_cost: fa.initial_cost,
      useful_months: fa.useful_months,
      purchase_date: fa.purchase_date,
    })),
    new Date(end)
  );

  const rawActualCogs = totalTheoCogs + totalLoggedSpoilage;

  let pnl = calculatePnlLadder({
    totalRevenue,
    rawActualCogs,
    totalTheoCogs,
    totalLoggedSpoilage,
    totalLoggedTesting,
    totalLoggedStaffMeal,
    totalLoggedOther,
    fixedOpexTotal,
    depreciationTotal: Math.round(totalMonthlyDepreciation * costMultiplier),
    taxMode: settings?.tax_mode || "auto",
  });

  let dashFin: any = null;
  let dashTax: any = null;
  // Самбарын санхүүгийн шатлалтай (financial_ladder) ижил тоо: AI болон Санхүү таб зөрөхгүй.
  try {
    const dash: any = await getCachedAnalytics(clientId, start, end);
    const fin = dash?.financial_ladder;
    const tax = dash?.tax_summary;
    dashFin = fin && tax ? fin : null;
    dashTax = tax;
    if (fin && tax) {
      pnl = {
        ...pnl,
        revenue: Number(fin.revenue) || 0,
        netRevenue: Number(fin.net_revenue) || 0,
        actualCogs: Math.round(Number(fin.est_cogs) || 0),
        theoCogs: Math.round((Number(fin.theo_cogs) || 0) + (Number(fin.unverified_theo) || 0)),
        grossProfit: Number(fin.gross_profit) || 0,
        grossMarginPct: parseFloat(String(fin.gross_margin)) || 0,
        opex: Number(fin.opex) || 0,
        depreciation: Number(fin.depreciation) || 0,
        ebit: Number(fin.ebit) || 0,
        netProfit: Number(fin.net_profit) || 0,
        netMarginPct: parseFloat(String(fin.net_margin)) || 0,
        taxSummary: {
          ...pnl.taxSummary,
          simplifiedTax1Pct: Number(tax.simplified_1pct) || 0,
          standardTax10Pct: Number(tax.standard_10pct) || 0,
          activeTaxAmount: Number(tax.active_tax_amount) || 0,
          estimatedVat10Pct: Number(tax.estimated_vat_10pct) || 0,
        },
      };
    }
  } catch (err) {
    console.error("[profitability ladder]", err);
  }
  // Өртөг, жор дутуу үед AI-д ашгийн тоог өгөхгүй: чат, «тайлан»-тай ижил түгжээ, шалтгаан.
  pnl = applyProfitLockToToolPnl(pnl, dashFin, dashTax);
  // Нэр нь хэд хэдэн жортой таарсан борлуулалт жоргүй борлуулалттай адил өртөг нь дутуу: ашгийг ижил түгжээгээр нуух.
  if (ambiguousRecipeMatches.size && dashFin) {
    const names = [...ambiguousRecipeMatches.keys()];
    pnl = applyProfitLockToToolPnl(
      pnl,
      {
        ...dashFin,
        has_unmapped_recipes: true,
        unmatched_sales_names: [...(Array.isArray(dashFin.unmatched_sales_names) ? dashFin.unmatched_sales_names : []), ...names],
      },
      dashTax,
    );
  }

  // ШИНЭ: 1. E-Barimt-ийн харьцааг бодох (purchases_summary)
  let ebarimtPurchases = 0;
  let noEbarimtPurchases = 0;
  (inventoryLogs || []).forEach((l) => {
    if (l.type === 'purchase') {
      const cost = Math.abs(Number(l.total_cost) || 0);
      if (l.is_ebarimt) ebarimtPurchases += cost;
      else noEbarimtPurchases += cost;
    }
  });

   // ШИНЭ: 2. Аль цэс хамгийн сайн зарагдсаныг бодох (menu_performance)
  const menuSalesMap: Record<string, { qty: number, revenue: number }> = {};
  (sales || []).forEach((s) => {
    const name = s.product_name;
    if (!menuSalesMap[name]) menuSalesMap[name] = { qty: 0, revenue: 0 };
    menuSalesMap[name].qty += Number(s.quantity_sold) || 0;
    menuSalesMap[name].revenue += Number(s.total_revenue) || 0;
  });
  
  const menu_performance = Object.keys(menuSalesMap).map(name => ({
    product_name: name,
    quantity_sold: menuSalesMap[name].qty,
    total_revenue: menuSalesMap[name].revenue
  })).sort((a, b) => b.quantity_sold - a.quantity_sold);

  return {
    period: { start, end },
    ...(ambiguousRecipeMatches.size
      ? { ambiguous_recipe_names: [...ambiguousRecipeMatches.values()], ambiguous_recipe_note: "Эдгээр борлуулалтын нэр хэд хэдэн жорын нэртэй таарсан тул жорын өртөгт оруулаагүй. Аль жор болохыг тодруулна уу." }
      : {}),
    pnl,
    fixedOpexList: fixedOpex || [],
       purchases_summary: {
      with_ebarimt: ebarimtPurchases,
      without_ebarimt: noEbarimtPurchases,
      total: ebarimtPurchases + noEbarimtPurchases
    },
    menu_performance: menu_performance,

    

  };
}

export async function getCashflowPackage(
  clientId: string,
  startDate?: string,
  endDate?: string
) {
  const now = new Date();
  const start = startDate || ubMonthStartIso(now);
  const end = endDate || now.toISOString();

  const [sales, logs, settings, fixedAssets, fixedOpex] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("total_revenue, payment_method")
        .eq("client_id", clientId)
        .gte("date", start)
        .lte("date", end)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("*")
        .eq("client_id", clientId)
        .gte("date", start)
        .lte("date", end)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    supabaseAdmin.from("client_settings").select("*").eq("client_id", clientId).maybeSingle().then(checkedRow),
    readAllRows((from, to) => supabaseAdmin.from("fixed_assets").select("*").eq("client_id", clientId).order("id", { ascending: true }).range(from, to)),
    readAllRows((from, to) => supabaseAdmin.from("fixed_opex").select("monthly_cost").eq("client_id", clientId).eq("is_active", true).order("id", { ascending: true }).range(from, to)),
  ]);

  let cashRevenue = 0;
  let bankRevenue = 0;
  let salesMissingMethod = 0;
  (sales || []).forEach((s) => {
    const rev = Number(s.total_revenue) || 0;
    if (s.payment_method === "cash") cashRevenue += rev;
    else {
      bankRevenue += rev;
      if (s.payment_method !== "bank") salesMissingMethod += rev;
    }
  });

  let purchasesCashPaid = 0;
  let purchasesBankPaid = 0;
  let ownerDraws = 0;
  let recordedDrawCash = 0;
  let recordedDrawBank = 0;
  let unrecordedDraws = 0;
  let purchasesMissingMethod = 0;

  (logs || []).forEach((l) => {
    const cost = Math.abs(Number(l.total_cost) || 0);
    const note = (l.notes || "").toLowerCase();
    if (note.includes("draw") || note.includes("эзний")) {
      ownerDraws += cost;
      const method = String(l.payment_method || "").toLowerCase();
      if (method === "cash") recordedDrawCash += cost;
      else if (method === "bank") recordedDrawBank += cost;
      else unrecordedDraws += cost;
    } else if (l.type === "purchase") {
      if (l.payment_method === "cash") purchasesCashPaid += cost;
      else {
        purchasesBankPaid += cost;
        if (l.payment_method !== "bank") purchasesMissingMethod += cost;
      }
    }
  });

  const cashPeriod = analyticsPeriod(startDate, endDate);
  const fixedOpexTotal = Math.round(
    (fixedOpex || []).reduce((acc, o) => acc + (Number(o.monthly_cost) || 0), 0) *
      rangeCostMultiplier(cashPeriod.startDay, cashPeriod.endDay).multiplier
  );
  const fixedAssetsPaidBank = (fixedAssets || []).reduce((acc, fa) => {
    const pDate = new Date(fa.purchase_date || "");
    if (pDate >= new Date(start) && pDate <= new Date(end)) {
      return acc + (Number(fa.initial_cost) || 0);
    }
    return acc;
  }, 0);

  const cashflow = reconcileCashflow({
    initialCash: Number(settings?.initial_cash) || 0,
    initialBank: Number(settings?.initial_bank) || 0,
    cashRevenue,
    bankRevenue,
    purchasesCashPaid,
    purchasesBankPaid,
    adjustedOpex: fixedOpexTotal,
    ownerDraws,
    fixedAssetsPaidBank,
    recordedDrawCash,
    recordedDrawBank,
    unrecordedDraws,
  });

  const estimate_notes = [...(cashflow.estimate_notes || [])];
  if (salesMissingMethod > 0) {
    estimate_notes.push("Төлбөрийн хэлбэргүй борлуулалтыг банкаар тооцсон. Энэ хэсэг нь тооцоо.");
  }
  if (purchasesMissingMethod > 0) {
    estimate_notes.push("Төлбөрийн хэлбэргүй худалдан авалтыг банкаар тооцсон. Энэ хэсэг нь тооцоо.");
  }

  return { ...cashflow, estimate_notes };
}