"use client";

import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Line = { id: string; text: string; tone: "warn" | "ok" };

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") };
}

/** Эзний ээлжийн хариуцлага: хаах цаг, хэн хаасан, дутуу зүйл, цагтаа эсэх. */
export default function ShiftAccountabilityCard() {
  const [lines, setLines] = useState<Line[]>([]);
  const [hour, setHour] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/dashboard/shifts", { headers: await authHeader(), cache: "no-store" });
        const out = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !out.ok) return;
        setLines(Array.isArray(out.lines) ? out.lines : []);
        setHour(out.closingHour || "");
        setCanEdit(out.canEdit === true);
        setLoaded(true);
      } catch {
        // Карт харагдахгүй, самбар үргэлжилнэ.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    setNote("");
    try {
      const res = await fetch("/api/dashboard/shifts", { method: "POST", headers: await authHeader(), body: JSON.stringify({ closingHour: hour || null }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || "Хадгалж чадсангүй.");
      setNote("Хадгаллаа.");
      const again = await fetch("/api/dashboard/shifts", { headers: await authHeader(), cache: "no-store" });
      const fresh = await again.json().catch(() => ({}));
      if (again.ok && fresh.ok) setLines(Array.isArray(fresh.lines) ? fresh.lines : []);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return null;
  return (
    <div className="mb-4 rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
      <p className="font-bold text-zinc-100">Ээлж хаалт</p>
      {canEdit ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="text-xs" htmlFor="closing-hour">Хаах цаг</label>
          <input id="closing-hour" type="time" value={hour} onChange={(e) => setHour(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm text-zinc-100" />
          <button type="button" onClick={() => void save()} disabled={saving} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-zinc-950 disabled:opacity-60">
            Хадгалах
          </button>
          {note && <span className="text-xs text-zinc-400">{note}</span>}
        </div>
      ) : (
        <p className="mt-1 text-xs">Хаах цаг: {hour || "—"}</p>
      )}
      {lines.length > 0 && (
        <ul className="mt-2 space-y-1">
          {lines.map((line) => (
            <li key={line.id} className={line.tone === "warn" ? "text-xs text-amber-200" : "text-xs text-zinc-300"}>{line.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
