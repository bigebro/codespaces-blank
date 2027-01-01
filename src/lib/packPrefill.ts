/**
 * Баглааны тооллого: битүү баглааны тоог урьдчилан бөглөх.
 * Хүлээгдэх битүү = сүүлийн тооллогын битүү + хойшхи орлого (баглаагаар) − хойш нээсэн баглаа.
 * Нээсэн баглаа: жороор зарцуулалт эхлээд онгорхой баглааны үлдэгдлийг дуусгана, дараа нь баглаа бүрийн цэвэр жин дуусах бүрд нэг битүү нээгдэнэ.
 * Цэвэр функц: өгөгдлийн сангаас уншихгүй.
 */
import { recipeUsageEvents } from "@/lib/betweenCounts";
import type { GramPack } from "@/lib/countingSettings";

export type PackPrefill = {
  /** Урьдчилан бөглөх битүү баглааны тоо. null бол урьдчилан бөглөхгүй. */
  expectedSealed: number | null;
  /** Жинхэнэ битүү тооллого шаардлагатай (урьдчилан бөглөхгүй). */
  requireReal: boolean;
  reason: "weekly" | "variance" | "no_pack_count" | null;
};

export const REAL_SEALED_EVERY_DAYS = 7;
export const VARIANCE_PACKS = 1;
export const VARIANCE_FRACTION = 0.15;

type CountRow = {
  ingredient_id: string;
  quantity: number | string | null;
  date: string;
  created_at?: string | null;
  count_detail?: unknown;
};
type QtyRow = { ingredient_id: string; quantity?: number | string | null; date: string };
type WasteRow = QtyRow & { type?: string | null; notes?: string | null; incident_type?: string | null };

const time = (d: string | null | undefined) => {
  const n = d ? new Date(d).getTime() : NaN;
  return Number.isFinite(n) ? n : 0;
};

function gramsPerUnit(unit: string | null | undefined) {
  const u = String(unit || "").trim().toLowerCase();
  return u === "кг" || u === "kg" ? 1000 : 1;
}

function packDetail(row: CountRow | undefined | null) {
  const d = row?.count_detail;
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (o.method !== "pack") return null;
  const sealed = Number(o.sealed);
  if (!Number.isFinite(sealed) || sealed < 0) return null;
  const open = Array.isArray(o.open_weights_g) ? o.open_weights_g.map((w) => Number(w) || 0) : [];
  const empty = Number(o.empty_bag_g) || 0;
  const openNetG = open.reduce((s, w) => s + Math.max(0, w - empty), 0);
  return { sealed, openNetG, confirmed: o.sealed_confirmed === true };
}

/** Жороор зарцуулалт онгорхой үлдэгдлээс хэтэрвэл хэдэн битүү баглаа нээсэн бэ. */
export function packsOpened(usageG: number, openNetG: number, packG: number) {
  if (!(packG > 0) || !(usageG > openNetG + 1e-9)) return 0;
  return Math.ceil((usageG - openNetG) / packG - 1e-9);
}

export function computePackPrefills(input: {
  gramPacks: Record<string, GramPack>;
  units: Record<string, string | null | undefined>;
  counts: CountRow[];
  purchases: QtyRow[];
  wasteLogs: WasteRow[];
  sales: { product_name?: string | null; quantity_sold?: number | string | null; date?: string | null }[];
  recipes: { product_name?: string | null; ingredient_id?: string | null; amount?: number | string | null }[];
  isWaste: (log: WasteRow) => boolean;
  now?: Date;
}): Record<string, PackPrefill> {
  const now = (input.now || new Date()).getTime();
  const out: Record<string, PackPrefill> = {};
  const ids = Object.keys(input.gramPacks || {});
  if (!ids.length) return out;
  const usage = recipeUsageEvents(input.sales, input.recipes);

  const between = (rows: { ingredient_id: string; date: string; qty: number }[], id: string, from: number, to: number) =>
    rows.reduce((s, r) => {
      if (r.ingredient_id !== id) return s;
      const at = time(r.date);
      return at > from && at <= to ? s + r.qty : s;
    }, 0);

  const purchaseQ = input.purchases.map((r) => ({ ingredient_id: r.ingredient_id, date: r.date, qty: Number(r.quantity) || 0 }));
  const wasteQ = input.wasteLogs
    .filter((r) => input.isWaste(r))
    .map((r) => ({ ingredient_id: r.ingredient_id, date: r.date, qty: Math.abs(Number(r.quantity) || 0) }));
  const usageQ = usage.map((r) => ({ ingredient_id: r.ingredient_id, date: r.date, qty: Number(r.qty) || 0 }));

  for (const id of ids) {
    const pack = input.gramPacks[id];
    if (!pack || !(pack.packG > 0)) continue;
    const g = gramsPerUnit(input.units[id]);
    const history = input.counts
      .filter((r) => r.ingredient_id === id && r.date)
      .sort((a, b) => time(b.date) - time(a.date) || time(b.created_at) - time(a.created_at));
    const last = history[0];
    const lastPack = packDetail(last);
    if (!last || !lastPack) {
      out[id] = { expectedSealed: null, requireReal: true, reason: "no_pack_count" };
      continue;
    }
    const lastAt = time(last.date);

    // Сүүлийн жинхэнэ (гараар тоолсон) битүү тооллого.
    const lastReal = history.find((r) => {
      const p = packDetail(r);
      return p && !p.confirmed;
    });
    const weekly = !lastReal || now - time(lastReal.date) >= REAL_SEALED_EVERY_DAYS * 86400000;

    // Сүүлийн тооллогын зөрүү: өмнөх тооллого + орлого − хаягдал − жороор зарцуулалт.
    let variance = false;
    const before = history[1];
    if (before) {
      const beforeAt = time(before.date);
      const expected =
        (Number(before.quantity) || 0) +
        between(purchaseQ, id, beforeAt, lastAt) -
        between(wasteQ, id, beforeAt, lastAt) -
        between(usageQ, id, beforeAt, lastAt);
      const diff = Math.abs((Number(last.quantity) || 0) - expected);
      const packInUnit = pack.packG / g;
      variance = diff > VARIANCE_PACKS * packInUnit + 1e-9 || (expected > 0 && diff > VARIANCE_FRACTION * expected + 1e-9);
    }

    const purchasedG = between(purchaseQ, id, lastAt, now) * g;
    const usageG = between(usageQ, id, lastAt, now) * g;
    const opened = packsOpened(usageG, lastPack.openNetG, pack.packG);
    const expectedSealed = Math.max(0, Math.round(lastPack.sealed + purchasedG / pack.packG - opened));

    if (weekly) out[id] = { expectedSealed: null, requireReal: true, reason: "weekly" };
    else if (variance) out[id] = { expectedSealed: null, requireReal: true, reason: "variance" };
    else out[id] = { expectedSealed, requireReal: false, reason: null };
  }
  return out;
}
