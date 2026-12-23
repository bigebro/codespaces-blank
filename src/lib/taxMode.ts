export const TAX_MODE_OPTIONS = [
  { value: "simplified_1pct", label: "1% (НӨАТ-гүй)" },
  { value: "simplified_1pct_vat", label: "1% + НӨАТ 10%" },
  { value: "standard_10pct", label: "10% + НӨАТ 10%" },
  { value: "none", label: "0% Татваргүй" },
  { value: "auto", label: "Автомат" },
] as const;

export type TaxMode = (typeof TAX_MODE_OPTIONS)[number]["value"];

const TAX_MODE_SET = new Set<string>(TAX_MODE_OPTIONS.map((row) => row.value));

export function normalizeTaxMode(value: unknown): TaxMode {
  const mode = String(value || "").trim();
  return TAX_MODE_SET.has(mode) ? (mode as TaxMode) : "auto";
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

/**
 * Shelf price is what the POS recorded.
 * Автомат stays the old rule: always take 10% VAT out, then 1% of what's left
 * (or 10% of profit after VAT once a year of sales is over 300M).
 * The other buttons do exactly what they say. 1% (НӨАТ-гүй) does not also cut 10%.
 */
export function resolveCafeTax(input: {
  mode: unknown;
  totalRevenue: number;
  annualizedRevenue: number;
  costs: number;
}): CafeTax {
  const mode = normalizeTaxMode(input.mode);
  const revenue = Math.round(Number(input.totalRevenue) || 0);
  const annualized = Number(input.annualizedRevenue) || 0;
  const costs = Number(input.costs) || 0;
  const isAbove300M = annualized > 300_000_000;
  const isNoTax = mode === "none";
  const isStandard10 = !isNoTax && (mode === "standard_10pct" || (mode === "auto" && isAbove300M));
  const chargesVat = !isNoTax && (mode === "auto" || mode === "simplified_1pct_vat" || mode === "standard_10pct");
  const netRevenue = chargesVat ? Math.round(revenue / 1.1) : revenue;
  const estimatedVat10Pct = revenue - netRevenue;
  const ebit = netRevenue - costs;
  const simplifiedTax1Pct = isNoTax ? 0 : Math.round(netRevenue * 0.01);
  const standardTax10Pct = !isNoTax && ebit > 0 ? Math.round(ebit * 0.1) : 0;
  const activeTaxAmount = isNoTax ? 0 : isStandard10 ? standardTax10Pct : simplifiedTax1Pct;
  const activeTaxPct = isNoTax ? 0 : isStandard10 ? 10 : 1;
  const label = isNoTax
    ? "Татваргүй (0%)"
    : isStandard10
      ? "Энгийн 10% (ашгаас + НӨАТ)"
      : chargesVat
        ? "Хялбаршуулсан 1% + НӨАТ 10%"
        : "Хялбаршуулсан 1% (НӨАТ-гүй)";
  return {
    mode,
    chargesVat,
    isAbove300M,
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
