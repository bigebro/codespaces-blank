"use client";
import React, { useState } from "react";
import { insertIngredient } from "./insertIngredient";
import ErrorActions from "../../components/ErrorActions";

const UNITS = ["гр", "мл", "ш", "кг", "л", "порц"];

/** «+ Шинэ орц нэмэх»: жорын орц сонгох газраас гарахгүйгээр шинэ түүхий эд үүсгээд шууд сонгоно. */
export default function InlineIngredientAdd({
  activeClient,
  existing,
  onCreated,
  className = "",
}: {
  activeClient: string;
  existing: any[];
  onCreated: (row: any) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("гр");
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setOpen(false);
    setName("");
    setUnit("гр");
    setPrice("");
    setError("");
  };

  const save = async () => {
    const clean = name.trim();
    if (!clean) {
      setError("Түүхий эдийн нэрээ бичнэ үү.");
      return;
    }
    if (existing.some((i) => String(i?.name || "").trim().toLowerCase() === clean.toLowerCase())) {
      setError("Ийм нэртэй түүхий эд байна. Жагсаалтаас сонгоно уу.");
      return;
    }
    const unitPrice = price.trim() ? Number(price) : 0;
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setError("Үнэ буруу байна.");
      return;
    }
    setSaving(true);
    setError("");
    const { data, error: err } = await insertIngredient({
      client_id: activeClient,
      name: clean,
      unit,
      unit_price: unitPrice,
      par_level: 0,
      current_stock: 0,
      allow_rough_count: false,
    });
    setSaving(false);
    if (err || !data) {
      setError(err?.message || "Түүхий эд хадгалагдсангүй.");
      return;
    }
    onCreated(data);
    reset();
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`text-xs font-black text-zinc-300 hover:text-white bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700 px-2.5 py-1.5 rounded-lg transition cursor-pointer ${className}`}
      >
        + Шинэ орц нэмэх
      </button>
    );
  }

  return (
    <div className={`w-full bg-zinc-900 border border-zinc-700 rounded-2xl p-3 space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Түүхий эдийн нэр"
          className="flex-1 min-w-[140px] bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
        />
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-2 text-sm text-white outline-none"
        >
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        <input
          type="number"
          step="any"
          min="0"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder={`1 ${unit}-ийн үнэ`}
          className="w-32 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none font-mono"
        />
      </div>
      <p className="text-xs text-zinc-500">Үнэ заавал биш. Дараа нь «Түүхий эд» хэсгээс засаж болно.</p>
      {error && (
        <div className="text-rose-300">
          <p className="text-xs font-bold" role="alert">
            {error}
          </p>
          <ErrorActions text={error} />
        </div>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={reset}
          disabled={saving}
          className="flex-1 bg-zinc-950 border border-zinc-800 text-zinc-300 font-bold py-2 rounded-xl text-xs cursor-pointer"
        >
          Болих
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex-1 bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-2 rounded-xl text-xs cursor-pointer"
        >
          {saving ? "Хадгалж байна..." : "Хадгалж сонгох"}
        </button>
      </div>
    </div>
  );
}
