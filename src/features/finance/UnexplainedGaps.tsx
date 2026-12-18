"use client";

import { useState } from "react";
import ListSearch, { ListToggle } from "@/components/shared/ListSearch";
import { UNEXPLAINED_LABEL, UNEXPLAINED_GAP_HINT, staffDisplayName } from "@/lib/shiftCycle";

type Gap = {
  id: string;
  name: string;
  unit: string;
  qty: number;
  money: number | null;
  staff: string;
  shift: string;
  cause?: { title: string; why: string };
};

const GAP_CAP = 5;

export default function UnexplainedGaps({ rows }: { rows?: Gap[] | null }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  if (!rows) return null;
  // Хамгийн их ₮ нөлөөтэй нь эхэнд (үнэгүй мөр хамгийн сүүлд), тэнцүү бол анхны дараалал.
  const sorted = rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const am = a.row.money == null ? -1 : Math.abs(Number(a.row.money) || 0);
      const bm = b.row.money == null ? -1 : Math.abs(Number(b.row.money) || 0);
      return bm - am || a.i - b.i;
    })
    .map((x) => x.row);
  const q = query.trim().toLowerCase();
  const filtered = sorted.filter((row) => !q || String(row.name || "").toLowerCase().includes(q));
  const visible = !expanded && filtered.length > GAP_CAP ? filtered.slice(0, GAP_CAP) : filtered;
  return (
    <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
      <h3 className="text-base font-black text-white">{UNEXPLAINED_LABEL}</h3>
      {rows.length > GAP_CAP && <ListSearch value={query} onChange={setQuery} placeholder="Түүхий эд хайх..." />}
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-300">Энэ хугацаанд тайлбаргүй зөрүү алга.</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-zinc-300">Хайлтад тохирох түүхий эд олдсонгүй.</p>
      ) : (
        <>
        <div className={"space-y-3" + (expanded && filtered.length > GAP_CAP ? " sm:max-h-[480px] sm:overflow-y-auto sm:pr-1" : "")}>
        {visible.map((row) => (
          <div key={row.id} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
            <p className="font-bold text-white">{row.name}</p>
            <p className="text-sm text-zinc-200 mt-1">
              {row.qty} {row.unit}
              {row.money != null ? ` / ${Math.round(row.money).toLocaleString()}₮` : " / Үнэ алга"}
            </p>
            <p className="text-xs text-zinc-400 mt-1">Ажилтан: {staffDisplayName(row.staff)}</p>
            <p className="text-xs text-zinc-400">Ээлж: {row.shift}</p>
            <p className="text-sm text-amber-100 mt-2">{row.cause?.title || "Мэдээлэл дутуу"}</p>
            <p className="text-xs text-zinc-400 mt-1">{row.cause?.why || UNEXPLAINED_GAP_HINT}</p>
          </div>
        ))}
        </div>
        {filtered.length > GAP_CAP && (
          <div className="flex justify-center">
            <ListToggle onClick={() => setExpanded((v) => !v)}>{expanded ? "Хураах" : "Бүгдийг харах (" + filtered.length + ")"}</ListToggle>
          </div>
        )}
        </>
      )}
    </section>
  );
}
