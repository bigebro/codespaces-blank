"use client";

import { Pagination, usePagination } from "@/components/shared/ListSearch";
import { STRETCH_TITLE, stretchNote, stretchValue, type StretchGap } from "@/lib/countStretch";

/** Нэг хаалттай блок: хуудсыг тайлбараар дүүргэхгүй. */
export default function StretchGaps({ rows, singleDay }: { rows?: StretchGap[] | null; singleDay: boolean }) {
  const list = Array.isArray(rows) ? rows : [];
  const pager = usePagination(list, 5);
  if (!list.length) return null;
  const items = new Set(list.map((row) => row.ingredient_id)).size;
  return (
    <details className="border border-zinc-800 rounded-xl p-3">
      <summary className="text-sm font-bold text-zinc-300 cursor-pointer">
        {STRETCH_TITLE} ({items} бараа)
      </summary>
      <p className="text-xs text-zinc-400 mt-2">{stretchNote(singleDay)}</p>
      <ul className="mt-2 space-y-1">
        {pager.pageItems.map((row) => (
          <li key={row.ingredient_id + row.from + row.to} className="text-sm text-zinc-300">
            <span className="font-bold text-zinc-100">{row.name}:</span> {stretchValue(row)}
          </li>
        ))}
      </ul>
      <div className="mt-2">
        <Pagination page={pager.page} totalPages={pager.totalPages} total={pager.total} onPage={pager.setPage} />
      </div>
    </details>
  );
}
