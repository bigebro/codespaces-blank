import { resolveCafeTax } from "@/lib/taxMode";

export interface FixedAssetInput {
  name: string;
  code?: string;
  purchase_date?: string;
  initial_cost: number;
  useful_months: number;
}

export interface PnlSummaryInput {
  totalRevenue: number;
  rawActualCogs: number;
  totalTheoCogs: number;
  totalLoggedSpoilage: number;
  totalLoggedTesting: number;
  totalLoggedStaffMeal: number;
  totalLoggedOther: number;
  fixedOpexTotal: number;
  depreciationTotal: number;
  taxMode: string;
}

export function calculateDepreciation(
  fixedAssets: FixedAssetInput[],
  targetDate: Date
) {
  let totalMonthlyDepreciation = 0;
  const processed = fixedAssets.map((fa) => {
    const cost = Number(fa.initial_cost) || 0;
    const months = Number(fa.useful_months) || 60;
    const monthlyDep = months > 0 ? Math.round(cost / months) : 0;
    const pDate = new Date(fa.purchase_date || "2025-01-01");

    if (targetDate >= pDate) {
      totalMonthlyDepreciation += monthlyDep;
    }

    const monthsPassed = Math.max(
      0,
      (targetDate.getFullYear() - pDate.getFullYear()) * 12 +
        (targetDate.getMonth() - pDate.getMonth())
    );
    const accumulatedDep = Math.min(cost, monthlyDep * monthsPassed);
    const bookValue = Math.max(0, cost - accumulatedDep);

    return {
      name: fa.name,
      code: fa.code || "FA",
      purchaseDate: fa.purchase_date || "",
      initialCost: cost,
      usefulMonths: months,
      monthlyDep,
      accDep: accumulatedDep,
      bookValue,
    };
  });

  return { totalMonthlyDepreciation, processedAssets: processed };
}

export function calculatePnlLadder(input: PnlSummaryInput) {
  const adjustedCogs = Math.max(
    0,
    input.rawActualCogs -
      input.totalLoggedTesting -
      input.totalLoggedStaffMeal -
      input.totalLoggedOther
  );

  const adjustedOpex = Math.max(
    0,
    input.fixedOpexTotal +
      input.totalLoggedTesting +
      input.totalLoggedStaffMeal +
      input.totalLoggedOther +
      input.depreciationTotal
  );

  const cafeTax = resolveCafeTax({
    mode: input.taxMode,
    totalRevenue: input.totalRevenue,
    annualizedRevenue: input.totalRevenue * 12,
    costs: adjustedCogs + adjustedOpex,
  });
  const netRevenue = cafeTax.netRevenue;
  const ebit = cafeTax.ebit;
  const activeTaxAmount = cafeTax.activeTaxAmount;
  const netProfit = ebit - activeTaxAmount;
  const grossProfit = Math.max(0, netRevenue - adjustedCogs);

  return {
    revenue: input.totalRevenue,
    netRevenue,
    actualCogs: adjustedCogs,
    theoCogs: input.totalTheoCogs,
    grossProfit,
    grossMarginPct:
      netRevenue > 0
        ? Number(((grossProfit / netRevenue) * 100).toFixed(2))
        : 0,
    opex: adjustedOpex,
    depreciation: input.depreciationTotal,
    ebit,
    netProfit,
    netMarginPct:
      netRevenue > 0 ? Number(((netProfit / netRevenue) * 100).toFixed(2)) : 0,
    taxSummary: {
      isAbove300M: cafeTax.isAbove300M,
      taxMode: cafeTax.label,
      simplifiedTax1Pct: cafeTax.simplifiedTax1Pct,
      standardTax10Pct: cafeTax.standardTax10Pct,
      activeTaxAmount,
      estimatedVat10Pct: cafeTax.estimatedVat10Pct,
    },
  };
}