"use client";
import { useState, type ReactNode } from "react";

/** Жагсаалтын хайлтын талбар: цэвэрлэх товчтой. */
export default function ListSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-h-[40px] bg-zinc-950 border border-zinc-800 focus:border-zinc-600 rounded-xl pl-3 pr-16 py-2 text-sm text-white placeholder:text-zinc-500 outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[32px] px-2 text-xs font-bold text-zinc-400 hover:text-white cursor-pointer"
        >
          Цэвэрлэх
        </button>
      )}
    </div>
  );
}

export function ListToggle({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-zinc-950 border border-zinc-800 text-zinc-200 hover:bg-zinc-900 cursor-pointer"
    >
      {children}
    </button>
  );
}

/** Жагсаалтын хуудаслалт: хайлт солигдох эсвэл жагсаалт богиносоход 1-р хуудас руу буцна. */
export function usePagination<T>(items: T[], pageSize: number, resetKey?: unknown) {
  const [state, setState] = useState<{ page: number; key: unknown }>({ page: 1, key: resetKey });
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  let page = state.key === resetKey ? state.page : 1;
  if (page > totalPages) page = totalPages;
  if (page < 1) page = 1;
  const setPage = (next: number) => setState({ page: next, key: resetKey });
  const start = (page - 1) * pageSize;
  return { page, setPage, totalPages, pageItems: items.slice(start, start + pageSize), total: items.length };
}

export function Pagination({
  page,
  totalPages,
  total,
  onPage,
  unit = "мөр",
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
  unit?: string;
}) {
  if (totalPages <= 1) return null;
  const btn =
    "min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold bg-zinc-950 border border-zinc-800 text-zinc-200 hover:bg-zinc-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
  return (
    <div className="flex items-center justify-center gap-2 pt-1">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={btn}>
        Өмнөх
      </button>
      <span className="text-xs font-bold text-zinc-300 font-mono whitespace-nowrap" aria-live="polite">
        {page} / {totalPages} · {total} {unit}
      </span>
      <button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)} className={btn}>
        Дараах
      </button>
    </div>
  );
}
