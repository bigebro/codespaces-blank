"use client";

import React from "react";

export const MESSENGER_URL = "https://m.me/61597073548567";

export type HelpItem = { q: string; a: string };

/** Алдааны текст + цагийг санах ойд хуулна. */
export async function copyErrorText(text: string): Promise<boolean> {
  const full = `${text} (${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Ulaanbaatar" })})`;
  try {
    await navigator.clipboard.writeText(full);
    return true;
  } catch {
    return false;
  }
}

export default function HelpPanel({ title = "Тусламж", items, onClose }: { title?: string; items: HelpItem[]; onClose: () => void }) {
  const [open, setOpen] = React.useState<number | null>(0);
  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3" onClick={onClose}>
      <div
        className="bg-zinc-950 border border-zinc-700 rounded-3xl p-4 w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center pb-3 border-b border-zinc-800 shrink-0">
          <h3 className="font-black text-white text-base">{title}</h3>
          <button type="button" onClick={onClose} className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
            Хаах
          </button>
        </div>
        <div className="flex-1 overflow-y-auto py-2 space-y-1.5" style={{ touchAction: "pan-y" }}>
          {items.map((item, i) => (
            <div key={item.q} className="bg-zinc-900 border border-zinc-800 rounded-2xl">
              <button
                type="button"
                onClick={() => setOpen(open === i ? null : i)}
                className="w-full text-left px-3 py-2.5 text-sm font-bold text-zinc-100 flex justify-between gap-2 cursor-pointer"
              >
                <span>{item.q}</span>
                <span className="text-zinc-500 shrink-0">{open === i ? "−" : "+"}</span>
              </button>
              {open === i && <p className="px-3 pb-3 text-xs text-zinc-300 leading-relaxed whitespace-pre-line">{item.a}</p>}
            </div>
          ))}
        </div>
        <a
          href={MESSENGER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 shrink-0 w-full text-center bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-xl text-sm"
        >
          Messenger-ээр бичих
        </a>
      </div>
    </div>
  );
}
