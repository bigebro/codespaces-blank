"use client";

import { useState } from "react";
import { Check } from "lucide-react";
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
import { displayUnit } from "@/lib/shiftCycle";
import type { PackPrefill } from "@/lib/packPrefill";

export function bottlePrefillOf(prefill: PackPrefill | null | undefined) {
  return prefill?.bottlePrefill ?? prefill ?? null;
}

export default function BottleCountFields({
  sizes,
  density,
  value,
  onChange,
  compact = false,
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
  const result = computeBottleTotal(draft, sizes, density);
  const dens = effectiveDensity(density);
  const prefill = bottlePrefillOf(rawPrefill);
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const input = "mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono";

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
      if (!("sealed" in patch) && !("sealedPending" in patch)) {
        if (row.sealed.trim() === "") {
          row.sealed = "";
          row.sealedPending = true;
        }
      }
      if (!row.sealedConfirmed) delete row.sealedConfirmed;
      if (!row.sealedPending) delete row.sealedPending;
      return row;
    });
    const all = next.map((item) =>
      item.sealed.trim() === "" ? { ...item, sealedPending: true } : item,
    );
    onChange(encodeBottleDraft({ ...draft, sizes: all }));
  }

  return (
    <div className={compact ? "space-y-2 w-full" : "space-y-3"}>
      <p className="text-xs text-zinc-300">{OPEN_BOTTLE_GUIDE}</p>
      {needReal ? <p className="text-xs font-bold text-amber-300">Энэ удаа бүтэн лааз/савыг тоолно уу</p> : null}
      {draft.sizes.map((row, index) => {
        const size = sizes[index];
        if (!size) return null;
        const expected = expectedOf(size.id);
        const decided = !row.sealedPending && row.sealed.trim() !== "";
        const showPrefill = expected != null && !editing[size.id] && (!decided || row.sealedConfirmed === true);
        return (
          <div key={size.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
            <p className="text-sm font-bold text-white">{size.label || `${size.fullMl} мл`}</p>
            {showPrefill ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-black text-white">Битүү: {expected} ширхэг</span>
                {decided ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300"><Check className="h-4 w-4" aria-hidden /> Баталгаажсан</span>
                ) : (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setRow(index, { sealed: String(expected), sealedConfirmed: true, sealedPending: false })}
                    aria-label="Битүү лааз/савны тоог баталгаажуулах"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-zinc-950 text-xs font-black"
                  >
                    <Check className="h-4 w-4" aria-hidden /> Баталгаажуулах
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setEditing((prev) => ({ ...prev, [size.id]: true }));
                    setRow(index, { sealed: "", sealedConfirmed: false, sealedPending: true });
                  }}
                  className="px-3 py-1.5 rounded-xl border border-zinc-600 text-xs font-bold text-zinc-200"
                >
                  Засах
                </button>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-zinc-400">
                  Бүтэн лааз (тоо)
                  <input
                    inputMode="numeric"
                    disabled={disabled}
                    value={row.sealedPending ? "" : row.sealed}
                    onChange={(event) => {
                      const v = event.target.value;
                      setRow(index, { sealed: v, sealedConfirmed: false, sealedPending: v.trim() === "" });
                    }}
                    className={input}
                  />
                </label>
                {expected != null ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setEditing((prev) => ({ ...prev, [size.id]: false }));
                      setRow(index, { sealed: "", sealedConfirmed: false, sealedPending: true });
                    }}
                    className="mt-1 text-xs font-bold text-zinc-300 underline underline-offset-2"
                  >
                    Санал болгосон тоо руу буцах
                  </button>
                ) : null}
              </div>
            )}
            {row.openWeights.map((weight, weightIndex) => {
              const w = parseLocaleNumber(weight);
              const converted = w != null ? openBottleMl(w, size.emptyWeightG, dens, size.fullMl) : null;
              return (
                <label key={weightIndex} className="block text-xs text-zinc-400">
                  Онгорхой савны жин (г) — мл руу хөрвүүлнэ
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
                  {converted?.ok ? <span className="mt-1 block text-right text-xs text-zinc-400">Онгорхой сав: {converted.ml} мл</span> : null}
                </label>
              );
            })}
            <button
              type="button"
              disabled={disabled}
              onClick={() => setRow(index, { openWeights: [...row.openWeights, ""] })}
              className="text-xs font-bold text-zinc-300"
            >
              Нээлттэй сав нэмэх
            </button>
          </div>
        );
      })}
      <div className="flex items-end justify-between gap-2">
        <p className="text-xs text-zinc-500">Нягт {dens} г/мл</p>
        <p className="text-lg font-black text-white font-mono">
          Нийт: {result.ok ? result.ml : "—"} {displayUnit("мл")}
        </p>
      </div>
      {!result.ok && result.error ? <p className="text-sm text-rose-300">{result.error}</p> : null}
    </div>
  );
}
