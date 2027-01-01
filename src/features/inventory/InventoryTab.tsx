// src/features/inventory/InventoryTab.tsx
"use client";
import React, { useEffect, useRef, useState } from "react";
import { Database, Save, AlertTriangle, Edit2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearCountDraft, countDraftKey, countSummary, isDraftFilled, loadCountDraft, saveCountDraft } from "@/lib/countDraft";
import { BASELINE_COUNT, BASELINE_LABEL, baselineMarkToSave, baselineTickDecision } from "@/lib/countBaseline";
import { markCatchupCountLeft, useCatchupCountGuide } from "@/features/finance/catchupReturn";
import { isMissingSchemaError, withoutCountMethodFields } from "@/lib/countSchema";
import { resolveCountValue, sizesFromIngredient } from "@/lib/bottleCount";
import { lastPurchaseQtyByIngredient } from "@/lib/roughCount";
import CountEntryFields from "@/features/kiosk/CountEntryFields";
import { BOTTLED_DRINK_GROUP_MN, bottledDrinkIdsByCategory, partitionBottledDrinks } from "@/lib/countGroups";
import { Pagination } from "@/components/shared/ListSearch";
import CountingPanel, { countingGet, countingPost } from "@/features/inventory/CountingPanel";
import type { GramPack } from "@/lib/countingSettings";

const INV_PAGE = 20;

interface InventoryTabProps {
  activeClient: string;
  ingredients: any[];
  setIngredients: React.Dispatch<React.SetStateAction<any[]>>;
  liveAnalytics: any;
  loading: boolean;
  fetchDatabaseData: (client?: string) => Promise<void>;
  translationsCache: Record<string, string>;
  setTranslationsCache: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  editingTranslation: { original: string; text: string } | null;
  setEditingTranslation: React.Dispatch<
    React.SetStateAction<{ original: string; text: string } | null>
  >;
  onAddIngredients?: () => void;
  /** Тооллогын таб одоо нээлттэй эсэх. */
  active?: boolean;
}

export default function InventoryTab({
  activeClient,
  ingredients,
  setIngredients,
  liveAnalytics,
  loading,
  fetchDatabaseData,
  translationsCache,
  setTranslationsCache,
  editingTranslation,
  setEditingTranslation,
  onAddIngredients,
  active = true,
}: InventoryTabProps) {
  // Дотоод төлөвүүд:
  const [drinkCategoryIds, setDrinkCategoryIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!activeClient) return;
    let cancelled = false;
    (async () => {
      const [products, recipes] = await Promise.all([
        supabase.from("products").select("name, category").eq("client_id", activeClient).limit(5000),
        supabase.from("recipes").select("product_name, ingredient_id").eq("client_id", activeClient).limit(5000),
      ]);
      if (!cancelled) setDrinkCategoryIds(bottledDrinkIdsByCategory(products.data || [], recipes.data || []));
    })();
    return () => {
      cancelled = true;
    };
  }, [activeClient]);
  const [orderCopyNote, setOrderCopyNote] = useState("");
  const [invSearch, setInvSearch] = useState("");
  const [invPageState, setInvPageState] = useState<{ page: number; key: string }>({ page: 1, key: "" });
  const [invFilter, setInvFilter] = useState<"all" | "low" | "critical">("all");
  const [bulkStock, setBulkStock] = useState<Record<string, string>>({});
  const [isSavingBulk, setIsSavingBulk] = useState(false);
  // null: ачаалагдаагүй эсвэл уншиж чадаагүй.
  const [hasSavedCount, setHasSavedCount] = useState<boolean | null>(null);
  const [draftNote, setDraftNote] = useState(false);
  const [showFinish, setShowFinish] = useState(false);
  const [markBaseline, setMarkBaseline] = useState(false);
  const [baselineAsk, setBaselineAsk] = useState(false);
  // «Тайлангаа гүйцээх»-ээс ирсэн («Тайлан руу буцах» мөр харагдаж байгаа) бол эхлэлийн тэмдэглэгээ харуулахгүй.
  const fromGuide = useCatchupCountGuide();
  const [bottleSizes, setBottleSizes] = useState<Record<string, any[]>>({});
  const [lastPurchaseQty, setLastPurchaseQty] = useState<Record<string, number>>({});
  const [gramPacks, setGramPacks] = useState<Record<string, GramPack>>({});
  const [packPrefills, setPackPrefills] = useState<Record<string, any>>({});
  // B3: бүтэн тооллогын өмнөх борлуулалт, орлогын шалгалт.
  const [precheck, setPrecheck] = useState<{ missingDays: string[]; lastPurchaseDay: string | null } | null>(null);
  const [precheckDone, setPrecheckDone] = useState(false);
  const [purchaseAnswer, setPurchaseAnswer] = useState<"" | "yes" | "no">("");
  // B4: хол зөрсөн барааг дахин тоолох.
  const [recountIds, setRecountIds] = useState<string[]>([]);
  const [recountAsked, setRecountAsked] = useState<Record<string, number>>({});
  const [stillOff, setStillOff] = useState<{ id: string; name: string; direction: "more" | "less" }[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const draftReadyRef = useRef("");
  const draftKey = activeClient ? countDraftKey(activeClient, "manager_grid") : "";

  // Тооллогын ноорог сэргээх (дуудлага, дахин ачаалалтын дараа)
  useEffect(() => {
    if (!draftKey || draftReadyRef.current === draftKey) return;
    draftReadyRef.current = draftKey;
    const draft = loadCountDraft(draftKey);
    setBulkStock(draft || {});
    setDraftNote(Boolean(draft));
    setShowFinish(false);
    setMarkBaseline(false);
    setBaselineAsk(false);
  }, [draftKey]);

  useEffect(() => {
    if (!fromGuide) return;
    setMarkBaseline(false);
    setBaselineAsk(false);
  }, [fromGuide]);

  // Тооллогын табаас гарвал урсгалаас ирсэн удаа дуусна.
  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (wasActiveRef.current && !active) markCatchupCountLeft();
    wasActiveRef.current = active;
  }, [active]);

  // Бараа бүрийн тоог оруулах бүрд ноорогт хадгална
  useEffect(() => {
    if (!draftKey || draftReadyRef.current !== draftKey) return;
    saveCountDraft(draftKey, bulkStock);
  }, [draftKey, bulkStock]);

  const discardDraft = () => {
    if (!window.confirm("Оруулсан бүх тоог устгаж, тооллогыг шинээр эхлэх үү?")) return;
    if (draftKey) clearCountDraft(draftKey);
    setBulkStock({});
    setPrecheckDone(false);
    setPurchaseAnswer("");
    setRecountIds([]);
    setRecountAsked({});
    setStillOff([]);
    setUncertain(false);
    setDraftNote(false);
    setShowFinish(false);
    setMarkBaseline(false);
    setBaselineAsk(false);
  };

  useEffect(() => {
    if (!activeClient) return;
    let cancelled = false;
    (async () => {
      const { count, error } = await supabase
        .from("inventory_logs")
        .select("id", { count: "exact", head: true })
        .eq("client_id", activeClient)
        .eq("type", "count");
      if (!cancelled) setHasSavedCount(error ? null : (count || 0) > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeClient, ingredients]);

  useEffect(() => {
    setHasSavedCount(null);
  }, [activeClient]);

  useEffect(() => {
    if (!activeClient) return;
    let cancelled = false;
    (async () => {
      const [{ data, error }, purchases] = await Promise.all([
        supabase
          .from("ingredient_bottle_sizes")
          .select("id, ingredient_id, label, full_ml, empty_weight_g")
          .eq("client_id", activeClient),
        supabase
          .from("inventory_logs")
          .select("ingredient_id, quantity, date")
          .eq("client_id", activeClient)
          .eq("type", "purchase")
          .gte("date", new Date(Date.now() - 180 * 86400000).toISOString())
          .order("date", { ascending: false })
          .limit(3000),
      ]);
      if (cancelled) return;
      if (error) {
        if (!isMissingSchemaError(error)) console.error(error.message);
        setBottleSizes({});
      } else {
        const map: Record<string, any[]> = {};
        for (const row of data || []) {
          (map[row.ingredient_id] ||= []).push(row);
        }
        setBottleSizes(map);
      }
      if (!purchases.error) {
        const map: Record<string, number> = {};
        lastPurchaseQtyByIngredient(purchases.data || []).forEach((qty, id) => {
          map[id] = qty;
        });
        setLastPurchaseQty(map);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeClient, ingredients]);

  const handleIngredientUpdate = async (
    id: string,
    column: string,
    value: string | boolean,
  ) => {
    const finalVal =
      typeof value === "boolean" ? value : parseFloat(value) || 0;

    // UI-ийг шууд өөрчлөх
    setIngredients((prev) =>
      prev.map((ing) => (ing.id === id ? { ...ing, [column]: finalVal } : ing)),
    );
    const before = ingredients.find((ing) => ing.id === id)?.[column];
    // Update Supabase securely in the background [3]
    const { error } = await supabase
      .from("ingredients")
      .update({ [column]: finalVal })
      .eq("id", id);
    if (error) {
      // Хадгалагдаагүй: хуучин утгыг буцааж, шалтгааныг хэлнэ.
      setIngredients((prev) =>
        prev.map((ing) => (ing.id === id ? { ...ing, [column]: before } : ing)),
      );
      alert(`Хадгалагдсангүй: ${error.message}`);
    }
  };
  const refreshPrefills = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!activeClient || !active) return;
    let cancelled = false;
    let seq = 0;
    let lastRefresh = Date.now();
    const start = ++seq;
    countingGet("count")
      .then((out) => {
        if (cancelled) return;
        if (start === seq) {
          setGramPacks(out.settings?.gramPacks || {});
          setPackPrefills(out.packPrefills || {});
        }
        setPrecheck(out.precheck || null);
      })
      .catch(() => undefined);
    // Бусад төхөөрөмж эсвэл хадгалалтын дараах шинэ тооллогыг авна.
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      lastRefresh = Date.now();
      const current = ++seq;
      countingGet("prefill")
        .then((out) => {
          if (cancelled || current !== seq) return;
          setGramPacks(out.gramPacks || {});
          setPackPrefills(out.packPrefills || {});
        })
        .catch(() => undefined);
    };
    const refreshIfStale = () => {
      if (Date.now() - lastRefresh >= 2000) refresh();
    };
    refreshPrefills.current = refresh;
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    window.addEventListener("operlink:counting-settings", refresh);
    const timer = window.setInterval(refreshIfStale, 30000);
    return () => {
      cancelled = true;
      refreshPrefills.current = () => undefined;
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", refreshIfStale);
      window.removeEventListener("operlink:counting-settings", refresh);
      window.clearInterval(timer);
    };
  }, [activeClient, active]);

  const resolvedQty = (id: string) => {
    const val = bulkStock[id];
    if (val === undefined || !isDraftFilled(val)) return null;
    const ing = ingredients.find((i) => i.id === id);
    if (!ing) return null;
    const r = resolveCountValue(val, { ...ing, bottle_sizes: bottleSizes[id] || ing.bottle_sizes || [], gram_pack: gramPacks[id] || null, last_purchase_qty: lastPurchaseQty[id] ?? ing.last_purchase_qty });
    return r.ok ? r.quantity : null;
  };

  /** Хадгалахын өмнө: эхлээд борлуулалт/орлогын шалгалт, дараа нь хол зөрсөн барааг дахин тоолуулна. Хадгалахыг хэзээ ч хориглохгүй. */
  const beforeFinalSave = async () => {
    if (!fromGuide && !precheckDone && precheck) {
      setPrecheckDone(true);
      return;
    }
    const entered: { id: string; qty: number }[] = [];
    for (const id of Object.keys(bulkStock)) {
      const q = resolvedQty(id);
      if (q != null) entered.push({ id, qty: q });
    }
    try {
      const out = await countingPost({ action: "review", counts: entered });
      const off: { id: string; name: string; direction: "more" | "less" }[] = out.off || [];
      const needRecount = off.filter((o) => recountAsked[o.id] == null);
      if (needRecount.length > 0) {
        const asked = { ...recountAsked };
        const nextStock = { ...bulkStock };
        for (const o of needRecount) {
          asked[o.id] = entered.find((e) => e.id === o.id)?.qty ?? 0;
          nextStock[o.id] = "";
        }
        setRecountAsked(asked);
        setBulkStock(nextStock);
        setRecountIds(needRecount.map((o) => o.id));
        setShowFinish(false);
        return;
      }
      const again = off.filter((o) => recountAsked[o.id] != null);
      if (again.length > 0 && stillOff.length === 0) {
        setStillOff(again);
        return;
      }
      if (again.length > 0) setUncertain(true);
    } catch {
      // Шалгаж чадаагүй бол хадгалахыг зогсоохгүй.
    }
    await handleBulkSave(stillOff.length > 0 || purchaseAnswer === "yes");
  };

  // GRID ТООЛЛОГО БӨӨНӨӨР ХАДГАЛАХ
  const handleBulkSave = async (markUncertain = false) => {
    // 1. ХАДГАЛАХААС ӨМНӨХ УХААЛАГ ШАЛГАЛТУУД (SMART GUARDRAILS)
    const resolvedCounts: Record<string, { quantity: number; method: "bottle" | "exact" | "rough"; detail?: Record<string, unknown> }> = {};
    for (const id of Object.keys(bulkStock)) {
      let val = bulkStock[id];
      if (val === undefined || !isDraftFilled(val)) continue;

      const ing = ingredients.find((i) => i.id === id);
      if (!ing) continue;
      const item = { ...ing, bottle_sizes: bottleSizes[id] || ing.bottle_sizes || [] };
      const resolved = resolveCountValue(val, { ...item, bottle_sizes: bottleSizes[id] || item.bottle_sizes, gram_pack: gramPacks[id] || null, last_purchase_qty: lastPurchaseQty[id] ?? item.last_purchase_qty });
      if (!resolved.ok) {
        alert(`Алдаа: [${ing.name}] ${resolved.error}`);
        return;
      }
      let qty = resolved.quantity;
      resolvedCounts[id] = resolved;
      if (resolved.method === "bottle") {
        continue;
      }

      // ХАМГААЛАЛТ 1: Хасах тоог шууд хориглох
      if (qty < 0) {
        alert(`Алдаа: [${ing.name}] дээр хасах тоо (${qty}) оруулсан байна. Үлдэгдэл 0-ээс бага байж болохгүй!`);
        return; // Үйлдлийг бүрэн зогсоож, setIsSavingBulk-ийг дуудахгүй
      }

      // ХАМГААЛАЛТ 2: Грамм / Килограмм андуурах алдааг барих
      if ((ing.unit === "гр" || ing.unit === "мл") && qty > 0 && qty < 10) {
        const confirmUnit = window.confirm(
          `САНУУЛГА: Та [${ing.name}]-ийг ердөө "${qty} ${ing.unit}" гэж орууллаа.\n\nТа үүнийг ${qty} КИЛОГРАММ/ЛИТР (${qty * 1000} ${ing.unit}) гэж бичих гэсэн юм биш биз?\n\nТийм бол [OK] дарна уу. Үгүй бол [Cancel].`
        );
        if (confirmUnit) {
          qty = qty * 1000;
          bulkStock[id] = qty.toString(); // Санах ойд автоматаар засаж өгнө
        }
      }

      // ХАМГААЛАЛТ 3: Хуруу андуурч хэт их тоо бичих (15 гэх гээд 1500 дарвал)
      const prevStock = parseFloat(ing.current_stock) || 0;
      if (prevStock > 0 && qty > (prevStock * 3) && (qty - prevStock) > 500) {
        const confirmVariance = window.confirm(
          `АНХААР: [${ing.name}] дээр "${qty} ${ing.unit}" гэж маш их хэмжээгээр бичсэн байна. (Өмнөх үлдэгдэл: ${prevStock} ${ing.unit})\n\nТа 100% зөв тоолсон гэдэгтээ итгэлтэй байна уу?`
        );
        if (!confirmVariance) {
          return; // Үйлдлийг зогсооно
        }
      }
      resolvedCounts[id] = { ...resolved, quantity: qty };
    }

    // 2. ШАЛГАЛТУУДЫГ ДАВСАН БОЛ БААЗ РУУ ХАДГАЛАХ
    setIsSavingBulk(true);
    try {
      const logsToInsert: any[] = [];
      const currentDate = new Date().toISOString();
      const saveBaseline = baselineMarkToSave(markBaseline, baselineAsk, fromGuide);

      Object.keys(resolvedCounts).forEach((id) => {
        const resolved = resolvedCounts[id];
          logsToInsert.push({
            client_id: activeClient,
            ingredient_id: id,
            quantity: resolved.quantity,
            type: "count",
            count_method: resolved.method,
            count_detail: { ...(resolved.detail ?? {}), ...(markUncertain || uncertain ? { uncertain: true } : {}) },
            notes: `${saveBaseline ? `${BASELINE_LABEL} (Менежер Grid)` : "Гараар Тоолсон Үлдэгдэл (Менежер Grid)"}${resolved.method === "bottle" ? `: ${resolved.quantity} мл` : ""}`,
            ...(saveBaseline ? { incident_type: BASELINE_COUNT } : {}),
            date: currentDate,
            worker_name: "Менежер",
          });
      });

      if (logsToInsert.length === 0) {
        alert("Анхааруулга: Та нэг ч бараан дээр тоо бичээгүй байна.");
        setIsSavingBulk(false);
        return;
      }

      let inserted = await supabase
        .from("inventory_logs")
        .insert(logsToInsert)
        .select("id");
      if (inserted.error && isMissingSchemaError(inserted.error)) {
        inserted = await supabase
          .from("inventory_logs")
          .insert(withoutCountMethodFields(logsToInsert))
          .select("id");
      }
      const { data: insertedRows, error: logError } = inserted;

      if (logError) {
        throw logError;
      }

      alert(`Амжилттай! Нийт ${insertedRows?.length || logsToInsert.length} барааны тооллого бааз руу хадгалагдлаа.`);
      
      if (draftKey) clearCountDraft(draftKey);
      setDraftNote(false);
      setShowFinish(false);
      setMarkBaseline(false);
      setBaselineAsk(false);
      setBulkStock({});
      refreshPrefills.current();
      await fetchDatabaseData(activeClient);
    } catch (e: any) {
      alert(`Алдаа гарлаа: ${e.message}`);
    } finally {
      setIsSavingBulk(false);
    }
  };

  const lowStockItems = ingredients.filter(
    (i: any) => parseFloat(i.current_stock) <= 50,
  );

  return (
    <>
      <CountingPanel activeClient={activeClient} active={active} />
      <div className="bg-zinc-900/50 p-5 rounded-2xl border border-zinc-800 w-full overflow-hidden">
        {/* ДЭЭД ЭГНЭЭ: Гарчиг + Хадгалах товч (Баруун буланд байнга ил харагдана) */}
        <div className="flex justify-between items-center pb-4 border-b border-zinc-800 gap-4">
          <div>
            <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <Database className="h-5 w-5 text-zinc-200" />
              Агуулахын Тооллого
            </h3>
            <p className="text-sm text-zinc-400 mt-0.5">
              Тоо бүр автоматаар хадгалагдана. Дуусмагц «Тооллого дуусгах» дарна уу
            </p>
          </div>

          <button
            onClick={() => setShowFinish(true)}
            disabled={isSavingBulk || countSummary(ingredients, bulkStock).counted === 0}
            className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-5 py-2.5 rounded-xl transition text-sm flex items-center gap-2 shadow-lg shrink-0 cursor-pointer active:scale-95 disabled:opacity-40"
          >
            <Save className="h-4 w-4" />
            <span>Тооллого дуусгах</span>
          </button>
        </div>
        {draftNote && (
          <div className="mt-3 flex items-center justify-between gap-3 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2">
            <span className="text-sm text-zinc-200">Өмнөх тооллогыг сэргээлээ.</span>
            <div className="flex gap-3 shrink-0">
              <button type="button" onClick={() => setDraftNote(false)} className="text-sm font-bold text-zinc-300">Ойлголоо</button>
              <button type="button" onClick={discardDraft} className="text-sm font-bold text-rose-300">Ноорог устгах</button>
            </div>
          </div>
        )}
        {recountIds.length > 0 ? (
          <div className="mt-3 bg-zinc-950 border border-amber-500/40 rounded-xl p-3 space-y-1">
            <p className="text-sm font-black text-amber-200">Эдгээр барааг дахин тоолно уу:</p>
            <p className="text-sm text-zinc-200">{recountIds.map((id) => ingredients.find((i) => i.id === id)?.name || "Бараа").join(", ")}</p>
            <p className="text-xs text-zinc-400">Тооллого өмнөх тоо болон хөдөлгөөнтэй хол зөрж байна. Дахин тоолоод «Тооллого дуусгах» дарна уу.</p>
          </div>
        ) : null}
        {showFinish && (() => {
          const summary = countSummary(ingredients, bulkStock);
          return (
            <div className="mt-3 bg-zinc-950 border border-zinc-700 rounded-xl p-4 space-y-2">
              <p className="text-sm font-black text-white">Тооллого дуусгах</p>
              <p className="text-sm text-zinc-200">{summary.counted} / {summary.total} бараа тоологдсон.</p>
              {summary.uncounted.length > 0 && (
                <div className="text-sm text-zinc-400 break-words">
                  <p className="font-bold text-zinc-300 mb-1">Тоолоогүй ({summary.uncounted.length}):</p>
                  <p>{summary.uncounted.map((ing: any) => ing.name).join(", ")}</p>
                </div>
              )}
              {!fromGuide && (
                <label className="flex items-start gap-2 text-sm text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markBaseline}
                    onChange={(e) => {
                      const next = baselineTickDecision({ checked: e.target.checked, hasSavedCount, guide: fromGuide });
                      setMarkBaseline(next.mark);
                      setBaselineAsk(next.ask);
                    }}
                    className="mt-1 h-4 w-4 accent-white"
                  />
                  <span>
                    {BASELINE_LABEL} гэж тэмдэглэх
                    <span className="block text-xs text-zinc-400">
                      Шинээр эхлэх үед сонгоно. Энэ тооллогоос өмнөх тооллоготой зөрүү тооцохгүй.
                    </span>
                  </span>
                </label>
              )}
              {!fromGuide && baselineAsk && (
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-3 space-y-2">
                  <p className="text-sm text-zinc-200">Өмнөх тооллоготой харьцуулахгүй. Шинээр эхлэх үү?</p>
                  <div className="flex gap-2 justify-end">
                    <button type="button" onClick={() => setBaselineAsk(false)} className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-sm font-black">
                      Үгүй
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMarkBaseline(true);
                        setBaselineAsk(false);
                      }}
                      className="px-4 py-2 rounded-xl border border-zinc-700 text-zinc-200 text-sm font-bold"
                    >
                      Тийм, шинээр эхлэх
                    </button>
                  </div>
                </div>
              )}
              {!fromGuide && precheckDone && precheck ? (
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-3 space-y-2">
                  <p className="text-sm font-black text-white">Тоолохын өмнөх шалгалт</p>
                  {precheck.missingDays.length > 0 ? (
                    <p className="text-sm text-zinc-200">
                      Борлуулалт ороогүй өдрүүд: {precheck.missingDays.map((d) => d.slice(5)).join(", ")}. Z тайлангаа нэмэх эсвэл «Тайлангаа гүйцээх» хэсэгт «Борлуулалт байгаагүй» гэж тэмдэглэнэ үү.
                    </p>
                  ) : (
                    <p className="text-sm text-zinc-300">Борлуулалт ороогүй өдөр алга.</p>
                  )}
                  <p className="text-sm text-zinc-200">
                    Оруулаагүй худалдан авалт бий юу? Сүүлийн орлого: {precheck.lastPurchaseDay ? precheck.lastPurchaseDay.slice(5) : "—"}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setPurchaseAnswer("no")} className={"px-3 py-1.5 rounded-lg text-xs font-bold " + (purchaseAnswer === "no" ? "bg-white text-zinc-950" : "bg-zinc-800 text-zinc-200")}>Үгүй, бүгд орсон</button>
                    <button type="button" onClick={() => setPurchaseAnswer("yes")} className={"px-3 py-1.5 rounded-lg text-xs font-bold " + (purchaseAnswer === "yes" ? "bg-white text-zinc-950" : "bg-zinc-800 text-zinc-200")}>Тийм, оруулаагүй бий</button>
                  </div>
                  {purchaseAnswer === "yes" ? <p className="text-xs text-amber-200">Эхлээд худалдан авалтаа оруулбал тооллогын дүн илүү үнэн болно. Одоо хадгалбал үр дүн тодорхойгүй гэж тэмдэглэнэ.</p> : null}
                </div>
              ) : null}
              {stillOff.length > 0 ? (
                <div className="bg-zinc-900 border border-amber-500/40 rounded-xl p-3 space-y-1">
                  {stillOff.some((o) => o.direction === "more") ? (
                    <p className="text-sm text-amber-200">Хүлээгдэж буйгаас их гарсан бараа: {stillOff.filter((o) => o.direction === "more").map((o) => o.name).join(", ")}. Мартсан худалдан авалт байгаа эсэхийг шалгана уу.</p>
                  ) : null}
                  {stillOff.some((o) => o.direction === "less") ? (
                    <p className="text-sm text-amber-200">Хүлээгдэж буйгаас бага гарсан бараа: {stillOff.filter((o) => o.direction === "less").map((o) => o.name).join(", ")}. Ороогүй борлуулалт, дараа нь хаягдлаа шалгана уу.</p>
                  ) : null}
                  <p className="text-xs text-zinc-400">Дахин «Хадгалах» дарвал хадгална. Үр дүн тодорхойгүй гэж тэмдэглэнэ.</p>
                </div>
              ) : null}
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowFinish(false);
                    setMarkBaseline(false);
                    setBaselineAsk(false);
                  }}
                  className="px-4 py-2 rounded-xl border border-zinc-700 text-zinc-200 text-sm font-bold"
                >
                  Тооллого руу буцах
                </button>
                <button
                  type="button"
                  onClick={() => void beforeFinalSave()}
                  disabled={isSavingBulk || summary.counted === 0 || (baselineAsk && !fromGuide)}
                  className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-sm font-black disabled:opacity-40"
                >
                  {isSavingBulk ? "Хадгалж байна..." : "Эцэслэн хадгалах"}
                </button>
              </div>
            </div>
          );
        })()}
        {/* ЦИКЛИЙН ТОЛЛОГЫН ЯВЦ (ЭНД БАЙХ НЬ 100% ЗӨВ) */}
        {liveAnalytics && (
          <div className="flex items-center gap-1.5 bg-zinc-950 px-3 py-1.5 rounded-xl border border-zinc-800 text-sm font-mono">
            <span className="text-zinc-400">Цикл тооллого:</span>
            <span className="font-black text-zinc-200">
              {liveAnalytics.abc_summary?.counted_in_cycle || 0} /{" "}
              {liveAnalytics.abc_summary?.total_items || ingredients.length}
            </span>
            <span className="text-xs text-zinc-500">
              (
              {Math.round(
                ((liveAnalytics.abc_summary?.counted_in_cycle || 0) /
                  Math.max(
                    1,
                    liveAnalytics.abc_summary?.total_items ||
                      ingredients.length,
                  )) *
                  100,
              )}
              %)
            </span>
          </div>
        )}
        {/* ДОР ЭГНЭЭ: Хайлт + Шүүлтүүр (Эвтэйхэн багтана) */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-zinc-800/60">
          <input
            type="text"
            value={invSearch}
            onChange={(e) => setInvSearch(e.target.value)}
            placeholder="Бараа хайх"
            className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-zinc-700 w-full sm:w-56"
          />
          {hasSavedCount && lowStockItems.length > 0 && (
            <span className="bg-rose-500/10 text-rose-400 px-3 py-1 rounded-xl text-sm font-semibold border border-rose-500/20 flex items-center gap-1.5 ">
              <AlertTriangle className="h-4 w-4" />
              {lowStockItems.length} Барааны нөөц дуусаж байна!
            </span>
          )}
          <div className="flex bg-zinc-950 rounded-xl p-1 border border-zinc-800 shrink-0 text-xs">
            <button
              onClick={() => setInvFilter("all")}
              className={`px-3 py-1 rounded-lg font-bold transition ${invFilter === "all" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-white"}`}
            >
              Бүгд
            </button>
            <button
              onClick={() => setInvFilter("low")}
              className={`px-3 py-1 rounded-lg font-bold transition ${invFilter === "low" ? "bg-rose-500/20 text-rose-400" : "text-zinc-400 hover:text-white"}`}
            >
              Дуусаж буй
            </button>
            <button
              onClick={() => setInvFilter("critical")}
              className={`px-3 py-1 rounded-lg font-bold transition ${invFilter === "critical" ? "bg-zinc-800 text-zinc-200" : "text-zinc-400 hover:text-white"}`}
            >
              A-Class
            </button>
          </div>
        </div>

        <p className="text-xs text-zinc-400 px-1 pb-2">
          Барааны нэрний өмнөх одыг дарвал «Гол бараа» болно. Гол бараа таблетын ээлж хаах тооллогод бүгд заавал орно.
        </p>
        <div className="flex items-center gap-2 px-1 pb-2">
          <button
            type="button"
            onClick={async () => {
              const lines = ingredients
                .filter((ing: any) => ing.client_id === activeClient)
                .map((ing: any) => {
                  const suggested = Number(liveAnalytics?.all_inventory_data?.find((i: any) => i.id === ing.id || i.name === ing.name)?.suggested_order) || 0;
                  return { name: ing.name, unit: ing.unit, suggested };
                })
                .filter((row: { suggested: number }) => row.suggested > 0)
                .map((row: { name: string; unit: string; suggested: number }) => `${row.name}: ${row.suggested} ${row.unit}`);
              if (!lines.length) {
                setOrderCopyNote("Захиалах бараа алга.");
                return;
              }
              const text = ["Захиалга", ...lines].join("\n");
              try {
                await navigator.clipboard.writeText(text);
                setOrderCopyNote(`Хууллаа: ${lines.length} бараа. Нийлүүлэгч рүү буулгаж болно.`);
              } catch {
                setOrderCopyNote("Хуулж чадсангүй. Дахин оролдоно уу.");
              }
            }}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-bold text-zinc-100"
          >
            Захиалга хуулах
          </button>
          {orderCopyNote && <span className="text-xs text-zinc-400">{orderCopyNote}</span>}
        </div>
        {!loading && ingredients.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-bold text-zinc-200">Тоолох түүхий эд алга.</p>
            <p className="text-xs text-zinc-400 mt-1">Эхлээд түүхий эдээ нэмнэ. Дараа нь үлдэгдлээ энд бичнэ.</p>
            <button
              type="button"
              onClick={() => onAddIngredients?.()}
              className="mt-4 bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-2.5 rounded-xl text-sm"
            >
              Түүхий эд нэмэх
            </button>
          </div>
        ) : loading ? (
          <div className="relative flex items-center gap-2 text-zinc-200 text-xs font-bold animate-in fade-in duration-200 justify-center">
            <div className="translate-y-2.5 h-4 w-4 border-2 border-zinc-700 border-t-transparent rounded-full animate-spin " />
            <span className="hidden sm:inline-block tracking-wide"></span>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse table-auto">
              <thead className="sticky top-0 bg-zinc-900 border-b border-zinc-800 z-10 text-zinc-400 text-xs font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Барааны Нэр</th>
                  <th className="py-2.5 px-2 text-right">Өртөг</th>
                  <th className="py-2.5 px-2 text-center">Доод хэмжээ</th>
                  <th className="py-2.5 px-2 text-center">Хүргэлтийн хоног</th>
                  <th className="py-2.5 px-2 text-right">Захиалга</th>
                  <th className="py-2.5 px-2 text-right text-zinc-200">
                    Системд
                  </th>
                  <th className="py-2.5 px-3 text-right">Бодит тооллого</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50 text-sm">
                {(() => {
                  const visible = ingredients.filter((ing) => {
                    const q = invSearch.toLowerCase().trim();
                    const matchSearch =
                      !q || String(ing.name || "").toLowerCase().includes(q);
                    const analItem = liveAnalytics?.all_inventory_data?.find(
                      (i: any) =>
                        i.id === ing.id ||
                        i.name.toLowerCase() === ing.name.toLowerCase(),
                    );
                    const isAClass =
                      ing.is_critical || analItem?.abc_class === "A";
                    const matchFilter =
                      invFilter === "all" ||
                      (invFilter === "low" &&
                        parseFloat(ing.current_stock) <=
                          (ing.par_level || 50)) ||
                      (invFilter === "critical" && isAClass);
                    return matchSearch && matchFilter;
                  });
                  const invResetKey = invFilter + "|" + invSearch.toLowerCase().trim();
                  const invTotalPages = Math.max(1, Math.ceil(visible.length / INV_PAGE));
                  const invPage = Math.min(Math.max(1, invPageState.key === invResetKey ? invPageState.page : 1), invTotalPages);
                  const pageVisible = visible.slice((invPage - 1) * INV_PAGE, invPage * INV_PAGE);
                  const { drinks, others } = partitionBottledDrinks(pageVisible, drinkCategoryIds);
                  const rows: Array<{ kind: "heading"; label: string } | { kind: "item"; ing: any }> = [];
                  if (drinks.length) {
                   rows.push({ kind: "heading", label: BOTTLED_DRINK_GROUP_MN });
                    drinks.forEach((ing) => rows.push({ kind: "item", ing }));
                  }
                  if (drinks.length && others.length) rows.push({ kind: "heading", label: "Бусад бараа" });
                    others.forEach((ing) => rows.push({ kind: "item", ing }));
                  return rows.map((row) => {
                    if (row.kind === "heading") {
                      return (
                        <tr key={`group-${row.label}`} className="bg-zinc-950">
                          <td colSpan={7} className="py-2 px-3 text-xs font-black uppercase tracking-wider text-zinc-300">
                           {row.label}
                          </td>
                        </tr>
                      );
                    }
                    const ing = row.ing;
                    const analItem = liveAnalytics?.all_inventory_data?.find(
                      (i: any) =>
                        i.id === ing.id ||
                        i.name.toLowerCase() === ing.name.toLowerCase(),
                    );
                    const abc = ing.is_critical
                      ? "A"
                      : analItem?.abc_class || "C";

                    return (
                      <tr
                        key={ing.id}
                        className="hover:bg-zinc-800/40 transition"
                      >
                        {/* 1. БАРААНЫ НЭР + НЭГЖ + A-CLASS ЧЕКБОКС */}
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            {/*  ОЙЛГОМЖТОЙ, МЭРГЭЖЛИЙН ШИЙДЭЛ (Star Toggle) */}
                            <button
                              type="button"
                              onClick={async () => {
                                const nextVal = !ing.is_critical;
                                // Шууд дэлгэцэнд 0ms солигдоно
                                setIngredients((prev) =>
                                  prev.map((item) =>
                                    item.id === ing.id
                                      ? { ...item, is_critical: nextVal }
                                      : item,
                                  ),
                                );
                                await supabase
                                  .from("ingredients")
                                  .update({ is_critical: nextVal })
                                  .eq("id", ing.id);
                              }}
                              title={
                                ing.is_critical
                                  ? "Гол бараа: ээлж хаах бүрд заавал тоолно (дарвал болиулна)"
                                  : "Гол бараа болгох: ээлж хаах бүрд заавал тоолно"
                              }
                              className="p-1 rounded-lg transition active:scale-75 shrink-0 cursor-pointer"
                            >
                              {ing.is_critical ? (
                                <span className="text-zinc-300 text-base leading-none drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]">
                                  ★
                                </span>
                              ) : (
                                <span className="text-zinc-600 hover:text-zinc-400 text-2xl leading-none">
                                  ☆
                                </span>
                              )}
                            </button>

                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-white text-sm sm:text-sm">
                                  {ing.name}
                                </span>

                                {/* A, B, C БҮХ ТӨЛӨВИЙГ БҮРЭН ӨНГӨТЭЙ БОЛГОСОН ХЭСЭГ: */}
                                <span
                                  className={`text-xs font-black px-1.5 py-0.5 rounded border ${
                                    abc === "A"
                                      ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                                      : abc === "B"
                                        ? "bg-zinc-800/60 text-zinc-300 border-zinc-700"
                                        : "bg-zinc-800 text-zinc-400 border-zinc-700"
                                  }`}
                                >
                                  {abc}-Class
                                </span>
                              </div>

                              <span className="text-xs text-zinc-400 font-mono">
                                Нэгж: {ing.unit}
                              </span>
                            </div>

                            {/* ОРЧУУЛГЫГ ХАРУУЛАХ БА ЗАСАХ ХЭСЭГ */}
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {editingTranslation?.original ===
                              ing.name.toLowerCase() ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={editingTranslation?.text || ""} // 1. ?.text || "" нэмсэн
                                    onChange={(e) =>
                                      setEditingTranslation((prev) =>
                                        prev
                                          ? { ...prev, text: e.target.value }
                                          : null,
                                      )
                                    }
                                    className="bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-xs text-zinc-300 font-bold outline-none"
                                  />
                                  <button
                                    onClick={async () => {
                                      if (!editingTranslation) return; // 2. null биш гэдгийг баталгаажуулах хамгаалалт

                                      const cleanOrig = ing.name
                                        .toLowerCase()
                                        .trim();
                                      const newTrans =
                                        editingTranslation.text.trim();

                                      // State шинэчлэх
                                      setTranslationsCache((prev) => ({
                                        ...prev,
                                        [cleanOrig]: newTrans,
                                      }));
                                      setEditingTranslation(null);

                                      // Баазад хадгалах
                                      await supabase
                                        .from("learned_translations")
                                        .upsert(
                                          [
                                            {
                                              client_id: activeClient,
                                              original_text: cleanOrig,
                                              translated_text: newTrans,
                                            },
                                          ],
                                          {
                                            onConflict:
                                              "client_id,original_text",
                                          },
                                        );
                                    }}
                                    className="text-zinc-200 font-bold text-xl"
                                  >
                                    ✓
                                  </button>
                                  <button
                                    onClick={() => setEditingTranslation(null)}
                                    className="text-zinc-500 font-bold text-xl"
                                  >
                                    ✕
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <span className="text-xs font-medium text-zinc-300/80 font-mono flex items-center gap-1">
                                    {translationsCache[
                                      ing.name.toLowerCase().trim()
                                    ] || ing.name}
                                  </span>
                                  <button
                                    onClick={() =>
                                      setEditingTranslation({
                                        original: ing.name.toLowerCase().trim(),
                                        text:
                                          translationsCache[
                                            ing.name.toLowerCase().trim()
                                          ] || "",
                                      })
                                    }
                                    className="text-zinc-500 hover:text-zinc-300 transition"
                                    title="Орчуулгыг засах"
                                  >
                                    <Edit2 className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 2. НЭГЖИЙН ӨРТӨГ */}
                        <td className="py-2.5 px-2 text-right font-mono text-sm text-zinc-300">
                          {parseFloat(ing.unit_price).toLocaleString()} ₮
                        </td>

                        {/* 3. PAR ТҮВШИН (Input) */}
                        <td className="py-2.5 px-2 text-center">
                          <input
                            type="number"
                            step="any"
                            value={
                              ing.par_level !== undefined ? ing.par_level : 0
                            }
                            onChange={(e) =>
                              handleIngredientUpdate(
                                ing.id,
                                "par_level",
                                e.target.value,
                              )
                            }
                            className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-center text-sm text-white w-14 font-mono outline-none focus:border-zinc-700"
                          />
                        </td>

                        {/* 4. LEAD - НИЙЛҮҮЛЭХ ХУГАЦАА (Input) БУЦААЖ НЭМСЭН ХЭСЭГ */}
                        <td className="py-2.5 px-2 text-center">
                          <input
                            type="number"
                            value={
                              ing.lead_time_days !== undefined
                                ? ing.lead_time_days
                                : 1
                            }
                            onChange={(e) =>
                              handleIngredientUpdate(
                                ing.id,
                                "lead_time_days",
                                e.target.value,
                              )
                            }
                            className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-center text-sm text-white w-14 font-mono outline-none focus:border-zinc-700"
                          />
                        </td>

                        {/* 5. ЗӨВЛӨХ ЗАХИАЛГА */}
                        <td className="py-2.5 px-2 text-right font-black font-mono text-sm text-zinc-300">
                          {liveAnalytics?.all_inventory_data?.find(
                            (i: any) => i.name === ing.name,
                          )?.suggested_order || 0}{" "}
                          {ing.unit}
                        </td>

                        {/* 6. СИСТЕМД БАЙГАА ҮЛДЭГДЭЛ */}
                        <td className="py-2.5 px-2 text-right font-black font-mono text-sm text-zinc-200">
                          {parseFloat(ing.current_stock || 0).toLocaleString()}{" "}
                          {ing.unit}
                        </td>

                        {/* 7. БОДИТ ТООЛЛОГО ЗАСАХ */}
                        <td className="py-2.5 px-3 text-right">
                          <CountEntryFields
                            compact
                              item={{
                              ...ing,
                              gram_pack: gramPacks[ing.id] || null,
                              pack_prefill: packPrefills[ing.id] || null,
                              bottle_sizes: bottleSizes[ing.id] || [],
                              last_purchase_qty: lastPurchaseQty[ing.id] ?? ing.last_purchase_qty,
                            }}
                            sizes={sizesFromIngredient({ ...ing, bottle_sizes: bottleSizes[ing.id] || [] })}
                            value={bulkStock[ing.id]}
                            fallbackValue={ing.current_stock || ""}
                            onChange={(next) => setBulkStock({ ...bulkStock, [ing.id]: next })}
                            inputClassName="bg-zinc-950 border border-zinc-700 focus:border-zinc-700 rounded-lg px-2.5 py-1 text-right text-white font-black text-sm w-20 sm:w-24 outline-none font-mono"
                          />
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        )}
        {(() => {
          const q = invSearch.toLowerCase().trim();
          const key = invFilter + "|" + q;
          const total = ingredients.filter((ing) => {
            const matchSearch = !q || String(ing.name || "").toLowerCase().includes(q);
            const analItem = liveAnalytics?.all_inventory_data?.find(
              (i: any) => i.id === ing.id || i.name.toLowerCase() === ing.name.toLowerCase(),
            );
            const isAClass = ing.is_critical || analItem?.abc_class === "A";
            const matchFilter =
              invFilter === "all" ||
              (invFilter === "low" && parseFloat(ing.current_stock) <= (ing.par_level || 50)) ||
              (invFilter === "critical" && isAClass);
            return matchSearch && matchFilter;
          }).length;
          const totalPages = Math.max(1, Math.ceil(total / INV_PAGE));
          const page = Math.min(Math.max(1, invPageState.key === key ? invPageState.page : 1), totalPages);
          return (
            <div className="pt-3">
              <Pagination page={page} totalPages={totalPages} total={total} onPage={(next) => setInvPageState({ page: next, key })} />
            </div>
          );
        })()}
      </div>
    </>
  );
}
