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
export function isBottledDrinkItem(name: string, unit: string, bottledByCategory = false): boolean {
  if (bottledByCategory) return true;
  if (!isPieceCountUnit(unit)) return false;
  const n = String(name || "").trim();
  return BOTTLED_DRINK_RE.test(n) || isBottledWaterName(n);
}

function cleanProductName(value: unknown) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Хүйтэн ундааны ангилал. Халуун ундаа орохгүй. */
export function isColdDrinkCategory(category: unknown): boolean {
  const c = String(category || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!c || c.includes("hot") || c.includes("халуун")) return false;
  return c === "cold_beverage" || c.includes("cold") || c === "drink" || c === "drinks" || c === "ундаа" || c === "beverage";
}

/**
 * Ангиллаар шилэн/лаазтай ундаа: хүйтэн ундааны ангилалтай бүтээгдэхүүн,
 * жор нь ганц орцтой (лонхоороо зарагддаг) бол тэр орц.
 */
export function bottledDrinkIdsByCategory(
  products: { name?: string | null; category?: string | null }[],
  recipes: { product_name?: string | null; ingredient_id?: string | null }[],
): Set<string> {
  const cold = new Set(
    (products || []).filter((p) => isColdDrinkCategory(p.category)).map((p) => cleanProductName(p.name)).filter(Boolean),
  );
  const byProduct = new Map<string, Set<string>>();
  for (const r of recipes || []) {
    const key = cleanProductName(r.product_name);
    if (!key || !r.ingredient_id || !cold.has(key)) continue;
    (byProduct.get(key) || byProduct.set(key, new Set()).get(key)!).add(String(r.ingredient_id));
  }
  const ids = new Set<string>();
  for (const set of byProduct.values()) if (set.size === 1) ids.add([...set][0]);
  return ids;
}

export function partitionBottledDrinks<T extends { id?: string; name?: string; unit?: string }>(
  items: T[],
  categoryIds?: Set<string>,
): { drinks: T[]; others: T[] } {
  const drinks: T[] = [];
  const others: T[] = [];
  for (const item of items) {
    const byCategory = Boolean(categoryIds && item.id && categoryIds.has(String(item.id)));
    if (isBottledDrinkItem(String(item.name || ""), String(item.unit || ""), byCategory)) drinks.push(item);
    else others.push(item);
  }
  drinks.sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base" }),
  );
  return { drinks, others };
}
