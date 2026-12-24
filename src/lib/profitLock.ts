/**
 * Санхүүгийн самбарын ашгийн түгжээ ба «Товч тайлан»-гийн бүрэн бус байдлыг чат, «тайлан», AI-ийн баримтад ижилхэн хэрэглэнэ.
 * Ашгийн тооцоог өөрчлөхгүй, зөвхөн хэрхэн харуулахыг шийднэ.
 */

export type ProfitLockState = {
  /** Санхүүгийн таб ашиг, өртгийг түгждэг нөхцөл (financial_ladder.has_unmapped_recipes). */
  locked: boolean;
  /** Борлуулалттай ч орцын өртөг 0 ₮. */
  zeroCost: boolean;
  /** Өртөг дутуу тул бохир ашиг, цэвэр ашиг хоёуланг нь харуулахгүй. */
  costMissing: boolean;
  /** Борлуулалттай ч урсгал (үйл ажиллагааны) зардал 0 буюу ороогүй. */
  opexMissing: boolean;
  missingNames: string[];
  missingCount: number;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function profitLockState(fin: any): ProfitLockState {
  // FinanceTab.tsx-ийн түгжээ: liveAnalytics?.financial_ladder?.has_unmapped_recipes
  const locked = Boolean(fin?.has_unmapped_recipes);
  const revenue = num(fin?.revenue);
  const zeroCost = !locked && revenue > 0 && num(fin?.est_cogs) === 0;
  const missingNames: string[] = Array.isArray(fin?.unmatched_sales_names)
    ? fin.unmatched_sales_names.map((n: unknown) => String(n || "").trim()).filter(Boolean)
    : [];
  const missingCount = Math.max(num(fin?.unmapped_recipes_count), num(fin?.unmatched_sales_count), missingNames.length);
  // OwnerSummary.tsx: урсгал зардал 0 бол «Урсгал зардал ороогүй».
  const opexMissing = revenue > 0 && num(fin?.opex ?? fin?.adjusted_opex ?? 0) === 0;
  return { locked, zeroCost, costMissing: locked || zeroCost, opexMissing, missingNames, missingCount };
}

/** Жоргүй зарагдсан цэсийн нэрс: эхний хэд нь, үлдсэнийн тоо. */
export function missingRecipeList(state: ProfitLockState, limit = 3): string {
  const shown = state.missingNames.slice(0, limit);
  const total = Math.max(state.missingCount, state.missingNames.length);
  if (shown.length === 0) return total > 0 ? `${total} цэс` : "";
  const rest = total - shown.length;
  return shown.join(", ") + (rest > 0 ? ` болон бусад ${rest}` : "");
}

/** Дутуу зүйлсийг энгийн монголоор. Дутуу зүйлгүй бол хоосон. */
export function profitMissingNotes(fin: any): string[] {
  const s = profitLockState(fin);
  const notes: string[] = [];
  if (s.locked) {
    const list = missingRecipeList(s);
    notes.push(
      `Жоргүй зарагдсан цэс${list ? `: ${list}` : " байна"}. Санхүүгийн самбар өртөг, ашгийг түгжсэн тул бохир ашиг, цэвэр ашгийг харуулахгүй.`,
    );
  } else if (s.zeroCost) {
    notes.push("Борлуулалт байгаа ч орцын өртөг 0 ₮ байна. Бохир ашиг, цэвэр ашгийг харуулахгүй.");
  }
  if (s.opexMissing) {
    notes.push(s.costMissing ? "Урсгал зардал ороогүй." : "Урсгал зардал ороогүй — цэвэр ашиг бүрэн бус.");
  }
  return notes;
}

/** Цэвэр ашгийн утга: өртөг дутуу бол «—», урсгал зардал ороогүй бол «~» (Товч тайлантай ижил). */
export function netProfitText(fin: any, shown: string): string {
  const s = profitLockState(fin);
  if (s.costMissing) return "—";
  if (s.opexMissing) return `~${shown}`;
  return shown;
}

/** Бохир ашгийн утга: өртөг дутуу бол «—». */
export function grossProfitText(fin: any, shown: string): string {
  return profitLockState(fin).costMissing ? "—" : shown;
}

/** Татварын өмнөх ашиг өртгөөс хамаарна: өртөг дутуу бол «—». */
export function ebitText(fin: any, shown: string): string {
  const s = profitLockState(fin);
  if (s.costMissing) return "—";
  if (s.opexMissing) return `~${shown}`;
  return shown;
}

/**
 * Идэвхтэй татвар ашгаас бодогддог эсэх (зөвхөн харуулахад, татварын тооцоог өөрчлөхгүй).
 * development: tax_pct 10 бол ашгаас, 1% бол орлогоос. main: шошгод «ашгаас» / «орлогоос» гэж бичдэг.
 */
export function taxIsProfitBased(fin: any): boolean {
  const label = String(fin?.tax_label || "");
  const mode = String(fin?.tax_mode || "");
  if (mode === "none" || num(fin?.tax_pct) === 0) return false;
  if (/орлогоос/.test(label) || mode === "simplified_1pct") return false;
  if (/ашгаас/.test(label) || /^profit_/.test(mode) || mode === "standard_10pct") return true;
  if (mode === "auto_vat") return true;
  // development-ийн «auto», «simplified_1pct_vat»: 1% нь орлогоос.
  return num(fin?.tax_pct) === 10;
}

/** Татварын утга: ашгаас бодогддог бол өртөг дутуу үед «—», урсгал зардал ороогүй үед «~». Орлогоос бодогддог татвар хэвээр. */
export function taxText(fin: any, shown: string): string {
  if (!taxIsProfitBased(fin)) return shown;
  return netProfitText(fin, shown);
}

/**
 * AI хэрэгслийн pnl-д зөвхөн нуух эсвэл тэмдэглэх талбарыг л өөрчилнө. Бусад утга, төрөл хэвээр.
 * Самбарын өгөгдөл уншигдаагүй бол (fin байхгүй) ашиг, ашгаас бодогдсон татварыг өгөхгүй.
 */
export function applyProfitLockToToolPnl(pnl: any, fin: any, tax?: any): any {
  if (!fin) {
    return {
      ...pnl,
      grossProfit: null,
      grossMarginPct: null,
      ebit: null,
      netProfit: null,
      netMarginPct: null,
      taxSummary: {
        ...pnl?.taxSummary,
        standardTax10Pct: null,
        activeTaxAmount: null,
        // Ашгийн 1% (main) байж болзошгүй тул орлогоос гэдэг нь шошгоор батлагдаагүй бол нуух.
        simplifiedTax1Pct: /орлогоос/.test(String(pnl?.taxSummary?.taxMode || "")) ? pnl?.taxSummary?.simplifiedTax1Pct ?? null : null,
      },
      profit_locked: true,
      profit_note: "Санхүүгийн самбарын тоог татаж чадсангүй тул ашиг, татварыг харуулахгүй.",
    };
  }
  const s = profitLockState(fin);
  if (!s.costMissing && !s.opexMissing) return pnl;
  const notes = profitMissingNotes(fin);
  const out: any = { ...pnl, profit_locked: true, profit_note: notes.join(" ") };
  const profitTax = taxIsProfitBased(fin);
  const taxSummary = { ...pnl?.taxSummary };
  if (s.costMissing) {
    out.grossProfit = null;
    out.grossMarginPct = null;
    out.ebit = null;
    out.netProfit = null;
    out.netMarginPct = null;
    // 10% нь үргэлж ашгаас бодогддог: орлогын татвар сонгосон үед ч нуусан ашгийг илрүүлэхгүй.
    taxSummary.standardTax10Pct = null;
    if (profitTax) {
      taxSummary.activeTaxAmount = null;
      // main дээр simplifiedTax1Pct нь ашгийн 1% байж болно; орлогоос бол хэвээр.
      if (String(tax?.tax_mode || fin?.tax_label || "").includes("ашгаас") || /^profit_1/.test(String(fin?.tax_mode || ""))) {
        taxSummary.simplifiedTax1Pct = null;
      }
    }
  } else {
    // Зөвхөн урсгал зардал ороогүй: цэвэр ашгийг нууж, «~» тэмдэгтэйг тусад нь өгнө. Бусад тоон талбарын төрлийг өөрчлөхгүй.
    out.netProfit = null;
    out.netMarginPct = null;
    out.netProfitDisplay = `~${Math.round(num(fin?.net_profit)).toLocaleString("en-US")} ₮`;
    out.ebitDisplay = `~${Math.round(num(fin?.ebit)).toLocaleString("en-US")} ₮`;
    if (profitTax) out.taxDisplay = `~${Math.round(num(fin?.tax)).toLocaleString("en-US")} ₮`;
  }
  out.taxSummary = taxSummary;
  return out;
}

/** «тайлан» тушаалын шууд хариулт. Өртөг, жор дутуу бол ашгийг «—» гэж, дутууг нь цэвэр ашгийн доор бичнэ. */
export function buildInstantReport(analyticsData: any, clientId: string): string {
  const fin = analyticsData.financial_ladder || {};
  const missingNotes = profitMissingNotes(fin);
  return (
    `**САНХҮҮГИЙН ТАЙЛАН (${clientId}):**\n\n` +
    `• **Нийт орлого:** ${Math.round(fin.revenue || 0).toLocaleString()} ₮\n` +
    `• **Бодит COGS:** ${Math.round(fin.actual_cogs || 0).toLocaleString()} ₮ *(Онол: ${Math.round(fin.theo_cogs || 0).toLocaleString()} ₮)*\n` +
    `• **Бохир ашиг:** ${grossProfitText(fin, fin.gross_margin || "0%")}\n` +
    `• **OPEX зардал:** ${Math.round(fin.opex || 0).toLocaleString()} ₮\n` +
    `• **EBIT (Татварын өмнөх):** ${ebitText(fin, `${Math.round(fin.ebit || 0).toLocaleString()} ₮`)}\n` +
    `• **Татвар (${fin.tax_pct ?? 1}%):** ${taxText(fin, `${Math.round(fin.tax || 0).toLocaleString()} ₮`)}\n` +
    `• **ЦЭВЭР АШИГ:** ${netProfitText(fin, `${Math.round(fin.net_profit || 0).toLocaleString()} ₮ *(${fin.net_margin || "0%"})*`)}\n` +
    (missingNotes.length > 0 ? `${missingNotes.map((note) => `• ${note}`).join("\n")}\n\n` : "\n") +
    `**Бодит алдагдал (Waste):** ${Math.round(analyticsData.total_waste_loss || 0).toLocaleString()} ₮\n` +
    `**Бүтээмж:** ${analyticsData.efficiency || "0%"}\n\n` +
    `**ТОП ХАЯГДАЛ:**\n` +
    (analyticsData.top_wasters?.length > 0
      ? analyticsData.top_wasters
          .map((w: any) => `• ${w.name}: -${w.impact?.toLocaleString()}₮ (${w.gap} ${w.unit})`)
          .join("\n")
      : "• Бүртгэгдсэн хаягдал байхгүй.") +
    `\n\n*Та санхүү, хаягдал, үнийн бодлогын талаар ямар ч асуултаа шууд асууж болно.*`
  );
}
