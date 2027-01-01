import { bestIngredientMatch, normalizeImportName } from "@/lib/importNameMatch";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export type DupIngredient = { id: string; name: string; unit: string | null; created_at?: string | null };
export type DupStats = {
  purchases: number | null;
  history: number | null;
  recipes: number | null;
  recentSales: number;
};
export type DupItem = DupIngredient & { purchases: number | null; history: number | null };
export type DupPair = { key: string; main: DupItem; duplicate: DupItem; similarity: number };

export const norm = (v: unknown) => String(v ?? "").replace(/[\u00a0\s]+/g, " ").trim().toLowerCase();
export const pairKey = (a: string, b: string) => [a, b].sort().join(":");
export const DISMISSED_KEY = "dismissedIngredientPairs";
export const objectOf = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};

export function isMissingTable(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" ||
    (/ingredient_merges/.test(err.message || "") && /does not exist|schema cache/i.test(err.message || ""));
}

export async function fetchAll<T = any>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await build(offset, offset + 999);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

const NUMERIC = /^\d/;
const SUFFIXES = ["ны", "н", "ний", "ын", "ийн", "ийг", "ыг"].map((s) => normalizeImportName(s));

function tokens(name: unknown): string[] {
  return (String(name ?? "").toLowerCase().match(/\d+(?:[.,]\d+)?%?\p{L}*|\p{L}+/gu) || [])
    .map((t) => normalizeImportName(t))
    .filter(Boolean);
}

function sameWord(a: string, b: string) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short) && SUFFIXES.includes(long.slice(short.length));
}

/** Зөвхөн нэр нь маш төстэй хосыг давхардсан гэж үзнэ. */
export function duplicateSimilarity(a: DupIngredient, b: DupIngredient): number {
  let x = tokens(a.name);
  let y = tokens(b.name);
  if (!x.length || !y.length) return 0;

  const xn = x.filter((t) => NUMERIC.test(t));
  const yn = y.filter((t) => NUMERIC.test(t));
  // Өөр хувь, хэмжээтэй хоёр бараа (жишээ нь 8oz, 12oz) тусдаа.
  if (xn.length && yn.length && xn.join("|") !== yn.join("|")) return 0;
  // «Сүү» ба «Сүү 3.2%»: зөвхөн нэг дээр нь байгаа тоон нэмэлтийг хасна.
  if ((xn.length === 0) !== (yn.length === 0)) {
    const xBase = x.filter((t) => !NUMERIC.test(t));
    const yBase = y.filter((t) => !NUMERIC.test(t));
    if (xBase.length && yBase.length) {
      x = xBase;
      y = yBase;
    }
  }

  y = y.map((t) => x.find((w) => sameWord(w, t)) ?? t);

  const left = x.join(" ");
  const right = y.join(" ");
  const match = bestIngredientMatch(left, [{ id: b.id, name: right }]);
  const score = normalizeImportName(left) === normalizeImportName(right) ? 1 : match?.score ?? 0;

  const sameUnits = Boolean(norm(a.unit)) && norm(a.unit) === norm(b.unit);
  const sameBase = sameWord(x[0], y[0]);
  if (score >= 0.85) return score;
  if (sameUnits && sameBase && score >= 0.8 && Math.min(normalizeImportName(left).length, normalizeImportName(right).length) >= 8) return score;
  return 0;
}

export function mainScore(item: DupIngredient, s: DupStats, now = Date.now()): number {
  const name = String(item.name || "").trim();
  const words = name.split(/\s+/).filter(Boolean).length;
  const extras = (name.match(/\d+(?:[.,]\d+)?%?|[^\p{L}\p{N}\s]/gu) || []).length;
  const created = item.created_at ? Date.parse(item.created_at) : NaN;
  const age = Number.isFinite(created) ? Math.min(0.5, Math.max(0, (now - created) / (365 * 86400000)) * 0.1) : 0;
  return (
    12 * Math.log1p(s.purchases || 0) +
    4 * Math.log1p(s.history || 0) +
    2 * Math.log1p(s.recipes || 0) +
    0.7 * Math.log1p(s.recentSales || 0) -
    0.3 * extras -
    0.15 * Math.max(0, words - 1) -
    0.005 * name.length +
    age
  );
}

export function detectedPairs(ingredients: DupIngredient[], dismissed: Set<string>) {
  const pairs: { a: DupIngredient; b: DupIngredient; key: string; similarity: number }[] = [];
  for (let i = 0; i < ingredients.length; i++) {
    for (let j = i + 1; j < ingredients.length; j++) {
      const a = ingredients[i];
      const b = ingredients[j];
      const key = pairKey(a.id, b.id);
      if (dismissed.has(key)) continue;
      const similarity = duplicateSimilarity(a, b);
      if (similarity > 0) pairs.push({ a, b, key, similarity });
    }
  }
  return pairs;
}

export async function loadDismissed(clientId: string) {
  const { data, error } = await supabaseAdmin.from("client_settings").select("features, updated_at").eq("client_id", clientId).maybeSingle();
  if (error) throw new Error(error.message);
  const features = objectOf(data?.features);
  const dismissed = new Set<string>(Array.isArray(features[DISMISSED_KEY]) ? features[DISMISSED_KEY].map(String) : []);
  return { data, features, dismissed };
}
