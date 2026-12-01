"use client";

import {
  OPEN_BOTTLE_GUIDE,
  computeBottleTotal,
  effectiveDensity,
  encodeBottleDraft,
  mergeBottleDraft,
  type BottleSize,
} from "@/lib/bottleCount";
import { displayUnit } from "@/lib/shiftCycle";

export default function BottleCountFields({
  sizes,
  density,
  value,
  onChange,
  compact = false,
}: {
  sizes: BottleSize[];
  density?: number | null;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
}) {
  const draft = mergeBottleDraft(value, sizes);
  const result = computeBottleTotal(draft, sizes, density);
  const dens = effectiveDensity(density);

  function update(next: typeof draft) {
    onChange(encodeBottleDraft(next));
  }

  return (
    <div className={compact ? "space-y-2 w-full" : "space-y-3"}>
      <p className="text-xs text-zinc-300">{OPEN_BOTTLE_GUIDE}</p>
      {draft.sizes.map((row, index) => {
        const size = sizes[index];
        if (!size) return null;
        return (
          <div key={size.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
            <p className="text-sm font-bold text-white">{size.label || `${size.fullMl} мл`}</p>
            <label className="block text-xs text-zinc-400">
              Бүтэн лааз
              <input
                inputMode="numeric"
                value={row.sealed}
                onChange={(event) => {
                  const sizesNext = draft.sizes.map((item, i) => (i === index ? { ...item, sealed: event.target.value } : item));
                  update({ ...draft, sizes: sizesNext });
                }}
                className="mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono"
              />
            </label>
            {row.openWeights.map((weight, weightIndex) => (
              <label key={weightIndex} className="block text-xs text-zinc-400">
                Онгорхой савны жин (г)
                <input
                  inputMode="decimal"
                  value={weight}
                  onChange={(event) => {
                    const openWeights = row.openWeights.map((item, i) => (i === weightIndex ? event.target.value : item));
                    const sizesNext = draft.sizes.map((item, i) => (i === index ? { ...item, openWeights } : item));
                    update({ ...draft, sizes: sizesNext });
                  }}
                  className="mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono"
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => {
                const sizesNext = draft.sizes.map((item, i) =>
                  i === index ? { ...item, openWeights: [...item.openWeights, ""] } : item,
                );
                update({ ...draft, sizes: sizesNext });
              }}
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
          {result.ok ? result.ml : "—"} {displayUnit("мл")}
        </p>
      </div>
      {!result.ok && result.error ? <p className="text-sm text-rose-300">{result.error}</p> : null}
    </div>
  );
}
