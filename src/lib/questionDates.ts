import { addDaysStr, ubDay } from "./ubDate";

export type QuestionDates = { startDay: string; endDay: string; kind: "day" | "range" };

const L = "а-яёөүa-z";
const DAY_SUFFIX = "(?:-?\s*(?:нд|ны|ний|ны\s*өдөр|ний\s*өдөр|өдөр|nd|nii|niy|ny))";
const UNIT_AFTER = /^\s*(?:₮|%|л|мл|гр|кг|г|ш|litre|liter|l|ml|g|gr|kg|mnt|төг|төгрөг|мянга|k)(?![а-яёөүa-z])/;

/** Латин үсгээр бичсэн өдрийн үгсийг кирилл болгоно (зөвхөн бүтэн үг). */
const LATIN_WORDS: Array<[RegExp, string]> = [
  [/\b(?:unuudur|unoodor|unudur|onoodor)\b/g, "өнөөдөр"],
  [/\b(?:uchigdur|ochigdor|uchigdor|ochigdur|utsigdur)\b/g, "өчигдөр"],
  [/\b(?:urjigdar|urjigdur|urjidar)\b/g, "уржигдар"],
];

export function normalizeLatinDays(t: string) {
  let out = t;
  for (const [re, word] of LATIN_WORDS) out = out.replace(re, word);
  return out;
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function ymd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Жилгүй сар/өдөр: өнөөдрөөс хойш биш хамгийн сүүлийн тэр өдөр. */
function recentMonthDay(month: number, day: number, today: string): string | null {
  const y = Number(today.slice(0, 4));
  for (let year = y; year >= y - 8; year -= 1) {
    const d = ymd(year, month, day);
    if (d && d <= today) return d;
  }
  return null;
}

function dashboardMonth(dashboardStart?: string | null, dashboardEnd?: string | null): { year: number; month: number } | null {
  const raw = String(dashboardStart || dashboardEnd || "").trim();
  if (!raw) return null;
  const day = ubDay(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) };
}

/** Зөвхөн өдөр: самбарын сонгосон сарын тэр өдөр, үгүй бол өнөөдрөөс хойш биш хамгийн сүүлийн тэр өдөр. */
function recentDayOnly(day: number, today: string, dash: { year: number; month: number } | null): string | null {
  if (day < 1 || day > 31) return null;
  if (dash) return ymd(dash.year, dash.month, day);
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const same = ymd(y, m, day);
  if (same && same <= today) return same;
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  return ymd(prev.y, prev.m, day);
}

function blockedAfter(t: string, end: number) {
  return UNIT_AFTER.test(t.slice(end));
}

type Hit = { index: number; end: number; startDay: string; endDay: string };

function pushHit(hits: Hit[], hit: Hit) {
  if (hits.some((h) => hit.index < h.end && hit.end > h.index)) return;
  hits.push(hit);
}

/**
 * Асуултад бичсэн нэг өдөр эсвэл өдрийн хүрээ.
 * Ойлгох хэлбэр: 2026-12-21, 2026.12.21, 12.21, 12/21, 12-21, 12.21 нд, 21-нд, 21ний өдөр,
 * 12 сарын 21, 12.14-12.19, 12/14–12/19, 12 сарын 14-19, 14-өөс 19, уржигдар.
 */
export function findQuestionDates(
  text: string,
  today: string,
  dashboardStart?: string | null,
  dashboardEnd?: string | null,
): QuestionDates | null {
  const t = normalizeLatinDays(String(text || "").toLowerCase());
  const dash = dashboardMonth(dashboardStart, dashboardEnd);
  const hits: Hit[] = [];

  const urj = t.search(/уржигдар/);
  if (urj >= 0) {
    const day = addDaysStr(today, -2);
    pushHit(hits, { index: urj, end: urj + 8, startDay: day, endDay: day });
  }

  // Хүрээ: 12.14-12.19, 12/14–12/19, 2026-12-14 – 2026-12-19
  const rangeFull = /(?:(20\d{2})[-./])?(?<![\d.])(\d{1,2})[./](\d{1,2})\s*[-–—]\s*(?:(20\d{2})[-./])?(\d{1,2})[./](\d{1,2})(?![\d.])/g;
  for (const m of t.matchAll(rangeFull)) {
    const a = resolveMd(m[1], Number(m[2]), Number(m[3]), today);
    const b = resolveMd(m[4], Number(m[5]), Number(m[6]), today);
    if (!a || !b) continue;
    const end = m.index! + m[0].length;
    if (blockedAfter(t, end)) continue;
    pushHit(hits, { index: m.index!, end, startDay: a <= b ? a : b, endDay: a <= b ? b : a });
  }

  // ISO хүрээ 2026-12-14-2026-12-19
  const isoRange = /(20\d{2})-(\d{1,2})-(\d{1,2})\s*[-–—]\s*(20\d{2})-(\d{1,2})-(\d{1,2})/g;
  for (const m of t.matchAll(isoRange)) {
    const a = ymd(Number(m[1]), Number(m[2]), Number(m[3]));
    const b = ymd(Number(m[4]), Number(m[5]), Number(m[6]));
    if (!a || !b) continue;
    pushHit(hits, { index: m.index!, end: m.index! + m[0].length, startDay: a <= b ? a : b, endDay: a <= b ? b : a });
  }

  // «12 сарын 14-19», «12 сарын 14-өөс 19», «12 сарын 14-нээс 19 хүртэл»
  const mnRange = /(?<!\d)(\d{1,2})\s*(?:-\s*)?(?:р\s*)?сар(?:ын|ыг)?\s*(\d{1,2})\s*(?:-\s*(?:өөс|оос|ээс|аас|нээс|ноос)?\s*|[-–—]\s*|(?:өөс|оос|ээс|аас)\s*)(\d{1,2})(?!\d)(?!\s*(?:сар|хоног))/g;
  for (const m of t.matchAll(mnRange)) {
    const month = Number(m[1]);
    const a = recentMonthDay(month, Number(m[2]), today);
    const b = recentMonthDay(month, Number(m[3]), today);
    if (!a || !b) continue;
    // Жилгүй хүрээ: эхлэл нь төгсгөлөөс хойш бол өмнөх жил.
    let start = a;
    if (start > b) start = recentMonthDay(month, Number(m[2]), addDaysStr(b, -1)) || a;
    pushHit(hits, { index: m.index!, end: m.index! + m[0].length, startDay: start <= b ? start : b, endDay: start <= b ? b : start });
  }

  // «14-өөс 19», «14-нөөс 19», «14 оос 19 хүртэл»
  const dayRange = /(?<![\d.\-/])(\d{1,2})\s*-?\s*(?:өөс|оос|ээс|аас|нээс|ноос)\s*(\d{1,2})(?!\d)(?!\s*(?:сар|хоног|цаг))/g;
  for (const m of t.matchAll(dayRange)) {
    const a = recentDayOnly(Number(m[1]), today, dash);
    const b = recentDayOnly(Number(m[2]), today, dash);
    if (!a || !b) continue;
    pushHit(hits, { index: m.index!, end: m.index! + m[0].length, startDay: a <= b ? a : b, endDay: a <= b ? b : a });
  }

  // Бүтэн огноо: 2026-12-21, 2026.12.21, 2026/12/21
  const iso = /(?<![\d.\-/])(20\d{2})[-./](\d{1,2})[-./](\d{1,2})(?![\d])/g;
  for (const m of t.matchAll(iso)) {
    const d = ymd(Number(m[1]), Number(m[2]), Number(m[3]));
    const end = m.index! + m[0].length;
    if (!d || blockedAfter(t, end)) continue;
    pushHit(hits, { index: m.index!, end, startDay: d, endDay: d });
  }

  // «12 сарын 21», «12-р сарын 21-нд», «2025 оны 12 сарын 21»
  const mnDay = /(?:(20\d{2})\s*он(?:ы|д)?\s*)?(?<!\d)(\d{1,2})\s*(?:-\s*)?(?:р\s*)?сар(?:ын|ыг|д)?\s*(\d{1,2})(?!\d)(?!\s*(?:сар|хоног))/g;
  for (const m of t.matchAll(mnDay)) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    const d = m[1] ? ymd(Number(m[1]), month, day) : recentMonthDay(month, day, today);
    const end = m.index! + m[0].length;
    if (!d || blockedAfter(t, end)) continue;
    pushHit(hits, { index: m.index!, end, startDay: d, endDay: d });
  }

  // «12.21», «12/21», «12.21 нд», «12/21-нд»
  const md = /(?<![\d.\-/])(\d{1,2})[./](\d{1,2})(?![\d]|[./]\d)/g;
  for (const m of t.matchAll(md)) {
    const d = recentMonthDay(Number(m[1]), Number(m[2]), today);
    const end = m.index! + m[0].length;
    if (!d || blockedAfter(t, end)) continue;
    // «2.5» шиг аравтын тоо: ард нь «нд» гэх мэт өдрийн залгавар байвал л огноо.
    if (m[0].includes(".") && m[2].length < 2 && !new RegExp(`^\s*${DAY_SUFFIX}`).test(t.slice(end))) continue;
    pushHit(hits, { index: m.index!, end, startDay: d, endDay: d });
  }

  // «12-21»: сар-өдөр. Эхний тоо 1–12, хоёр дахь нь өдөр. «7 хоног» биш.
  const hyphen = /(?<![\d.\-/])(\d{1,2})-(\d{1,2})(?![\d-])(?!\s*(?:сар|хоног))/g;
  for (const m of t.matchAll(hyphen)) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month < 1 || month > 12) continue;
    const d = recentMonthDay(month, day, today);
    const end = m.index! + m[0].length;
    if (!d || blockedAfter(t, end)) continue;
    pushHit(hits, { index: m.index!, end, startDay: d, endDay: d });
  }

  // «21-нд», «21ний өдөр», «21-nd»
  const dayOnly = new RegExp(`(?<![\\d.\\-/])(\\d{1,2})\\s*${DAY_SUFFIX}(?![${L}])`, "g");
  for (const m of t.matchAll(dayOnly)) {
    const d = recentDayOnly(Number(m[1]), today, dash);
    if (!d) continue;
    pushHit(hits, { index: m.index!, end: m.index! + m[0].length, startDay: d, endDay: d });
  }

  if (!hits.length) return null;
  hits.sort((a, b) => a.index - b.index);
  const first = hits[0];
  return {
    startDay: first.startDay,
    endDay: first.endDay,
    kind: first.startDay === first.endDay ? "day" : "range",
  };
}

function resolveMd(yearRaw: string | undefined, month: number, day: number, today: string) {
  if (yearRaw) return ymd(Number(yearRaw), month, day);
  return recentMonthDay(month, day, today);
}

export function questionDateLabel(found: QuestionDates, today: string): string {
  if (found.startDay === found.endDay) {
    if (found.startDay === today) return `Өнөөдөр (${found.startDay})`;
    if (found.startDay === addDaysStr(today, -1)) return `Өчигдөр (${found.startDay})`;
    if (found.startDay === addDaysStr(today, -2)) return `Уржигдар (${found.startDay})`;
    return `Өдөр (${found.startDay})`;
  }
  return `${found.startDay} – ${found.endDay}`;
}
