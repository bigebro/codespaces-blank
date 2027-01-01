"use client";

import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import type { DupPair } from "@/lib/ingredientDuplicates";

type RecentMerge = {
  id: string;
  created_at: string;
  status: string;
  sourceName: string | null;
  targetName: string | null;
};

async function headers() {
  const { data } = await supabase.auth.getSession();
  return {
    "Content-Type": "application/json",
    Authorization: "Bearer " + (data.session?.access_token || ""),
  };
}

function count(v: number | null | undefined) {
  return v == null ? "—" : String(v);
}

export default function IngredientDuplicateLists({
  activeClient,
  ingredients,
  refresh,
  onMerge,
  onUndone,
}: {
  activeClient: string;
  ingredients: any[];
  refresh: number;
  onMerge: (sourceId: string, targetId: string) => void;
  onUndone: (message: string) => void;
}) {
  const [pairs, setPairs] = useState<DupPair[]>([]);
  const [merges, setMerges] = useState<RecentMerge[]>([]);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [localRefresh, setLocalRefresh] = useState(0);
  const signature = useMemo(
    () => ingredients.map((i) => [i.id, i.name, i.unit].join(":")).sort().join("|"),
    [ingredients],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const h = await headers();
        const [d, u] = await Promise.all([
          fetch("/api/ingredients/duplicates", { headers: h, cache: "no-store" }),
          fetch("/api/ingredients/merge/undo", { headers: h, cache: "no-store" }),
        ]);
        const dj = await d.json().catch(() => ({}));
        const uj = await u.json().catch(() => ({}));
        if (cancelled) return;
        if (d.ok && dj.ok) setPairs(dj.pairs || []);
        else {
          setPairs([]);
          setError(dj.message || "Давхардсан түүхий эдийг шалгаж чадсангүй.");
        }
        setUndoAvailable(Boolean(u.ok && uj.ok && uj.available));
        setMerges(u.ok && uj.ok ? uj.merges || [] : []);
      } catch {
        if (!cancelled) setError("Давхардсан түүхий эдийг шалгаж чадсангүй.");
      }
    })();
    return () => { cancelled = true; };
  }, [activeClient, signature, refresh, localRefresh]);

  const pairPager = usePagination(pairs, 5, activeClient);
  const mergePager = usePagination(merges, 5, activeClient);

  async function dismiss(pair: DupPair) {
    setBusy(pair.key);
    setError("");
    try {
      const res = await fetch("/api/ingredients/duplicates", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify({ firstId: pair.duplicate.id, secondId: pair.main.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.message || "Хадгалж чадсангүй.");
      setPairs((prev) => prev.filter((p) => p.key !== pair.key));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Хадгалж чадсангүй.");
    } finally {
      setBusy("");
    }
  }

  async function undo(merge: RecentMerge) {
    if (!confirm("«" + (merge.sourceName || "—") + "» ба «" + (merge.targetName || "—") + "» түүхий эдийг нэгтгэхийн өмнөх байдалд буцаах уу?")) return;
    setBusy(merge.id);
    setError("");
    try {
      const res = await fetch("/api/ingredients/merge/undo", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify({ id: merge.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.message || "Буцааж чадсангүй.");
      onUndone("«" + (merge.sourceName || "—") + "» түүхий эдийг амжилттай буцаалаа.");
      setLocalRefresh((v) => v + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Буцааж чадсангүй.");
      setLocalRefresh((v) => v + 1);
    } finally {
      setBusy("");
    }
  }

  const line = (label: string, item: DupPair["main"], color: string) => (
    <div className="min-w-0 break-words">
      <span className={"text-xs font-bold " + color}>{label}: </span>
      <span className="text-sm font-bold text-white">{item.name}</span>
      <span className="text-xs text-zinc-400">
        {" "}({item.unit || "—"}) · Худалдан авалт: {count(item.purchases)} · Түүх: {count(item.history)}
      </span>
    </div>
  );

  return (
    <>
      {error && <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
      {pairs.length > 0 && (
        <section className="rounded-2xl border border-amber-500/30 bg-zinc-900 p-4 space-y-3">
          <div>
            <h4 className="text-sm font-black text-white">Давхардсан байж магадгүй ({pairs.length})</h4>
            <p className="mt-0.5 text-xs text-zinc-400">Ижил түүхий эд бол нэгтгэнэ. Өөр бол «Биш» дарна уу.</p>
          </div>
          <div className="divide-y divide-zinc-800">
            {pairPager.pageItems.map((pair) => (
              <div key={pair.key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3">
                <div className="space-y-1 min-w-0">
                  {line("Үндсэн", pair.main, "text-emerald-300")}
                  {line("Давхардсан", pair.duplicate, "text-rose-300")}
                </div>
                <div className="flex gap-2 shrink-0">
                  <button type="button" disabled={Boolean(busy)} onClick={() => onMerge(pair.duplicate.id, pair.main.id)}
                    className="min-h-[40px] rounded-xl bg-white px-3.5 py-2 text-xs font-black text-zinc-950 disabled:opacity-50">
                    Нэгтгэх
                  </button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void dismiss(pair)}
                    className="min-h-[40px] rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-bold text-zinc-100 disabled:opacity-50">
                    Биш
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Pagination page={pairPager.page} totalPages={pairPager.totalPages} total={pairPager.total} onPage={pairPager.setPage} unit="хос" />
        </section>
      )}

      {undoAvailable && merges.length > 0 && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
          <div>
            <h4 className="text-sm font-black text-white">Сүүлийн нэгтгэлүүд</h4>
            <p className="mt-0.5 text-xs text-zinc-400">Нэгтгэлийг 7 хоногийн дотор буцаах боломжтой.</p>
          </div>
          <div className="divide-y divide-zinc-800">
            {mergePager.pageItems.map((m) => (
              <div key={m.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-bold text-white">«{m.sourceName || "—"}» → «{m.targetName || "—"}»</p>
                  <p className="text-xs text-zinc-400">
                    {m.created_at ? new Date(m.created_at).toLocaleString("mn-MN", { timeZone: "Asia/Ulaanbaatar" }) : "—"}
                  </p>
                </div>
                <button type="button" disabled={Boolean(busy) || m.status === "restoring"} onClick={() => void undo(m)}
                  className="min-h-[40px] shrink-0 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-bold text-zinc-100 disabled:opacity-50">
                  {busy === m.id ? "Буцааж байна..." : "Буцаах"}
                </button>
              </div>
            ))}
          </div>
          <Pagination page={mergePager.page} totalPages={mergePager.totalPages} total={mergePager.total} onPage={mergePager.setPage} />
        </section>
      )}
    </>
  );
}
