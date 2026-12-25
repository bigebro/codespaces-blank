"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { zDayLabel, type ZMissingItem } from "@/lib/zSalesMissing";

const STATE: Record<ZMissingItem["state"], string> = {
  not_read: "Z зураг хадгалагдсан, уншилт эхлээгүй",
  reading_stuck: "Z уншилт дуусаагүй",
  not_saved: "Z тайлангаас борлуулалт хадгалагдаагүй",
  review: "Z тайлан эзний шалгалтад үлдсэн",
  no_photo: "Z зураг хадгалагдаагүй",
};

/** Эзний самбар: Z зурагтай хаагдсан ээлжийн борлуулалт ороогүй бол огноотой нь харуулна. Борлуулалт ормогц алга болно. */
export default function MissingZSalesNotice({ clientId, onEnterSales }: { clientId: string; onEnterSales: () => void }) {
  const [items, setItems] = useState<ZMissingItem[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const call = useCallback(async (body: Record<string, unknown>) => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch("/api/dashboard/z-report", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") },
      body: JSON.stringify(body),
    });
    return { res, out: await res.json().catch(() => ({})) };
  }, []);

  const load = useCallback(async () => {
    try {
      const { res, out } = await call({ action: "missing" });
      if (res.ok && Array.isArray(out.items)) setItems(out.items);
    } catch {
      // жагсаалт ачаалагдаагүй бол самбар хэвээр
    }
  }, [call]);

  useEffect(() => {
    if (!clientId) return;
    void load();
    const t = setInterval(() => void load(), 60000);
    return () => clearInterval(t);
  }, [clientId, load]);

  const reread = async (shiftId: string) => {
    setBusy(shiftId);
    setNote("");
    try {
      const { res, out } = await call({ action: "reread", shiftId });
      setNote(res.ok ? "Z зургийг дахин уншиж эхэллээ. Нэг минутын дараа шалгана уу." : out.message || "Дахин уншиж чадсангүй.");
      setTimeout(() => void load(), 20000);
    } catch {
      setNote("Дахин уншиж чадсангүй.");
    } finally {
      setBusy("");
    }
  };

  if (!items.length) return null;
  return (
    <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 space-y-2">
      <p className="font-bold">Борлуулалт ороогүй ээлж</p>
      {items.map((it) => (
        <div key={it.shiftId} className="flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[12rem]">{zDayLabel(it.day)}: {STATE[it.state]}{it.closedBy ? " (хаасан: " + it.closedBy + ")" : ""}. Энэ өдрийн борлуулалт ороогүй байна.</span>
          {it.state !== "review" && it.state !== "no_photo" && (
            <button type="button" onClick={() => void reread(it.shiftId)} disabled={busy === it.shiftId} className="bg-zinc-800 border border-zinc-600 text-zinc-100 font-bold px-3 py-1.5 rounded-lg text-xs disabled:opacity-40 cursor-pointer">
              Зургийг дахин унших
            </button>
          )}
          <button type="button" onClick={onEnterSales} className="bg-white text-zinc-950 font-bold px-3 py-1.5 rounded-lg text-xs cursor-pointer">
            Борлуулалт оруулах
          </button>
        </div>
      ))}
      {note && <p className="text-xs">{note}</p>}
    </div>
  );
}
