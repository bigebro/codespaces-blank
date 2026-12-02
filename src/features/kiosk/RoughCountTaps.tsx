"use client";

import { useMemo, useState } from "react";
import {
  ROUGH_BACK_LABEL,
  ROUGH_EXACT_LABEL,
  ROUGH_TAPS,
  encodeRoughDraft,
  itemRoughFullQty,
  parseRoughDraft,
  roughQuantity,
} from "@/lib/roughCount";

export default function RoughCountTaps({
  item,
  unit,
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  item: {
    par_level?: number | null;
    parLevel?: number | null;
    last_purchase_qty?: number | null;
    lastPurchaseQty?: number | null;
  };
  unit?: string;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  const draft = parseRoughDraft(value);
  const [exactMode, setExactMode] = useState(() => Boolean(value) && !draft);
  const full = itemRoughFullQty(item);
  const displayUnit = unit || "";

  const exactValue = useMemo(() => {
    if (exactMode) return value;
    return "";
  }, [exactMode, value]);

  if (full == null) {
    return (
      <input
        type="number"
        step="any"
        min="0"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Тоо..."
        className="w-24 bg-zinc-900 border border-zinc-700 rounded-xl py-1.5 px-2 text-right text-white font-mono font-black text-sm outline-none"
      />
    );
  }

  if (exactMode) {
    return (
      <div className={compact ? "space-y-1.5" : "space-y-2"}>
        <input
          type="number"
          step="any"
          min="0"
          disabled={disabled}
          value={exactValue}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Тоо..."
          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl py-2 px-3 text-right text-white font-mono font-black text-sm outline-none"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setExactMode(false);
            onChange("");
          }}
          className="text-xs font-bold text-zinc-300 underline underline-offset-2"
        >
          {ROUGH_BACK_LABEL}
        </button>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className={`grid grid-cols-2 ${compact ? "gap-1.5" : "gap-2"}`}>
        {ROUGH_TAPS.map((tap) => {
          const selected = draft?.tap === tap.key;
          return (
            <button
              key={tap.key}
              type="button"
              disabled={disabled}
              onClick={() => onChange(encodeRoughDraft(tap.key, roughQuantity(tap.fraction, full)))}
              className={`${compact ? "h-10 text-sm" : "h-12 text-sm"} rounded-xl font-bold border ${
                selected
                  ? "bg-white text-zinc-950 border-white"
                  : "bg-zinc-900 text-zinc-200 border-zinc-700"
              }`}
            >
              {tap.label}
            </button>
          );
        })}
      </div>
      {draft ? (
        <p className="text-xs text-zinc-400 font-mono">
          {draft.qty} {displayUnit}
        </p>
      ) : null}
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setExactMode(true);
          onChange(draft ? String(draft.qty) : "");
        }}
        className="text-xs font-bold text-zinc-300 underline underline-offset-2"
      >
        {ROUGH_EXACT_LABEL}
      </button>
    </div>
  );
}
