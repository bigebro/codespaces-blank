"use client";

import { computePackTotal, encodePackDraft, packDraftOf, type PackDraft } from "@/lib/packCount";
import type { GramPack } from "@/lib/countingSettings";

export default function PackCountFields({
  pack,
  unit,
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  pack: GramPack;
  unit?: string;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  const draft = packDraftOf(value);
  const result = computePackTotal(draft, pack, unit);
  const touched = draft.sealed.trim() !== "" || draft.open.some((w) => w.trim() !== "");
  const update = (next: PackDraft) => onChange(encodePackDraft(next));
  const input = "mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono";
  return (
    <div className={compact ? "space-y-2 w-full text-left" : "space-y-3"}>
      <p className="text-xs text-zinc-300">Битүү баглааг тоогоор, онгорхойг жинлээд граммаар оруулна уу</p>
      <p className="text-xs text-zinc-500">Нэг баглаа {pack.packG} г, хоосон уут {pack.emptyBagG} г</p>
      <label className="block text-xs text-zinc-400">
        Битүү баглаа (тоо)
        <input inputMode="numeric" disabled={disabled} value={draft.sealed} onChange={(e) => update({ ...draft, sealed: e.target.value })} className={input} />
      </label>
      {draft.open.map((w, i) => (
        <label key={i} className="block text-xs text-zinc-400">
          Онгорхой уутны жин (г)
          <input
            inputMode="decimal"
            disabled={disabled}
            value={w}
            onChange={(e) => update({ ...draft, open: draft.open.map((x, j) => (j === i ? e.target.value : x)) })}
            className={input}
          />
        </label>
      ))}
      <button type="button" disabled={disabled} onClick={() => update({ ...draft, open: [...draft.open, ""] })} className="text-xs font-bold text-zinc-300">
        Онгорхой уут нэмэх
      </button>
      {touched ? (
        result.ok ? (
          <p className="text-sm font-black text-white">Нийт: {result.quantity} {unit || "гр"}</p>
        ) : (
          <p className="text-sm text-rose-300">{result.error}</p>
        )
      ) : null}
    </div>
  );
}
