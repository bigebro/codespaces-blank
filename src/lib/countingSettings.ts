/**
 * Тооллогын тохиргоо (counting-rules.md 1–6).
 * Хадгалалт: client_settings.features jsonb доторх "counting" түлхүүр. Шинэ багана хэрэггүй.
 * features.counting байхгүй бол хуучин зан төлөв хэвээр (өдөр бүр 3–5 бараа).
 */
import { addDaysStr, monthEndDay, ubDay } from "./ubDate";

export type CountFrequency = "daily" | "weekly" | "month_end";

export type GramPack = { packG: number; emptyBagG: number };

export type CountingSettings = {
  /** null: эзэн хараахан сонгоогүй, хуучин зан төлөв. */
  frequency: CountFrequency | null;
  /** 7 хоног тутмын тооллогын гараг: 1 = Даваа ... 7 = Ням. */
  weekday: number;
  hasStaff: boolean | null;
  /** Эхний тооллого дууссан өдөр. */
  startingDone: string | null;
  gramPacks: Record<string, GramPack>;
};

export const COUNTING_KEY = "counting";
/** Энэ өдрөөс (Улаанбаатарын цагаар) өмнөх тооллогыг алдсанд тооцохгүй. */
export const COUNT_REMINDER_START = "2027-01-01";

export const FREQUENCY_LABEL: Record<CountFrequency, string> = {
  daily: "Өдөр бүр",
  weekly: "7 хоног тутам",
  month_end: "Зөвхөн сарын эцэст",
};

export const WEEKDAY_LABEL = ["", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба", "Ням"];

export function emptyCountingSettings(): CountingSettings {
  return { frequency: null, weekday: 1, hasStaff: null, startingDone: null, gramPacks: {} };
}

export function parseCountingSettings(features: unknown): CountingSettings {
  const out = emptyCountingSettings();
  const root = features && typeof features === "object" ? (features as Record<string, unknown>)[COUNTING_KEY] : null;
  if (!root || typeof root !== "object") return out;
  const c = root as Record<string, unknown>;
  if (c.frequency === "daily" || c.frequency === "weekly" || c.frequency === "month_end") out.frequency = c.frequency;
  const wd = Number(c.weekday);
  if (Number.isInteger(wd) && wd >= 1 && wd <= 7) out.weekday = wd;
  if (typeof c.hasStaff === "boolean") out.hasStaff = c.hasStaff;
  if (typeof c.startingDone === "string" && c.startingDone) out.startingDone = c.startingDone;
  if (c.gramPacks && typeof c.gramPacks === "object") {
    for (const [id, raw] of Object.entries(c.gramPacks as Record<string, unknown>)) {
      const p = raw as Record<string, unknown> | null;
      const packG = Number(p?.packG);
      const emptyBagG = Number(p?.emptyBagG ?? 0);
      if (packG > 0 && emptyBagG >= 0) out.gramPacks[id] = { packG, emptyBagG: Number.isFinite(emptyBagG) ? emptyBagG : 0 };
    }
  }
  return out;
}

/** features-ийн бусад түлхүүрийг хэвээр үлдээж counting-ийг солино. */
export function mergeCountingSettings(features: unknown, next: CountingSettings) {
  const base = features && typeof features === "object" && !Array.isArray(features) ? { ...(features as Record<string, unknown>) } : {};
  base[COUNTING_KEY] = {
    frequency: next.frequency,
    weekday: next.weekday,
    hasStaff: next.hasStaff,
    startingDone: next.startingDone,
    gramPacks: next.gramPacks,
  };
  return base;
}

/** «Ажилтантай юу?» гэсэн асуултын санал. */
export function suggestedFrequency(hasStaff: boolean): CountFrequency {
  return hasStaff ? "daily" : "weekly";
}

/** 1 = Даваа ... 7 = Ням (YYYY-MM-DD, цагийн бүсээс хамаарахгүй). */
export function weekdayOf(day: string): number {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function isMonthEnd(day: string) {
  return day === monthEndDay(day);
}

/** Өнөөдрөөс өмнөх (өнөөдрийг оруулаад) хамгийн сүүлийн тухайн гараг. */
export function lastWeekdayOnOrBefore(today: string, weekday: number) {
  let d = today;
  for (let i = 0; i < 7; i += 1) {
    if (weekdayOf(d) === weekday) return d;
    d = addDaysStr(d, -1);
  }
  return today;
}

/** Өнөөдрөөс өмнөх хамгийн сүүлийн сарын сүүлийн өдөр. Өнөөдөр сарын сүүлийн өдөр бол өнөөдөр. */
export function lastMonthEndOnOrBefore(today: string) {
  if (isMonthEnd(today)) return today;
  return addDaysStr(`${today.slice(0, 8)}01`, -1);
}

export type PlanKind = "legacy" | "daily" | "weekly" | "month_full" | "none";

export type ScheduleCount = { day: string; full: boolean };

/**
 * Өнөөдрийн хаалтын тооллого ямар байх вэ.
 * counts: хаалтын болон бүтэн тооллогуудын өдрүүд (full = бүх бараа тоолсон).
 */
export function planForToday(settings: CountingSettings, today: string, counts: ScheduleCount[]): {
  kind: PlanKind;
  missedSince: string | null;
} {
  const freq = settings.frequency;
  if (!freq) return { kind: "legacy", missedSince: null };
  const monthEnd = isMonthEnd(today);
  const countedOnOrAfter = (day: string, fullOnly: boolean) => counts.some((c) => c.day >= day && (!fullOnly || c.full));

  if (freq === "daily") {
    return { kind: monthEnd ? "month_full" : "daily", missedSince: null };
  }
  if (freq === "weekly") {
    const due = lastWeekdayOnOrBefore(today, settings.weekday);
    const doneThisWeek = countedOnOrAfter(due, false);
    if (monthEnd) return { kind: "month_full", missedSince: null };
    if (due < COUNT_REMINDER_START) return { kind: "none", missedSince: null };
    if (weekdayOf(today) === settings.weekday || !doneThisWeek) {
      // Тухайн гарагт, эсвэл өмнөх 7 хоногийн тооллого хийгдээгүй бол (алдсан) өнөөдөр тоолно.
      const prevDue = weekdayOf(today) === settings.weekday ? due : due;
      const missed = weekdayOf(today) !== settings.weekday && !doneThisWeek ? prevDue : null;
      return { kind: "weekly", missedSince: missed };
    }
    return { kind: "none", missedSince: null };
  }
  // month_end
  if (monthEnd) return { kind: "month_full", missedSince: null };
  const prevEnd = lastMonthEndOnOrBefore(today);
  if (prevEnd < COUNT_REMINDER_START) return { kind: "none", missedSince: null };
  if (!countedOnOrAfter(prevEnd, true)) return { kind: "month_full", missedSince: prevEnd };
  return { kind: "none", missedSince: null };
}

/** Сануулга: хуваарийн дагуу хийх ёстой тооллого хийгдээгүй. */
export function missedCountReminder(settings: CountingSettings, today: string, counts: ScheduleCount[], closedShiftDays: string[]): {
  missed: boolean;
  text: string;
} {
  const freq = settings.frequency;
  const none = { missed: false, text: "" };
  if (!freq) return none;
  const note = " Ашиг жороор тооцогдож байгаа тул бүрэн тоологдоогүй.";
  if (freq === "daily") {
    const yesterday = addDaysStr(today, -1);
    const recent = closedShiftDays.filter((d) => d < today && d >= addDaysStr(today, -7));
    const last = recent.sort().pop();
    if (!last || last < COUNT_REMINDER_START) return none;
    const counted = counts.some((c) => c.day >= last);
    if (counted) return none;
    return { missed: true, text: `${last === yesterday ? "Өчигдрийн" : last.slice(5) + "-ний"} ээлж тооллогогүй хаагдсан.` + note };
  }
  if (freq === "weekly") {
    // Өчигдөр хүртэлх хамгийн сүүлийн тоолох гараг.
    const due = lastWeekdayOnOrBefore(addDaysStr(today, -1), settings.weekday);
    if (due < COUNT_REMINDER_START) return none;
    if (counts.some((c) => c.day >= due)) return none;
    if (closedShiftDays.length === 0) return none;
    return { missed: true, text: `${due.slice(5)}-ний 7 хоногийн тооллого хийгдээгүй байна.` + note };
  }
  const prevEnd = isMonthEnd(today) ? addDaysStr(`${today.slice(0, 8)}01`, -1) : lastMonthEndOnOrBefore(today);
  if (prevEnd < COUNT_REMINDER_START) return none;
  if (counts.some((c) => c.day >= prevEnd && c.full)) return none;
  if (closedShiftDays.length === 0) return none;
  return { missed: true, text: `${prevEnd.slice(5)}-ний сарын эцсийн тооллого хийгдээгүй байна.` + note };
}

/** Хоёр YYYY-MM-DD өдрийн зөрүү (хоногоор). */
export function daysBetween(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export type NoCountAlertStatus = {
  overdue: boolean;
  days: number;
  lastCountDay: string | null;
  title: string;
  body: string;
};

/** 2 хоног дараалан тооллого хийгдээгүй үед эзэнд анхааруулах шалгалт. */
export function noCountTwoDaysStatus(
  settings: CountingSettings,
  today: string,
  counts: ScheduleCount[],
  closedShiftDays: string[],
  hasIngredients: boolean,
): NoCountAlertStatus {
  const ok: NoCountAlertStatus = { overdue: false, days: 0, lastCountDay: null, title: "", body: "" };
  if (!hasIngredients || today < COUNT_REMINDER_START) return ok;
  if (settings.frequency === "month_end") return ok;

  const validCountDays = counts.map((c) => c.day).filter((d) => Boolean(d) && d <= today).sort();
  const lastCountDay = validCountDays.length ? validCountDays[validCountDays.length - 1] : null;

  if (settings.frequency === "weekly") {
    const due = lastWeekdayOnOrBefore(addDaysStr(today, -1), settings.weekday);
    if (due < COUNT_REMINDER_START) return ok;
    if (closedShiftDays.length === 0) return ok;
    if (lastCountDay && lastCountDay >= due) return ok;
    const daysLate = daysBetween(due, today);
    if (daysLate < 2) return ok;
    return {
      overdue: true,
      days: daysLate,
      lastCountDay,
      title: "2 хоног тооллого хийгдсэнгүй",
      body: `${due.slice(5)}-ний 7 хоногийн тооллого хийгдээгүй ${daysLate} хоног өнгөрлөө. Өнөөдөр таблет эсвэл Агуулах хэсгээс тооллогоо хийнэ үү.`,
    };
  }

  // daily эсвэл тохиргоо сонгоогүй (хуучин өдөр тутмын горим)
  if (lastCountDay) {
    const gapDays = daysBetween(lastCountDay, today);
    if (gapDays < 2) return ok;
    return {
      overdue: true,
      days: gapDays,
      lastCountDay,
      title: "2 хоног тооллого хийгдсэнгүй",
      body: `Сүүлийн тооллого ${lastCountDay}-нд хийгдсэнээс хойш ${gapDays} хоног өнгөрлөө. Өнөөдөр таблет эсвэл Агуулах хэсгээс тооллогоо хийнэ үү.`,
    };
  }

  // Хэзээ ч тооллого хийгдээгүй: ядаж 1 хаагдсан ээлж байгаа бөгөөд COUNT_REMINDER_START-аас хойш 2+ өдөр болсон бол анхааруулна.
  if (closedShiftDays.length === 0) return ok;
  if (daysBetween(COUNT_REMINDER_START, today) < 1) return ok;
  return {
    overdue: true,
    days: 2,
    lastCountDay: null,
    title: "2 хоног тооллого хийгдсэнгүй",
    body: "Сүүлийн 2 хоногт агуулахын тооллого хийгдсэнгүй. Таблет эсвэл Агуулах хэсгээс анхны тооллогоо хийнэ үү.",
  };
}

export function isCoffeeOrMilk(name: string) {
  const n = String(name || "").toLowerCase();
  return /кофе|coffee|эспрессо|espresso|сүү|milk/.test(n);
}

export type ValueRow = { id: string; name: string; unitPrice: number | null; qty: number | null; purchaseValue?: number };

/** Үнэ цэнээр (тоо x үнэ) эрэмбэлнэ. Үнэгүй бол кофе, сүү эхэнд, дараа нь орлогын дүнгээр. */
export function rankByValue<T extends ValueRow>(rows: T[]): T[] {
  const value = (r: T) => (r.unitPrice != null && r.unitPrice > 0 && r.qty != null ? Math.max(0, r.qty) * r.unitPrice : null);
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va != null && vb != null && va !== vb) return vb - va;
    if (va != null && vb == null) return -1;
    if (va == null && vb != null) return 1;
    const ka = isCoffeeOrMilk(a.name) ? 1 : 0;
    const kb = isCoffeeOrMilk(b.name) ? 1 : 0;
    if (ka !== kb) return kb - ka;
    const pa = a.purchaseValue || 0;
    const pb = b.purchaseValue || 0;
    if (pa !== pb) return pb - pa;
    return String(a.name).localeCompare(String(b.name));
  });
}

export function todayUb(now = new Date()) {
  return ubDay(now);
}
