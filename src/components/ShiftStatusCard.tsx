"use client";

import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { computeShiftStatus, type ShiftRow } from "../lib/shiftStatus";
import { formatUbTime } from "../lib/formatUbTime";
import { ubDay } from "../lib/ubDate";

/** Самбарын дээд талын ээлжийн төлөв. Зөвхөн уншина. */
export default function ShiftStatusCard({ clientId }: { clientId: string }) {
  const [rows, setRows] = useState<ShiftRow[] | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    const since = new Date(Date.now() - 16 * 86400000).toISOString();
    supabase
      .from("shifts")
      .select("character_role, start_time, end_time, is_active")
      .eq("client_id", clientId)
      .gte("start_time", since)
      .order("start_time", { ascending: false })
      .limit(500)
      .then(({ data }) => {
        if (!cancelled) setRows((data as ShiftRow[]) || []);
      });
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [clientId]);

  if (!rows) return null;
  const s = computeShiftStatus(rows, now);
  let tone = "border-zinc-700 bg-zinc-900 text-zinc-300";
  let text = "Өнөөдөр ээлж эхлээгүй";
  if (s.open) {
    tone = "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
    text = `Ээлж нээлттэй: ${s.open.who}, ${formatUbTime(s.open.since)}-ээс`;
  } else if (s.late) {
    tone = "border-amber-500/40 bg-amber-500/10 text-amber-100";
  } else if (s.startedToday) {
    text = "Өнөөдрийн ээлж хаагдсан";
  }
  return (
    <div className={`mb-4 rounded-2xl border px-4 py-3 text-sm ${tone}`}>
      <p className="font-bold">{text}</p>
      {s.late && s.usualStart && <p className="text-xs mt-0.5">Ихэвчлэн {s.usualStart}-д эхэлдэг</p>}
      {s.stale && (
        <p className="text-xs mt-0.5 text-amber-300">
          Өмнөх ээлж хаагдаагүй ({Number(ubDay(s.stale.since).slice(5, 7))}-р сарын {Number(ubDay(s.stale.since).slice(8, 10))}, {s.stale.who})
        </p>
      )}
    </div>
  );
}
