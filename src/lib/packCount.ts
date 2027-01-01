/** Граммаар хэмждэг барааг битүү баглаагаар тоолох (counting-rules.md 6). Мл-ийн «Лаазны тооллого»-той ижил санаа. */
import { parseLocaleNumber } from "@/lib/bottleCount";
import type { GramPack } from "@/lib/countingSettings";

export type PackDraft = {
  kind: "pack";
  sealed: string;
  open: string[];
  /** Битүүг урьдчилан бөглөсөн тоогоор баталгаажуулсан (гараар тоолоогүй). */
  sealedConfirmed?: boolean;
  /** Битүүг хараахан баталгаажуулаагүй/оруулаагүй. */
  sealedPending?: boolean;
};

export function isGramUnit(unit: string | null | undefined) {
  const u = String(unit || "").trim().toLowerCase();
  return u === "гр" || u === "г" || u === "g" || u === "кг" || u === "kg";
}

function gramsPerUnit(unit: string | null | undefined) {
  const u = String(unit || "").trim().toLowerCase();
  return u === "кг" || u === "kg" ? 1000 : 1;
}

export function emptyPackDraft(): PackDraft {
  return { kind: "pack", sealed: "", open: [""] };
}

export function parsePackDraft(raw: string): PackDraft | null {
  const text = String(raw || "").trim();
  if (!text.startsWith("{")) return null;
  try {
    const p = JSON.parse(text);
    if (!p || p.kind !== "pack") return null;
    return {
      kind: "pack",
      sealed: String(p.sealed ?? ""),
      open: Array.isArray(p.open) && p.open.length ? p.open.map((w: unknown) => String(w ?? "")) : [""],
      ...(p.sealedConfirmed === true ? { sealedConfirmed: true } : {}),
      ...(p.sealedPending === true ? { sealedPending: true } : {}),
    };
  } catch {
    return null;
  }
}

export function encodePackDraft(draft: PackDraft) {
  return JSON.stringify(draft);
}

export function packDraftOf(raw: string): PackDraft {
  return parsePackDraft(raw) || emptyPackDraft();
}

export type PackResult =
  | { ok: true; quantity: number; detail: Record<string, unknown> }
  | { ok: false; error: string };

/** битүү баглаа x баглааны хэмжээ + (онгорхой жин − хоосон уут). Үр дүн барааны нэгжээр. */
export function computePackTotal(draft: PackDraft, pack: GramPack, unit: string | null | undefined): PackResult {
  if (!(pack.packG > 0)) return { ok: false, error: "Баглааны хэмжээ тохируулаагүй байна." };
  if (draft.sealedPending) return { ok: false, error: "Битүү баглааны тоог баталгаажуулна уу." };
  const sealedRaw = draft.sealed.trim();
  const sealed = sealedRaw === "" ? 0 : parseLocaleNumber(sealedRaw);
  if (sealed == null || sealed < 0 || !Number.isInteger(sealed)) return { ok: false, error: "Битүү баглааны тоо бүхэл тоо байна." };
  let openG = 0;
  const openWeights: number[] = [];
  for (const text of draft.open) {
    if (String(text).trim() === "") continue;
    const w = parseLocaleNumber(text);
    if (w == null || w < 0) return { ok: false, error: "Жин оруулна уу." };
    if (w + 1e-9 < pack.emptyBagG) return { ok: false, error: "Жин хоосон уутны жингээс бага байна." };
    openWeights.push(w);
    openG += Math.max(0, w - pack.emptyBagG);
  }
  if (sealedRaw === "" && openWeights.length === 0) return { ok: false, error: "Тоо оруулна уу." };
  const grams = sealed * pack.packG + openG;
  const quantity = Math.round((grams / gramsPerUnit(unit)) * 1000) / 1000;
  return {
    ok: true,
    quantity,
    detail: {
      method: "pack",
      pack_g: pack.packG,
      empty_bag_g: pack.emptyBagG,
      sealed,
      open_weights_g: openWeights,
      grams: Math.round(grams * 100) / 100,
      ...(draft.sealedConfirmed ? { sealed_confirmed: true } : {}),
    },
  };
}
