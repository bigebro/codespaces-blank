"use client";

import { useEffect, useState } from "react";
import { computePackTotal, encodePackDraft, packDraftOf, parsePackDraft, type PackDraft } from "@/lib/packCount";
import type { GramPack } from "@/lib/countingSettings";
import type { PackPrefill } from "@/lib/packPrefill";
import SealedCountQuestion, { formatCountTotal } from "@/features/kiosk/SealedCountQuestion";

export default function PackCountFields({
  pack,
  value,
  onChange,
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
  const update = (next: PackDraft) => onChange(encodePackDraft(next));
  const input = "mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-right text-white font-mono";
  const expected = prefill && !prefill.requireReal && !forceReal && prefill.expectedSealed != null ? prefill.expectedSealed : null;
  const needReal = forceReal || !prefill || prefill.requireReal || prefill.expectedSealed == null;
  const parsed = parsePackDraft(value);
  const decided = Boolean(parsed && !parsed.sealedPending && parsed.sealed.trim() !== "");
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (!value) setCleared(false);
  }, [value]);
  const displayDraft: PackDraft =
    !decided && !cleared && expected != null ? { ...draft, sealed: String(expected), sealedPending: undefined } : draft;
  const result = computePackTotal(displayDraft, pack, "г");

  // Битүүг баталгаажуулаагүй/оруулаагүй бол хадгалахыг зогсооно.
  const withPending = (next: PackDraft): PackDraft =>
    !disabled && !(next.sealed.trim() !== "" && !next.sealedPending) ? { ...next, sealed: "", sealedPending: true } : next;
  const setOpen = (i: number, v: string) => update(withPending({ ...draft, open: draft.open.map((x, j) => (j === i ? v : x)) }));

  return (
    <div className="space-y-2 w-full text-left">
      <SealedCountQuestion
        question="Хэдэн битүү уут байна?"
        note={needReal ? "Энэ удаа битүү баглааг тоолно уу" : null}
        expected={expected}
        sealed={draft.sealed}
        pending={draft.sealedPending}
        confirmed={draft.sealedConfirmed}
        reset={!value}
        disabled={disabled}
        onConfirm={(v, fromPrefill) => {
          setCleared(false);
          update({ ...draft, sealed: v, sealedConfirmed: fromPrefill ? true : undefined, sealedPending: undefined });
        }}
        onChange={(v) => {
          setCleared(v.trim() === "");
          update({ ...draft, sealed: v, sealedConfirmed: undefined, sealedPending: v.trim() === "" ? true : undefined });
        }}
      />
      {draft.open.map((w, i) => (
        <label key={i} className="block text-sm font-bold text-zinc-200">
          Онгорхой уутыг жинлээд бичнэ үү (г)
          <input inputMode="decimal" disabled={disabled} value={w} onChange={(e) => setOpen(i, e.target.value)} className={input} />
        </label>
      ))}
      <button type="button" disabled={disabled} onClick={() => update(withPending({ ...draft, open: [...draft.open, ""] }))} className="block text-xs text-zinc-400 underline underline-offset-2">
        Онгорхой уут нэмэх
      </button>
      <details className="text-xs text-zinc-500">
        <summary className="cursor-pointer select-none">Дэлгэрэнгүй</summary>
        <p className="mt-1">Нэг битүү уут {formatNumber(pack.packG)} г, хоосон уут {formatNumber(pack.emptyBagG)} г.</p>
        <p>Нийт = битүү уутны тоо × нэг уутны жин + (онгорхой уутны жин − хоосон уутны жин).</p>
        {expected != null ? <p>Битүү уутны тоо нь өмнөх тооллого, орлого, борлуулалтаар тооцсон санал. Зөв бол баталгаажуулж, буруу бол тоог солино.</p> : null}
      </details>
      {!result.ok && displayDraft.sealed.trim() !== "" && !displayDraft.sealedPending ? (
        <p className="text-xs text-rose-300">{result.error}</p>
      ) : null}
      <p className="text-sm font-black text-white">{formatCountTotal(result.ok ? Number(result.detail.grams) : null, "г")}</p>
    </div>
  );
}

function formatNumber(n: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
}
