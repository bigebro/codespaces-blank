"use client";
import React, { useState } from "react";
import { supabase } from "@/lib/supabase";
import ErrorActions from "@/components/ErrorActions";

export const LOG_EDIT_FIELD_LABELS: Record<string, string> = { quantity: "Хэмжээ", total_cost: "Үнэ", purchase_kind: "Төрөл" };

/** Түүхийн мөрийн утгыг харуулах: хэмжээг хасах тэмдэггүй, хоосон бол «—». */
export function logEditValue(field: string, value: string | null | undefined) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (field === "quantity") return Math.abs(n).toLocaleString();
  if (field === "total_cost") return `${n.toLocaleString()}₮`;
  return String(value);
}

/** Эзэн хуучин бичлэгийн хэмжээ/үнийг засна. Сервер эрхийг шалгаж, өөрчлөлтийн түүх бичнэ. */
export default function LogEditModal({
  log,
  name,
  unit,
  onClose,
  onSaved,
  onFailed,
}: {
  log: any;
  name: string;
  unit: string;
  onClose: () => void;
  onSaved: (log: any, edits: any[]) => void;
  /** Ард нь хадгалах үед амжилтгүй болбол цонхыг бичсэн утгатай нь буцааж нээнэ. */
  onFailed?: (log: any) => void;
}) {
  const isPurchase = log.type === "purchase";
  const [qty, setQty] = useState(String(Math.abs(Number(log.quantity) || 0)));
  const [cost, setCost] = useState(log.total_cost == null ? "" : String(log.total_cost));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const savedKind: "ingredient" | "expense" = log.ingredient_id ? "ingredient" : "expense";
  const [kind, setKind] = useState<"ingredient" | "expense">(savedKind);
  const [confirmCreate, setConfirmCreate] = useState(false);

  const save = async () => {
    setSaving(true);
    setError("");
    // «Орц» / «Зардал» солиогүй бол цонх шууд хаагдана; needs_create асуулт гарч болзошгүй үед хариу хүлээнэ.
    const background = !(isPurchase && kind !== savedKind);
    if (background) onClose();
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const res = await fetch("/api/inventory/edit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session?.access_token || ""}`,
        },
        body: JSON.stringify({
          logId: log.id,
          quantity: qty.trim() === "" ? null : qty,
          totalCost: isPurchase && cost.trim() !== "" ? cost : null,
          purchaseKind: isPurchase && kind !== savedKind ? kind : null,
          confirmCreate: confirmCreate || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.code === "needs_create") {
        if (background) onFailed?.(log);
        setConfirmCreate(true);
        setError(json.message || "Каталогт алга. «Орц» болговол шинэ орц үүснэ.");
        return;
      }
      if (!res.ok || json.ok === false) throw new Error(json.message || "Засвар хадгалагдсангүй.");
      onSaved(json.log || log, json.edits || []);
      onClose();
    } catch (err: any) {
      if (background) {
        onFailed?.(log);
        alert(`Засвар хадгалагдсангүй: ${err?.message || "Дахин оролдоно уу."}`);
        return;
      }
      setError(err?.message || "Засвар хадгалагдсангүй.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-sm space-y-3" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-base font-black text-white">Бичлэг засах</h3>
          <p className="text-xs text-zinc-400">{name || "—"}</p>
        </div>
        <label className="block text-xs font-bold text-zinc-400">
          Хэмжээ ({unit || "—"})
          <input
            type="number"
            step="any"
            min="0"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white font-mono outline-none"
          />
        </label>
        {isPurchase && (
          <label className="block text-xs font-bold text-zinc-400">
            Нийт үнэ (₮)
            <input
              type="number"
              step="any"
              min="0"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white font-mono outline-none"
            />
          </label>
        )}
        {isPurchase && (
          <div className="space-y-1">
            <span className="block text-xs font-bold text-zinc-400">Энэ худалдан авалт</span>
            <div className="grid grid-cols-2 gap-2">
              {(["ingredient", "expense"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    setConfirmCreate(false);
                  }}
                  className={`py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    kind === k ? "bg-white text-zinc-950 border-white" : "bg-zinc-950 text-zinc-300 border-zinc-800"
                  }`}
                >
                  {k === "ingredient" ? "Орц" : "Зардал"}
                </button>
              ))}
            </div>
            {kind !== savedKind && (
              <p className="text-[11px] text-zinc-400">
                {kind === "expense"
                  ? "Зардал болговол үйл ажиллагааны зардалд (OPEX) орж, агуулахын үлдэгдэл дахин тооцогдоно."
                  : "Орц болговол агуулах болон өртөгт орж, OPEX-оос хасагдана."}
              </p>
            )}
          </div>
        )}
        <p className="text-xs text-zinc-500">Засвар бүр «Өөрчлөлтийн түүх»-д хуучин болон шинэ утгатайгаа хадгалагдана.</p>
        {error && (
          <div className="text-rose-300">
            <p className="text-xs font-bold">{error}</p>
            <ErrorActions text={error} />
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 bg-zinc-950 border border-zinc-800 text-zinc-300 font-bold py-2.5 rounded-xl text-sm cursor-pointer">
            Болих
          </button>
          <button type="button" onClick={save} disabled={saving} className="flex-1 bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-2.5 rounded-xl text-sm cursor-pointer">
            {saving ? "Хадгалж байна..." : confirmCreate ? "Шинэ орц үүсгээд хадгалах" : "Хадгалах"}
          </button>
        </div>
      </div>
    </div>
  );
}
