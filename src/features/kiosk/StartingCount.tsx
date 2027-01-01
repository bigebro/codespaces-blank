"use client";

import { useState } from "react";
import { kioskOps, type KioskTokens } from "@/lib/kioskClient";
import { rankByValue } from "@/lib/countingSettings";
import type { CycleItem } from "@/lib/shiftCycle";

type Row = { id: string; name: string; unit: string; unitPrice: number | null; qty: number | null };

function farApart(a: number, b: number) {
  return Math.abs(a - b) > Math.max(1, 0.05 * Math.max(a, b));
}

/** Эхний тооллого: ээлж хаагдсаны дараа, нэг удаа. Бүх бараа нэг нэгээр, дараа нь хамгийн үнэтэй 10-ыг дахин. */
export default function StartingCount({ items, tokens, onClose }: { items: CycleItem[]; tokens: KioskTokens; onClose: () => void }) {
  const [phase, setPhase] = useState<"first" | "second" | "third" | "save" | "done">("first");
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [first, setFirst] = useState<Record<string, number>>({});
  const [second, setSecond] = useState<Record<string, number>>({});
  const [finals, setFinals] = useState<Record<string, number>>({});
  const [top, setTop] = useState<Row[]>([]);
  const [thirdIds, setThirdIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const list: { id: string; name: string; unit: string }[] =
    phase === "first" ? items : phase === "second" ? top : top.filter((t) => thirdIds.includes(t.id));
  const item = list[index];

  function next() {
    const n = Number(value.trim().replace(",", "."));
    if (value.trim() === "" || !Number.isFinite(n) || n < 0) {
      setError("Тоо оруулна уу.");
      return;
    }
    setError("");
    setValue("");
    if (!item) return;
    if (phase === "first") {
      const f = { ...first, [item.id]: n };
      setFirst(f);
      if (index + 1 < list.length) return setIndex(index + 1);
      const ranked = rankByValue(items.filter((i) => f[i.id] != null).map((i) => ({ id: i.id, name: i.name, unit: i.unit, unitPrice: i.unitPrice, qty: f[i.id] })));
      setTop(ranked.slice(0, Math.min(10, ranked.length)));
      setFinals({ ...f });
      setPhase("second");
      setIndex(0);
      return;
    }
    if (phase === "second") {
      const s = { ...second, [item.id]: n };
      setSecond(s);
      if (index + 1 < list.length) return setIndex(index + 1);
      const far = top.filter((t) => s[t.id] != null && farApart(first[t.id], s[t.id])).map((t) => t.id);
      const fin = { ...finals };
      for (const t of top) if (!far.includes(t.id) && s[t.id] != null) fin[t.id] = s[t.id];
      setFinals(fin);
      setThirdIds(far);
      setPhase(far.length ? "third" : "save");
      setIndex(0);
      return;
    }
    setFinals({ ...finals, [item.id]: n });
    if (index + 1 < list.length) return setIndex(index + 1);
    setPhase("save");
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      await kioskOps("count.starting", { counts: Object.entries(finals).map(([id, qty]) => ({ ingredient_id: id, quantity: qty })) }, tokens);
      setPhase("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  }

  const title = phase === "first" ? "Эхний тооллого" : phase === "second" ? "Дахин тооллого" : "Гурав дахь тооллого";

  return (
    <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col gap-3">
      {phase === "done" ? (
        <div className="my-auto text-center space-y-3">
          <p className="text-lg font-black text-white">Эхний тооллого хадгалагдлаа.</p>
          <button type="button" onClick={onClose} className="w-full max-w-xs bg-white text-zinc-950 font-black py-3 rounded-xl">Хаах</button>
        </div>
      ) : phase === "save" ? (
        <div className="my-auto text-center space-y-3">
          <p className="text-base font-black text-white">{Object.keys(finals).length} барааны эхний тооллого хадгалахад бэлэн.</p>
          <button type="button" disabled={saving} onClick={() => void save()} className="w-full max-w-xs bg-white text-zinc-950 font-black py-3 rounded-xl disabled:opacity-40">
            {saving ? "Хадгалж байна..." : "Хадгалах"}
          </button>
        </div>
      ) : item ? (
        <>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-black text-white">{title}</h2>
              <p className="text-xs text-zinc-400">{index + 1} / {list.length}</p>
            </div>
            <button type="button" onClick={onClose} className="text-sm font-bold text-zinc-300 px-3 py-2">Буцах</button>
          </div>
          <p className="text-xs text-zinc-400">Бараа бүрийг нэг нэгээр тоолж, бодит тоогоо бичээд «Дараах» дарна. Зарим барааг дахин тоолж шалгана.</p>
          {phase === "second" ? <p className="text-xs text-zinc-400">Өмнөх тоо нуугдсан. Боломжтой бол өөр хүн өөрийн PIN-ээр тоолно. Ганцаараа бол өөрөө тоолно.</p> : null}
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            <p className="text-xl font-black text-white text-center">{item.name}</p>
            <p className="text-xs text-zinc-400">{item.unit}</p>
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-48 bg-zinc-950 border border-zinc-700 rounded-2xl px-4 py-3 text-center text-2xl text-white font-mono"
            />
          </div>
          <button type="button" onClick={next} className="shrink-0 h-14 rounded-2xl bg-white text-zinc-950 font-black">Дараах</button>
        </>
      ) : (
        <p className="text-sm text-zinc-300">Тоолох бараа алга.</p>
      )}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </div>
  );
}
