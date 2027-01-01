"use client";

import { useEffect, useState } from "react";
import {
  OPEN_BOTTLE_GUIDE,
  computeBottleTotal,
  effectiveDensity,
  encodeBottleDraft,
  mergeBottleDraft,
  openBottleMl,
  parseLocaleNumber,
  type BottleDraftSize,
  type BottleSize,
} from "@/lib/bottleCount";
import type { PackPrefill } from "@/lib/packPrefill";
import SealedCountQuestion, { formatCountTotal } from "@/features/kiosk/SealedCountQuestion";

export function bottlePrefillOf(prefill: PackPrefill | null | undefined) {
  return prefill?.bottlePrefill ?? prefill ?? null;
}

const num = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

export default function BottleCountFields({
  sizes,
  density,
  value,
  onChange,
  prefill: rawPrefill = null,
  forceReal = false,
  disabled = false,
}: {
  sizes: BottleSize[];
  density?: number | null;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
  prefill?: PackPrefill | null;
  forceReal?: boolean;
  disabled?: boolean;
}) {
  const draft = mergeBottleDraft(value, sizes);
  const dens = effectiveDensity(density);
  const prefill = bottlePrefillOf(rawPrefill);
  const [cleared, setCleared] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!value) setCleared({});
  }, [value]);
  const input = "mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-right text-white font-mono";

  function expectedOf(sizeId: string): number | null {
    if (!prefill || prefill.requireReal || forceReal) return null;
    const n = prefill.bottles?.[sizeId] ?? (sizes.length === 1 ? prefill.expectedSealed : null);
    return n == null ? null : n;
  }
  const needReal = sizes.some((size) => expectedOf(size.id) == null);

  function setRow(index: number, patch: Partial<BottleDraftSize>) {
    const next = draft.sizes.map((item, i) => {
      if (i !== index) return item;
      const row: BottleDraftSize = { ...item, ...patch };
      if (!row.sealedConfirmed) delete row.sealedConfirmed;
      if (!row.sealedPending) delete row.sealedPending;
      return row;
    });
    const all = next.map((item) =>
      item.sealed.trim() === "" ? { ...item, sealedPending: true } : item,
    );
    onChange(encodeBottleDraft({ ...draft, sizes: all }));
  }

  const displayDraft = {
    ...draft,
    sizes: draft.sizes.map((row) => {
      const expected = expectedOf(row.sizeId);
      if ((row.sealedPending || row.sealed.trim() === "") && expected != null && !cleared[row.sizeId]) {
        return { ...row, sealed: String(expected), sealedPending: undefined };
      }
      return row;
    }),
  };
  const result = computeBottleTotal(displayDraft, sizes, density);
  const anySealed = displayDraft.sizes.some((row) => row.sealed.trim() !== "" && !row.sealedPending);

  return (
    <div className="space-y-2 w-full text-left">
      {needReal ? <p className="text-xs font-bold text-amber-300">Энэ удаа бүтэн лааз/савыг тоолно уу</p> : null}
      {draft.sizes.map((row, index) => {
        const size = sizes[index];
        if (!size) return null;
        return (
          <div key={size.id} className={sizes.length > 1 ? "border border-zinc-800 rounded-2xl p-2 space-y-2" : "space-y-2"}>
            {sizes.length > 1 ? <p className="text-xs font-bold text-zinc-300">{size.label || `${size.fullMl} мл`}</p> : null}
            <SealedCountQuestion
              question="Хэдэн бүтэн сав байна?"
              note={null}
              expected={expectedOf(size.id)}
              sealed={row.sealed}
              pending={row.sealedPending}
              confirmed={row.sealedConfirmed}
              reset={!value}
              disabled={disabled}
              onConfirm={(v, fromPrefill) => {
                setCleared((prev) => ({ ...prev, [size.id]: false }));
                setRow(index, { sealed: v, sealedConfirmed: fromPrefill, sealedPending: false });
              }}
              onChange={(v) => {
                setCleared((prev) => ({ ...prev, [size.id]: v.trim() === "" }));
                setRow(index, { sealed: v, sealedConfirmed: false, sealedPending: v.trim() === "" });
              }}
            />
            {row.openWeights.map((weight, weightIndex) => {
              const w = parseLocaleNumber(weight);
              const converted = w != null ? openBottleMl(w, size.emptyWeightG, dens, size.fullMl) : null;
              return (
                <label key={weightIndex} className="block text-sm font-bold text-zinc-200">
                  Онгорхой савыг жинлээд бичнэ үү (г)
                  <div className="flex items-center gap-2">
                    <input
                      inputMode="decimal"
                      disabled={disabled}
                      value={weight}
                      onChange={(event) => {
                        const openWeights = row.openWeights.map((item, i) => (i === weightIndex ? event.target.value : item));
                        setRow(index, { openWeights });
                      }}
                      className={input}
                    />
                    {converted?.ok ? <span className="shrink-0 text-xs font-normal text-zinc-400">= {num(converted.ml)} мл</span> : null}
                  </div>
                </label>
              );
            })}
            <button
              type="button"
              disabled={disabled}
              onClick={() => setRow(index, { openWeights: [...row.openWeights, ""] })}
              className="text-xs text-zinc-400 underline underline-offset-2"
            >
              Нээлттэй сав нэмэх
            </button>
          </div>
        );
      })}
      <details className="text-xs text-zinc-500">
        <summary className="cursor-pointer select-none">Дэлгэрэнгүй</summary>
        {sizes.map((size) => (
          <p key={size.id} className="mt-1">
            {size.label ? `${size.label}: ` : ""}бүтэн сав {num(size.fullMl)} мл, хоосон сав {num(size.emptyWeightG)} г.
          </p>
        ))}
        <p>{OPEN_BOTTLE_GUIDE}</p>
        <p>Нягт {dens} г/мл. Онгорхой савны мл = (жин − хоосон савны жин) ÷ нягт.</p>
      </details>
      {!result.ok && result.error && (anySealed || draft.sizes.some((r) => r.openWeights.some((w) => w.trim() !== ""))) && !displayDraft.sizes.some((r) => r.sealedPending) ? (
        <p className="text-xs text-rose-300">{result.error}</p>
      ) : null}
      <p className="text-sm font-black text-white">{formatCountTotal(result.ok && anySealed ? result.ml : null, "мл")}</p>
    </div>
  );
}
