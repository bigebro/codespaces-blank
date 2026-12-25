// AI-ийн нэр тулгалт: том/жижиг үсэг, илүү зай, кирилл/латин бичлэг, харагдах байдлаараа ижил үсгийг ялгахгүй.
import { sanitizeName, transliterate } from "@/lib/autoReconcile";
import { sameDrinkSize } from "@/lib/drinkSize";

// Латин үсэгтэй ижил харагддаг кирилл үсэг (жишээ нь «Сүү» доторх латин «c»).
const LOOKALIKE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "к": "k", "м": "m", "т": "t", "в": "b", "н": "h",
};

// Кирилл үгэнд орсон латин ижил харагдах үсгийг кирилл рүү буцаана («cүү» -> «сүү»).
const LATIN_TO_CYRILLIC: Record<string, string> = Object.fromEntries(
  Object.entries(LOOKALIKE).map(([cyr, lat]) => [lat, cyr]),
);

export function aiNameKey(name: unknown): string {
  let clean = sanitizeName(String(name || ""));
  if (/[\u0400-\u04ff]/.test(clean) && /[a-z]/.test(clean)) {
    clean = clean
      .split("")
      .map((c) => LATIN_TO_CYRILLIC[c] || c)
      .join("");
  }
  return transliterate(clean).replace(/\s+/g, " ").trim();
}

export function sameAiName(a: unknown, b: unknown): boolean {
  const ka = aiNameKey(a);
  return ka.length > 0 && ka === aiNameKey(b);
}


export type RecipeNameMatch = {
  /** Таарсан жорын нэрс (recipes.product_name-д хадгалагдсан хэлбэрээр). */
  names: string[];
  /** Яг ижил нэр байхгүй бөгөөд өөр өөр хэд хэдэн жорын нэр адилхан таарсан. */
  ambiguous: boolean;
};

/** Зайны ялгааг үл тооно: «Hot Milk» = «HotMilk». */
function tolerantKey(name: unknown): string {
  return aiNameKey(name).replace(/\s+/g, "");
}

/**
 * Борлуулалтын нэрийг жорын нэртэй тулгана.
 * 1. Яг ижил нэр (зайны захыг л арилгана) байвал тэр нь үргэлж ялна.
 * 2. Үгүй бол том/жижиг үсэг, зай, латин/кирилл бичлэг, ижил харагддаг үсгийг ялгахгүй тааруулна.
 *    Ундааны хэмжээ өөр нэрс (Латте / Латте M / Латте L) хоорондоо хэзээ ч таарахгүй.
 * 3. Ийм тааралт өөр өөр хэд хэдэн жорын нэр дээр гарвал ambiguous = true, names = нэр дэвшигчид.
 */
export function matchRecipeNames(saleName: unknown, recipeNames: Iterable<unknown>): RecipeNameMatch {
  const sale = String(saleName ?? "").trim();
  if (!sale) return { names: [], ambiguous: false };
  const list = [...new Set(Array.from(recipeNames, (n) => String(n ?? "")).filter((n) => n.trim()))];

  const exact = list.filter((n) => n.trim() === sale);
  if (exact.length) return { names: exact, ambiguous: false };

  const key = tolerantKey(sale);
  if (!key) return { names: [], ambiguous: false };
  const tolerant = list.filter((n) => tolerantKey(n) === key && sameDrinkSize(sale, n));
  return { names: tolerant, ambiguous: tolerant.length > 1 };
}
