"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { purchaseKindFields } from "@/lib/purchaseKind";
import { ubDay } from "@/lib/ubDate";

// Самбараас нэг жижиг зардал (салфетка гэх мэт). Таблетын «Зардал» орлоготой ижил мөр:
// type=purchase, ingredient_id хоосон, non_food_item=нэр. Ийм мөр зөвхөн OPEX-д орно.
export default function OwnerExpenseForm({
  activeClient,
  workerName,
  onSaved,
}: {
  activeClient: string;
  workerName: string;
  onSaved?: () => void;
}) {
  const today = ubDay(new Date());
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(today);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const itemName = name.trim();
    const cost = parseFloat(amount);
    if (!itemName) {
      setNotice({ text: "Зардлын нэрээ бичнэ үү.", error: true });
      return;
    }
    if (!(cost > 0)) {
      setNotice({ text: "Дүнг 0-ээс их оруулна уу.", error: true });
      return;
    }
    const chosenDay = day || today;
    if (chosenDay > ubDay(new Date())) {
      setNotice({ text: "Огноо өнөөдрөөс хойш байж болохгүй.", error: true });
      return;
    }
    // Өнөөдөр бол одоогийн цаг, өмнөх өдөр бол тухайн өдрийн УБ 12:00 (огноо засахтай ижил).
    const date = chosenDay === ubDay(new Date()) ? new Date().toISOString() : new Date(`${chosenDay}T12:00:00+08:00`).toISOString();
    setBusy(true);
    const { error } = await supabase.from("inventory_logs").insert([
      {
        client_id: activeClient,
        ...purchaseKindFields("expense", null, itemName.slice(0, 255)),
        quantity: 1,
        type: "purchase",
        total_cost: cost,
        notes: "Хүнсний бус OPEX",
        date,
        worker_name: `${workerName || "Эзэн"} (Зардал)`,
      },
    ]);
    setBusy(false);
    if (error) {
      setNotice({ text: "Зардал хадгалагдсангүй. Дахин оролдоно уу.", error: true });
      return;
    }
    setName("");
    setAmount("");
    setDay(ubDay(new Date()));
    setNotice({ text: `«${itemName}» зардал бүртгэгдлээ. Үйл ажиллагааны зардалд орлоо.`, error: false });
    onSaved?.();
  }

  if (!open) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setNotice(null);
          }}
          className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-2 rounded-xl text-sm cursor-pointer"
        >
          + Зардал нэмэх
        </button>
        {notice && !notice.error && (
          <p role="status" className="text-sm font-bold text-emerald-300">
            {notice.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="mb-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
      <div>
        <p className="text-sm font-black text-white">Зардал нэмэх</p>
        <p className="text-xs text-zinc-400 mt-0.5">Салфетка, саван зэрэг жижиг зардал. Үйл ажиллагааны зардалд (OPEX) орно, агуулахад тооцогдохгүй.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Нэр (жишээ: салфетка)"
          maxLength={255}
          className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white"
        />
        <input
          type="number"
          min="0"
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Дүн (₮)"
          className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white font-mono"
        />
        <input
          type="date"
          value={day}
          max={ubDay(new Date())}
          onChange={(e) => setDay(e.target.value)}
          className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white"
        />
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 font-black px-4 py-2 rounded-xl text-sm cursor-pointer"
        >
          {busy ? "Хадгалж байна..." : "Зардал хадгалах"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="bg-zinc-950 border border-zinc-800 text-zinc-300 font-bold px-4 py-2 rounded-xl text-sm cursor-pointer"
        >
          Хаах
        </button>
      </div>
      {notice && (
        <p role="status" className={`text-sm font-bold ${notice.error ? "text-rose-300" : "text-emerald-300"}`}>
          {notice.text}
        </p>
      )}
    </form>
  );
}
