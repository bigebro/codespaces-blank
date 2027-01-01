"use client";

import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import SearchableSelect from "@/components/shared/SearchableSelect";

type IngredientLite = {
  id: string;
  name: string;
  unit?: string | null;
  unit_price?: number | null;
  current_stock?: number | null;
};

type MergePreview = {
  source: IngredientLite;
  target: IngredientLite;
  unitMismatch: boolean;
  counts: {
    recipes: number;
    recipeConflicts: number;
    stockLogs: number;
    purchases: number;
    aliases: number;
    bottleSizes: number;
    gapOverrides: number;
    purchaseOrders: number;
    inCupCheck: boolean;
    inGramPacks: boolean;
  };
};

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return {
    "Content-Type": "application/json",
    Authorization: "Bearer " + (data.session?.access_token || ""),
  };
}

export default function IngredientMergeModal({
  ingredients,
  onClose,
  onMerged,
}: {
  ingredients: IngredientLite[];
  onClose: () => void;
  onMerged: (removedId: string, summaryText: string) => void;
}) {
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState("");

  const formatSub = (i: IngredientLite) =>
    (i.unit || "—") + " · " + (Number(i.unit_price) > 0 ? Number(i.unit_price).toLocaleString() + "₮" : "—");

  const sourceOptions = useMemo(
    () => ingredients.filter((i) => i.id !== targetId).map((i) => ({ value: i.id, label: i.name, sublabel: formatSub(i) })),
    [ingredients, targetId],
  );

  const targetOptions = useMemo(
    () => ingredients.filter((i) => i.id !== sourceId).map((i) => ({ value: i.id, label: i.name, sublabel: formatSub(i) })),
    [ingredients, sourceId],
  );

  useEffect(() => {
    setPreview(null);
    setError("");
    if (!sourceId || !targetId || sourceId === targetId) return;
    let cancelled = false;
    (async () => {
      setLoadingPreview(true);
      try {
        const res = await fetch(
          "/api/ingredients/merge?sourceId=" + encodeURIComponent(sourceId) + "&targetId=" + encodeURIComponent(targetId),
          { headers: await authHeader(), cache: "no-store" },
        );
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !json.ok) setError(json.message || "Шалгаж чадсангүй.");
        else setPreview(json.preview);
      } catch {
        if (!cancelled) setError("Сүлжээний алдаа гарлаа.");
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    })();
    return () => { cancelled = true; };
  }, [sourceId, targetId]);

  async function handleConfirmMerge() {
    if (!preview || merging) return;
    setMerging(true);
    setError("");
    try {
      const res = await fetch("/api/ingredients/merge", {
        method: "POST",
        headers: await authHeader(),
        body: JSON.stringify({ sourceId, targetId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.message || "Нэгтгэж чадсангүй.");
        setMerging(false);
        return;
      }
      onMerged(sourceId, "«" + preview.source.name + "» барааг «" + preview.target.name + "» руу амжилттай нэгтгэлээ.");
    } catch {
      setError("Сүлжээний алдаа гарлаа.");
      setMerging(false);
    }
  }

  const otherCount = preview
    ? preview.counts.bottleSizes + preview.counts.gapOverrides + preview.counts.purchaseOrders + (preview.counts.inCupCheck ? 1 : 0) + (preview.counts.inGramPacks ? 1 : 0)
    : 0;

  return (
    <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-base font-black text-white">Сольж нэгтгэх</h4>
          <p className="text-xs text-zinc-400 mt-0.5">
            Давхардсан түүхий эдийн бүх жор, тооллого, худалдан авалт, холбосон нэрийг үндсэн бараа руу шилжүүлээд давхардсаныг нь устгана.
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-xs font-bold text-zinc-400 hover:text-white shrink-0">
          Хаах
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="block text-xs font-bold text-rose-300">Давхардсан бараа (устгагдана)</label>
          <SearchableSelect options={sourceOptions} value={sourceId} onChange={setSourceId} placeholder="Давхардсан бараа хайх..." allowCustom={false} />
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-bold text-emerald-300">Үндсэн бараа (үлдэнэ)</label>
          <SearchableSelect options={targetOptions} value={targetId} onChange={setTargetId} placeholder="Үндсэн бараа хайх..." allowCustom={false} />
        </div>
      </div>

      {loadingPreview && <p className="text-xs text-zinc-400">Шилжих бүртгэлүүдийг шалгаж байна...</p>}

      {error && (
        <p className="text-xs font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">{error}</p>
      )}

      {preview && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
          <p className="text-sm font-bold text-white">
            «{preview.source.name}» ({preview.source.unit || "—"}) → «{preview.target.name}» ({preview.target.unit || "—"})
          </p>

          {preview.unitMismatch && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Анхаар: хоёр барааны хэмжих нэгж өөр байна ({preview.source.unit || "—"} ба {preview.target.unit || "—"}). Тоо хэмжээ өөрчлөгдөхгүй шилжих тул нэгж нь ижил эсэхийг шалгана уу.
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
              <p className="text-zinc-400">Жорын мөр</p>
              <p className="text-base font-black text-white mt-0.5">{preview.counts.recipes}</p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
              <p className="text-zinc-400">Тооллого, хөдөлгөөн</p>
              <p className="text-base font-black text-white mt-0.5">{preview.counts.stockLogs}</p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
              <p className="text-zinc-400">Худалдан авалт</p>
              <p className="text-base font-black text-white mt-0.5">{preview.counts.purchases}</p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
              <p className="text-zinc-400">Холбосон нэр (alias)</p>
              <p className="text-base font-black text-white mt-0.5">{preview.counts.aliases}</p>
            </div>
          </div>

          {preview.counts.recipeConflicts > 0 && (
            <p className="text-xs text-amber-200">
              Давхцал: {preview.counts.recipeConflicts} цэсний жор дотор хоёр бараа хоёулаа орсон байна. Тэдгээрийн орцын хэмжээг нэмж үндсэн бараа дээр нэгтгэнэ.
            </p>
          )}

          {otherCount > 0 && (
            <p className="text-xs text-zinc-400">
              Мөн бусад {otherCount} холбогдох тохиргоо (шил/сав, уутын хэмжээ, захиалга, аяганы шалгалт гэх мэт) шилжинэ.
            </p>
          )}

          <p className="text-xs text-zinc-400">
            Үндсэн барааны үлдэгдэл болон 1 нэгжийн үнэ хэвээр үлдэнэ (үндсэн бараа үнэгүй бол давхардсан барааны үнийг авна). «{preview.source.name}» бүрмөсөн устгагдана.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" disabled={merging} onClick={handleConfirmMerge} className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 px-4 py-2 text-xs font-black text-white transition">
              {merging ? "Нэгтгэж байна..." : "Нэгтгэж устгах"}
            </button>
            <button type="button" disabled={merging} onClick={onClose} className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-bold text-zinc-300 hover:text-white transition">
              Цуцлах
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
