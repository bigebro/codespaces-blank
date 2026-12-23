"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { joinTaxMode, splitTaxMode, type CitKind, type TaxMode } from "@/lib/taxMode";

const CIT_OPTIONS: { value: CitKind; label: string }[] = [
  { value: "profit_1", label: "1% ашгаас" },
  { value: "rev_1", label: "1% орлогоос" },
  { value: "profit_10", label: "10% ашгаас" },
  { value: "none", label: "0% Татваргүй" },
  { value: "auto", label: "Автомат" },
];

export default function TaxModeSwitch({
  clientId,
  currentMode,
  onChanged,
  compact = false,
}: {
  clientId: string;
  currentMode: string;
  onChanged: () => Promise<void> | void;
  compact?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { vat, cit } = splitTaxMode(currentMode);

  async function saveMode(nextMode: TaxMode) {
    if (!clientId || saving) return;
    setSaving(true);
    setError("");
    const { error: saveError } = await supabase
      .from("client_settings")
      .update({ tax_mode: nextMode, updated_at: new Date().toISOString() })
      .eq("client_id", clientId);
    if (saveError) {
      setError(saveError.message);
      setSaving(false);
      return;
    }
    try {
      await onChanged();
    } finally {
      setSaving(false);
    }
  }

  const btnCls = (on: boolean) =>
    (compact ? "px-2.5 py-1 rounded-lg text-[11px]" : "px-3 py-1.5 rounded-xl text-xs") +
    " font-bold cursor-pointer disabled:opacity-50 " +
    (on ? "bg-white text-zinc-950 font-black" : "bg-zinc-950 text-zinc-300 border border-zinc-800");

  return (
    <div className={compact ? "space-y-1.5" : "bg-zinc-900 px-4 py-3 rounded-2xl border border-zinc-800 space-y-2"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={(compact ? "text-[11px]" : "text-xs") + " font-bold text-zinc-400 mr-1"}>
          НӨАТ (10%):
        </span>
        <button
          type="button"
          disabled={saving || cit === "none" || cit === "auto"}
          onClick={() => saveMode(joinTaxMode(false, cit))}
          className={btnCls(!vat && cit !== "none" && cit !== "auto")}
        >
          Үгүй
        </button>
        <button
          type="button"
          disabled={saving || cit === "none" || cit === "auto"}
          onClick={() => saveMode(joinTaxMode(true, cit === "rev_1" ? "profit_1" : cit))}
          className={btnCls(vat)}
        >
          Тийм (10%)
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className={(compact ? "text-[11px]" : "text-xs") + " font-bold text-zinc-400 mr-1"}>
          Орлогын татвар:
        </span>
        {CIT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            disabled={saving || (vat && opt.value === "rev_1")}
            title={vat && opt.value === "rev_1" ? "НӨАТ төлөгч орлогоос 1% горимд орохгүй" : undefined}
            onClick={() => saveMode(joinTaxMode(vat, opt.value))}
            className={btnCls(cit === opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {error ? <p className="text-xs font-bold text-rose-300">{error}</p> : null}
    </div>
  );
}