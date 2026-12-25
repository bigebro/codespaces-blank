import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { toUbDay } from "@/lib/aiSalesLookup";

/**
 * Модель хүчинтэй огноо өгсөн бол түүнийг үлдээнэ (хоёр хугацааг харьцуулах боломжтой).
 * Огноо өгөөгүй бол асуултаас/самбараас тодорхойлсон хугацааг өгнө.
 * fill = null (ээлжийн хэрэгсэл, асуултад огноо алга): огноо нэмэхгүй, нээлттэй ээлж + сүүлийн хаагдсан ээлжийг буцаана.
 */
export function fillToolDates(
  raw: Record<string, unknown>,
  fill: { startDay: string; endDay: string } | null,
): Record<string, unknown> {
  const start = toUbDay(raw.startDate);
  const end = toUbDay(raw.endDate);
  if (start || end) {
    const a = (start || end) as string;
    const b = (end || start) as string;
    return { ...raw, startDate: ubDayStartIso(a <= b ? a : b), endDate: ubDayEndIso(a <= b ? b : a) };
  }
  const { startDate: _s, endDate: _e, ...rest } = raw;
  if (!fill) return rest;
  return { ...rest, startDate: ubDayStartIso(fill.startDay), endDate: ubDayEndIso(fill.endDay) };
}

