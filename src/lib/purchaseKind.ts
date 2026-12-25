/**
 * Татан авалтын мөр «Орц» (агуулах, өртөг) эсвэл «Зардал» (үйл ажиллагааны зардал, OPEX) болохыг таана.
 * Таамаг нь зөвхөн урьдчилан сонгоно; хадгалахын өмнө хүн өөрчилж болно.
 * Хадгалсан байдал: ingredient_id-тай бол «Орц», ingredient_id хоосон бол «Зардал» (OPEX тооцоо үүнийг л хардаг).
 */

export type PurchaseKind = "ingredient" | "expense";

export const PURCHASE_KIND_LABEL: Record<PurchaseKind, string> = {
  ingredient: "Орц",
  expense: "Зардал",
};

/** Масс импортын хуучин хүнсний бус түлхүүр үгс + латин/өөр бичлэг. */
export const NON_FOOD_KEYWORDS = [
  "сальфетка",
  "салфетка",
  "salfetka",
  "аяга",
  "уут",
  "угаагч",
  "соруул",
  "таг",
  "саван",
  "bucket",
  "soap",
  "napkin",
  "rubber",
  "lid",
  "straw",
  "cup",
  "bags",
];

/** Богино үг бусад үгийн дотор тааралдаж болно («таг» ⊂ «тараг»): бүтэн үгээр л тааруулна. */
const WHOLE_WORD = new Set(["таг", "lid", "cup", "bags", "уут"]);

/** Сав баглаа боодол: каталогт байхгүй бол эргэлзээтэй. */
const PACKAGING_KEYWORDS = ["аяга", "cup", "таг", "lid", "уут", "bags", "соруул", "straw"];

export function purchaseNameKey(str: unknown) {
  return String(str ?? "")
    .replace(/[\r\n\u00a0"'.]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function words(name: string) {
  return purchaseNameKey(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function hits(name: string, keyword: string) {
  const key = purchaseNameKey(name);
  if (!key) return false;
  if (WHOLE_WORD.has(keyword)) return words(name).includes(keyword);
  return key.includes(keyword);
}

export function nonFoodKeyword(name: string): string | null {
  const found = NON_FOOD_KEYWORDS.filter((k) => hits(name, k));
  // «Аяга угаагч» нь сав баглаа боодол биш, цэвэрлэгээний бараа.
  return found.find((k) => !PACKAGING_KEYWORDS.includes(k)) || found[0] || null;
}

export type GuessIngredient = { id: string; name: string };

export type PurchaseGuess = {
  /** Урьдчилан сонгох утга. null = танихгүй нэр, хүн өөрөө сонгоно. */
  kind: PurchaseKind | null;
  /** Нэртэй таарсан каталогийн орц. */
  ingredientId: string | null;
  known: "ingredient" | "non_food" | "unknown";
  doubtful: boolean;
  reason: string;
};

export function guessPurchaseKind(
  name: string,
  ingredients: GuessIngredient[],
  recipeIngredientIds: Iterable<string> = [],
): PurchaseGuess {
  const key = purchaseNameKey(name);
  const match = key ? ingredients.find((i) => purchaseNameKey(i.name) === key) : undefined;
  const keyword = nonFoodKeyword(name);
  const used = recipeIngredientIds instanceof Set ? recipeIngredientIds : new Set(recipeIngredientIds);
  if (match) {
    const inRecipe = used.has(match.id);
    // Каталогт бүртгэлтэй сав баглаа боодол агуулахад тоологддог тул жоргүй ч «Орц» хэвээр.
    if (keyword && !inRecipe && !PACKAGING_KEYWORDS.includes(keyword)) {
      return {
        kind: "expense",
        ingredientId: match.id,
        known: "non_food",
        doubtful: false,
        reason: `«${keyword}» хүнсний бус нэр, жорд хэрэглэгдээгүй`,
      };
    }
    return {
      kind: "ingredient",
      ingredientId: match.id,
      known: "ingredient",
      doubtful: Boolean(keyword),
      reason: keyword && inRecipe
        ? "Жорд хэрэглэгддэг тул орц хэвээр"
        : keyword
          ? "Каталогт бүртгэлтэй сав баглаа боодол"
          : "Каталогт бүртгэлтэй орц",
    };
  }
  if (keyword) {
    return {
      kind: "expense",
      ingredientId: null,
      known: "non_food",
      doubtful: PACKAGING_KEYWORDS.includes(keyword),
      reason: `«${keyword}» хүнсний бус нэр`,
    };
  }
  return { kind: null, ingredientId: null, known: "unknown", doubtful: false, reason: "Каталогт байхгүй шинэ нэр" };
}

/** Хадгалсан мөрийн одоогийн төрөл. */
export function savedPurchaseKind(log: { ingredient_id?: string | null }): PurchaseKind {
  return log.ingredient_id ? "ingredient" : "expense";
}

/**
 * Хадгалах мөрийн талбарууд. «Зардал» бол ingredient_id хоосон + non_food_item,
 * «Орц» бол ingredient_id + non_food_item хоосон. Ингэснээр нэг худалдан авалт
 * өртөг ба OPEX-ийн аль нэгэнд л орно.
 */
export function purchaseKindFields(kind: PurchaseKind, ingredientId: string | null, name: string) {
  if (kind === "expense") return { ingredient_id: null, non_food_item: name };
  return { ingredient_id: ingredientId, non_food_item: null };
}
