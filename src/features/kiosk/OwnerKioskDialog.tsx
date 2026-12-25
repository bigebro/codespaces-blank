"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export type OwnerKioskNotice = "shared" | "other_cafe" | "no_pin";

const TEXT: Record<OwnerKioskNotice, { title: string; line: string }> = {
  shared: {
    title: "Эзний киоск нээгдсэнгүй",
    line: "Энэ төхөөрөмж дээр ажилтан PIN-ээрээ орсон тул кафены таблет гэж тэмдэглэгдсэн байна.",
  },
  other_cafe: {
    title: "Эзний киоск нээгдсэнгүй",
    line: "Энэ төхөөрөмж өөр салбарын киосктой холбогдсон байна.",
  },
  no_pin: {
    title: "PIN кодоо тохируулна уу",
    line: "Киоск дээр өөрийн нэрээр орох 4 оронтой PIN танд алга. Энд тавиад шууд нээнэ.",
  },
};

// Самбарын «Киоск» товч эзний горимоор нээгдээгүй үед шалтгаан, дараагийн алхмыг харуулна.
export default function OwnerKioskDialog({
  kind,
  onClose,
  onRetry,
  onPlainKiosk,
}: {
  kind: OwnerKioskNotice;
  onClose: () => void;
  onRetry: () => void;
  onPlainKiosk: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (kind === "no_pin" && !/^\d{4}$/.test(value)) {
      setError("PIN 4 оронтой тоо байх ёстой.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch(kind === "no_pin" ? "/api/staff/pin" : "/api/dashboard/lock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session?.access_token || ""}`,
        },
        body: JSON.stringify(kind === "no_pin" ? { pin: value } : { unlock: true, password: value, myDevice: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.ok === false || json.locked === true) {
        setError(json.message || "Хадгалж чадсангүй. Дахин оролдоно уу.");
        return;
      }
      setValue("");
      onRetry();
    } catch {
      setError("Сүлжээ шалгаад дахин оролдоно уу.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={TEXT[kind].title} className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-white">{TEXT[kind].title}</h3>
          <p className="text-sm text-zinc-300 mt-1">{TEXT[kind].line}</p>
        </div>
        {kind !== "other_cafe" && (
          <form onSubmit={submit} className="space-y-3">
            {kind === "shared" && (
              <p className="text-sm text-zinc-400">
                Зөвхөн таны төхөөрөмж бол нууц үгээ оруулна уу. Кафены таблет дээр бүү дараарай.
              </p>
            )}
            <input
              key={kind}
              type="password"
              required
              autoFocus
              inputMode={kind === "no_pin" ? "numeric" : undefined}
              maxLength={kind === "no_pin" ? 4 : undefined}
              autoComplete={kind === "no_pin" ? "off" : "current-password"}
              value={value}
              onChange={(e) => setValue(kind === "no_pin" ? e.target.value.replace(/\D/g, "") : e.target.value)}
              placeholder={kind === "no_pin" ? "Шинэ PIN (4 тоо)" : "Нэвтрэх нууц үг"}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white text-sm font-semibold outline-none text-center tracking-widest"
            />
            {error && <p role="alert" className="text-sm font-bold text-rose-300">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-white hover:bg-zinc-200 disabled:opacity-60 text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer"
            >
              {busy ? "Шалгаж байна..." : kind === "no_pin" ? "PIN хадгалаад нээх" : "Энэ миний төхөөрөмж"}
            </button>
          </form>
        )}
        <div className="flex items-center justify-between gap-3">
          {kind === "no_pin" ? (
            <span />
          ) : (
            <button type="button" onClick={onPlainKiosk} className="text-sm font-bold text-zinc-400 hover:text-zinc-200 underline underline-offset-4 cursor-pointer">
              Кафены таблетаар нээх
            </button>
          )}
          <button type="button" onClick={onClose} className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-2 rounded-xl text-sm font-bold cursor-pointer">
            Хаах
          </button>
        </div>
      </div>
    </div>
  );
}
