import { getCachedAnalytics } from "@/lib/analyticsCache";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import type { OverviewPeriod } from "@/lib/overviewPeriod";
import { stretchLines } from "@/lib/countStretch";
import { ebitText, grossProfitText, netProfitText, profitMissingNotes, taxText } from "@/lib/profitLock";

/** «санхүүгийн тойм», «сарын тойм», «ашиг хэд», «цэвэр ашиг», «орлого зарлага» гэх мэт санхүүгийн хураангуй асуулт. */
export function isFinanceSummaryQuestion(text: string): boolean {
  const t = String(text || "").toLowerCase();
  if (/тайлбаргүй|хүнсний\s*бус|\bopex\b|задаргаа/.test(t)) return false;
  return /санхүүгийн\s*(тойм|дүн|байдал|тайлан)|сарын\s*тойм|санхүү\s*тойм|цэвэр\s*ашиг|бохир\s*ашиг|ашиг\s*(хэд|ямар|хэр)|орлого\s*(болон\s*)?зарлага|ашиг\s*алдагдал/.test(t);
}

const FINANCE_ANSWER_MARK = "Санхүүгийн товч (Санхүүгийн Самбартай ижил)";
const LABEL_DATES_RE = /(\d{4}-\d{2}-\d{2})\s*–\s*(\d{4}-\d{2}-\d{2})|\((\d{4}-\d{2}-\d{2})\)/;

export function isFinanceSummaryAnswer(text: string): boolean {
  return String(text || "").includes(FINANCE_ANSWER_MARK);
}

/** Өмнөх санхүүгийн хариултын эхний мөрөөс (хугацааны гарчиг) хугацааг сэргээнэ. */
export function periodFromFinanceAnswer(text: string): OverviewPeriod | null {
  const label = String(text || "").split("\n")[0].trim();
  const m = label.match(LABEL_DATES_RE);
  if (!m) return null;
  return { startDay: m[1] || m[3], endDay: m[2] || m[3], label, source: "named" };
}

function mnt(value: unknown) {
  const n = Number(value);
  return value != null && Number.isFinite(n) ? `${Math.round(n).toLocaleString("en-US")} ₮` : "—";
}

/** Дээрх хариултын текстийг самбарын өгөгдлөөс бүтээнэ. Өртөг, жор дутуу бол ашгийг «—» гэж, дутууг нь бичнэ. */
export function formatFinanceSummaryAnswer(data: any, label: string): string {
  const fin = data?.financial_ladder || {};
  const tax = data?.tax_summary || {};
  const verified = Number(data?.data_trust?.verified ?? fin.verified_count) || 0;
  const total = Number(data?.data_trust?.total);
  const unverifiedTheo = Number(fin.unverified_theo) || 0;

  let cogsNote = "";
  if (unverifiedTheo > 0) {
    const count = Number.isFinite(total) && total > 0 ? `, ${verified} / ${total} бараа баталгаажсан` : "";
    cogsNote = ` (жороор тооцсон онолын өртөг орсон${count})`;
  }
  // «(ашгаас)» / «(орлогоос)» нь 1%-ийн хоёр сонголтыг ялгадаг тул хаалтыг хасахгүй.
  const taxMode = String(tax.tax_mode || "").trim();

  return [
    label,
    "",
    `${FINANCE_ANSWER_MARK}:`,
    `- Орлого: ${mnt(fin.revenue)}`,
    `- Борлуулсан бүтээгдэхүүний өртөг: ${mnt(fin.est_cogs)}${cogsNote}`,
    `- Бохир ашиг: ${grossProfitText(fin, mnt(fin.gross_profit))}`,
    `- Үйл ажиллагааны зардал (OPEX): ${mnt(fin.opex)}${fin.fixed_cost_label ? ` (тогтмол зардал, элэгдэл: ${fin.fixed_cost_label})` : ""}`,
    `- Татварын өмнөх ашиг: ${ebitText(fin, mnt(fin.ebit))}`,
    `- Татвар${taxMode ? ` (${taxMode})` : ""}: ${taxText(fin, mnt(tax.active_tax_amount))}`,
    `- Цэвэр ашиг: ${netProfitText(fin, mnt(fin.net_profit))}`,
    ...profitMissingNotes(fin).map((note) => `- ${note}`),
    ...stretchLines(data?.stretch_gaps, 5),
  ].join("\n");
}

/** Санхүүгийн Самбарын шатлалтай (financial_ladder) ижил тоогоор шууд хариулна. Тоо зохиохгүй. */
export async function buildFinanceSummaryAnswer(clientId: string, period: OverviewPeriod): Promise<string> {
  const { label } = period;
  try {
    const data: any = await getCachedAnalytics(clientId, ubDayStartIso(period.startDay), ubDayEndIso(period.endDay));
    return formatFinanceSummaryAnswer(data, label);
  } catch (err) {
    console.error("[finance summary answer]", err);
    return `${label}\n\nСанхүүгийн тоог одоогоор татаж чадсангүй: —.`;
  }
}
