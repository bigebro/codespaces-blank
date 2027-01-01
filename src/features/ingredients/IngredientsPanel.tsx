// src/features/ingredients/IngredientsPanel.tsx
"use client";
import React, { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIngredients } from "./useIngredients";
import { Edit2, Trash2 } from "lucide-react";
import BottleSetupForm from "./BottleSetupForm";
import IngredientMergeModal from "./IngredientMergeModal";
import IngredientDuplicateLists from "./IngredientDuplicateLists";
import { isMissingSchemaError } from "@/lib/countSchema";
import { Pagination, usePagination } from "@/components/shared/ListSearch";

const ING_PAGE = 15;

function unitPriceLabel(unit: string) {
  return `1 ${unit || "гр"}-ийн үнэ`;
}

const UNIT_PRICE_EXAMPLE =
  "Жишээ: сүүг мл-ээр хөтөлбөл 1 мл ойролцоогоор 5-6₮. Литрийн үнэ биш.";

export default function IngredientsPanel({
  activeClient,
  ingredients,
  setIngredients,
  openAddNonce = 0,
  isOwner = false,
  onMerged,
}: {
  activeClient: string;
  ingredients: any[];
  setIngredients: React.Dispatch<React.SetStateAction<any[]>>;
  openAddNonce?: number;
  isOwner?: boolean;
  onMerged?: () => void;
}) {
  const [newIngDraft, setNewIngDraft] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
    allowRough: false,
  });
  const [roughUnsupported, setRoughUnsupported] = useState(false);
  const [editingIngId, setEditingIngId] = useState<string | null>(null);
  const [editingIngDraft, setEditingIngDraft] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
    allowRough: false,
  });
  const [ingSearch, setIngSearch] = useState("");
  const ingQ = ingSearch.toLowerCase().trim();
  const filteredIngredients = ingredients.filter((i) => !ingQ || String(i.name || "").toLowerCase().includes(ingQ));
  const ingPager = usePagination(filteredIngredients, ING_PAGE, ingQ);
  const [showAddIngModal, setShowAddIngModal] = useState(false);
  const [showMergePanel, setShowMergePanel] = useState(false);
  const [mergePair, setMergePair] = useState<{ sourceId: string; targetId: string } | null>(null);
  const [duplicateRefresh, setDuplicateRefresh] = useState(0);
  const [mergeNotice, setMergeNotice] = useState("");
  const [packPrice, setPackPrice] = useState("");
  const [packSize, setPackSize] = useState("");
  const [newIngForm, setNewIngForm] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
    allowRough: false,
  });
  // 1. Hook-оор датагаа татна
  const { fetchIngredients } = useIngredients(activeClient);

  async function saveIngredientRow(payload: Record<string, unknown>, id?: string): Promise<{ data: any | null; error: any | null }> {
    if (id) {
      const first = await supabase.from("ingredients").update(payload).eq("id", id);
      if (first.error && isMissingSchemaError(first.error)) {
        const { allow_rough_count: _ignored, ...basic } = payload as any;
        setRoughUnsupported(true);
        const retry = await supabase.from("ingredients").update(basic).eq("id", id);
        return { data: null, error: retry.error };
      }
      return { data: null, error: first.error };
    }
    const inserted = await supabase.from("ingredients").insert([payload]).select().single();
    if (inserted.error && isMissingSchemaError(inserted.error)) {
      const { allow_rough_count: _ignored, ...basic } = payload as any;
      setRoughUnsupported(true);
      const retry = await supabase.from("ingredients").insert([basic]).select().single();
      return { data: retry.data, error: retry.error };
    }
    return { data: inserted.data, error: inserted.error };
  }
  const [editingIngredient, setEditingIngredient] = useState<any | null>(null);

  // Түүхий эд: Хүснэгт дотор шинэ мөр нэмэх & мөр засах
  const [isAddingIngRow, setIsAddingIngRow] = useState(false);
  useEffect(() => {
    if (openAddNonce > 0) setIsAddingIngRow(true);
  }, [openAddNonce]);
  const [selectedIngIds, setSelectedIngIds] = useState<string[]>([]);

  const handleSaveNewIng = async () => {
    if (!newIngDraft.name.trim()) return;
    const { data } = await saveIngredientRow({
      client_id: activeClient,
      name: newIngDraft.name.trim(),
      unit: newIngDraft.unit || "гр",
      unit_price: parseFloat(newIngDraft.price) || 0,
      par_level: parseFloat(newIngDraft.par) || 0,
      current_stock: 0,
      allow_rough_count: Boolean(newIngDraft.allowRough),
    });

    if (data) setIngredients((prev: any[]) => [data, ...prev]);
    setIsAddingIngRow(false);
    setNewIngDraft({ name: "", unit: "гр", price: "", par: "0", allowRough: false });
  };

  const handleSaveEditedIng = async (ing: any) => {
    const updatedObj = {
      ...ing,
      name: editingIngDraft.name.trim() || ing.name,
      unit: editingIngDraft.unit,
      unit_price: parseFloat(editingIngDraft.price) || 0,
      par_level: parseFloat(editingIngDraft.par) || 0,
      allow_rough_count: Boolean(editingIngDraft.allowRough),
    };
    setIngredients((prev: any[]) =>
      prev.map((i) => (i.id === ing.id ? updatedObj : i)),
    );
    setEditingIngId(null);
    const { error: saveError } = await saveIngredientRow({
      name: updatedObj.name,
      unit: updatedObj.unit,
      unit_price: updatedObj.unit_price,
      par_level: updatedObj.par_level,
      allow_rough_count: updatedObj.allow_rough_count,
    }, ing.id);
    if (saveError) {
      setIngredients((prev: any[]) => prev.map((i) => (i.id === ing.id ? ing : i)));
      alert(`Хадгалагдсангүй: ${saveError.message || "Дахин оролдоно уу."}`);
    }
    fetchIngredients();
  };

  return (
    <div className="pt-4 space-y-3">
      <div className="flex flex-col sm:flex-row justify-between items-center gap-3">
        <input
          type="text"
          value={ingSearch}
          onChange={(e) => setIngSearch(e.target.value)}
          placeholder=" Түүхий эдийн нэрээр хайх..."
          className="w-full sm:flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-zinc-700"
        />

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          {selectedIngIds.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                if (
                  !confirm(
                    `Сонгосон ${selectedIngIds.length} түүхий эдийг устгах уу?`,
                  )
                )
                  return;
                setIngredients((prev) =>
                  prev.filter((i) => !selectedIngIds.includes(i.id)),
                );
                const ids = [...selectedIngIds];
                setSelectedIngIds([]);
                await supabase.from("ingredients").delete().in("id", ids);
                fetchIngredients();
              }}
              className="bg-rose-600 hover:bg-rose-500 text-white px-3.5 py-2.5 rounded-xl text-sm font-black transition active:scale-95 flex items-center gap-1.5 shadow"
            >
              <span>Сонгосон ({selectedIngIds.length}) устгах</span>
            </button>
          )}

          {isOwner && ingredients.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setMergeNotice("");
                setMergePair(null);
                setShowMergePanel((v) => !v);
              }}
              className={`${
                showMergePanel
                  ? "bg-zinc-700 text-white"
                  : "bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700"
              } px-3.5 py-2.5 rounded-xl text-sm font-black transition flex items-center gap-1.5 active:scale-95`}
            >
              <span>{showMergePanel ? "Хаах" : "Сольж нэгтгэх"}</span>
            </button>
          )}

          {/* Шинэ мөр нээх товч (Поп-ап ЦОНХГҮЙ!) */}
          <button
            type="button"
            onClick={() => {
              setIsAddingIngRow(!isAddingIngRow);
              setNewIngDraft({
                name: "",
                unit: "гр",
                price: "",
                par: "0",
                allowRough: false,
              });
            }}
            className={`${
              isAddingIngRow
                ? "bg-zinc-800 text-zinc-300"
                : "bg-white hover:bg-zinc-200 text-zinc-950"
            } px-4 py-2.5 rounded-xl text-sm font-black transition flex items-center gap-1.5 active:scale-95 shadow`}
          >
            <span>{isAddingIngRow ? "✕ Цуцлах" : "+ Түүхий эд нэмэх"}</span>
          </button>
        </div>
      </div>

      {mergeNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-200 flex items-center justify-between gap-2">
          <span>{mergeNotice}</span>
          <button type="button" onClick={() => setMergeNotice("")} className="text-emerald-300 hover:text-white">Хаах</button>
        </div>
      )}

      {isOwner && (
        <IngredientDuplicateLists
          key={activeClient}
          activeClient={activeClient}
          ingredients={ingredients}
          refresh={duplicateRefresh}
          onMerge={(sourceId, targetId) => {
            setMergeNotice("");
            setMergePair({ sourceId, targetId });
            setShowMergePanel(true);
          }}
          onUndone={async (message) => {
            setShowMergePanel(false);
            setMergePair(null);
            setMergeNotice(message);
            const { data } = await supabase.from("ingredients").select("*").eq("client_id", activeClient).order("name", { ascending: true });
            if (data) setIngredients(data);
            onMerged?.();
          }}
        />
      )}

      {isOwner && showMergePanel && (
        <IngredientMergeModal
          key={mergePair ? mergePair.sourceId + ":" + mergePair.targetId : "manual"}
          ingredients={ingredients}
          initialSourceId={mergePair?.sourceId}
          initialTargetId={mergePair?.targetId}
          onClose={() => { setShowMergePanel(false); setMergePair(null); }}
          onMerged={(removedId, summaryText) => {
            setIngredients((prev) => prev.filter((i) => i.id !== removedId));
            setSelectedIngIds((prev) => prev.filter((id) => id !== removedId));
            setShowMergePanel(false);
            setMergePair(null);
            setDuplicateRefresh((v) => v + 1);
            setMergeNotice(summaryText);
            fetchIngredients();
            onMerged?.();
          }}
        />
      )}

      <p className="text-xs text-zinc-400">{UNIT_PRICE_EXAMPLE}</p>
      {!roughUnsupported && (
        <p className="text-xs text-zinc-400">«Ойролцоогоор тоолох»-г тэмдэглэсэн барааг Хоосон, Бага, Хагас, Дүүрэн гэж тоолно. Бусад нь яг тоогоор.</p>
      )}
      <div className="overflow-x-auto border border-zinc-800 rounded-2xl">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-950 text-zinc-400 uppercase font-bold sticky top-0 border-b border-zinc-800 z-10">
            <tr>
              <th className="py-3 px-3 w-8">
                <input
                  type="checkbox"
                  checked={
                    selectedIngIds.length > 0 &&
                    selectedIngIds.length === ingredients.length
                  }
                  onChange={(e) => {
                    if (e.target.checked)
                      setSelectedIngIds(ingredients.map((i) => i.id));
                    else setSelectedIngIds([]);
                  }}
                  className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                />
              </th>
              <th className="py-3 px-3">Барааны нэр</th>
              <th className="py-3 px-3">Хэмжих нэгж</th>
              <th className="py-3 px-3 text-right">1 нэгжийн үнэ (₮)</th>
              <th className="py-3 px-3 text-right">Хэвийн нөөц</th>
              {!roughUnsupported && (
                <th className="py-3 px-3 text-center whitespace-normal leading-tight">Ойролцоогоор тоолох</th>
              )}
              <th className="py-3 px-3 text-right">Үйлдэл</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 bg-zinc-950/40 font-medium">
            {/* 1. ХҮСНЭГТ ДОТОР НЭЭГДЭХ ШИНЭ МӨР (ЦОНХГҮЙ!) */}
            {isAddingIngRow && (
              <tr className="bg-emerald-950/40 border-b-2 border-zinc-700/60 animate-in fade-in duration-150">
                <td className="py-2 px-3 text-zinc-200 font-bold">New</td>
                <td className="py-2 px-3">
                  <input
                    type="text"
                    autoFocus
                    value={newIngDraft.name}
                    onChange={(e) =>
                      setNewIngDraft({
                        ...newIngDraft,
                        name: e.target.value,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveNewIng();
                    }}
                    placeholder="Түүхий эдийн нэр..."
                    className="w-full bg-zinc-950 border border-zinc-700/60 rounded-lg px-2.5 py-1 text-sm text-white font-bold outline-none focus:border-zinc-700"
                  />
                </td>
                <td className="py-2 px-3">
                  <select
                    value={newIngDraft.unit}
                    onChange={(e) =>
                      setNewIngDraft({
                        ...newIngDraft,
                        unit: e.target.value,
                      })
                    }
                    className="bg-zinc-950 border border-zinc-700/60 rounded-lg px-2 py-1 text-sm text-white outline-none cursor-pointer"
                  >
                    <option value="гр">гр</option>
                    <option value="мл">мл</option>
                    <option value="ш">ш</option>
                    <option value="кг">кг</option>
                    <option value="л">л</option>
                    <option value="порц">порц</option>
                  </select>
                </td>
                <td className="py-2 px-3 text-right">
                  <p className="text-[10px] font-bold text-zinc-400 mb-1">{unitPriceLabel(newIngDraft.unit)}</p>
                  <input
                    type="number"
                    value={newIngDraft.price}
                    onChange={(e) =>
                      setNewIngDraft({
                        ...newIngDraft,
                        price: e.target.value,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveNewIng();
                    }}
                    placeholder={unitPriceLabel(newIngDraft.unit)}
                    className="w-28 bg-zinc-950 border border-zinc-700/60 rounded-lg px-2 py-1 text-right text-sm text-zinc-200 font-mono font-bold outline-none"
                  />
                </td>
                <td className="py-2 px-3 text-right">
                  <input
                    type="number"
                    value={newIngDraft.par}
                    onChange={(e) =>
                      setNewIngDraft({ ...newIngDraft, par: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveNewIng();
                    }}
                    placeholder="PAR..."
                    className="w-20 bg-zinc-950 border border-zinc-700/60 rounded-lg px-2.5 py-1 text-right text-sm text-white font-mono outline-none"
                  />
                </td>
                {!roughUnsupported && (
                  <td className="py-2 px-3 text-center">
                    <input
                      type="checkbox"
                      checked={newIngDraft.allowRough}
                      onChange={(e) => setNewIngDraft({ ...newIngDraft, allowRough: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                      title="Ойролцоогоор тоолох"
                    />
                  </td>
                )}
                <td className="py-2 px-3 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      disabled={!newIngDraft.name.trim()}
                      onClick={handleSaveNewIng}
                      className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-2.5 py-1 rounded-lg text-sm transition"
                      title="Хадгалах"
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingIngRow(false)}
                      className="bg-zinc-800 hover:bg-zinc-700 text-zinc-400 px-2 py-1 rounded-lg text-sm"
                      title="Болих"
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            )}

            {/* ТҮҮХИЙ ЭДИЙН ЖАГСААЛТ */}
            {ingPager.pageItems.map((ing) => {
                const isEditingThis = editingIngId === ing.id;

                // 2. ХҮСНЭГТ ДОТОР МӨР ШУУД ЗАСАГДАХ ГОРИМ
                if (isEditingThis) {
                  return (
                    <tr
                      key={ing.id}
                      className="bg-zinc-900/60 border-b-2 border-zinc-700/60"
                    >
                      <td className="py-2 px-3"></td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          autoFocus
                          value={editingIngDraft.name}
                          onChange={(e) =>
                            setEditingIngDraft({
                              ...editingIngDraft,
                              name: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveEditedIng(ing);
                          }}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1 text-sm text-white font-bold outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <select
                          value={editingIngDraft.unit}
                          onChange={(e) =>
                            setEditingIngDraft({
                              ...editingIngDraft,
                              unit: e.target.value,
                            })
                          }
                          className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-white outline-none cursor-pointer"
                        >
                          <option value="гр">гр</option>
                          <option value="мл">мл</option>
                          <option value="ш">ш</option>
                          <option value="кг">кг</option>
                          <option value="л">л</option>
                          <option value="порц">порц</option>
                        </select>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <p className="text-[10px] font-bold text-zinc-400 mb-1">{unitPriceLabel(editingIngDraft.unit)}</p>
                        <input
                          type="number"
                          value={editingIngDraft.price}
                          onChange={(e) =>
                            setEditingIngDraft({
                              ...editingIngDraft,
                              price: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveEditedIng(ing);
                          }}
                          className="w-24 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-right text-sm text-zinc-200 font-mono font-bold outline-none"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          value={editingIngDraft.par}
                          onChange={(e) =>
                            setEditingIngDraft({
                              ...editingIngDraft,
                              par: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveEditedIng(ing);
                          }}
                          className="w-20 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-right text-sm text-white font-mono outline-none"
                        />
                      </td>
                      {!roughUnsupported && (
                        <td className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={editingIngDraft.allowRough}
                            onChange={(e) =>
                              setEditingIngDraft({
                                ...editingIngDraft,
                                allowRough: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                            title="Ойролцоогоор тоолох"
                          />
                        </td>
                      )}
                      <td className="py-2 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleSaveEditedIng(ing)}
                            className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-2.5 py-1 rounded-lg text-sm transition"
                            title="Батлах"
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingIngId(null)}
                            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-400 px-2 py-1 rounded-lg text-sm"
                            title="Цуцлах"
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                // ЭНГИЙН МӨР
                return (
                  <tr key={ing.id} className="hover:bg-zinc-900/60 transition">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIngIds.includes(ing.id)}
                        onChange={(e) => {
                          if (e.target.checked)
                            setSelectedIngIds((prev) => [...prev, ing.id]);
                          else
                            setSelectedIngIds((prev) =>
                              prev.filter((id) => id !== ing.id),
                            );
                        }}
                        className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                      />
                    </td>
                    <td className="py-2.5 px-3 font-bold text-white">
                      {ing.name}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-400">{ing.unit}</td>
                    <td className="py-2.5 px-3 text-right text-zinc-200 font-mono font-bold">
                      {parseFloat(ing.unit_price || 0).toLocaleString()} ₮
                    </td>
                    <td className="py-2.5 px-3 text-right text-zinc-300 font-mono">
                      {ing.par_level || 0} {ing.unit}
                    </td>
                    {!roughUnsupported && (
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(ing.allow_rough_count)}
                          onChange={async (e) => {
                            const next = e.target.checked;
                            setIngredients((prev) =>
                              prev.map((i) =>
                                i.id === ing.id ? { ...i, allow_rough_count: next } : i,
                              ),
                            );
                            const result = await saveIngredientRow({ allow_rough_count: next }, ing.id);
                            if (result?.error && !isMissingSchemaError(result.error)) {
                              setIngredients((prev) =>
                                prev.map((i) =>
                                  i.id === ing.id ? { ...i, allow_rough_count: ing.allow_rough_count } : i,
                                ),
                              );
                            }
                          }}
                          className="w-4 h-4 accent-emerald-500 cursor-pointer rounded"
                          title="Ойролцоогоор тоолох"
                        />
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingIngId(ing.id);
                            setEditingIngDraft({
                              name: ing.name,
                              unit: ing.unit || "гр",
                              price: (ing.unit_price || 0).toString(),
                              par: (ing.par_level || 0).toString(),
                              allowRough: Boolean(ing.allow_rough_count),
                            });
                          }}
                          className="h-7 w-7 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-300 text-zinc-400 flex items-center justify-center transition active:scale-95 shrink-0"
                          title="Мөр дотор засах"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingIngredient(ing)}
                          className="h-7 px-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-zinc-300"
                        >
                          Лааз
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (
                              !confirm(`"${ing.name}" түүхий эдийг устгах уу?`)
                            )
                              return;
                            setIngredients((prev) =>
                              prev.filter((i) => i.id !== ing.id),
                            );
                            await supabase
                              .from("ingredients")
                              .delete()
                              .eq("id", ing.id);
                            fetchIngredients();
                          }}
                          className="h-7 w-7 rounded-xl bg-zinc-950/70 hover:bg-rose-500/20 border border-zinc-800 hover:border-rose-500/40 text-zinc-400 hover:text-rose-300 flex items-center justify-center text-sm transition active:scale-95 shrink-0 cursor-pointer shadow-sm"
                          title="Устгах"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      <Pagination page={ingPager.page} totalPages={ingPager.totalPages} total={ingPager.total} onPage={ingPager.setPage} />

      {/* ========================================================================= */}
      {/* 1. ШИНЭ ТҮҮХИЙ ЭД НЭМЭХ МОДАЛ                                           */}
      {/* ========================================================================= */}
      {showAddIngModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-zinc-700 p-5 rounded-3xl max-w-md w-full space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
              <h3 className="text-sm font-black text-white">
                + Шинэ Түүхий эд нэмэх
              </h3>
              <button
                onClick={() => setShowAddIngModal(false)}
                className="text-zinc-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <input
              type="text"
              required
              value={newIngForm.name}
              onChange={(e) =>
                setNewIngForm({ ...newIngForm, name: e.target.value })
              }
              placeholder="Түүхий эдийн нэр (Жишээ: Овьёосны сүү)"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newIngForm.unit}
                onChange={(e) =>
                  setNewIngForm({ ...newIngForm, unit: e.target.value })
                }
                placeholder="Нэгж (мл/гр/ш)"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white outline-none"
              />
              <input
                type="number"
                value={newIngForm.price}
                onChange={(e) =>
                  setNewIngForm({ ...newIngForm, price: e.target.value })
                }
                placeholder={unitPriceLabel(newIngForm.unit || "гр")}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white outline-none"
              />
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2">
              <p className="text-xs font-bold text-zinc-300">Багцын үнээс нэгжийн үнэ бодох</p>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" value={packPrice} onChange={(e) => setPackPrice(e.target.value)} placeholder="Багцын үнэ (₮)" className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white outline-none" />
                <input type="number" value={packSize} onChange={(e) => setPackSize(e.target.value)} placeholder={`Багц дахь хэмжээ (${newIngForm.unit || "гр"})`} className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white outline-none" />
              </div>
              {Number(packPrice) > 0 && Number(packSize) > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-300">1 {newIngForm.unit || "гр"} = {Math.round((Number(packPrice) / Number(packSize)) * 100) / 100} ₮</span>
                  <button type="button" onClick={() => setNewIngForm({ ...newIngForm, price: String(Math.round((Number(packPrice) / Number(packSize)) * 100) / 100) })} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-zinc-950">Энэ үнийг ашиглах</button>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">Жишээ: 1 кг 12,000₮ бол багцын үнэ 12000, хэмжээ 1000 (гр).</p>
              )}
            </div>
            {!roughUnsupported && (
              <label className="flex items-center gap-2 text-sm text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIngForm.allowRough}
                  onChange={(e) => setNewIngForm({ ...newIngForm, allowRough: e.target.checked })}
                  className="w-4 h-4 accent-emerald-500 rounded"
                />
                Ойролцоогоор тоолох
              </label>
            )}
            <button
              type="button"
              onClick={async () => {
                if (!newIngForm.name.trim()) return;
                const { data } = await saveIngredientRow({
                  client_id: activeClient,
                  name: newIngForm.name.trim(),
                  unit: newIngForm.unit || "гр",
                  unit_price: parseFloat(newIngForm.price) || 0,
                  par_level: parseFloat(newIngForm.par) || 0,
                  current_stock: 0,
                  allow_rough_count: Boolean(newIngForm.allowRough),
                });
                if (data) setIngredients((prev) => [...prev, data]);
                setShowAddIngModal(false);
                setNewIngForm({
                  name: "",
                  unit: "гр",
                  price: "",
                  par: "0",
                  allowRough: false,
                });
              }}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-2.5 rounded-xl text-sm transition"
            >
              Хадгалах
            </button>
          </div>
        </div>
      )}

      {/* ТҮҮХИЙ ЭД БҮРЭН ЗАСАХ МОДАЛ */}
      {editingIngredient && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-zinc-700 p-5 rounded-3xl max-w-md w-full space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
              <h3 className="text-sm font-black text-white">
                  <Edit2 className="h-4 w-4" />
                Түүхий эд засах
              </h3>
              <button
                onClick={() => setEditingIngredient(null)}
                className="text-zinc-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">
                Барааны нэр:
              </label>
              <input
                type="text"
                value={editingIngredient.name}
                onChange={(e) =>
                  setEditingIngredient({
                    ...editingIngredient,
                    name: e.target.value,
                  })
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  Нэгж (мл, гр, ш):
                </label>
                <input
                  type="text"
                  value={editingIngredient.unit}
                  onChange={(e) =>
                    setEditingIngredient({
                      ...editingIngredient,
                      unit: e.target.value,
                    })
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  {unitPriceLabel(editingIngredient.unit || "гр")}:
                </label>
                <input
                  type="number"
                  value={editingIngredient.unit_price}
                  onChange={(e) =>
                    setEditingIngredient({
                      ...editingIngredient,
                      unit_price: e.target.value,
                    })
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-zinc-200 font-mono font-bold outline-none"
                />
              </div>
            </div>
            <BottleSetupForm
              clientId={activeClient}
              ingredient={editingIngredient}
              onIngredientPatch={(patch) => setEditingIngredient({ ...editingIngredient, ...patch })}
            />
            <div>
              <label className="block text-xs font-bold text-zinc-400 mb-1">
                Хэвийн нөөц:
              </label>
              <input
                type="number"
                value={editingIngredient.par_level}
                onChange={(e) =>
                  setEditingIngredient({
                    ...editingIngredient,
                    par_level: e.target.value,
                  })
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white outline-none"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                const base = {
                    name: editingIngredient.name,
                    unit: editingIngredient.unit,
                    unit_price: parseFloat(editingIngredient.unit_price) || 0,
                    par_level: parseFloat(editingIngredient.par_level) || 0,
                };
                const withBottle = {
                  ...base,
                  bottle_count_enabled: Boolean(editingIngredient.bottle_count_enabled),
                  density_g_per_ml:
                    editingIngredient.density_g_per_ml == null || editingIngredient.density_g_per_ml === ""
                      ? null
                      : Number(editingIngredient.density_g_per_ml),
                };
                const edited = editingIngredient;
                const previous = ingredients.find((i) => i.id === edited.id);
                setIngredients((prev) => prev.map((i) => (i.id === edited.id ? edited : i)));
                setEditingIngredient(null);
                let { error } = await supabase.from("ingredients").update(withBottle).eq("id", edited.id);
                if (error && /does not exist|schema cache|could not find the/i.test(error.message || "")) {
                  ({ error } = await supabase.from("ingredients").update(base).eq("id", edited.id));
                }

                if (error) {
                  if (previous) setIngredients((prev) => prev.map((i) => (i.id === edited.id ? previous : i)));
                  alert(`Хадгалагдсангүй: ${error.message}`);
                } else {
                  fetchIngredients();
                }
              }}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-2.5 rounded-xl text-sm transition"
            >
              Хадгалах
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
