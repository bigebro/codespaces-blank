"use client";

import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { STARTER_DRINKS, STARTER_INGREDIENTS } from "@/lib/starterCafeTemplate";
import ListSearch, { Pagination, usePagination } from "@/components/shared/ListSearch";

const PAGE_SIZE = 6;

const UNIT_BY_NAME = new Map(STARTER_INGREDIENTS.map((i) => [i.name, i.unit]));

export default function StarterTemplateModal({
  onClose,
  onLoaded,
}: {
  onClose: () => void;
  onLoaded: (summary: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => STARTER_DRINKS.map((d) => d.id));
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      STARTER_DRINKS.filter(
        (d) =>
          !q ||
          d.name.toLowerCase().includes(q) ||
          d.categoryLabel.toLowerCase().includes(q) ||
          d.variants.some((v) => v.recipe.some((r) => r.ingredientName.toLowerCase().includes(q))),
      ),
    [q],
  );
  const pager = usePagination(filtered, PAGE_SIZE, q);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const totalVariants = selectedIds.length * 3;

  function toggleDrink(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleLoad() {
    if (selectedIds.length === 0 || saving) return;
    setSaving(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token || "";
      const res = await fetch("/api/onboarding/starter-template", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ drinkIds: selectedIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json.message || "Ачаалж чадсангүй.");
        setSaving(false);
        return;
      }
      const summary =
        "Стандарт кафе цэс ачааллаа: " +
        json.addedProducts +
        " цэс, " +
        json.addedIngredients +
        " түүхий эд, " +
        json.addedRecipes +
        " жорын мөр нэмэгдлээ.";
      onLoaded(summary);
    } catch {
      setError("Сүлжээний алдаа гарлаа.");
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-zinc-700 bg-zinc-950 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-black text-white">Стандарт кафе цэс ачаалах (S / M / L)</h4>
          <p className="text-xs text-zinc-400 mt-0.5">
            Түгээмэл кофе, цайны S/M/L цэс, стандарт орц (гр/мл) болон түүхий эдийг шууд оруулна. Зарах үнэ болон түүхий эдийн үнийг хоосон (—) үлдээх тул дараа нь өөрөө засна.
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-xs font-bold text-zinc-400 hover:text-white shrink-0">
          Хаах
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex-1">
          <ListSearch value={query} onChange={setQuery} placeholder="Ундаа эсвэл орц хайх..." />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedIds(STARTER_DRINKS.map((d) => d.id))}
            className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
          >
            Бүгдийг сонгох
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-bold text-zinc-400 hover:text-white"
          >
            Цэвэрлэх
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="text-xs text-zinc-400 py-3">Хайлтад тохирох ундаа олдсонгүй.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {pager.pageItems.map((drink) => {
            const checked = selectedSet.has(drink.id);
            const med = drink.variants.find((v) => v.size === "M") || drink.variants[0];
            const recipeText = med.recipe
              .filter((r) => !r.ingredientName.startsWith("Аяга") && r.ingredientName !== "Таг")
              .map((r) => r.ingredientName + " " + r.amount + (UNIT_BY_NAME.get(r.ingredientName) || ""))
              .join(", ");
            return (
              <label
                key={drink.id}
                className={
                  "flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition " +
                  (checked ? "border-emerald-500/40 bg-emerald-500/5" : "border-zinc-800 bg-zinc-900/60")
                }
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleDrink(drink.id)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white">{drink.name} (S / M / L)</span>
                    <span className="text-[11px] text-zinc-400 shrink-0">{drink.categoryLabel}</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">M жишээ: {recipeText} · Үнэ: —</p>
                </div>
              </label>
            );
          })}
        </div>
      )}

      <Pagination page={pager.page} totalPages={pager.totalPages} total={pager.total} onPage={pager.setPage} />

      {error && (
        <p className="text-xs font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-xs text-zinc-400">
          Сонгосон: <span className="font-bold text-white">{selectedIds.length} ундаа ({totalVariants} хэмжээ)</span>. Өмнө бүртгэсэн ижил нэртэй зүйлийг давхардуулахгүй.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving || selectedIds.length === 0}
            onClick={handleLoad}
            className="rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-50 px-4 py-2 text-xs font-black text-zinc-950 transition"
          >
            {saving ? "Ачаалж байна..." : "Стандарт цэс ачаалах"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-zinc-700 px-3 py-2 text-xs font-bold text-zinc-300 hover:text-white"
          >
            Цуцлах
          </button>
        </div>
      </div>
    </div>
  );
}
