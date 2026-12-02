import { ubDay } from "./ubDate";

/** «Эхлэлийн тооллого»: тооллогын мөрийн incident_type. Шинэ багана хэрэггүй. */
export const BASELINE_COUNT = "baseline_count";
export const BASELINE_LABEL = "Эхлэлийн тооллого";

export function isBaselineCount(row: { type?: string | null; incident_type?: string | null } | null | undefined) {
  return Boolean(row) && (row!.type == null || row!.type === "count") && row!.incident_type === BASELINE_COUNT;
}

function ms(value: string | null | undefined) {
  const t = new Date(String(value || "")).getTime();
  return Number.isFinite(t) ? t : NaN;
}

/**
 * Тооллогын хос эхлэлийн тооллогыг давж болохгүй.
 * cut = endDay-ээс хойш биш хамгийн сүүлийн эхлэлийн тооллого (түүнээс өмнөх тооллого тооцогдохгүй).
 * next = cut-аас хойшхи дараагийн эхлэлийн тооллого (тэр болон түүнээс хойшхи тооллого энэ хугацааны хосод орохгүй).
 */
export function baselineWindow(baselineDates: string[], endDay: string) {
  const sorted = [...new Set(baselineDates.filter((d) => Number.isFinite(ms(d))))].sort((a, b) => ms(a) - ms(b));
  let cut: string | null = null;
  for (const date of sorted) if (ubDay(date) <= endDay) cut = date;
  const cutMs = cut ? ms(cut) : -Infinity;
  const next = sorted.find((date) => ms(date) > cutMs && ubDay(date) > endDay) || null;
  return { cut, next };
}

export function insideBaseline<T extends { date: string }>(rows: T[], window: { cut: string | null; next: string | null }) {
  const from = window.cut ? ms(window.cut) : -Infinity;
  const to = window.next ? ms(window.next) : Infinity;
  return rows.filter((row) => {
    const at = ms(row.date);
    return Number.isFinite(at) && at >= from && at < to;
  });
}
