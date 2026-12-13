import { ubDay } from "./ubDate";

export type ShiftRow = {
  start_time: string;
  end_time?: string | null;
  is_active?: boolean | null;
  character_role?: string | null;
};
export type ShiftWho = { who: string; since: string };
export type ShiftStatus = {
  open: ShiftWho | null;
  stale: ShiftWho | null;
  startedToday: boolean;
  usualStart: string | null;
  late: boolean;
};

const STALE_HOURS = 16;
const HISTORY_DAYS = 14;
const GRACE_MIN = 30;
const MIN_DAYS = 5;

function ubMinutes(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  return Number(parts.find((p) => p.type === "hour")?.value || 0) * 60 + Number(parts.find((p) => p.type === "minute")?.value || 0);
}

export function minutesLabel(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Сүүлийн ээлжүүдээс одоогийн төлөвийг тооцно. Баазад юу ч бичихгүй. */
export function computeShiftStatus(rows: ShiftRow[], now: Date = new Date()): ShiftStatus {
  const today = ubDay(now);
  const nowMs = now.getTime();
  const sorted = rows
    .filter((r) => r.start_time && !Number.isNaN(new Date(r.start_time).getTime()))
    .sort((a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime());
  const who = (r: ShiftRow): ShiftWho => ({ who: (r.character_role || "").trim() || "—", since: r.start_time });
  const ageH = (r: ShiftRow) => (nowMs - new Date(r.start_time).getTime()) / 3600000;
  const active = sorted.filter((r) => r.is_active && !r.end_time);
  const openRow = active.find((r) => ageH(r) >= 0 && ageH(r) <= STALE_HOURS);
  // Хуучин хаагдаагүй ээлж (14 хоногоос хуучныг үл тооно).
  const staleRow = active.find((r) => ageH(r) > STALE_HOURS && ageH(r) <= HISTORY_DAYS * 24);
  const startedToday = sorted.some((r) => ubDay(r.start_time) === today);

  const firstByDay = new Map<string, number>();
  for (const r of sorted) {
    const day = ubDay(r.start_time);
    if (day >= today || ageH(r) > HISTORY_DAYS * 24) continue;
    const m = ubMinutes(new Date(r.start_time));
    if (!firstByDay.has(day) || m < (firstByDay.get(day) as number)) firstByDay.set(day, m);
  }
  const mins = Array.from(firstByDay.values()).sort((a, b) => a - b);
  let usual: number | null = null;
  if (mins.length >= MIN_DAYS) {
    const mid = Math.floor(mins.length / 2);
    usual = mins.length % 2 ? mins[mid] : Math.round((mins[mid - 1] + mins[mid]) / 2);
  }
  const late = !openRow && !startedToday && usual !== null && ubMinutes(now) > usual + GRACE_MIN;
  return {
    open: openRow ? who(openRow) : null,
    stale: staleRow ? who(staleRow) : null,
    startedToday,
    usualStart: usual === null ? null : minutesLabel(usual),
    late,
  };
}
