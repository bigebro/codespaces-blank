"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type NoCountAlert = {
  days: number;
  lastCountDay: string | null;
  title: string;
  body: string;
};

export default function NoCountAlertBanner({
  clientId,
  onGoToCount,
}: {
  clientId: string;
  onGoToCount: () => void;
}) {
  const [alert, setAlert] = useState<NoCountAlert | null>(null);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token || "";
        if (!token) return;
        const res = await fetch("/api/dashboard/counting?want=settings", {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && json.ok && json.noCountAlert) {
          setAlert(json.noCountAlert);
        } else {
          setAlert(null);
        }
      } catch {
        if (!cancelled) setAlert(null);
      }
    })();
    return () => { cancelled = true; };
  }, [clientId]);

  if (!alert) return null;

  return (
    <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-black text-amber-100">{alert.title}</p>
        <p className="text-xs text-amber-200/90 mt-0.5">{alert.body}</p>
      </div>
      <button
        type="button"
        onClick={onGoToCount}
        className="rounded-xl bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-black text-zinc-950 shrink-0 transition"
      >
        Тооллого хийх
      </button>
    </div>
  );
}
