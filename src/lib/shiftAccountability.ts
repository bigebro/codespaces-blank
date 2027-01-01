// Ээлжийн хариуцлага: хэн хаасан, хаах цаг, цагтаа хаасан эсэх, дутуу зүйл.
// Цэвэр функцууд. Хадгалалт: shifts.closing_checklist тэмдэг, client_settings.features.shifts.
import { checklistRows, shiftClosedAt, ubClock, Z_PHOTO_MISSING, COUNT_POSTPONED } from "./lateShiftClose";
import { addDaysStr, ubDay } from "./ubDate";

export const SHIFT_CLOSER = "shift_closer";

export function shiftCloserMarker(closedAt: string, closedBy: string, shiftOwner: string) {
  return { marker: SHIFT_CLOSER, counted_at: closedAt, by: closedBy, owner: shiftOwner };
}

export function shiftCloserName(checklist: unknown): string | null {
  const rows = checklistRows(checklist);
  const row = rows.find((r: any) => r && typeof r === "object" && r.marker === SHIFT_CLOSER)
    || rows.find((r: any) => r && typeof r === "object" && r.marker === Z_PHOTO_MISSING);
  if (!row) return null;
  return String(row.by || "").trim() || null;
}

export function parseClosingHour(features: unknown): string | null {
  const raw = (features as any)?.shifts?.closingHour;
  const text = String(raw || "").trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
}

function minutes(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

/** Хаах цаг болсон уу. Оройн цаг бол шөнө дундаас 05:00 хүртэл мөн сануулна. */
export function closingReminderDue(closingHour: string | null, nowIso: string): boolean {
  if (!closingHour) return false;
  const now = minutes(ubClock(nowIso));
  const close = minutes(closingHour);
  if (close >= 12 * 60) return now >= close || now < 5 * 60;
  return now >= close && now < 12 * 60;
}

/** Ээлж эхэлснээс хойшхи хамгийн эхний хаах цаг. */
export function closeDeadlineIso(startTime: string, closingHour: string): string | null {
  const start = new Date(startTime).getTime();
  if (!Number.isFinite(start)) return null;
  const day = ubDay(startTime);
  let iso = new Date(`${day}T${closingHour}:00+08:00`).toISOString();
  if (new Date(iso).getTime() <= start) {
    iso = new Date(`${addDaysStr(day, 1)}T${closingHour}:00+08:00`).toISOString();
  }
  return iso;
}

export function closedMoment(shift: { end_time?: string | null; closing_checklist?: unknown }): string | null {
  return shiftClosedAt(shift.closing_checklist) || shift.end_time || null;
}

export function onTimeResult(startTime: string | null | undefined, closedAt: string | null, closingHour: string | null): "on_time" | "late" | null {
  if (!startTime || !closedAt || !closingHour) return null;
  const deadline = closeDeadlineIso(startTime, closingHour);
  if (!deadline) return null;
  return new Date(closedAt).getTime() <= new Date(deadline).getTime() ? "on_time" : "late";
}

export function missingParts(shift: { pos_z_image_url?: string | null; closing_checklist?: unknown }): string[] {
  const missing: string[] = [];
  const rows = checklistRows(shift.closing_checklist);
  if (!shift.pos_z_image_url) missing.push("Z зураг");
  if (rows.some((r: any) => r && typeof r === "object" && r.marker === COUNT_POSTPONED)) missing.push("тооллого");
  return missing;
}
