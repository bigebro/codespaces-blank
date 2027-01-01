// Өмнөх өдрийн ээлжийг маргааш өглөө хаах: тооллогын огноо, ээлжийн дуусах цаг, таблетын энгийн асуулт.
// Цэвэр функцууд: өгөгдлийн сангаас уншихгүй, бичихгүй.
import { addDaysStr, ubDay, ubDayEndIso } from "./ubDate";

/** Ээлжийн бизнесийн өдөр: ээлж эхэлсэн Улаанбаатарын өдөр (Z тайлангийн өдөртэй ижил). */
export function shiftBusinessDay(startTime: string): string {
  return ubDay(startTime);
}

/** Ээлж өмнөх бизнесийн өдөр эхэлсэн бөгөөд өнөөдөр хаагдаж байна уу. */
export function isLateClose(startTime: string | null | undefined, nowIso: string): boolean {
  if (!startTime) return false;
  const start = new Date(startTime).getTime();
  const now = new Date(nowIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(now)) return false;
  return shiftBusinessDay(startTime) < ubDay(nowIso);
}

/**
 * Хаалтын тооллого, хаягдал, зөрүү, кассын огноо.
 * Өмнөх өдрийн ээлж бол тухайн бизнесийн өдрийн төгсгөл (УБ 23:59:59.999):
 * тухайн өдрийн тайлан үүнийг эцсийн тооллогоор, дараагийн өдөр эхлэлийн тооллогоор авна.
 * Тухайн өдөртөө хаавал одоогийн агшин хэвээр.
 */
export function closeLogDate(startTime: string | null | undefined, nowIso: string): string {
  if (!isLateClose(startTime, nowIso)) return nowIso;
  return new Date(ubDayEndIso(shiftBusinessDay(String(startTime)))).toISOString();
}

/**
 * Шөнө дунд өнгөрөөгөөд 05:00-аас өмнө хаасан өчигдрийн ээлж: хүн ажлаа дөнгөж дуусгасан тул хаасан агшин нь жинхэнэ дуусах цаг.
 * Тооллого ээлжийн өдөртөө бичигдсэн хэвээр.
 */
export function closedSameNight(startTime: string | null | undefined, nowIso: string): boolean {
  if (!isLateClose(startTime, nowIso)) return false;
  return shiftBusinessDay(String(startTime)) === addDaysStr(ubDay(nowIso), -1) && ubClock(nowIso) < "05:00";
}

function monthDayText(day: string): string {
  return `${Number(day.slice(5, 7))}-р сарын ${Number(day.slice(8, 10))}`;
}

/** Таблет дээрх энгийн асуулт. Өмнөх өдрийн нээлттэй ээлж байхгүй бол null. */
export function lateClosePrompt(startTime: string | null | undefined, nowIso: string): string | null {
  if (!isLateClose(startTime, nowIso)) return null;
  const day = shiftBusinessDay(String(startTime));
  if (day === addDaysStr(ubDay(nowIso), -1)) return "Өчигдрийн ээлжээ тоолоод хаах уу?";
  return `${monthDayText(day)}-ны ээлжээ тоолоод хаах уу?`;
}

/**
 * Хуучин хаагдаагүй ээлж: ээлжийн өдөр өнөөдрөөс 2+ хоногийн өмнө, эсвэл өнөөдрийн борлуулалт аль хэдийн эхэлсэн.
 * Ийм үед «Тоолохгүй хаах»-ыг үндсэн сонголт болгоно: өнөөдрийн үлдэгдэл хуучин өдрийн хаалтын тоо болж хадгалагдахгүй.
 * Өчигдрийн ээлжийг өнөөдрийн борлуулалт эхлэхээс өмнө хаавал «Тоолоод хаах» үндсэн хэвээр.
 */
export function preferUncountedClose(startTime: string | null | undefined, nowIso: string, todaySalesStarted: boolean): boolean {
  if (!isLateClose(startTime, nowIso)) return false;
  const day = shiftBusinessDay(String(startTime));
  if (day <= addDaysStr(ubDay(nowIso), -2)) return true;
  return Boolean(todaySalesStarted);
}

/** Цагийн ажилтнаас дууссан цагийг асуух текст. */
export function endTimeQuestion(startTime: string, nowIso: string): string {
  const day = shiftBusinessDay(startTime);
  if (day === addDaysStr(ubDay(nowIso), -1)) return "Өчигдөр хэдэн цагт ажлаа дуусгасан бэ?";
  return `${monthDayText(day)}-нд хэдэн цагт ажлаа дуусгасан бэ?`;
}

/** УБ цагаар «HH:MM». */
export function ubClock(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ulaanbaatar",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const h = parts.find((p) => p.type === "hour")?.value || "00";
  const m = parts.find((p) => p.type === "minute")?.value || "00";
  return `${h}:${m}`;
}

/**
 * Оруулсан «HH:MM»-г ээлжийн бизнесийн өдрийн УБ цаг болгоно.
 * Эхэлснээс хойш, тухайн өдрийн төгсгөлөөс өмнө байх ёстой. Буруу бол null (таамаг цаг хадгалахгүй).
 */
export function answeredEndIso(startTime: string, hhmm: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const day = shiftBusinessDay(startTime);
  const iso = new Date(`${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+08:00`).toISOString();
  const t = new Date(iso).getTime();
  if (!(t > new Date(startTime).getTime())) return null;
  if (t > new Date(ubDayEndIso(day)).getTime()) return null;
  return iso;
}

type ShiftTimes = {
  character_role?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  is_active?: boolean | null;
};

/**
 * Урьдчилан бөглөх цаг: тухайн хүний хамгийн сүүлийн хэвийн хаалт (эхэлсэн өдөртөө хаасан),
 * эсвэл өмнө нь өөрөө оруулсан дуусах цаг (end_time нь ээлжийн бизнесийн өдөртөө байгаа).
 * Маргааш нь хаасан, цаг нь оруулаагүй ээлжийн end_time-г ашиглахгүй.
 */
export function prefillEndClock(shifts: ShiftTimes[], workerName: string, startTime?: string | null): string | null {
  const mine = (shifts || [])
    .filter((s) => s && s.end_time && s.start_time && s.is_active === false)
    .filter((s) => String(s.character_role || "") === workerName)
    .filter((s) => ubDay(String(s.end_time)) === ubDay(String(s.start_time)))
    .filter((s) => new Date(String(s.end_time)).getTime() > new Date(String(s.start_time)).getTime())
    .sort((a, b) => new Date(String(b.start_time)).getTime() - new Date(String(a.start_time)).getTime());
  const clock = mine[0]?.end_time ? ubClock(String(mine[0].end_time)) : null;
  // Энэ ээлжид сервер хүлээж авахгүй цагийг (ээлж эхэлснээс өмнөх) урьдчилан бөглөхгүй: хоосон үлдээнэ.
  if (clock && startTime && !answeredEndIso(String(startTime), clock)) return null;
  return clock;
}

export type HoursAsk = { ask: boolean; question: string | null; prefill: string | null };

/**
 * Хэзээ асуух вэ: өмнөх өдрийн ээлж, ээлжийн хүн цагийн хөлстэй, эзэн биш, ээлжид ганц хүн ажилласан,
 * урьдчилан бөглөх цаг байгаа. Бусад үед асуухгүй.
 */
export function hoursAsk(input: {
  startTime: string | null | undefined;
  nowIso: string;
  salaryType: string | null | undefined;
  role: string | null | undefined;
  staffCount: number;
  prefill: string | null;
  /** Дадал болсон цаг нь энэ ээлжид таарахгүй (ээлж эхлэхээс өмнөх): хоосон нүдтэй асууна. */
  askEmpty?: boolean;
  /** Хааж байгаа хүн ээлжийн хүн мөн эсэх. */
  samePerson: boolean;
}): HoursAsk {
  const none = { ask: false, question: null, prefill: null };
  if (!input.startTime || !isLateClose(input.startTime, input.nowIso)) return none;
  if (closedSameNight(input.startTime, input.nowIso)) return none;
  if (!input.samePerson) return none;
  if (String(input.role || "").toLowerCase() === "owner") return none;
  if (String(input.salaryType || "hourly") !== "hourly") return none;
  if (input.staffCount !== 1) return none;
  if (!input.prefill && !input.askEmpty) return none;
  return { ask: true, question: endTimeQuestion(input.startTime, input.nowIso), prefill: input.prefill };
}

export const CHECK_MOVED_NOTE = " · Шалгах: тооллогын өмнө орлого эсвэл хөдөлгөөн бүртгэгдсэн";
export const CHECK_SALES_NOTE = " · Шалгах: тооллогын өмнө борлуулалт бүртгэгдсэн";

/**
 * Хожуу хаалтад бараа бүрийн огноо: logDate-ээс хойш (тоолохоос өмнө) бүртгэлтэй бараа nowIso,
 * бусад нь logDate. Тооллого аль хэдийн багтаасан өглөөний орлого/хөдөлгөөнийг нөөц хоёр дахин тоолохгүй.
 */
export function lateCloseRowDate(late: boolean, ingredientId: string | null | undefined, movedIds: Set<string>, logDate: string, nowIso: string): string {
  if (!late) return nowIso;
  if (ingredientId && movedIds.has(String(ingredientId))) return nowIso;
  return logDate;
}

/** Нөөцийн trigger-ийн дүрэм: хамгийн сүүлийн тооллого (date, created_at) + түүнээс хойшхи бусад мөр. */
export function stockByTriggerRule(rows: { type: string; quantity: number; date: string; created_at?: string | null }[]): number | null {
  const t = (v: string | null | undefined) => new Date(String(v || "")).getTime();
  const counts = rows.filter((r) => r.type === "count").sort((a, b) => t(b.date) - t(a.date) || t(b.created_at) - t(a.created_at));
  if (!counts.length) return null;
  const latest = counts[0];
  const movement = rows.filter((r) => r.type !== "count" && t(r.date) > t(latest.date)).reduce((s, r) => s + (Number(r.quantity) || 0), 0);
  return (Number(latest.quantity) || 0) + movement;
}

type PayrollProfile = { full_name?: string | null; email?: string | null; role?: string | null; salary_type?: string | null };

/** Цалингийн тооцоотой ижил тааруулалт: ээлжийн нэрэнд багтсан эхний профайл. */
export function payrollProfileFor<T extends PayrollProfile>(worker: string, profiles: T[] | null | undefined): T | undefined {
  return (profiles || []).find(
    (p) => (p.full_name && worker.includes(p.full_name)) || (p.email && worker.includes(String(p.email).split("@")[0])),
  );
}

/**
 * Эзэн дуусах цаг оруулах ээлж: хаагдсан, end_time хоосон, цагийн хөлстэй хүн.
 * Профайл олдохгүй бол цалинтай адил цагийн хөлс гэж үзнэ. Эзний ээлж, тогтмол цалинтай хүн орохгүй.
 */
export function ownerCanFillEnd(
  shift: { start_time?: string | null; end_time?: string | null; is_active?: boolean | null; character_role?: string | null },
  profiles: PayrollProfile[] | null | undefined,
): boolean {
  if (!shift?.start_time || shift.end_time || shift.is_active !== false) return false;
  const profile = payrollProfileFor(String(shift.character_role || "Ажилтан"), profiles);
  if (!profile) return true;
  if (String(profile.role || "").toLowerCase() === "owner") return false;
  return String(profile.salary_type || "hourly") === "hourly";
}

/** Хаалтын бүртгэлээс (closing_checklist[].counted_at) жинхэнэ хаасан агшин. Мэдэгдэхгүй бол null. */
export function shiftClosedAt(checklist: unknown): string | null {
  let list: unknown = checklist;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const times = list
    .map((row: any) => new Date(row?.counted_at || "").getTime())
    .filter((t: number) => Number.isFinite(t));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/**
 * Эзний оруулсан «HH:MM»: answeredEndIso-ийн дүрэм (ээлжийн өдөртөө, эхэлснээс хойш).
 * Жинхэнэ хаасан агшин мэдэгдэж байвал түүнээс хойш байж болохгүй.
 */
export function ownerEndIso(startTime: string, hhmm: string, closedAt: string | null): string | null {
  const iso = answeredEndIso(startTime, hhmm);
  if (!iso) return null;
  if (closedAt && new Date(iso).getTime() > new Date(closedAt).getTime()) return null;
  return iso;
}

/** Дуусах цаг нь ороогүй ээлжийн цаг цалинд ороогүйг хэлэх мөр. */
export function missingHoursNote(count: number): string | null {
  if (!(count > 0)) return null;
  if (count === 1) return "Дуусах цаг нь ороогүй 1 ээлжийн цаг цалинд ороогүй байна.";
  return `Дуусах цаг нь ороогүй ${count} ээлжийн цаг цалинд ороогүй байна.`;
}

/** Тооллогыг хойшлуулсан тэмдэг: closing_checklist дотор, барааны мөр биш. */
export const COUNT_POSTPONED = "count_postponed";

export function postponedMarker(closedAt: string) {
  return { marker: COUNT_POSTPONED, counted_at: closedAt };
}

/** Z зураг хадгалагдаагүй ч хаасан ээлжийн тэмдэг: хэн, хэзээ. Барааны мөр биш. */
export const Z_PHOTO_MISSING = "z_photo_missing";

export function zPhotoMissingMarker(closedAt: string, workerName: string) {
  return { marker: Z_PHOTO_MISSING, counted_at: closedAt, by: workerName };
}

export function zPhotoMissingBy(checklist: unknown): string | null {
  const row = checklistRows(checklist).find((r) => r && typeof r === "object" && r.marker === Z_PHOTO_MISSING);
  return row ? String(row.by || "").trim() || "—" : null;
}

/** Тооллогыг зөвхөн эзэн хойшлуулна. Бусад бүх үүрэг тоолоод хаана. */
export function canPostponeCount(role: string | null | undefined): boolean {
  return String(role || "").trim().toLowerCase() === "owner";
}

export function checklistRows(checklist: unknown): any[] {
  let list: unknown = checklist;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return []; }
  }
  return Array.isArray(list) ? list : [];
}

export function isPostponedMarker(row: any): boolean {
  return Boolean(row && typeof row === "object" && row.marker === COUNT_POSTPONED);
}

export type PostShift = { id?: string; start_time?: string | null; is_active?: boolean | null; closing_checklist?: unknown };

const timeOf = (v: string | null | undefined) => {
  const t = new Date(String(v || "")).getTime();
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * Хойшлуулсан тооллого хүлээгдэж байна уу. lastEnteredAt = барааны жинхэнэ тооллого сүүлд бичигдсэн цаг (created_at).
 * Хойшлуулснаас хойш бичигдсэн тооллого байвал хүлээгдэхгүй.
 */
export function postponedState(shifts: PostShift[], lastEnteredAt: string | null) {
  let shift: PostShift | null = null;
  let closedAt = -Infinity;
  let laterAt: string | null = null;
  for (const s of shifts || []) {
    if (!s || s.is_active !== false) continue;
    const marker = checklistRows(s.closing_checklist).find(isPostponedMarker);
    if (!marker) continue;
    const at = timeOf(marker.counted_at || s.start_time);
    if (at > closedAt) { closedAt = at; shift = s; laterAt = marker.later_at || null; }
  }
  const pending = shift != null && Math.max(closedAt, timeOf(laterAt)) > timeOf(lastEnteredAt);
  return { pending, shift, laterAt, postponedAt: shift ? new Date(closedAt).toISOString() : null };
}

/** «Сүүлийн тооллогоос хойш N хоног өнгөрсөн.» 2000-01-01 = хэзээ ч тоолоогүй (мөр харуулахгүй). */
export function daysSinceCountLine(lastCountedAts: (string | null | undefined)[], nowIso: string): string | null {
  const last = Math.max(-Infinity, ...lastCountedAts.map(timeOf));
  if (!Number.isFinite(last) || new Date(last).getUTCFullYear() <= 2000) return null;
  const a = new Date(`${ubDay(new Date(last))}T00:00:00+08:00`).getTime();
  const b = new Date(`${ubDay(nowIso)}T00:00:00+08:00`).getTime();
  const days = Math.round((b - a) / 86400000);
  if (!(days >= 1)) return null;
  return `Сүүлийн тооллогоос хойш ${days} хоног өнгөрсөн.`;
}

/**
 * Хаалттай үед оруулсан тооллогын огноо. Борлуулалт ээлжийн өдрийн 12:00-д бичигддэг.
 * Тухайн өдрийн ээлж хаагдсаны дараа (мөн орой) бол одоогийн цаг: тэр өдрийн борлуулалтаас хойш.
 * Дараагийн ээлж нээхээс өмнө (өөр өдөр) бол өчигдрийн төгсгөл: өнөөдрийн борлуулалтаас өмнө.
 */
export function pendingCountDate(shifts: PostShift[], nowIso: string): string {
  const soldToday = (shifts || []).some((s) => s?.start_time && ubDay(s.start_time) === ubDay(nowIso));
  if (soldToday) return nowIso;
  return new Date(ubDayEndIso(addDaysStr(ubDay(nowIso), -1))).toISOString();
}
