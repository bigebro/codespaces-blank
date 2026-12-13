"use client";
import React, { useState } from "react";
import { MESSENGER_URL, copyErrorText } from "./HelpPanel";

/** Мессеж алдааны шинжтэй эсэх (kiosk-ийн нийтлэг мэдэгдэлд). */
export function looksLikeError(text: string): boolean {
  return /алдаа|чадсангүй|амжилтгүй|олдсонгүй|хадгалагдсангүй|үүссэнгүй|боломжгүй|буруу|дахин оролд/i.test(String(text || ""));
}

/** «Алдааг хуулах» + «Messenger-ээр бичих»: алдааны текст доор нэмнэ. */
export default function ErrorActions({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (!String(text || "").trim()) return null;
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <button
        type="button"
        onClick={async () => setCopied(await copyErrorText(text))}
        className="underline underline-offset-2 text-[11px] font-bold cursor-pointer"
      >
        {copied ? "Хуулсан" : "Алдааг хуулах"}
      </button>
      <a href={MESSENGER_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-[11px] font-bold">
        Messenger-ээр бичих
      </a>
    </span>
  );
}
