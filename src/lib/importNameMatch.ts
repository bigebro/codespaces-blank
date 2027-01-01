// Татан авалтын нэрийг каталогийн орцтой ойролцоогоор тааруулах.
// Том/жижиг үсэг, зай, кирилл/латин ижил төстэй үсэг, энгийн үсгийн зөрүүг тооцно.

const LOOKALIKE: Record<string, string> = {
  // латин -> кирилл
  a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у",
  // кирилл өөр хувилбар
  ё: "е", й: "и",
};

export function normalizeImportName(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\u00a0\s]+/g, " ")
    .replace(/[^\p{L}\p{N} ]+/gu, "")
    .trim()
    .split("")
    .map((ch) => LOOKALIKE[ch] || ch)
    .join("")
    .replace(/\s+/g, "");
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

export type MatchCandidate = { id: string; name: string; unit?: string | null };

export type NameMatch = { id: string; name: string; score: number; exact: boolean };

/** Хамгийн ойр орц. Ойролцоо биш бол null. aliases: normalizeImportName(нэр) -> ingredient id. */
export function bestIngredientMatch(
  name: string,
  ingredients: MatchCandidate[],
  aliases: Record<string, string> = {},
): NameMatch | null {
  const key = normalizeImportName(name);
  if (!key) return null;
  const aliasId = aliases[key];
  if (aliasId) {
    const hit = ingredients.find((i) => i.id === aliasId);
    if (hit) return { id: hit.id, name: hit.name, score: 1, exact: true };
  }
  let best: NameMatch | null = null;
  for (const ing of ingredients) {
    const other = normalizeImportName(ing.name);
    if (!other) continue;
    if (other === key) return { id: ing.id, name: ing.name, score: 1, exact: true };
    const dist = editDistance(key, other);
    const longest = Math.max(key.length, other.length);
    const score = 1 - dist / longest;
    const close = dist <= 1 || (longest >= 6 && dist <= 2) || (key.length >= 4 && (other.startsWith(key) || key.startsWith(other)) && Math.abs(key.length - other.length) <= 3);
    if (!close) continue;
    if (!best || score > best.score) best = { id: ing.id, name: ing.name, score, exact: false };
  }
  return best;
}
