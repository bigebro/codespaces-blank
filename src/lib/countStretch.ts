import { addWasteLog, displayUnit, emptyWasteBuckets, wasteLoggedTotal } from "./shiftCycle";
import { addDaysStr, ubDay, ubDayEndIso, ubDayStartIso } from "./ubDate";

/**
 * Тооллого хоорондын хугацаа сонгосон хугацаанаас гадагш гарвал зөрүүг нэг өдөрт (хугацаанд) оноохгүй,
 * хоёр бодит тооллогын хооронд нийтэд нь огноотой харуулна.
 */
export type StretchSnap = { date: string; qty: number };
export type StretchPair = { from: StretchSnap; to: StretchSnap };
export type StretchSplit = {
  /** Хугацаан доторх бодит тооллогын хос. Байхгүй бол null: өртөг бүхэлдээ жороор. */
  window: StretchPair | null;
  /** Хугацааны захыг давсан хэсгүүд. */
  outside: StretchPair[];
};

export type StretchGap = {
  /** day: нэг өдрийн тайлан; later: хаалтын тооллого нь хугацаанаас хойш; open: хараахан тоолоогүй (зөрүү мэдэгдэхгүй). */
  kind: "day" | "later" | "open";
  ingredient_id: string;
  name: string;
  unit: string;
  from: string;
  to: string;
  /** Эерэг = дутуу, сөрөг = илүү. Бүртгэсэн хаягдлыг хассан. */
  qty: number;
  money: number | null;
};

const ms = (date: string) => new Date(date).getTime();

export function anyBetween(times: number[], after: number, upTo: number) {
  return times.some((t) => t > after && t <= upTo);
}

/**
 * null = хугацааны хоёр зах тооллогоор хаагдсан: тооцоо өмнөх хэвээр.
 * Эхний зах: өмнөх өдрийн (эсвэл хойшхи) тооллого, эсвэл хооронд нь борлуулалт, орлого алга.
 * Эцсийн зах: эцсийн өдрийн тооллого, эсвэл хугацаанаас хойш тооллого хүртэл борлуулалт алга.
 */
export function splitStretch(input: {
  history: StretchSnap[];
  picked: { start: StretchSnap | null; end: StretchSnap | null };
  startDay: string;
  endDay: string;
  afterLimit: string;
  saleTimes: number[];
  purchaseTimes: number[];
}): StretchSplit | null {
  const { startDay, endDay, picked, saleTimes, purchaseTimes } = input;
  const startMs = ms(ubDayStartIso(startDay));
  const endMs = ms(ubDayEndIso(endDay));
  const counts = input.history
    .filter((row) => row?.date && ms(row.date) <= ms(input.afterLimit))
    .sort((a, b) => ms(a.date) - ms(b.date));
  const before = counts.filter((row) => ms(row.date) <= startMs).pop() || null;
  const inside = counts.filter((row) => ms(row.date) > startMs && ubDay(row.date) <= endDay);
  const later = counts.find((row) => ms(row.date) > startMs && ubDay(row.date) > endDay) || null;

  const leftOpen = Boolean(
    before &&
      (inside.length || later) &&
      ubDay(before.date) < addDaysStr(startDay, -1) &&
      (anyBetween(saleTimes, ms(before.date), startMs) || anyBetween(purchaseTimes, ms(before.date), startMs)),
  );
  const base = inside[inside.length - 1] || before;
  // Өдөр бүр тоолдог кафегийн амарсан өдөр нээлттэй биш: сүүлийн тооллогоос хойш хугацаанд борлуулалт алга,
  // дараагийн тооллого нь дараагийн борлуулалттай өдөрт нь хийгдсэн.
  const rightOpen = Boolean(
    later &&
      base &&
      ubDay(base.date) < endDay &&
      anyBetween(saleTimes, endMs, ms(later.date)) &&
      (anyBetween(saleTimes, ms(base.date), endMs) ||
        saleTimes.some((t) => t > endMs && ubDay(new Date(t)) < ubDay(later.date))),
  );
  if (!leftOpen && !rightOpen) return null;

  const firstDay = inside[0] ? ubDay(inside[0].date) : "";
  const a = leftOpen ? inside.filter((row) => ubDay(row.date) === firstDay).pop() || null : picked.start;
  const b = rightOpen ? inside[inside.length - 1] || null : picked.end || inside[inside.length - 1] || null;
  const window =
    a && b && ms(b.date) > ms(a.date) && (ubDay(a.date) !== ubDay(b.date) || ms(b.date) - ms(a.date) >= 12 * 3600 * 1000)
      ? { from: a, to: b }
      : null;

  const outside: StretchPair[] = [];
  const add = (from: StretchSnap | null, to: StretchSnap | null) => {
    if (from && to && from !== to && !outside.some((row) => row.from === from && row.to === to)) outside.push({ from, to });
  };
  if (leftOpen) add(before, a || later);
  if (rightOpen) add(base, later);
  return { window, outside };
}

/** applyCountPick-ийн дараа: зах нээлттэй бол барааг «зөвхөн жороор» эсвэл «доторх хосоор» болгоно. */
export function applyStretch(item: any, split: StretchSplit) {
  const openingQty = item.has_start ? Number(item.start) : split.outside[0]?.from.qty;
  const { window } = split;
  item.stretch_outside = split.outside;
  item.partial = false;
  item.measured_from = null;
  item.measured_until = null;
  item.next_count = null;
  item.in_period_span = Boolean(window);
  item.stretch_only = !window;
  item.has_start = Boolean(window);
  item.has_end = Boolean(window);
  item.start = window ? window.from.qty : null;
  item.end = window ? window.to.qty : null;
  item.price_start_qty = window ? window.from.qty : openingQty;
  item.start_count_date = window?.from.date ?? null;
  item.start_count_method = (window?.from as any)?.method || null;
  item.end_count_date = window?.to.date ?? null;
  item.end_count_qty = window?.to.qty ?? null;
  item.end_count_method = (window?.to as any)?.method || null;
}

/** Хоёр тооллогын хоорондох зөрүү: эхний + орлого − эцсийн − жор − бүртгэсэн хаягдал. */
export function stretchGap(input: {
  item: { id: string; name: string; unit: string; unit_price: number };
  pair: StretchPair;
  purchases: Array<{ qty: number; date: string }>;
  usage: Array<{ qty: number; date: string }>;
  wasteLogs: any[];
  kind: "day" | "later";
}): StretchGap {
  const { item, pair } = input;
  const from = ms(pair.from.date);
  const to = ms(pair.to.date);
  const inside = (date: string) => ms(date) > from && ms(date) <= to;
  const sum = (rows: Array<{ qty: number; date: string }>) =>
    rows.reduce((total, row) => (inside(row.date) ? total + (Number(row.qty) || 0) : total), 0);
  const waste = emptyWasteBuckets();
  for (const log of input.wasteLogs) {
    if (log.ingredient_id === item.id && log.date && inside(log.date)) addWasteLog(waste, log, item.id);
  }
  const raw = pair.from.qty + sum(input.purchases) - pair.to.qty - sum(input.usage);
  const qty = Math.round((raw > 0 ? Math.max(0, raw - wasteLoggedTotal(waste)) : raw) * 100) / 100 || 0;
  return {
    kind: input.kind,
    ingredient_id: item.id,
    name: item.name,
    unit: item.unit,
    from: ubDay(pair.from.date),
    to: ubDay(pair.to.date),
    qty,
    money: item.unit_price > 0 ? Math.round(qty * item.unit_price) || 0 : null,
  };
}

export type RangeSplit = {
  /** Энэ хугацаанаас хасах хэмжилт: өмнөх сүүлчийн тооллогоос хугацааны доторх сүүлчийн тооллого хүртэл. */
  window: StretchPair | null;
  /** Хугацааны доторх цорын ганц, хамгийн анхны тооллого (эхлэх тоогүй тул зөрүү бодохгүй). */
  only: StretchSnap | null;
  /** Хаагдаагүй төгсгөл: to нь хугацаанаас хойшхи тооллого, байхгүй бол хараахан тоолоогүй. */
  tail: { from: StretchSnap; to: StretchSnap | null } | null;
};

/** Сүүлийн тооллогоос хойш [startDay, endDay] дотор борлуулалт гарсан ч тоолоогүй бол тэр тооллого, дараагийнхтай нь. */
export function openTail(input: {
  history: StretchSnap[];
  startDay: string;
  endDay: string;
  saleTimes: number[];
}): RangeSplit["tail"] {
  const counts = [...input.history].sort((a, b) => ms(a.date) - ms(b.date));
  const base = counts.filter((row) => ubDay(row.date) <= input.endDay).pop();
  if (!base || ubDay(base.date) >= input.endDay) return null;
  const after = Math.max(ms(base.date), ms(ubDayStartIso(input.startDay)));
  if (!anyBetween(input.saleTimes, after, ms(ubDayEndIso(input.endDay)))) return null;
  return { from: base, to: counts.find((row) => ubDay(row.date) > input.endDay) || null };
}

/**
 * Нэгээс олон өдрийн хугацаа: тооллого хоорондын зөрүү бүхэлдээ хаалтын тооллого орсон хугацаанд, яг нэг удаа.
 * Тооллогын өдөр нь түүний огноо. null = өмнөх тооцоо хэвээр (хоёр зах тоологдсон, эсвэл огт тоологдоогүй).
 */
export function rangeSplit(input: {
  history: StretchSnap[];
  picked: { start: StretchSnap | null; end: StretchSnap | null };
  startDay: string;
  endDay: string;
  saleTimes: number[];
  purchaseTimes: number[];
}): RangeSplit | null {
  const { history, picked, startDay, endDay, saleTimes, purchaseTimes } = input;
  if (!history.length) return null;
  const counts = [...history].sort((a, b) => ms(a.date) - ms(b.date));
  const startMs = ms(ubDayStartIso(startDay));
  const before = counts.filter((row) => ubDay(row.date) < startDay).pop() || null;
  const inside = counts.filter((row) => ubDay(row.date) >= startDay && ubDay(row.date) <= endDay);
  const startCovered = Boolean(
    before &&
      (ubDay(before.date) >= addDaysStr(startDay, -1) ||
        (!anyBetween(saleTimes, ms(before.date), startMs) && !anyBetween(purchaseTimes, ms(before.date), startMs))),
  );
  const firstDay = inside[0] ? ubDay(inside[0].date) : "";
  // Өмнө нь тооллогогүй бол эхний өдрийн нээлтийн тооллого (өмнөх тооцооны сонгосон эхлэл)-оос эхэлнэ.
  const opening = picked.start && ubDay(picked.start.date) === firstDay ? picked.start : null;
  const a = before || opening || inside.filter((row) => ubDay(row.date) === firstDay).pop() || null;
  // Нээлтийн тооллогоос өмнө энэ хугацаанд борлуулалт, орлого байхгүй бол эхлэл бүрэн хаагдсан.
  const openedFirst = Boolean(!before && a && !anyBetween(saleTimes, startMs, ms(a.date)) && !anyBetween(purchaseTimes, startMs, ms(a.date)));
  if ((startCovered || openedFirst) && picked.start?.date === a!.date && picked.end && ubDay(picked.end.date) === endDay) return null;

  const b = inside[inside.length - 1] || null;
  let window: StretchPair | null = a && b && ms(b.date) > ms(a.date) ? { from: a, to: b } : null;
  // Бүтэн амарсан хугацаа: зөрүү 0, дараагийн тооллогыг энд татахгүй.
  if (!window && before && !b && !anyBetween(saleTimes, startMs, ms(ubDayEndIso(endDay)))) window = { from: before, to: before };
  return { window, only: window || before ? null : b, tail: openTail({ history, startDay, endDay, saleTimes }) };
}

/** Хугацааны тооцоонд бэлдэнэ. Өртөг = жор + бүртгэсэн хаягдал + window-ийн зөрүү. */
export function applyRange(item: any, split: RangeSplit) {
  const { window, only, tail } = split;
  item.range_mode = true;
  item.range_window = window;
  item.partial = false;
  item.in_period_span = false;
  item.measured_from = null;
  item.measured_until = null;
  item.next_count = null;
  item.stretch_only = !window && Boolean(tail?.to);
  const from: any = window?.from ?? (tail?.to ? null : tail?.from) ?? null;
  const to: any = window?.to ?? (tail ? null : only);
  item.has_start = Boolean(from);
  item.start = from ? from.qty : null;
  item.start_count_date = from?.date ?? null;
  item.start_count_method = from?.method || null;
  item.has_end = Boolean(to);
  item.end = to ? to.qty : null;
  item.end_count_qty = to ? to.qty : null;
  item.end_count_date = to?.date ?? null;
  item.end_count_method = to?.method || null;
}

export const STRETCH_TITLE = "Ашигт ороогүй тооллогын зөрүү";

export function stretchNote(singleDay: boolean) {
  return singleDay
    ? "Эдгээр нь энэ өдрийн ашигт ороогүй. Зөрүүг олон өдрийн тайланд хаалтын тооллого орсон хугацаанаас хасна."
    : "Эдгээр нь энэ хугацааны ашигт ороогүй. Зөрүүг хаалтын тооллого орсон хугацаанаас нэг удаа хасна.";
}

const shortDay = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

export function stretchRange(row: { from: string; to: string }) {
  return `${shortDay(row.from)}–${shortDay(row.to)} нийт`;
}

/** «12/20–12/22 нийт 100 гр дутуу (5,000 ₮), энэ өдрийн ашигт ороогүй» */
export function stretchValue(row: StretchGap) {
  if (row.kind === "open") return `сүүлд ${shortDay(row.from)}-нд тоолсон, дараа нь тоолоогүй, зөрүү —`;
  const tail = row.kind === "day" ? "энэ өдрийн ашигт ороогүй" : `дараа нь ${shortDay(row.to)}-нд тоолсон, энэ хугацааны ашигт ороогүй`;
  if (row.qty === 0) return `${stretchRange(row)} зөрүүгүй, ${tail}`;
  const unit = displayUnit(row.unit || "");
  const money = row.money === null ? "—" : `${Math.abs(row.money).toLocaleString("en-US")} ₮`;
  return `${stretchRange(row)} ${Math.abs(row.qty).toLocaleString("en-US")}${unit ? ` ${unit}` : ""} ${row.qty > 0 ? "дутуу" : "илүү"} (${money}), ${tail}`;
}

/** Чат болон AI-д: гарчиг, тайлбар, хамгийн их дүнтэй мөрүүд. Мөр байхгүй бол хоосон. */
export function stretchLines(data: any, limit = 8): string[] {
  const rows: StretchGap[] = data?.stretch_gaps || [];
  if (!rows.length) return [];
  const items = new Set(rows.map((row) => row.ingredient_id)).size;
  return [
    `${STRETCH_TITLE} (${items} бараа). ${stretchNote(data.period_start === data.period_end)}`,
    ...rows.slice(0, limit).map((row) => `- ${row.name}: ${stretchValue(row)}`),
    ...(rows.length > limit ? [`- бусад ${rows.length - limit} мөрийг Санхүү хэсгээс харна.`] : []),
  ];
}
