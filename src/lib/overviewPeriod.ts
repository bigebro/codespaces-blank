import { findQuestionDates, normalizeLatinDays, questionDateLabel } from "./questionDates";
import {
  addDaysStr,
  currentWeekBounds,
  detectRangeMode,
  monthEndDay,
  monthStartDay,
  ubDay,
  yearEndDay,
  yearStartDay,
} from "./ubDate";

export type OverviewPeriod = {
  startDay: string;
  endDay: string;
  label: string;
  source: "named" | "dashboard" | "today";
};

function period(startDay: string, endDay: string, label: string, source: OverviewPeriod["source"]): OverviewPeriod {
  return { startDay, endDay, label, source };
}

function todayPeriod(today: string, source: OverviewPeriod["source"] = "named"): OverviewPeriod {
  return period(today, today, `Өнөөдөр (${today})`, source);
}

function yesterdayPeriod(today: string): OverviewPeriod {
  const day = addDaysStr(today, -1);
  return period(day, day, `Өчигдөр (${day})`, "named");
}

function weekPeriod(today: string): OverviewPeriod {
  const { start, end } = currentWeekBounds(today);
  return period(start, end, `Энэ долоо хоног (${start} – ${end})`, "named");
}

function monthPeriod(today: string): OverviewPeriod {
  const start = monthStartDay(today);
  const end = monthEndDay(today);
  return period(start, end, `Энэ сар (${start} – ${end})`, "named");
}

function yearPeriod(year: number, today: string): OverviewPeriod {
  const start = yearStartDay(`${year}-06-01`);
  const end = yearEndDay(start);
  const title = year === Number(today.slice(0, 4)) ? "Энэ жил" : `${year} он`;
  return period(start, end, `${title} (${start} – ${end})`, "named");
}

function labelForRange(start: string, end: string, today: string): string {
  const kind = detectRangeMode(start, end);
  if (kind === "day") {
    if (start === today) return `Өнөөдөр (${start})`;
    if (start === addDaysStr(today, -1)) return `Өчигдөр (${start})`;
    return `Өдөр (${start})`;
  }
  if (kind === "week") {
    const current = currentWeekBounds(today);
    const title = start === current.start && end === current.end ? "Энэ долоо хоног" : "7 хоног";
    return `${title} (${start} – ${end})`;
  }
  if (kind === "year") {
    const y = Number(start.slice(0, 4));
    return yearPeriod(y, today).label;
  }
  const title =
    start === monthStartDay(today) && end === monthEndDay(today) ? "Энэ сар" : "Сар";
  return `${title} (${start} – ${end})`;
}

const NAMED_PERIODS: Array<{ re: RegExp; make: (today: string) => OverviewPeriod }> = [
  { re: /уржигдар|уржигдрын/, make: (today: string) => { const day = addDaysStr(today, -2); return period(day, day, `Уржигдар (${day})`, "named"); } },
  { re: /өчигдөр|өчигдрийн|yesterday/, make: yesterdayPeriod },
  { re: /энэ\s*долоо\s*хоног|энэ\s*7\s*хоног|this\s*week/, make: weekPeriod },
  { re: /энэ\s*сар|this\s*month/, make: monthPeriod },
  { re: /өнөөдөр|өнөөдрийн|\btoday\b/, make: (today) => todayPeriod(today, "named") },
  { re: /өнгөрсөн\s*жил|last\s*year|ноднин/, make: (today) => yearPeriod(Number(today.slice(0, 4)) - 1, today) },
  { re: /энэ\s*жил|this\s*year|жилийн/, make: (today) => yearPeriod(Number(today.slice(0, 4)), today) },
];

/** «2026 он», «2025 оны», «2026 онд», «2026 жил». Сартай хослосон («2026 оны 11 сар») бол сарыг түрүүлж таньдаг. */
const YEAR_NUM_RE = /(?<![\d.\-])(20\d{2})\s*(?:он(?:ы|д|оос)?|жил(?:ийн)?)(?![а-яёөүa-z])/;
const YEAR_NUM_RE_G = new RegExp(YEAR_NUM_RE.source, "g");
const YEAR_WORD_RE_G = /(?:өнгөрсөн|энэ)\s*жил(?:ийн)?/g;


/** Асуултад өчигдөр/өнөөдөр/энэ сар зэрэг нэрлэсэн хугацаа байгаа эсэх. */
export function hasNamedPeriod(text: string): boolean {
  const t = normalizeLatinDays(String(text || "").toLowerCase());
  if (NAMED_PERIODS.some((item) => item.re.test(t))) return true;
  return findQuestionDates(t, "2000-06-15") !== null;
}

/** Асуултад нэрлэсэн хугацаа байвал тэрийг, үгүй бол самбарын сонгосон хүрээг, тэр ч байхгүй бол өнөөдрийг авна. */
export function resolveOverviewPeriod(
  text: string,
  dashboardStart?: string | null,
  dashboardEnd?: string | null,
  now = new Date(),
): OverviewPeriod {
  const today = ubDay(now);
  const t = normalizeLatinDays(String(text || "").toLowerCase());
  let named: { index: number; period: OverviewPeriod } | null = null;
  for (const item of NAMED_PERIODS) {
    const match = t.match(item.re);
    if (match && match.index != null && (!named || match.index < named.index)) {
      named = { index: match.index, period: item.make(today) };
    }
  }
  if (named) return named.period;

  // Нэг өдөр эсвэл өдрийн хүрээ («12.21 нд», «12 сарын 21») сарын нэрээс («12 сар») түрүүлнэ.
  const dates = findQuestionDates(t, today, dashboardStart, dashboardEnd);
  if (dates) return period(dates.startDay, dates.endDay, questionDateLabel(dates, today), "named");

  const month = namedMonthPeriod(t, today);
  if (month) return month;

  const yearNum = t.match(YEAR_NUM_RE);
  if (yearNum) return yearPeriod(Number(yearNum[1]), today);

  const startRaw = String(dashboardStart || "").trim();
  const endRaw = String(dashboardEnd || "").trim();
  if (startRaw && endRaw) {
    const start = ubDay(startRaw);
    const end = ubDay(endRaw);
    return period(start, end, labelForRange(start, end, today), "dashboard");
  }
  if (startRaw) {
    const start = ubDay(startRaw);
    return period(start, start, labelForRange(start, start, today), "dashboard");
  }
  return todayPeriod(today, "today");
}

/** Асуултад бүтэн жил («энэ жил», «2026 он», «жилийн») нэрлэсэн бол тэр жилийг, үгүй бол null. COO/HR агентад. */
export function wholeYearFromMessage(text: string, now = new Date()): OverviewPeriod | null {
  const found = resolveOverviewPeriod(text, null, null, now);
  return found.source === "named" && detectRangeMode(found.startDay, found.endDay) === "year" ? found : null;
}

export function overviewDateLine(value: OverviewPeriod | string) {
  return typeof value === "string" ? `Өнөөдөр (${value})` : value.label;
}


function escapeRe(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Зөвхөн тусдаа гарчгийн мөр: «Өнөөдөр (YYYY-MM-DD)». Өгүүлбэр доторх «өнөөдөр»-ийг үл эмчилнэ. */
export const TODAY_HEADING_RE = /^Өнөөдөр \(\d{4}-\d{2}-\d{2}\)$/;

export function isTodayHeading(line: string) {
  return TODAY_HEADING_RE.test(String(line || "").trim());
}

/** Сонгосон хугацаа өнөөдөр биш үед моделийн давхар «Өнөөдөр (...)» гарчгийг хасна. */
export function stripStrayTodayHeadings(text: string, allowedLabel: string): string {
  const allowed = String(allowedLabel || "").trim();
  if (isTodayHeading(allowed)) return String(text ?? "");
  return String(text ?? "")
    .split("\n")
    .filter((row) => !isTodayHeading(row))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

function maybeTodayHeading(row: string) {
  const t = row.trim();
  if (!t) return false;
  if (isTodayHeading(t)) return true;
  return "Өнөөдөр".startsWith(t) || /^Өнөөдөр( \((\d{0,4}(-(\d{0,2}(-(\d{0,2}\)?)?)?)?)?)?)?$/.test(t);
}

function createTodayHeadingFilter(allowedLabel: string) {
  const keepToday = isTodayHeading(allowedLabel);
  let pending = "";
  return {
    push(chunk: string): string {
      if (keepToday) return chunk;
      pending += chunk;
      const nl = pending.lastIndexOf("\n");
      if (nl === -1) {
        if (isTodayHeading(pending)) {
          pending = "";
          return "";
        }
        if (!maybeTodayHeading(pending)) {
          const out = pending;
          pending = "";
          return out;
        }
        return "";
      }
      const complete = pending.slice(0, nl + 1);
      pending = pending.slice(nl + 1);
      let cleaned = stripStrayTodayHeadings(complete, allowedLabel);
      if (isTodayHeading(pending)) pending = "";
      else if (pending && !maybeTodayHeading(pending)) {
        cleaned += pending;
        pending = "";
      }
      return cleaned;
    },
    flush(): string {
      if (keepToday) {
        const out = pending;
        pending = "";
        return out;
      }
      const out = isTodayHeading(pending) ? "" : pending;
      pending = "";
      return out;
    },
  };
}

/** Хариултын эхэнд хугацааны мөрийг нэг л удаа үлдээнэ (систем эсвэл модель давхар бичсэн ч). */
export function ensureSinglePeriodPrefix(text: string, label: string): string {
  const line = String(label || "").trim();
  const body = String(text ?? "");
  if (!line) return stripStrayTodayHeadings(body, "");
  const leading = new RegExp(`^(?:\\s*${escapeRe(line)}\\s*)+`);
  let rest = body.replace(leading, "").replace(/^\s+/, "");
  rest = stripStrayTodayHeadings(rest, line).replace(/^\s+/, "");
  return rest ? `${line}\n\n${rest}` : `${line}\n\n`;
}

/** Стрим дээр хугацааны мөрийг нэг удаа нэмж, модель давхар бичвэл хасна. */
export function createPeriodPrefixGate(label: string) {
  const line = String(label || "").trim();
  const todayFilter = createTodayHeadingFilter(line);
  let buf = "";
  let done = false;

  return {
    push(chunk: string): string {
      if (!line) return todayFilter.push(chunk);
      if (done) return todayFilter.push(chunk);
      buf += chunk;
      const trimmed = buf.replace(/^\s+/, "");
      if (!trimmed) return "";
      if (trimmed.length < line.length && line.startsWith(trimmed)) return "";
      const out = ensureSinglePeriodPrefix(buf, line);
      buf = "";
      done = true;
      return out;
    },
    flush(): string {
      if (done) return todayFilter.flush();
      if (!line) {
        const out = todayFilter.push(buf) + todayFilter.flush();
        buf = "";
        done = true;
        return out;
      }
      const out = ensureSinglePeriodPrefix(buf, line);
      buf = "";
      done = true;
      return out;
    },
  };
}

/**
 * «11 сар», «11-р сар», «2025 оны 11 сар», «2026.11», «2026-11».
 * Жилгүй сар: өнөөдрөөс хойш биш хамгийн сүүлийн тэр сар (UB).
 */
function namedMonthPeriod(t: string, today: string): OverviewPeriod | null {
  const todayYear = Number(today.slice(0, 4));
  const todayMonth = Number(today.slice(5, 7));
  let year: number | null = null;
  let month = 0;
  const ym = t.match(/(?<![\d.\-])(20\d{2})[.\-](0?[1-9]|1[0-2])(?![\d.\-])/);
  const mn = t.match(/(?:(20\d{2})\s*он(?:ы|д)?\s*)?(?<!\d)(\d{1,2})\s*(?:-\s*)?(?:р\s*)?сар/);
  if (ym && (!mn || ym.index! <= mn.index!)) {
    year = Number(ym[1]);
    month = Number(ym[2]);
  } else if (mn) {
    month = Number(mn[2]);
    if (month < 1 || month > 12) return null;
    if (mn[1]) year = Number(mn[1]);
  } else {
    return null;
  }
  if (year == null) year = month <= todayMonth ? todayYear : todayYear - 1;
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  return period(monthStartDay(first), monthEndDay(first), labelForRange(monthStartDay(first), monthEndDay(first), today), "named");
}

const MONTH_YM_RE = /(?<![\d.\-])(20\d{2})[.\-](0?[1-9]|1[0-2])(?![\d.\-])/g;
const MONTH_MN_RE = /(?:(20\d{2})\s*он(?:ы|д)?\s*)?(?<!\d)(\d{1,2})\s*(?:-\s*)?(?:р\s*)?сар(?:ын|ыг|аас|д)?/g;

/** Зөвхөн хугацаа (заримдаа «үгүй,» гэх залруулгатай) бичсэн мессеж: «үгүй, 11 сар», «2026.11». */
export function isPeriodOnlyMessage(text: string): boolean {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return false;
  let rest = t.replace(/^(үгүй|биш|no)(?![а-яёөүa-z])[\s,.]*/u, "");
  const before = rest;
  rest = rest.replace(MONTH_YM_RE, " ").replace(MONTH_MN_RE, " ").replace(YEAR_NUM_RE_G, " ").replace(YEAR_WORD_RE_G, " ");
  if (rest === before) return false;
  rest = rest.replace(/[\s,.?!;:—-]+/g, "");
  return rest.length === 0;
}
