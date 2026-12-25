import { stretchLines } from "@/lib/countStretch";
import { dashboardItemFactsText, gradeFactLines, gradeGuide, itemVarianceFacts, type GradeGuideInput } from "@/lib/gradeGuide";
import { dashboardTrust, overviewStatusBlock, purchasePctLabel, STATUS_LABEL, normalizeStatus } from "@/lib/honestDashboard";
import { itemDisplayName, localizedItemName } from "@/lib/itemDisplayName";
import { ebitText, grossProfitText, netProfitText, profitMissingNotes, taxText } from "@/lib/profitLock";

export type GradeRow = GradeGuideInput & {
  name?: string;
  unit_price?: number;
  price?: number;
  status?: string;
  purchase_value?: number | null;
  actual_money?: number | null;
  reasons?: string[];
};

function money(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const rounded = Math.round(Number(value));
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded.toLocaleString("en-US")}₮`;
}

function qty(value: number | null | undefined, unitText = "") {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const rounded = Math.round((Number(value) || 0) * 1000) / 1000;
  const n = Math.abs(rounded - Math.round(rounded)) < 1e-9 ? String(Math.round(rounded)) : String(rounded);
  return `${n}${unitText}`;
}

export function unexplainedMoney(row: GradeRow) {
  const v = itemVarianceFacts(row);
  if (v.unexplainedQty == null) return null;
  const price = Number(row.unit_price || row.price || 0);
  if (!(price > 0)) return null;
  return v.unexplainedQty * price;
}

export function itemReasonsLine(row: GradeRow): string {
  return (row.reasons || [])
    .filter((reason) => !(row.measured_from && String(reason).startsWith("Хэмжсэн:")))
    .join(". ");
}

/** Самбарын «Худалдан авалт …₮» мөртэй ижил өгүүлбэр. */
export function itemPurchaseLine(row: GradeRow): string {
  const purchase = `Худалдан авалт ${Math.round(Number(row.purchase_value || 0)).toLocaleString("en-US")}₮`;
  if (row.measured_from) {
    const actual = Number(row.actual_money);
    const actualText = Number.isFinite(actual) ? Math.round(actual).toLocaleString("en-US") : "—";
    return `${purchase}. Хэмжсэн хугацааны бодит өртөг ${actualText}₮.`;
  }
  if (row.gap_money == null) return `${purchase}. Өртөгт оруулаагүй.`;
  return `${purchase}. Зөрүү ${money(Number(row.gap_money))}.`;
}

/** Самбарын барааны картыг сервер дээр бэлэн текст болгоно. Загварчлалгүй, тоо таамаглахгүй. */
export function renderItemFactsBlock(row: GradeRow): string {
  const name = String(row?.name || "").trim() || "Нэргүй бараа";
  const status = STATUS_LABEL[normalizeStatus(row?.status)];
  const v = itemVarianceFacts(row);
  const unitText = v.unitText;
  const unexplainedMnt = unexplainedMoney(row);
  const guide = gradeGuide(row);
  const lines = [
    `${name} (${status})`,
    itemReasonsLine(row),
    itemPurchaseLine(row),
    dashboardItemFactsText(row),
  ];
  if (v.unexplainedQty != null && v.unexplainedQty > 0.05 && unexplainedMnt != null) {
    const extra = `Тайлбаргүй зөрүү ${qty(v.unexplainedQty, unitText)} / ${money(unexplainedMnt)}.`;
    const joined = lines.join("\n");
    if (!joined.includes(String(Math.round(Math.abs(unexplainedMnt))))) lines.push(extra);
  }
  // «1\\.» нь markdown жагсаалт болж дугаар нь алга болохоос сэргийлнэ.
  for (let i = 0; i < guide.steps.length; i++) {
    lines.push(`${i + 1}\\. ${guide.steps[i]}`);
  }
  // Хоосон мөрөөр тусгаарлаж, чатад мөр бүр тусдаа харагдана.
  return lines.filter((line) => Boolean(line && String(line).trim())).join("\n\n");
}

/**
 * Нэг барааны зөвлөмжийг нэг богино өгүүлбэрт үлдээнэ.
 * Тоо, самбарын нийт дүн, бизнесийн өргөн мэдэгдэл хасна.
 */
export function sanitizeItemAdvice(modelText: string): string {
  const raw = String(modelText || "").replace(/\n{2,}/g, "\n").trim();
  if (!raw) return "";
  if (/бизнес|үрэлгэн|компани|байгууллага|нийт дүн|самбарын тоо/i.test(raw)) return "";
  const first = raw.match(/^[^\n.?!]+[.?!]?/);
  const s = (first ? first[0] : raw.split("\n")[0] || "").trim();
  if (!s) return "";
  if (/[0-9]/.test(s.replace(/₮/g, ""))) return "";
  if (s.length > 180) return "";
  return s;
}

/** Нэг барааны хариултаас самбарын нийт дүн, бүх барааны мөрийг хасна. */
export function stripAllItemBoardTotals(modelText: string): string {
  return String(modelText || "")
    .split("\n")
    .filter((line) => {
      const t = line.toLowerCase();
      if (/самбарын тоо/.test(t)) return false;
      if (/баталгаажсан барааны/.test(t)) return false;
      if (/^орлого\s*:/.test(t)) return false;
      if (/өртөг \(баталгаажсан/.test(t)) return false;
      if (/өртөг \(ашгийн тооцоонд/.test(t)) return false;
      if (/^бохир ашиг\s*:/.test(t)) return false;
      if (/бараа тус бүрийн тоо/.test(t)) return false;
      if (/худалдан авалтын үнийн дүнгийн хувь/.test(t)) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mnt(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? `${Math.round(n).toLocaleString("en-US")} ₮` : "—";
}

/** Ашгийн картуудтай ижил өртөг (est_cogs). Зөвхөн баталгаажсан 0 ₮-ийг өртөг гэж харуулахгүй. */
export function cogsFactLine(fin: any): string {
  const est = Number(fin?.est_cogs) || 0;
  const actual = Number(fin?.actual_cogs) || 0;
  if (est - actual > 0.5) {
    return `Өртөг (ашгийн тооцоонд ашигладаг, баталгаажаагүй, жороор тооцсон): ${mnt(est)}`;
  }
  return `Өртөг (ашгийн тооцоонд ашигладаг): ${mnt(est)}`;
}

/** Санхүүгийн табтай ижил ашиг (financial_ladder). Баталгаажаагүй бараа орсон бол тооцоо гэж тэмдэглэнэ. */
export function profitFactLine(fin: any): string {
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const est = Number(fin?.est_cogs) || 0;
  const actual = Number(fin?.actual_cogs) || 0;
  const tag = est - actual > 0.5 ? " (тооцоо, баталгаажаагүй бараа орсон)" : "";
  const gross = n(fin?.gross_profit);
  const net = n(fin?.net_profit);
  if (gross == null || net == null) return "Цэвэр ашиг: —";
  const scaleTag = fin?.fixed_cost_label ? ` (тогтмол зардал, элэгдэл: ${fin.fixed_cost_label})` : "";
  const ebit = n(fin?.ebit);
  const tax = n(fin?.tax);
  const taxPct = n(fin?.tax_pct);
  const ebitPart = ebit != null ? `; Татварын өмнөх ашиг: ${mnt(ebit)}` : "";
  const taxPart = tax != null ? `; Татвар${taxPct != null ? ` (${taxPct}%)` : ""}: ${taxText(fin, mnt(tax))}` : "";
  const notes = profitMissingNotes(fin);
  const notePart = notes.length > 0 ? `; ${notes.join(" ")}` : "";
  return `Бохир ашиг: ${grossProfitText(fin, mnt(gross))}${tag}; OPEX: ${mnt(fin?.opex)}${scaleTag}${ebitPart ? `; Татварын өмнөх ашиг: ${ebitText(fin, mnt(ebit))}` : ""}${taxPart}; Цэвэр ашиг (татварын дараа, санхүүгийн табтай ижил): ${netProfitText(fin, mnt(net))}${tag}${notePart}`;
}

/** Хугацааны баталгаажсан нийт дүн + барааны мөр. Шар мөрийг нийт дүнгээс 0 гэж үзэхгүй. */
export function renderOverviewFactsBlock(data: any, label: string): string {
  const fin = data?.financial_ladder || {};
  const board = dashboardTrust({
    grades: data?.grades,
    data_trust: data?.data_trust || fin.data_trust,
  });
  const waste = Number(data?.total_waste_loss);
  const unexplained = Number(data?.total_unexplained_waste);
  const lines = [
    `Самбарын тоо (${label}, Asia/Ulaanbaatar)`,
    `Орлого: ${mnt(fin.revenue)}`,
    cogsFactLine(fin),
    profitFactLine(fin),
    `Баталгаажсан барааны цэвэр зөрүү: ${mnt(fin.verified_gap)}`,
    `Баталгаажсан барааны хаягдлын алдагдал (шар болон дутуу мөр ороогүй, төгрөг): ${Number.isFinite(waste) ? mnt(waste) : "—"}`,
    `Баталгаажсан барааны тайлбаргүй зөрүү (шар болон дутуу мөр ороогүй, төгрөг): ${Number.isFinite(unexplained) ? mnt(unexplained) : "—"}`,
    overviewStatusBlock(board),
    `Худалдан авалтын үнийн дүнгийн хувь: ${purchasePctLabel(board.summary)}`,
    "Бараа тус бүрийн тоо (самбарын картай ижил):",
    gradeFactLines(data?.grades || []),
    ...stretchLines(data?.stretch_gaps),
  ];
  return lines.filter(Boolean).join("\n");
}

function adviceItemName(row: GradeRow) {
  const raw = String(row?.name || "").trim();
  return (localizedItemName(raw, "mn") || itemDisplayName(raw) || raw).trim();
}

function adviceNameList(names: string[]) {
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} болон бусад ${rest} бараа`;
  if (shown.length <= 1) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} болон ${shown[shown.length - 1]}`;
}

/** Самбарын төлөвөөс шууд бүтээсэн зөвлөмж. Загварчлалгүй, тоо зохиохгүй, бараагаа нэрлэнэ. */
export function overviewAdviceLine(grades: GradeRow[] = []): string {
  const rows = (grades || []).filter((row) => String(row?.name || "").trim());
  if (rows.length === 0) return "Зөвлөмж: Энэ хугацаанд барааны өгөгдөл алга. Эхлээд таблет дээр тооллого хий.";
  const missing = rows.filter((row) => normalizeStatus(row.status) === "Missing").map(adviceItemName);
  const check = rows.filter((row) => normalizeStatus(row.status) === "Check" && !row.stretch_only).map(adviceItemName);
  const parts: string[] = [];
  if (missing.length) parts.push(`${adviceNameList(missing)} барааны тооллогыг таблет дээр хийж, дутуу тоог гүйцээ.`);
  if (check.length) parts.push(`${adviceNameList(check)} барааны тайлбаргүй зөрүүг хаягдлын бүртгэлтэй тулгаж шалга.`);
  if (parts.length === 0) parts.push("Бүх бараа баталгаажсан. Хаягдлаа өдөр бүр бүртгэсээр бай.");
  return `Зөвлөмж: ${parts.join(" ")}`;
}

function gradeMatchKeys(name: string): string[] {
  const raw = String(name || "").trim();
  if (!raw) return [];
  const keys = [raw, itemDisplayName(raw), localizedItemName(raw, "mn"), localizedItemName(raw, "en")];
  const bracket = raw.match(/^(.*?)\s*\((.*?)\)\s*$/);
  if (bracket) keys.push(bracket[1], bracket[2]);
  return [...new Set(keys.map((key) => key.trim().toLowerCase()).filter((key) => key.length >= 2))]
    .sort((a, b) => b.length - a.length);
}

export function findNamedGrade(grades: GradeRow[] = [], userMessage: string): GradeRow | null {
  const text = String(userMessage || "").toLowerCase();
  if (!text) return null;
  let best: { row: GradeRow; len: number } | null = null;
  for (const row of grades || []) {
    for (const key of gradeMatchKeys(String(row?.name || ""))) {
      if (text.includes(key) && (!best || key.length > best.len)) best = { row, len: key.length };
    }
  }
  return best?.row || null;
}

export function isGradeStatusQuestion(text: string) {
  const t = String(text || "").toLowerCase();
  return /шалгах|тайлбаргүй|тооны зөрүү|яагаад шар|мянгэн зөрүү|мөнгөн зөрүү/.test(t);
}

function normalizeNumberToken(raw: string) {
  const s = String(raw || "").replace(/[₮\s]/gi, "").replace(/,/g, "");
  const n = Number(s.replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? String(Math.round(n)) : "";
}

export function officialNumberTokens(text: string): Set<string> {
  const found = new Set<string>();
  const matches = String(text || "").match(/[+-]?\d[\d\s,]*\.?\d*/g) || [];
  for (const m of matches) {
    const n = normalizeNumberToken(m);
    if (n) found.add(n);
  }
  return found;
}

/**
 * Моделийн тоотой мөрийг самбарын блоктой зөрсөн үед хасна.
 * Зөвхөн зөвлөмж үлдэнэ. Тоо дахин бичихийг зөвшөөрөхгүй.
 */
export function stripContradictingNumberLines(
  modelText: string,
  officialText: string,
  itemName?: string,
): string {
  const official = officialNumberTokens(officialText);
  const item = String(itemName || "").trim().toLowerCase();
  return String(modelText || "")
    .split("\n")
    .filter((line) => {
      const tokens = officialNumberTokens(line);
      if (tokens.size === 0) return true;
      const talksAboutItem = !item || line.toLowerCase().includes(item) || /хаягдал|тайлбаргүй|зөрүү|мл|₮|эхлэх|эцсийн|муудсан|асгарсан|алдаа|туршилт/.test(line.toLowerCase());
      if (!talksAboutItem) return true;
      for (const token of tokens) {
        if (!official.has(token)) return false;
      }
      // Самбартай ижил тоо ч моделийн дахин бичилт хэрэггүй.
      return false;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const INTERNAL_MARKERS = [
  "Самбарын тоо",
  "Энэ жагсаалтаас тоол",
  "Статусыг битгий өөрчил",
  "INTERNAL DASHBOARD CONTEXT",
  "самбарын картай ижил",
];

function leakKey(line: string) {
  return line.replace(/^\s*(?:[-*•]|\d+[\\]?\.)\s*/, "").replace(/\s+/g, " ").trim();
}

/** Загвар дотоод контекстийн блокыг хуулж бичвэл тэр мөрүүдийг хасна. Хоосон болвол богино орлох өгүүлбэр. */
export function stripInternalContextLeak(modelText: string, officialText: string): string {
  const officialLines = new Set(
    String(officialText || "").split("\n").map(leakKey).filter((line) => line.length >= 12),
  );
  const kept = String(modelText || "")
    .split("\n")
    .filter((line) => {
      if (INTERNAL_MARKERS.some((marker) => line.includes(marker))) return false;
      const key = leakKey(line);
      return !(key.length >= 12 && officialLines.has(key));
    });
  const out = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out || "Энэ хугацааны хариултыг одоогоор бэлдэж чадсангүй. Асуултаа дахин илгээнэ үү.";
}
