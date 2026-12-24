// src/lib/zReport.ts
// Z тайлангийн уншилтыг шалгах, цэстэй тааруулах цэвэр логик (сервер ба тестэд хоёуланд нь).
import { calculateMatchScore, getSimilarity, sanitizeName } from "@/lib/autoReconcile";
import { aliasCrossesSizes, sameDrinkSize } from "@/lib/drinkSize";

export type ZLine = {
  name: string;
  qty: number;
  unit_price?: number | null;
  amount?: number | null;
};

export type ZRead = {
  readable: boolean;
  cut_off?: boolean;
  has_item_lines: boolean;
  lines: ZLine[];
  report_total: number | null;
  item_count_total?: number | null;
};

export type ZProduct = { name: string; selling_price: number | string | null };
export type ZLearned = { pos_name: string; official_product_name: string };

export type ZSaveLine = { zName: string; productName: string; qty: number; revenue: number };

export type ZUncertainLine = {
  key: string;
  zName: string;
  qty: number;
  amount: number | null;
  unitPrice: number | null;
  suggestion: string | null;
  menuPrice: number | null;
  reasons: string[];
};

export type ZDecision =
  | { kind: "retake"; reason: string }
  | { kind: "no_lines" }
  | {
      kind: "ok";
      total: number;
      confident: ZSaveLine[];
      uncertain: ZUncertainLine[];
      lines: ZLine[];
    };

export const Z_MSG = {
  retake: "Зураг тод биш эсвэл дутуу байна. Z тайлангийн зургийг дахин авна уу.",
  noLines: "Z тайланд бүтээгдэхүүн тус бүрийн мөр алга. Борлуулалтыг гараар оруулна уу.",
  duplicate: "Энэ өдрийн борлуулалт аль хэдийн орсон байна. Давхар тоолохгүйн тулд хадгалсангүй.",
} as const;

/** Нийт дүнгийн зөвшөөрөх зөрүү (₮): бүхэлтгэлийн хэдэн төгрөг. */
export const TOTAL_TOLERANCE = 10;
/** Мөрийн тоо × нэгж үнэ = дүн (₮). */
export const LINE_TOLERANCE = 1;
const FUZZY_MIN = 0.8;

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** Gemini-ийн түүхий JSON-г ZRead болгоно. Буруу хэлбэртэй бол null. */
export function normalizeZRead(raw: unknown): ZRead | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const linesRaw = Array.isArray(r.lines) ? r.lines : [];
  const lines: ZLine[] = [];
  for (const item of linesRaw) {
    if (!item || typeof item !== "object") continue;
    const l = item as Record<string, unknown>;
    const name = String(l.name ?? "").replace(/\s+/g, " ").trim();
    const qty = num(l.qty);
    if (!name || qty === null) continue;
    lines.push({ name, qty, unit_price: num(l.unit_price), amount: num(l.amount) });
  }
  return {
    readable: r.readable !== false,
    cut_off: r.cut_off === true,
    has_item_lines: r.has_item_lines === true || (r.has_item_lines === undefined && lines.length > 0),
    lines,
    report_total: num(r.report_total),
    item_count_total: num(r.item_count_total),
  };
}

const key = (s: string) => sanitizeName(s);

/** ПОС баримт дээр төгсгөл нь тасарсан нэр эсэх (ж.нь "mango pineapple smoot..." эсвэл "…"). */
export function isTruncatedPosName(name: string): boolean {
  return /(\.{2,}|…)\s*$/.test(String(name || "").trim());
}

/** ПОС алиасыг хадгалах болон тааруулахад нэг жишигт оруулна (сүүлийн цэг/гурван цэг, илүү зайг цэвэрлэнэ). */
export function normalizeAliasKey(name: string): string {
  const cleaned = String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[…\.]+\s*$/, "");
  return sanitizeName(cleaned);
}
const close = (a: number | null | undefined, b: number | null | undefined, tol: number) =>
  (a === null || a === undefined) && (b === null || b === undefined)
    ? true
    : a !== null && a !== undefined && b !== null && b !== undefined && Math.abs(a - b) <= tol;

type Match = { product: ZProduct | null; confident: boolean; suggestion: string | null };

/** Яг (том жижиг үсэг хамаарахгүй) эсвэл өмнө баталсан ПОС нэр бол итгэлтэй. Бусад нь зөвхөн санал. */
export function matchProduct(zName: string, products: ZProduct[], learned: ZLearned[]): Match {
  const k = key(zName);
  const exact = products.find((p) => key(p.name) === k);
  if (exact) return { product: exact, confident: true, suggestion: exact.name };

  const rawNorm = String(zName || "").replace(/\s+/g, " ").trim().toLowerCase();
  const aliasKey = normalizeAliasKey(zName);
  const mapped = learned.find((m) => {
    const mRaw = String(m.pos_name || "").replace(/\s+/g, " ").trim().toLowerCase();
    return mRaw === rawNorm || (aliasKey.length > 0 && normalizeAliasKey(m.pos_name) === aliasKey);
  });
  if (mapped && !aliasCrossesSizes(zName, mapped.official_product_name)) {
    const p = products.find((x) => key(x.name) === key(mapped.official_product_name));
    if (p) return { product: p, confident: true, suggestion: p.name };
  }

  // ПОС дээр төгсгөл нь "..." / "…" гэж тасарсан нэрийг хадгалсан алиастай угтвараар цор ганц таарвал холбоно.
  const zTrunc = isTruncatedPosName(zName);
  if (aliasKey.length >= 6) {
    const prefixProducts = new Map<string, ZProduct>();
    for (const m of learned) {
      const mKey = normalizeAliasKey(m.pos_name);
      if (mKey.length < 6) continue;
      const mTrunc = isTruncatedPosName(m.pos_name);
      if (!zTrunc && !mTrunc) continue;
      const isPrefix = (zTrunc && mKey.startsWith(aliasKey)) || (mTrunc && aliasKey.startsWith(mKey));
      if (!isPrefix) continue;
      const p = products.find((x) => key(x.name) === key(m.official_product_name));
      if (p && !aliasCrossesSizes(zName, p.name)) prefixProducts.set(key(p.name), p);
    }
    if (prefixProducts.size === 1) {
      const only = [...prefixProducts.values()][0];
      return { product: only, confident: true, suggestion: only.name };
    }
  }
  // Санал болгох: оноо босго давсан нэрсээс үсгийн төстэй байдлыг хамт харж хамгийн ойрыг сонгоно.
  let best: ZProduct | null = null;
  let bestRank = 0;
  for (const p of products) {
    if (!sameDrinkSize(zName, p.name)) continue;
    const score = calculateMatchScore(zName, p.name);
    if (score < FUZZY_MIN) continue;
    const rank = score * 0.5 + getSimilarity(k, key(p.name)) * 0.5;
    if (rank > bestRank) {
      bestRank = rank;
      best = p;
    }
  }
  if (best) return { product: best, confident: false, suggestion: best.name };
  return { product: null, confident: false, suggestion: null };
}

/**
 * Хоёр бие даасан уншилтыг шалгаж шийдвэр гаргана.
 * retake: юу ч хадгалахгүй. no_lines: гараар оруулна. ok: итгэлтэй мөрийг шууд, бусдыг ажилтнаас асууна.
 */
export function evaluateZReads(
  a: ZRead | null,
  b: ZRead | null,
  products: ZProduct[],
  learned: ZLearned[],
): ZDecision {
  if (!a || !b) return { kind: "retake", reason: "unreadable" };
  if (!a.readable || !b.readable || a.cut_off || b.cut_off) return { kind: "retake", reason: "unreadable" };
  const aLines = a.has_item_lines && a.lines.length > 0;
  const bLines = b.has_item_lines && b.lines.length > 0;
  if (!aLines && !bLines) return { kind: "no_lines" };
  if (aLines !== bLines) return { kind: "retake", reason: "reads_disagree" };
  if (a.report_total === null || b.report_total === null) return { kind: "retake", reason: "no_total" };
  if (Math.abs(a.report_total - b.report_total) > TOTAL_TOLERANCE) return { kind: "retake", reason: "totals_disagree" };
  const total = a.report_total;

  // Нийт дүн: бүх мөрөнд дүн байвал нийлбэр нь Z нийт дүнтэй тэнцүү байх ёстой.
  const allAmounts = a.lines.every((l) => l.amount !== null && l.amount !== undefined);
  if (allAmounts) {
    const sum = a.lines.reduce((s, l) => s + (l.amount as number), 0);
    if (Math.abs(sum - total) > TOTAL_TOLERANCE) return { kind: "retake", reason: "sum_mismatch" };
  }
  // Нийт ширхэг: Z дээр байвал тоонуудын нийлбэр тэнцүү байх ёстой.
  const countTotal = a.item_count_total ?? null;
  if (countTotal !== null) {
    if (b.item_count_total !== null && b.item_count_total !== undefined && b.item_count_total !== countTotal) {
      return { kind: "retake", reason: "count_disagree" };
    }
    const qtySum = a.lines.reduce((s, l) => s + l.qty, 0);
    if (Math.abs(qtySum - countTotal) > 0.001) return { kind: "retake", reason: "count_mismatch" };
  }

  const bByKey = new Map<string, ZLine[]>();
  for (const l of b.lines) {
    const k = key(l.name);
    bByKey.set(k, [...(bByKey.get(k) || []), l]);
  }

  const confident: ZSaveLine[] = [];
  const uncertain: ZUncertainLine[] = [];
  let computedSum = 0;
  let computable = true;

  a.lines.forEach((line, idx) => {
    const reasons: string[] = [];
    const k = key(line.name);
    const pool = bByKey.get(k) || [];
    const twinAt = pool.findIndex(
      (x) => close(x.qty, line.qty, 0) && close(x.amount, line.amount, LINE_TOLERANCE),
    );
    if (twinAt >= 0) pool.splice(twinAt, 1);
    else {
      const other = pool.shift();
      reasons.push(
        other
          ? "Хоёр уншилт зөрсөн (" + line.qty + " ш / " + other.qty + " ш)"
          : "Хоёр уншилт зөрсөн",
      );
    }

    if (!Number.isInteger(line.qty) || line.qty <= 0) reasons.push("Тоо ширхэг эргэлзээтэй");
    const amount = line.amount ?? null;
    const unitPrice = line.unit_price ?? null;
    if (unitPrice !== null && amount !== null && Math.abs(line.qty * unitPrice - amount) > LINE_TOLERANCE) {
      reasons.push("Тоо × үнэ нь дүнтэй таарахгүй");
    }

    const m = matchProduct(line.name, products, learned);
    const menuPrice = m.product ? Number(m.product.selling_price) || 0 : null;
    if (!m.product) reasons.push("Цэснээс олдсонгүй");
    else if (!m.confident) reasons.push("Нэр яг таарахгүй");

    const linePrice = unitPrice ?? (amount !== null && line.qty > 0 ? amount / line.qty : null);
    if (m.product && menuPrice && linePrice !== null && Math.abs(linePrice - menuPrice) > LINE_TOLERANCE) {
      reasons.push("Цэсний үнээс өөр");
    }

    const revenue = amount ?? (m.product && menuPrice ? line.qty * menuPrice : null);
    if (revenue === null) computable = false;
    else computedSum += revenue;

    if (reasons.length === 0 && m.product && revenue !== null) {
      confident.push({ zName: line.name, productName: m.product.name, qty: line.qty, revenue });
    } else {
      uncertain.push({
        key: "a" + idx,
        zName: line.name,
        qty: line.qty,
        amount,
        unitPrice,
        suggestion: m.suggestion,
        menuPrice: menuPrice || null,
        reasons,
      });
    }
  });

  // Хоёр дахь уншилтад л гарсан мөр: асууна.
  let extra = 0;
  for (const rest of bByKey.values()) {
    for (const line of rest) {
      const m = matchProduct(line.name, products, learned);
      uncertain.push({
        key: "b" + extra++,
        zName: line.name,
        qty: line.qty,
        amount: line.amount ?? null,
        unitPrice: line.unit_price ?? null,
        suggestion: m.suggestion,
        menuPrice: m.product ? Number(m.product.selling_price) || null : null,
        reasons: ["Хоёр уншилт зөрсөн"],
      });
    }
  }

  // Дүнгүй мөртэй үед цэсний үнээр бодсон нийлбэр Z нийттэй таарахгүй бол бүгдийг асууна.
  if (!allAmounts && (!computable || Math.abs(computedSum - total) > TOTAL_TOLERANCE)) {
    for (const c of confident.splice(0)) {
      const p = products.find((x) => x.name === c.productName);
      uncertain.push({
        key: "c" + uncertain.length,
        zName: c.zName,
        qty: c.qty,
        amount: null,
        unitPrice: null,
        suggestion: c.productName,
        menuPrice: p ? Number(p.selling_price) || null : null,
        reasons: ["Нийт дүнтэй тулгаж чадсангүй"],
      });
    }
  }

  return { kind: "ok", total, confident, uncertain, lines: a.lines };
}

/** Z мөрийн нэгж үнэ: уншсан үнэ, эсвэл дүн ÷ тоо. */
export function zLineUnitPrice(u: { unitPrice?: number | null; amount?: number | null; qty: number }): number | null {
  if (u.unitPrice !== null && u.unitPrice !== undefined) return u.unitPrice;
  return u.amount !== null && u.amount !== undefined && u.qty > 0 ? Math.round(u.amount / u.qty) : null;
}

/**
 * Бөөнөөр батлахад аюулгүй мөр үү: Z нэр нь санал болгосон цэсний нэртэй яг ижил (том жижиг үсэг,
 * зай, хаалт зэргийг үл тооцно), шалтгаан нь зөвхөн «Цэсний үнээс өөр».
 * Таамагласан нэр («Нэр яг таарахгүй»), олдоогүй, уншилт зөрсөн мөр хэзээ ч орохгүй.
 */
export function isExactNameReviewLine(u: ZUncertainLine): boolean {
  const reasons = Array.isArray(u.reasons) ? u.reasons : [];
  if (!reasons.length || !reasons.every((r) => r === "Цэсний үнээс өөр")) return false;
  if (!u.suggestion) return false;
  const k = sanitizeName(String(u.zName || ""));
  if (!k || k !== sanitizeName(String(u.suggestion))) return false;
  return Number.isInteger(u.qty) && u.qty > 0;
}

/** Хадгалсан нэрээр (learned_menus) автоматаар таарсан мөр: итгэлтэй хадгалагдсан, Z нэр нь цэсний нэрээс өөр. */
export type ZAliasMatch = { posName: string; matchedName: string; qty: number; revenue: number };

export function aliasMatchesOf(confident: ZSaveLine[]): ZAliasMatch[] {
  return (confident || [])
    .filter((c) => c.zName && sanitizeName(c.zName) !== sanitizeName(c.productName))
    .map((c) => ({ posName: c.zName, matchedName: c.productName, qty: c.qty, revenue: c.revenue }));
}

/** Ажилтны сонгосон мөрийн орлого: Z дүн байвал түүнийг, үгүй бол тоо × цэсний үнэ. */
export function pickRevenue(qty: number, amount: number | null, menuPrice: number | null): number {
  if (amount !== null && amount !== undefined && Number.isFinite(amount)) return amount;
  return Math.round(qty * (menuPrice || 0));
}

/** Хадгалсан борлуулалтын огноо: ээлжийн бизнесийн өдрийн УБ 12:00. */
export function businessDateIso(day: string): string {
  return new Date(day + "T12:00:00+08:00").toISOString();
}

/** Z зургийн хажуудах уншилтын JSON файлын зам. */
export function zSidecarPath(imagePath: string): string {
  return imagePath.replace(/\.[a-z0-9]+$/i, "") + ".z.json";
}

// ===== Нэг өдрийн хоёр дахь Z тайлан =====

export type ZCompareLine = { name: string; qty: number; amount?: number | null };
export type ZCompareRead = { lines: ZCompareLine[]; total: number | null };

export type ZSecondDecision =
  | { kind: "duplicate" }
  | { kind: "review"; reason: "cumulative" | "different" | "no_saved_reading" | "unclear"; suggested: ZSaveLine[] };

export const Z_SECOND_MSG = {
  duplicate: "Энэ Z тайлан өмнө нь бүртгэгдсэн тул дахин хадгалсангүй.",
  review: "Энэ өдрийн борлуулалт өмнө нь орсон тул Z тайланг эзний шалгалтад үлдээлээ.",
  cumulative: "Хоёр дахь Z тайлан өдрийн нийлбэр байж магадгүй. Зөвхөн зөрүүг нь эзэн шалгана.",
  noSaved: "Энэ өдрийн борлуулалт өөр замаар орсон тул Z тайланг эзний шалгалтад үлдээлээ.",
} as const;

function sumLines(lines: ZCompareLine[]): Map<string, { name: string; qty: number; amount: number | null }> {
  const map = new Map<string, { name: string; qty: number; amount: number | null }>();
  for (const l of lines || []) {
    const k = key(String(l?.name || ""));
    if (!k) continue;
    const prev = map.get(k);
    const amount = l.amount === null || l.amount === undefined || !Number.isFinite(Number(l.amount)) ? null : Number(l.amount);
    if (!prev) map.set(k, { name: String(l.name), qty: Number(l.qty) || 0, amount });
    else {
      prev.qty += Number(l.qty) || 0;
      prev.amount = prev.amount === null || amount === null ? null : prev.amount + amount;
    }
  }
  return map;
}

/**
 * Хоёр дахь Z тайланг эхний хадгалсан уншилттай тулгана.
 * Ижил баримт: мөр бүрийн нэр (цэвэрлэсэн) ба тоо ижил, нийт дүн 10₮ дотор ижил, мөрийн дүн байвал 1₮ дотор ижил.
 * Өдрийн нийлбэр: нийт дүн нь эхнийхээс их, эхний мөр бүр хоёр дахид байгаа, тоо бүр эхнийхээс багагүй,
 * дор хаяж нэг тоо их. Зөрүү = хоёр дахь − эхний (тоогоор).
 * Бусад, эргэлзээтэй тохиолдол, хадгалсан уншилтгүй бол эзний шалгалт.
 */
export function compareSecondZ(
  first: ZCompareRead | null,
  second: ZCompareRead,
  secondLines: ZSaveLine[],
): ZSecondDecision {
  if (!first || !first.lines?.length || first.total === null || first.total === undefined) {
    return { kind: "review", reason: "no_saved_reading", suggested: [] };
  }
  if (!second.lines?.length || second.total === null || second.total === undefined) {
    return { kind: "review", reason: "unclear", suggested: [] };
  }
  const a = sumLines(first.lines);
  const b = sumLines(second.lines);
  const totalsSame = Math.abs(first.total - second.total) <= TOTAL_TOLERANCE;

  let same = totalsSame && a.size === b.size;
  if (same) {
    for (const [k, fa] of a) {
      const sb = b.get(k);
      if (!sb || sb.qty !== fa.qty) {
        same = false;
        break;
      }
      if (fa.amount !== null && sb.amount !== null && Math.abs(fa.amount - sb.amount) > LINE_TOLERANCE) {
        same = false;
        break;
      }
    }
  }
  if (same) return { kind: "duplicate" };

  let cumulative = second.total > first.total + TOTAL_TOLERANCE;
  let grew = false;
  if (cumulative) {
    for (const [k, fa] of a) {
      const sb = b.get(k);
      if (!sb || sb.qty < fa.qty) {
        cumulative = false;
        break;
      }
      if (sb.qty > fa.qty) grew = true;
    }
    for (const [k, sb] of b) if (!a.has(k) && sb.qty > 0) grew = true;
  }
  if (cumulative && grew) {
    // Зөрүүг хоёр дахь уншилтын хадгалах мөрүүдээс тоогоор гаргана.
    const remaining = new Map<string, number>();
    for (const [k, fa] of a) remaining.set(k, fa.qty);
    const suggested: ZSaveLine[] = [];
    for (const line of secondLines || []) {
      const k = key(line.zName);
      const used = remaining.get(k) || 0;
      const take = Math.min(used, line.qty);
      remaining.set(k, used - take);
      const diff = line.qty - take;
      if (diff > 0) {
        const unit = line.qty > 0 ? line.revenue / line.qty : 0;
        suggested.push({ ...line, qty: diff, revenue: Math.round(unit * diff * 100) / 100 });
      }
    }
    return { kind: "review", reason: "cumulative", suggested };
  }
  return { kind: "review", reason: totalsSame ? "unclear" : "different", suggested: [] };
}

/**
 * Тухайн өдрийн бусад бүх уншилттай тулгана (хадгалсан, хэсэгчилсэн, шалгалтад үлдсэн, давхардсан).
 * Аль нэгтэй нь ижил баримт бол давхардал. Зөрүүг зөвхөн хадгалсан мөртэй өөр уншилт яг нэг байвал санал болгоно;
 * олон бол «unclear», зөрүүгүй. Бусад уншилт байхгүй бол хадгалсан уншилтгүй гэж үзнэ.
 */
export function compareAgainstDayReadings(
  others: { read: ZCompareRead; hasSavedLines: boolean }[],
  second: ZCompareRead,
  secondLines: ZSaveLine[],
): ZSecondDecision {
  const withLines = (others || []).filter((o) => o.read && Array.isArray(o.read.lines) && o.read.lines.length);
  if (!withLines.length) return { kind: "review", reason: "no_saved_reading", suggested: [] };
  const results = withLines.map((o) => compareSecondZ(o.read, second, secondLines));
  if (results.some((r) => r.kind === "duplicate")) return { kind: "duplicate" };
  const savedOnes = withLines.filter((o) => o.hasSavedLines);
  if (savedOnes.length !== 1) return { kind: "review", reason: savedOnes.length === 0 ? "no_saved_reading" : "unclear", suggested: [] };
  return compareSecondZ(savedOnes[0].read, second, secondLines);
}
