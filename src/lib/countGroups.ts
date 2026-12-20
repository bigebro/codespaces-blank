/** Шилэн/лаазтай ундааг тооллогын дэлгэц дээр нэг бүлэгт харуулах. Бааз өөрчлөхгүй. */

const PIECE_UNITS = new Set([
  "ш",
  "ширхэг",
  "ширх",
  "pc",
  "pcs",
  "piece",
  "pieces",
  "item",
  "items",
  "ea",
  "each",
]);

/** Шилэн/лаазтай ундааны нэр (бренд, ерөнхий нэр). Жорны сироп, цай, аяга орохгүй. */
const BOTTLED_DRINK_RE =
  /(?:bonaqu[ae]|бонак(?:уа|ва)?|fanta|фанта|cola|кола|coca|кока|pepsi|пепси|sprite|спрайт|7\s*-?up|seven\s*up|mirinda|миринда|schweppes|швеппс|red\s*bull|ред\s*булл|calpis|калпис|tonic|тоник|soft\s*drink|ундаа|tymbark|тимбарк|yummy|ямми|экос|ekos|fuze|фьюз)/i;

export const BOTTLED_DRINK_GROUP_MN = "Ундаа";
export const BOTTLED_DRINK_GROUP_EN = "Drinks";

export function isPieceCountUnit(unit: string): boolean {
  return PIECE_UNITS.has(String(unit || "").trim().toLowerCase());
}

function isBottledWaterName(name: string): boolean {
  const n = String(name || "").trim().toLowerCase();
  return /^(?:water|ус)(?:\s*[\d.,]+\s*(?:l|л|ml|мл|g|гр|kg|кг)?)?$/.test(n);
}

/** Ширхэгээр тоологддог лонхтой/лаазтай ундаа эсэх. */
export function isBottledDrinkItem(name: string, unit: string): boolean {
  if (!isPieceCountUnit(unit)) return false;
  const n = String(name || "").trim();
  return BOTTLED_DRINK_RE.test(n) || isBottledWaterName(n);
}

export function partitionBottledDrinks<T extends { name?: string; unit?: string }>(
  items: T[],
): { drinks: T[]; others: T[] } {
  const drinks: T[] = [];
  const others: T[] = [];
  for (const item of items) {
    if (isBottledDrinkItem(String(item.name || ""), String(item.unit || ""))) drinks.push(item);
    else others.push(item);
  }
  drinks.sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base" }),
  );
  return { drinks, others };
}
