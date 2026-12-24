export const MONGOLIA_TAX_RULES = [
  {
    effectiveFrom: "2027-01-01",
    vatMandatoryThreshold: 400_000_000,  // НӨАТ босго: 400 сая ₮ (2027.01.01-ээс)
    sme1PctProfitCeiling: 2_500_000_000, // 90% хөнгөлөлт (1% ашгаас): 2.5 тэрбум ₮ хүртэл
  },
  {
    effectiveFrom: "2020-01-01",
    vatMandatoryThreshold: 50_000_000,   // НӨАТ босго: 50 сая ₮ (2026.12.31 хүртэл)
    sme1PctProfitCeiling: 1_500_000_000, // 90% хөнгөлөлт (1% ашгаас): 1.5 тэрбум ₮ хүртэл
  },
] as const;

export function taxRulesForDate(day?: string) {
  const target = (day || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return (
    MONGOLIA_TAX_RULES.find((r) => target >= r.effectiveFrom) ||
    MONGOLIA_TAX_RULES[MONGOLIA_TAX_RULES.length - 1]
  );
}

export const TAX_MODE_OPTIONS = [
  { value: "profit_1", label: "1% ашгаас (НӨАТ-гүй)" },
  { value: "profit_1_vat", label: "1% ашгаас + НӨАТ 10%" },
  { value: "simplified_1pct", label: "1% орлогоос (Хялбаршуулсан, НӨАТ-гүй)" },
  { value: "simplified_1pct_vat", label: "1% орлогоос + НӨАТ 10%" },
  { value: "profit_10", label: "10% ашгаас (НӨАТ-гүй)" },
  { value: "standard_10pct", label: "10% ашгаас + НӨАТ 10%" },
  { value: "none", label: "0% Татваргүй" },
  { value: "auto", label: "Автомат (НӨАТ-гүй)" },
  { value: "auto_vat", label: "Автомат + НӨАТ 10%" },
] as const;

export type TaxMode = (typeof TAX_MODE_OPTIONS)[number]["value"];
export type CitKind = "profit_1" | "rev_1" | "profit_10" | "none" | "auto";

const TAX_MODE_SET = new Set<string>(TAX_MODE_OPTIONS.map((row) => row.value));

export function normalizeTaxMode(value: unknown): TaxMode {
  const mode = String(value || "").trim();
  return TAX_MODE_SET.has(mode) ? (mode as TaxMode) : "auto";
}

export function splitTaxMode(raw: unknown): { vat: boolean; cit: CitKind } {
  const mode = normalizeTaxMode(raw);
  switch (mode) {
    case "auto_vat":
      return { vat: true, cit: "auto" };
    case "auto":
      return { vat: false, cit: "auto" };
    case "profit_1_vat":
      return { vat: true, cit: "profit_1" };
    case "standard_10pct":
      return { vat: true, cit: "profit_10" };
    case "simplified_1pct":
      return { vat: false, cit: "rev_1" };
    case "simplified_1pct_vat":
      return { vat: true, cit: "rev_1" };
    case "profit_10":
      return { vat: false, cit: "profit_10" };
    case "none":
      return { vat: false, cit: "none" };
    case "profit_1":
    default:
      return { vat: false, cit: "profit_1" };
  }
}

export function joinTaxMode(vat: boolean, cit: CitKind): TaxMode {
  if (cit === "auto") return vat ? "auto_vat" : "auto";
  if (cit === "none") return "none";
  if (cit === "rev_1") return vat ? "simplified_1pct_vat" : "simplified_1pct";
  if (cit === "profit_10") return vat ? "standard_10pct" : "profit_10";
  return vat ? "profit_1_vat" : "profit_1";
}

export type CafeTax = {
  mode: TaxMode;
  chargesVat: boolean;
  isAbove300M: boolean;
  netRevenue: number;
  estimatedVat10Pct: number;
  ebit: number;
  simplifiedTax1Pct: number;
  standardTax10Pct: number;
  activeTaxAmount: number;
  activeTaxPct: number;
  label: string;
};

export function resolveCafeTax(input: {
  mode: unknown;
  totalRevenue: number;
  annualizedRevenue: number;
  costs: number;
  asOfDate?: string;
  annualizer?: number;
}): CafeTax {
  const mode = normalizeTaxMode(input.mode);
  const rules = taxRulesForDate(input.asOfDate);
  const revenue = Math.round(Number(input.totalRevenue) || 0);
  const costs = Number(input.costs) || 0;
  const annualizer = Number.isFinite(input.annualizer) ? Number(input.annualizer) : 12;

  const isNoTax = mode === "none";
  const isAuto = mode === "auto" || mode === "auto_vat";

  // Автомат нь НӨАТ-ыг тааж асаахгүй — зөвхөн эзэн НӨАТ "Тийм" сонгосон үед л НӨАТ тооцно
  const chargesVat =
    !isNoTax &&
    (mode === "auto_vat" || mode === "profit_1_vat" || mode === "standard_10pct" || mode === "simplified_1pct_vat");

  const netRevenue = chargesVat ? Math.round(revenue / 1.1) : revenue;
  const estimatedVat10Pct = revenue - netRevenue;
  const ebit = netRevenue - costs;

  const isRev1 = mode === "simplified_1pct" || mode === "simplified_1pct_vat";
  const isAboveLimit = ebit > 0 && ebit * annualizer > rules.sme1PctProfitCeiling;
  const isStandard10 =
    !isNoTax &&
    (mode === "standard_10pct" || mode === "profit_10" || (isAuto && isAboveLimit));

  const profitTax1Pct = ebit > 0 ? Math.round(ebit * 0.01) : 0;
  const revTax1Pct = Math.round(netRevenue * 0.01);
  const standardTax10Pct = !isNoTax && ebit > 0 ? Math.round(ebit * 0.1) : 0;
  const simplifiedTax1Pct = isNoTax ? 0 : isRev1 ? revTax1Pct : profitTax1Pct;

  const activeTaxAmount = isNoTax
    ? 0
    : isStandard10
      ? standardTax10Pct
      : isRev1
        ? revTax1Pct
        : profitTax1Pct;

  const activeTaxPct = isNoTax ? 0 : isStandard10 ? 10 : 1;
  const vatTag = chargesVat ? "НӨАТ 10% + " : "";
  const label = isNoTax
    ? "Татваргүй (0%)"
    : isStandard10
      ? `${vatTag}10% (ашгаас)`
      : isRev1
        ? chargesVat
          ? "НӨАТ 10% + 1% (орлогоос)"
          : "1% (орлогоос)"
        : `${vatTag}1% (ашгаас)`;

  return {
    mode,
    chargesVat,
    isAbove300M: isAboveLimit,
    netRevenue,
    estimatedVat10Pct,
    ebit,
    simplifiedTax1Pct,
    standardTax10Pct,
    activeTaxAmount,
    activeTaxPct,
    label,
  };
}