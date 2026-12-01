export const ROUGH_REASON = "Ойролцоогоор тоолсон";
export const ROUGH_EXACT_LABEL = "Яг тоо бичих";
export const ROUGH_BACK_LABEL = "Ойролцоогоор тоолох";

export const ROUGH_TAPS = [
  { key: "empty" as const, label: "Хоосон", fraction: 0 },
  { key: "low" as const, label: "Бага", fraction: 0.25 },
  { key: "half" as const, label: "Хагас", fraction: 0.5 },
  { key: "full" as const, label: "Дүүрэн", fraction: 1 },
];

export type RoughTapKey = (typeof ROUGH_TAPS)[number]["key"];

export type RoughDraft = {
  kind: "rough";
  tap: RoughTapKey;
  qty: number;
};

export function isRoughTicked(item: { allow_rough_count?: boolean | null; allowRoughCount?: boolean | null }) {
  return item.allow_rough_count === true || item.allowRoughCount === true;
}

export function lastPurchaseQtyByIngredient(
  rows: Array<{ ingredient_id?: string | null; quantity?: number | string | null; date?: string | null }>,
) {
  const map = new Map<string, number>();
  const sorted = [...(rows || [])]
    .filter((row) => row.ingredient_id && row.date)
    .sort((a, b) => new Date(String(b.date)).getTime() - new Date(String(a.date)).getTime());
  for (const row of sorted) {
    const id = String(row.ingredient_id);
    if (map.has(id)) continue;
    const qty = Number(row.quantity);
    if (Number.isFinite(qty) && qty > 0) map.set(id, qty);
  }
  return map;
}

export function roughFullQty(parLevel?: number | null, lastPurchaseQty?: number | null) {
  const par = Number(parLevel);
  if (Number.isFinite(par) && par > 0) return par;
  const last = Number(lastPurchaseQty);
  if (Number.isFinite(last) && last > 0) return last;
  return null;
}

export function itemRoughFullQty(item: {
  par_level?: number | null;
  parLevel?: number | null;
  last_purchase_qty?: number | null;
  lastPurchaseQty?: number | null;
}) {
  return roughFullQty(item.par_level ?? item.parLevel, item.last_purchase_qty ?? item.lastPurchaseQty);
}

export function showRoughCount(
  item: {
    allow_rough_count?: boolean | null;
    allowRoughCount?: boolean | null;
    bottle_count_enabled?: boolean | null;
    bottleCountEnabled?: boolean | null;
    par_level?: number | null;
    parLevel?: number | null;
    last_purchase_qty?: number | null;
    lastPurchaseQty?: number | null;
  },
  bottleReady: boolean,
) {
  if (bottleReady) return false;
  if (!isRoughTicked(item)) return false;
  return itemRoughFullQty(item) != null;
}

export function roughQuantity(fraction: number, fullQty: number) {
  return Math.round(fullQty * fraction * 100) / 100;
}

export function encodeRoughDraft(tap: RoughTapKey, qty: number) {
  return JSON.stringify({ kind: "rough", tap, qty });
}

export function parseRoughDraft(raw: string): RoughDraft | null {
  const text = String(raw || "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || parsed.kind !== "rough") return null;
    const tap = ROUGH_TAPS.find((row) => row.key === parsed.tap);
    const qty = Number(parsed.qty);
    if (!tap || !Number.isFinite(qty) || qty < 0) return null;
    return { kind: "rough", tap: tap.key, qty };
  } catch {
    return null;
  }
}

export function isRoughDraftFilled(raw: string | undefined | null) {
  return Boolean(parseRoughDraft(String(raw || "")));
}

export function countMethodLabel(method?: string | null) {
  if (method === "rough") return "Ойролцоогоор";
  if (method === "bottle") return "Лааз";
  if (method === "exact") return "Яг";
  return "—";
}

export function isRoughCountMethod(method?: string | null) {
  return method === "rough";
}
