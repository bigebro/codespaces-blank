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
  resolvedLabel,
  onChanged,
  compact = false,
}: {
  clientId: string;
  currentMode: string;
  resolvedLabel?: string;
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

  // НӨАТ солиход орлогын татварын сонголт, орлогын татвар солиход НӨАТ хэвээр үлдэнэ.
  // «НӨАТ Тийм» + «0% Татваргүй» хослолд хадгалах утга байхгүй тул хоёр чиглэлд нь идэвхгүй болгоно.
  const NONE_WITH_VAT_REASON = "«0% Татваргүй» үед НӨАТ «Тийм» сонгох боломжгүй.";
  const VAT_WITH_NONE_REASON = "НӨАТ «Тийм» үед «0% Татваргүй» сонгох боломжгүй.";
  const vatYesBlocked = cit === "none";
  const noneBlocked = vat;

  const pickVat = (nextVat: boolean) => {
    if (nextVat && vatYesBlocked) return;
    return saveMode(joinTaxMode(nextVat, cit));
  };

  const pickCit = (nextCit: CitKind) => {
    if (nextCit === "none" && noneBlocked) return;
    // «0% Татваргүй» нь НӨАТ-гүй: НӨАТ «Үгүй» үед л сонгогдоно.
    return saveMode(joinTaxMode(nextCit === "none" ? false : vat, nextCit));
  };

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
          disabled={saving}
          onClick={() => pickVat(false)}
          className={btnCls(!vat && cit !== "none")}
        >
          Үгүй
        </button>
        <button
          type="button"
          disabled={saving || vatYesBlocked}
          title={vatYesBlocked ? NONE_WITH_VAT_REASON : undefined}
          onClick={() => pickVat(true)}
          className={btnCls(vat && cit !== "none")}
        >
          Тийм (10%)
        </button>
      </div>
      <p className="text-xs text-zinc-400">
        НӨАТ төлөгчөөр бүртгэлтэй бол «Тийм (10%)», бүртгэлгүй бол «Үгүй» сонгоно уу. Бүртгэлтэй кафе «Үгүй» сонговол НӨАТ ашигт орж, ашиг бодитоос их харагдана.
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className={(compact ? "text-[11px]" : "text-xs") + " font-bold text-zinc-400 mr-1"}>
          Орлогын татвар:
        </span>
        {CIT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            disabled={saving || (opt.value === "none" && noneBlocked)}
            title={opt.value === "none" && noneBlocked ? VAT_WITH_NONE_REASON : undefined}
            onClick={() => pickCit(opt.value)}
            className={btnCls(cit === opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {(vatYesBlocked || noneBlocked) && (
        <p className="text-xs text-zinc-400">{vatYesBlocked ? NONE_WITH_VAT_REASON : VAT_WITH_NONE_REASON}</p>
      )}
      {cit === "auto" && (
        <p className="text-xs text-zinc-400">
          Автомат: НӨАТ-ыг дээрх сонголтоор, татварыг ашгаар (1% эсвэл 10%) бодно
          {resolvedLabel ? ` (Одоо: ${resolvedLabel})` : ""}.
        </p>
      )}
      {error ? <p className="text-xs font-bold text-rose-300">{error}</p> : null}
    </div>
  );
}