"use client";
import type { ReactNode } from "react";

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
