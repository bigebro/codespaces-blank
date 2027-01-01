"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { computePackTotal, encodePackDraft, packDraftOf, parsePackDraft, type PackDraft } from "@/lib/packCount";
import type { GramPack } from "@/lib/countingSettings";
import type { PackPrefill } from "@/lib/packPrefill";

export default function PackCountFields({
  pack,
  unit,
  value,
  onChange,
  compact = false,
  disabled = false,
  prefill = null,
  forceReal = false,
}: {
  pack: GramPack;
  unit?: string;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
  disabled?: boolean;
  prefill?: PackPrefill | null;
  /** Дахин тооллого: урьдчилан бөглөхгүй. */
  forceReal?: boolean;
}) {
  const draft = packDraftOf(value);
  const result = computePackTotal(draft, pack, unit);
  const touched = draft.sealed.trim() !== "" || draft.open.some((w) => w.trim() !== "");
  const update = (next: PackDraft) => onChange(encodePackDraft(next));
  const input = "mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono";

  const expected = prefill && !prefill.requireReal && !forceReal && prefill.expectedSealed != null ? prefill.expectedSealed : null;
  const needReal = forceReal || !prefill || prefill.requireReal || prefill.expectedSealed == null;
  const guided = expected != null || needReal;
  const parsed = parsePackDraft(value);
  const [editing, setEditing] = useState(false);
  const decided = Boolean(parsed && !parsed.sealedPending && parsed.sealed.trim() !== "");
  const showPrefill = expected != null && !editing && (!decided || parsed?.sealedConfirmed === true);

  // Битүүг баталгаажуулаагүй/оруулаагүй бол хадгалахыг зогсооно.
  const withPending = (next: PackDraft): PackDraft =>
    guided && !disabled && !(next.sealed.trim() !== "" && !next.sealedPending) ? { ...next, sealed: "", sealedPending: true } : next;
  const setOpen = (i: number, v: string) => update(withPending({ ...draft, open: draft.open.map((x, j) => (j === i ? v : x)) }));
  const confirmPrefill = () => {
    setEditing(false);
    update({ ...draft, sealed: String(expected), sealedConfirmed: true, sealedPending: undefined });
  };
  const startEdit = () => {
    setEditing(true);
    update({ ...draft, sealed: "", sealedConfirmed: undefined, sealedPending: true });
  };
  const typeSealed = (v: string) =>
    update({ ...draft, sealed: v, sealedConfirmed: undefined, sealedPending: v.trim() === "" ? true : undefined });

  return (
    <div className={compact ? "space-y-2 w-full text-left" : "space-y-3"}>
      <p className="text-xs text-zinc-300">
        {expected != null ? "Битүү баглааны тоог шалгаад, онгорхойг жинлээд граммаар оруулна уу" : "Битүү баглааг тоогоор, онгорхойг жинлээд граммаар оруулна уу"}
      </p>
      <p className="text-xs text-zinc-500">Нэг баглаа {pack.packG} г, хоосон уут {pack.emptyBagG} г</p>
      {needReal ? <p className="text-xs font-bold text-amber-300">Энэ удаа битүү баглааг тоолно уу</p> : null}
      {showPrefill ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-black text-white">Битүү: {expected} ширхэг</span>
          {decided ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300"><Check className="h-4 w-4" aria-hidden /> Баталгаажсан</span>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={confirmPrefill}
              aria-label="Битүү баглааны тоог баталгаажуулах"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-zinc-950 text-xs font-black"
            >
              <Check className="h-4 w-4" aria-hidden /> Баталгаажуулах
            </button>
          )}
          <button type="button" disabled={disabled} onClick={startEdit} className="px-3 py-1.5 rounded-xl border border-zinc-600 text-xs font-bold text-zinc-200">
            Засах
          </button>
        </div>
      ) : guided ? (
        <label className="block text-xs text-zinc-400">
          Битүү баглаа (тоо)
          <input inputMode="numeric" disabled={disabled} value={draft.sealedPending ? "" : draft.sealed} onChange={(e) => typeSealed(e.target.value)} className={input} />
          {expected != null ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setEditing(false);
                update({ ...draft, sealed: "", sealedConfirmed: undefined, sealedPending: true });
              }}
              className="mt-1 text-xs font-bold text-zinc-300 underline underline-offset-2"
            >
              Санал болгосон тоо руу буцах
            </button>
          ) : null}
        </label>
      ) : (
        <label className="block text-xs text-zinc-400">
          Битүү баглаа (тоо)
          <input inputMode="numeric" disabled={disabled} value={draft.sealed} onChange={(e) => update({ ...draft, sealed: e.target.value })} className={input} />
        </label>
      )}
      {draft.open.map((w, i) => (
        <label key={i} className="block text-xs text-zinc-400">
          Онгорхой уутны жин (г)
          <input
            inputMode="decimal"
            disabled={disabled}
            value={w}
            onChange={(e) => setOpen(i, e.target.value)}
            className={input}
          />
        </label>
      ))}
      <button type="button" disabled={disabled} onClick={() => update(withPending({ ...draft, open: [...draft.open, ""] }))} className="text-xs font-bold text-zinc-300">
        Онгорхой уут нэмэх
      </button>
      {touched && !draft.sealedPending ? (
        result.ok ? (
          <p className="text-sm font-black text-white">Нийт: {result.quantity} {unit || "гр"}</p>
        ) : (
          <p className="text-sm text-rose-300">{result.error}</p>
        )
      ) : draft.sealedPending && touched ? (
        <p className="text-sm text-amber-300">Битүү баглааны тоог баталгаажуулна уу.</p>
      ) : null}
    </div>
  );
}
