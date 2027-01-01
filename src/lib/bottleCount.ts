import { parseRoughDraft } from "@/lib/roughCount";
import { computePackTotal, isGramUnit, parsePackDraft } from "@/lib/packCount";
import type { GramPack } from "@/lib/countingSettings";
export const DEFAULT_SYRUP_DENSITY = 1.3;
export const WEIGHT_TOLERANCE_G = 5;
export const FULL_WEIGHT_TOLERANCE = 0.05;
export const OPEN_BOTTLE_GUIDE = "Онгорхой савыг жинлээд грамм оруулна уу (мл руу хөрвүүлнэ)";
export const BOTTLE_SETUP_FALLBACK = "Лаазны тохиргоо дутуу. Мл-ээр тоолно уу.";

export type BottleSize = {
  id: string;
  label: string;
  fullMl: number;
  emptyWeightG: number;
};

export type BottleDraftSize = {
  sizeId: string;
  sealed: string;
  openWeights: string[];
  sealedConfirmed?: boolean;
  sealedPending?: boolean;
};

export type BottleDraft = {
  kind: "bottle";
  sizes: BottleDraftSize[];
};

export function parseLocaleNumber(value: string) {
  const text = String(value || "").trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function effectiveDensity(density: number | null | undefined) {
  const n = Number(density);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SYRUP_DENSITY;
}

export function isBottleEnabled(item: { bottle_count_enabled?: boolean | null; bottleCountEnabled?: boolean | null }) {
  return item.bottle_count_enabled === true || item.bottleCountEnabled === true;
}

export function isBottleSetupComplete(sizes: BottleSize[] | null | undefined) {
  if (!sizes || sizes.length === 0) return false;
  return sizes.every((size) => Number(size.fullMl) > 0 && Number(size.emptyWeightG) > 0);
}

export function showBottleCount(
  item: { bottle_count_enabled?: boolean | null; bottleCountEnabled?: boolean | null },
  sizes: BottleSize[] | null | undefined,
) {
  return isBottleEnabled(item) && isBottleSetupComplete(sizes);
}

export function calibrateDensity(fullWeightG: number, emptyWeightG: number, fullMl: number) {
  if (!(fullWeightG > emptyWeightG) || !(fullMl > 0)) return null;
  const density = (fullWeightG - emptyWeightG) / fullMl;
  return Number.isFinite(density) && density > 0 ? Math.round(density * 1000) / 1000 : null;
}

export function emptyBottleDraft(sizes: BottleSize[]): BottleDraft {
  return {
    kind: "bottle",
    sizes: sizes.map((size) => ({ sizeId: size.id, sealed: "", openWeights: [""] })),
  };
}

export function parseBottleDraft(raw: string): BottleDraft | null {
  const text = String(raw || "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || parsed.kind !== "bottle" || !Array.isArray(parsed.sizes)) return null;
    const sizes: BottleDraftSize[] = parsed.sizes.map((row: any) => ({
      sizeId: String(row.sizeId || ""),
      sealed: String(row.sealed ?? ""),
      openWeights: Array.isArray(row.openWeights) ? row.openWeights.map((w: unknown) => String(w ?? "")) : [""],
      ...(row.sealedConfirmed === true ? { sealedConfirmed: true } : {}),
      ...(row.sealedPending === true ? { sealedPending: true } : {}),
    }));
    return { kind: "bottle", sizes };
  } catch {
    return null;
  }
}

export function encodeBottleDraft(draft: BottleDraft) {
  return JSON.stringify(draft);
}

export function mergeBottleDraft(raw: string, sizes: BottleSize[]): BottleDraft {
  const parsed = parseBottleDraft(raw);
  const byId = new Map((parsed?.sizes || []).map((row) => [row.sizeId, row]));
  return {
    kind: "bottle",
    sizes: sizes.map((size) => {
      const existing = byId.get(size.id);
      return {
        sizeId: size.id,
        sealed: existing?.sealed ?? "",
        openWeights: existing?.openWeights?.length ? existing.openWeights : [""],
        ...(existing?.sealedConfirmed ? { sealedConfirmed: true } : {}),
        ...(existing?.sealedPending ? { sealedPending: true } : {}),
      };
    }),
  };
}

export function bottleDraftHasEntry(draft: BottleDraft) {
  return draft.sizes.some(
    (row) => row.sealed.trim() !== "" || row.openWeights.some((weight) => String(weight).trim() !== ""),
  );
}

export type OpenWeightResult =
  | { ok: true; ml: number }
  | { ok: false; error: string };

export function openBottleMl(weightG: number, emptyWeightG: number, density: number, fullMl: number): OpenWeightResult {
  if (!Number.isFinite(weightG)) return { ok: false, error: "Жин оруулна уу." };
  if (!(emptyWeightG > 0) || !(density > 0) || !(fullMl > 0)) {
    return { ok: false, error: BOTTLE_SETUP_FALLBACK };
  }
  if (weightG + 1e-9 < emptyWeightG - WEIGHT_TOLERANCE_G) {
    return { ok: false, error: "Жин хоосон савны жингээс бага байна." };
  }
  const fullWeight = emptyWeightG + fullMl * density;
  const maxWeight = fullWeight * (1 + FULL_WEIGHT_TOLERANCE);
  if (weightG - 1e-9 > maxWeight) {
    return { ok: false, error: "Жин бүтэн савны жингээс их байна." };
  }
  const ml = Math.max(0, (weightG - emptyWeightG) / density);
  return { ok: true, ml: Math.round(ml * 100) / 100 };
}

export type BottleCountDetail = {
  method: "bottle";
  sealed_confirmed?: boolean;
  density: number;
  sizes: {
    size_id: string;
    label: string;
    full_ml: number;
    empty_g: number;
    sealed: number;
    open_weights_g: number[];
    open_ml: number[];
  }[];
};

export type BottleComputeResult =
  | { ok: true; ml: number; detail: BottleCountDetail }
  | { ok: false; error: string; ml: number | null };

export function computeBottleTotal(draft: BottleDraft, sizes: BottleSize[], density: number | null | undefined): BottleComputeResult {
  if (!isBottleSetupComplete(sizes)) return { ok: false, error: BOTTLE_SETUP_FALLBACK, ml: null };
  const dens = effectiveDensity(density);
  const sizeById = new Map(sizes.map((size) => [size.id, size]));
  let total = 0;
  const detailSizes: BottleCountDetail["sizes"] = [];
  for (const row of draft.sizes) {
    const size = sizeById.get(row.sizeId);
    if (!size) continue;
    if (row.sealedPending) return { ok: false, error: "Битүү лааз/савны тоог баталгаажуулна уу.", ml: null };
    const sealedRaw = row.sealed.trim();
    const sealed = sealedRaw === "" ? 0 : parseLocaleNumber(row.sealed);
    if (sealed == null || sealed < 0 || !Number.isInteger(sealed)) {
      return { ok: false, error: "Бүтэн лаазны тоо бүхэл тоо байна.", ml: null };
    }
    const openMls: number[] = [];
    const openWeights: number[] = [];
    for (const weightText of row.openWeights) {
      if (String(weightText).trim() === "") continue;
      const weight = parseLocaleNumber(weightText);
      if (weight == null) return { ok: false, error: "Жин оруулна уу.", ml: null };
      const open = openBottleMl(weight, size.emptyWeightG, dens, size.fullMl);
      if (!open.ok) return { ok: false, error: open.error, ml: null };
      openMls.push(open.ml);
      openWeights.push(weight);
    }
    total += sealed * size.fullMl + openMls.reduce((sum, ml) => sum + ml, 0);
    detailSizes.push({
      size_id: size.id,
      label: size.label,
      full_ml: size.fullMl,
      empty_g: size.emptyWeightG,
      sealed,
      open_weights_g: openWeights,
      open_ml: openMls,
    });
  }
  if (total < 0) return { ok: false, error: "Нийт мл 0-ээс бага байж болохгүй.", ml: null };
  return {
    ok: true,
    ml: Math.round(total * 100) / 100,
    detail: {
      method: "bottle",
      density: dens,
      sizes: detailSizes,
      ...(draft.sizes.some((row) => row.sealedConfirmed) ? { sealed_confirmed: true } : {}),
    },
  };
}

export function sizesFromIngredient(item: {
  bottleSizes?: BottleSize[] | null;
  bottle_sizes?: any[] | null;
}): BottleSize[] {
  if (item.bottleSizes && item.bottleSizes.length) return item.bottleSizes;
  return (item.bottle_sizes || []).map((row) => ({
    id: String(row.id),
    label: row.label || `${row.full_ml ?? row.fullMl} мл`,
    fullMl: Number(row.full_ml ?? row.fullMl) || 0,
    emptyWeightG: Number(row.empty_weight_g ?? row.emptyWeightG) || 0,
  }));
}

export function resolveCountValue(
  raw: string,
  item: {
    bottle_count_enabled?: boolean | null;
    bottleCountEnabled?: boolean | null;
    bottleSizes?: BottleSize[] | null;
    bottle_sizes?: any[] | null;
    density_g_per_ml?: number | null;
    densityGPerMl?: number | null;
    allow_rough_count?: boolean | null;
    allowRoughCount?: boolean | null;
    par_level?: number | null;
    parLevel?: number | null;
    last_purchase_qty?: number | null;
    lastPurchaseQty?: number | null;
    gramPack?: GramPack | null;
    gram_pack?: GramPack | null;
    unit?: string | null;
  },
): { ok: true; quantity: number; method: "bottle" | "exact" | "rough"; detail?: Record<string, unknown> } | { ok: false; error: string } {
  const gramPack = item.gramPack ?? item.gram_pack ?? null;
  if (gramPack && isGramUnit(item.unit) && parsePackDraft(raw)) {
    const packed = computePackTotal(parsePackDraft(raw)!, gramPack, item.unit);
    if (!packed.ok) return { ok: false, error: packed.error };
    // count_method нь exact: баглааны задаргаа count_detail дотор.
    return { ok: true, quantity: packed.quantity, method: "exact", detail: packed.detail };
  }
  const sizes = sizesFromIngredient(item);
  if (showBottleCount(item, sizes)) {
    const computed = computeBottleTotal(mergeBottleDraft(raw, sizes), sizes, item.densityGPerMl ?? item.density_g_per_ml);
    if (!computed.ok) return { ok: false, error: computed.error };
    return { ok: true, quantity: computed.ml, method: "bottle", detail: computed.detail };
  }
  const rough = parseRoughDraft(raw);
  if (rough) {
    return { ok: true, quantity: rough.qty, method: "rough", detail: { kind: "rough", tap: rough.tap } };
  }
  const qty = parseLocaleNumber(raw);
  if (qty == null || qty < 0) return { ok: false, error: "Тоо оруулна уу." };
  return { ok: true, quantity: qty, method: "exact" };
}
