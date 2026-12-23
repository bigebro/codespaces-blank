"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { TAX_MODE_OPTIONS } from "@/lib/taxMode";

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

  async function choose(mode: string) {
    if (!clientId || saving) return;
    setSaving(true);
    setError("");
    const { error: saveError } = await supabase
      .from("client_settings")
      .update({ tax_mode: mode, updated_at: new Date().toISOString() })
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

  return (
    <div className={compact ? "space-y-1" : "bg-zinc-900 px-4 py-2.5 rounded-2xl border border-zinc-800 space-y-1"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={(compact ? "text-[11px]" : "text-xs") + " font-bold text-zinc-400 mr-1"}>
          {compact ? "Татвар:" : "Татварын горим:"}
        </span>
        {TAX_MODE_OPTIONS.map((opt) => {
          const on = currentMode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={saving}
              onClick={() => choose(opt.value)}
              className={
                (compact ? "px-2.5 py-1 rounded-lg text-[11px]" : "px-3 py-1.5 rounded-xl text-xs") +
                " font-bold cursor-pointer disabled:opacity-50 " +
                (on ? "bg-white text-zinc-950 font-black" : "bg-zinc-950 text-zinc-300 border border-zinc-800")
              }
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {error ? <p className="text-xs font-bold text-rose-300">{error}</p> : null}
    </div>
  );
}
