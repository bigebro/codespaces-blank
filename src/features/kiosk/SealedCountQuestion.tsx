"use client";

import { useEffect, useId, useState } from "react";
import { Check } from "lucide-react";

export function formatCountTotal(n: number | null | undefined, unit: string) {
  const text = n == null || !Number.isFinite(n) ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
  return `Нийт: ${text} ${unit}`;
}

export default function SealedCountQuestion({
  question,
  note,
  expected,
  sealed,
  pending = false,
  confirmed = false,
  disabled = false,
  reset = false,
  onConfirm,
  onChange,
}: {
  question: string;
  note: string | null;
  expected: number | null;
  sealed: string;
  pending?: boolean;
  confirmed?: boolean;
  disabled?: boolean;
  reset?: boolean;
  onConfirm: (value: string, fromPrefill: boolean) => void;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (reset) setEdited(false);
  }, [reset]);
  const decided = !pending && sealed.trim() !== "";
  const shown = decided ? sealed : !edited && expected != null ? String(expected) : "";
  const isConfirmed = decided && (confirmed || edited || expected == null || sealed !== String(expected));

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-bold text-zinc-200">{question}</label>
      {note ? <p className="text-xs font-bold text-amber-300">{note}</p> : null}
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="numeric"
          disabled={disabled}
          value={shown}
          onChange={(e) => {
            setEdited(true);
            onChange(e.target.value);
          }}
          className="w-20 min-w-0 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-center text-white font-mono text-base"
        />
        <button
          type="button"
          disabled={disabled || shown.trim() === ""}
          onClick={() => onConfirm(shown, !decided ? expected != null : confirmed)}
          aria-label={isConfirmed ? "Баталгаажсан" : "Баталгаажуулах"}
          title={isConfirmed ? "Баталгаажсан" : "Баталгаажуулах"}
          className={
            isConfirmed
              ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 disabled:opacity-60"
              : "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-zinc-950 disabled:opacity-40"
          }
        >
          <Check className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
