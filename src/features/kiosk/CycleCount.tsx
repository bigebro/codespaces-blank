"use client";

import { useEffect, useRef, useState } from "react";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import CountPad from "@/features/kiosk/CountPad";
import BottleCountFields from "@/features/kiosk/BottleCountFields";
import RoughCountTaps from "@/features/kiosk/RoughCountTaps";
import { BOTTLE_SETUP_FALLBACK, mergeBottleDraft, resolveCountValue, showBottleCount } from "@/lib/bottleCount";
import { showRoughCount } from "@/lib/roughCount";
import PackCountFields from "@/features/kiosk/PackCountFields";
import { isGramUnit } from "@/lib/packCount";
import { loadCountDraft, saveCountDraft } from "@/lib/countDraft";
import ErrorActions from "../../components/ErrorActions";
import {
  displayUnit,
  nightDifference,
  reviewEnteredCount,
  splitWaste,
  takeSaveLock,
  releaseSaveLock,
  UNEXPLAINED_LABEL,
  WASTE_QUESTION,
  WASTE_REASONS,
  IMPLAUSIBLE_COUNT_MESSAGE,
  type CycleItem,
} from "@/lib/shiftCycle";

export type CycleWaste = { ingredientId: string; name: string; qty: number; type: string; reason: string };
export type CycleUnexplained = { ingredientId: string; name: string; unit: string; qty: number; money: number | null };
export type CycleResult = {
  counts: {
    ingredientId: string;
    name: string;
    unit: string;
    quantity: number;
    countMethod?: string;
    countDetail?: Record<string, unknown>;
  }[];
  waste: CycleWaste[];
  unexplained: CycleUnexplained[];
};

export default function CycleCount({
  items,
  title,
  openerName,
  showNight,
  allowCancel = true,
  onCancel,
  onDone,
  countMode,
  dailyCount,
  totalCount,
  onModeChange,
  totalItems,
  drinksItems = [],
  drinksDue = false,
  drinksOldestDays = null,
  planLabel = "",
  draftKey,
}: {
  items: CycleItem[];
  title: string;
  /** Ээлж хаах тооллого: «Өнөөдрийн 20%» / «Бүх бараа» сонголт. */
  countMode?: "daily" | "drinks" | "all";
  dailyCount?: number;
  totalCount?: number;
  onModeChange?: (mode: "daily" | "drinks" | "all") => void;
  /** Бүх бараа: хадгалах хүрээг тодорхойлно. */
  totalItems?: CycleItem[];
  /** Шилэн/лаазтай ундааны бүлэг (7 хоногт нэг удаа). */
  drinksItems?: CycleItem[];
  drinksDue?: boolean;
  drinksOldestDays?: number | null;
  /** Эзний тооллогын сонголтоор гарсан нэр. */
  planLabel?: string;
  /** Өгвөл оруулсан тоог энэ төхөөрөмжид хадгалж, дахин ачаалахад буцаана. */
  draftKey?: string;
  openerName?: string;
  showNight?: boolean;
  allowCancel?: boolean;
  onCancel: () => void;
  onDone: (result: CycleResult) => void | Promise<void>;
}) {
  const [index, setIndex] = useState(0);
  const [recounting, setRecounting] = useState(false);
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<"count" | "waste" | "wasteQty" | "confirm" | "night">("count");
  const [reason, setReason] = useState<{ label: string; type: string } | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [methods, setMethods] = useState<Record<string, { countMethod: string; countDetail?: Record<string, unknown> }>>({});
  const [waste, setWaste] = useState<CycleWaste[]>([]);
  const [unexplained, setUnexplained] = useState<CycleUnexplained[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const draftReady = useRef(false);
  const [draftNote, setDraftNote] = useState("");

  useEffect(() => {
    if (!draftKey || draftReady.current) return;
    draftReady.current = true;
    const draft = loadCountDraft(draftKey);
    if (!draft) return;
    const restored: Record<string, number> = {};
    for (const [id, val] of Object.entries(draft)) {
      if (id.startsWith("__")) continue;
      const n = Number(val);
      if (Number.isFinite(n)) restored[id] = n;
    }
    if (!Object.keys(restored).length) return;
    setCounts(restored);
    try {
      if (draft.__waste) setWaste(JSON.parse(draft.__waste));
      if (draft.__unexplained) setUnexplained(JSON.parse(draft.__unexplained));
      if (draft.__methods) setMethods(JSON.parse(draft.__methods));
    } catch {
      // Ноорог эвдэрсэн бол тоог л буцаана.
    }
    const next = items.findIndex((row) => restored[row.id] == null);
    if (next >= 0) setIndex(next);
    setDraftNote("Өмнө оруулсан тоо хэвээр байна.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || !draftReady.current) return;
    const values: Record<string, string> = {};
    for (const [id, qty] of Object.entries(counts)) values[id] = String(qty);
    if (waste.length) values.__waste = JSON.stringify(waste);
    if (unexplained.length) values.__unexplained = JSON.stringify(unexplained);
    if (Object.keys(methods).length) values.__methods = JSON.stringify(methods);
    if (Object.keys(values).length) saveCountDraft(draftKey, values);
  }, [draftKey, counts, waste, unexplained, methods]);

  // Хадгалах хүрээ: бүх таб дээр оруулсан утга (зөвхөн оруулсан нь). Тоолоогүй бараа орохгүй.
  const scopeItems = (() => {
    const map = new Map<string, CycleItem>();
    for (const row of [...items, ...(totalItems || []), ...drinksItems]) if (!map.has(row.id)) map.set(row.id, row);
    return [...map.values()];
  })();
  const nightPages = usePagination(items, 10, items.length);
  // Жагсаалт солигдоход (20% / Бүх бараа) аль хэдийн тоолсон барааг алгасаж, оруулсан утгыг хадгална.
  const prevItemsRef = useRef(items);
  useEffect(() => {
    if (prevItemsRef.current === items) return;
    prevItemsRef.current = items;
    setValue("");
    setRecounting(false);
    setReason(null);
    setError("");
    const next = items.findIndex((row) => counts[row.id] == null);
    if (next === -1) {
      if (items.length === 0) return;
      setIndex(items.length - 1);
      if (showNight) setPhase("night");
      else finish(counts, waste, unexplained);
      return;
    }
    setIndex(next);
    setPhase("count");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const item = items[index];
  if (!item) {
    return (
      <div className="bg-zinc-900 rounded-3xl p-5">
        <p className="text-sm text-zinc-300">Тоолох бараа алга.</p>
        <button type="button" onClick={onCancel} className="mt-4 text-sm text-zinc-300">Буцах</button>
      </div>
    );
  }

  function remember(
    qty: number,
    extraWaste?: CycleWaste,
    extraGap?: CycleUnexplained,
    method?: { countMethod: string; countDetail?: Record<string, unknown> },
  ) {
    const nextCounts = { ...counts, [item.id]: qty };
    const nextWaste = extraWaste ? [...waste, extraWaste] : waste;
    const nextGaps = extraGap ? [...unexplained, extraGap] : unexplained;
    const nextMethods = method ? { ...methods, [item.id]: method } : methods;
    setCounts(nextCounts);
    setMethods(nextMethods);
    setWaste(nextWaste);
    setUnexplained(nextGaps);
    setValue("");
    setRecounting(false);
    setReason(null);
    setError("");
    if (index + 1 < items.length) {
      setIndex(index + 1);
      setPhase("count");
      return;
    }
    if (showNight) {
      setPhase("night");
      return;
    }
    finish(nextCounts, nextWaste, nextGaps, nextMethods);
  }

  function finish(
    nextCounts: Record<string, number>,
    nextWaste: CycleWaste[],
    nextGaps: CycleUnexplained[],
    nextMethods = methods,
  ) {
    if (!takeSaveLock(savingRef)) return;
    setSaving(true);
    Promise.resolve(onDone({
      counts: scopeItems.filter((row) => nextCounts[row.id] != null && Number.isFinite(Number(nextCounts[row.id]))).map((row) => ({
        ingredientId: row.id,
        name: row.name,
        unit: row.unit,
        quantity: nextCounts[row.id],
        countMethod: nextMethods[row.id]?.countMethod,
        countDetail: nextMethods[row.id]?.countDetail,
      })),
      waste: nextWaste.filter((row) => scopeItems.some((item) => item.id === row.ingredientId)),
      unexplained: nextGaps.filter((row) => scopeItems.some((item) => item.id === row.ingredientId)),
    })).catch(() => {
      releaseSaveLock(savingRef);
      setSaving(false);
    });
  }

  function submitCount() {
    if (!(item.gramPack && isGramUnit(item.unit)) && showBottleCount({ bottleCountEnabled: item.bottleCountEnabled }, item.bottleSizes || [])) {
      const bottle = mergeBottleDraft(value, item.bottleSizes || []);
      if (!bottle.sizes.every((row) => !row.sealedPending && row.sealed.trim() !== "")) {
        setError("Битүү лааз/савны тоог баталгаажуулна уу.");
        return;
      }
    }
    const resolved = resolveCountValue(value, {
      bottleCountEnabled: item.bottleCountEnabled,
      bottleSizes: item.bottleSizes,
      densityGPerMl: item.densityGPerMl,
      gramPack: item.gramPack,
      unit: item.unit,
    });
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    const qty = resolved.quantity;
    const method: { countMethod: string; countDetail?: Record<string, unknown> } = {
      countMethod: resolved.method,
      countDetail: resolved.detail,
    };
    setMethods((prev) => ({ ...prev, [item.id]: method }));
    if (resolved.method === "rough") {
      remember(qty, undefined, undefined, method);
      return;
    }
    const review = reviewEnteredCount(item, qty, recounting);
    if (review.needsRecount) {
      setRecounting(true);
      setValue("");
      setError("");
      return;
    }
    if (review.needsConfirm) {
      setCounts({ ...counts, [item.id]: qty });
      setPhase("confirm");
      setError("");
      return;
    }
    if (review.needsWaste) {
      setCounts({ ...counts, [item.id]: qty });
      setPhase("waste");
      setError("");
      return;
    }
    if (review.unexplainedQty != null && Math.abs(review.unexplainedQty) > 0.0001) {
      remember(qty, undefined, {
        ingredientId: item.id,
        name: item.name,
        unit: item.unit,
        qty: review.unexplainedQty,
        money: review.money,
      }, method);
      return;
    }
    remember(qty, undefined, undefined, method);
  }

  function acceptWaste(wasteQty: number) {
    const gapQty = reviewEnteredCount(item, counts[item.id], true).gapQty || 0;
    if (wasteQty < 0 || wasteQty - gapQty > 0.0001) {
      setError("Хаягдлын тоо зөрүүгээс их байж болохгүй.");
      return;
    }
    const split = splitWaste(gapQty, wasteQty, item.unitPrice);
    const chosen = reason;
    remember(
      counts[item.id],
      wasteQty > 0 && chosen
        ? { ingredientId: item.id, name: item.name, qty: wasteQty, type: chosen.type, reason: chosen.label }
        : undefined,
      split.show
        ? { ingredientId: item.id, name: item.name, unit: item.unit, qty: split.remaining, money: split.money }
        : undefined,
    );
  }

  const gapNow = phase === "waste" || phase === "wasteQty"
    ? reviewEnteredCount(item, counts[item.id], true)
    : null;

  return (
    <div className="kiosk-cycle-count flex flex-1 flex-col gap-2 min-h-0">
      {onModeChange ? (
        <div className={`shrink-0 grid ${drinksItems.length > 0 ? "grid-cols-3" : "grid-cols-2"} gap-1.5 bg-zinc-950 p-1.5 rounded-2xl border border-zinc-800/80`}>
          {(drinksItems.length > 0 ? (["daily", "drinks", "all"] as const) : (["daily", "all"] as const)).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                if (mode !== countMode) onModeChange(mode);
              }}
              className={`py-2 px-1 rounded-xl text-xs font-bold transition cursor-pointer flex flex-col items-center justify-center gap-0.5 ${countMode === mode ? "bg-white text-zinc-950 font-black shadow-sm" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              <span>
                {mode === "daily"
                  ? planLabel && countMode === "daily" ? planLabel : `Өнөөдрийн 20% (${dailyCount ?? 0} бараа)`
                  : mode === "drinks"
                    ? `Ундаа (${drinksItems.length} бараа)`
                    : `Бүх бараа (${totalCount ?? 0} бараа)`}
              </span>
              {mode === "drinks" && drinksDue ? (
                <span className={`text-[10px] font-bold px-1.5 rounded ${countMode === mode ? "bg-zinc-200 text-zinc-700" : "bg-zinc-800 text-zinc-300"}`}>Тоолох болсон</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      {onModeChange && drinksDue && countMode === "daily" && drinksItems.length > 0 ? (
        <div className="hidden sm:flex shrink-0 items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2">
          <p className="text-xs text-zinc-300">
            {typeof drinksOldestDays === "number" && Number.isFinite(drinksOldestDays) ? `Ундаа тоолоод ${drinksOldestDays} хоног боллоо` : "Ундаа хараахан тоологдоогүй"}
          </p>
          <button
            type="button"
            onClick={() => onModeChange("drinks")}
            className="shrink-0 text-xs font-black bg-white text-zinc-950 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Ундаа тоолох
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-lg font-black text-white">{title}</h2>
          {draftNote && <p className="text-xs text-emerald-300">{draftNote}</p>}
          <p className="text-xs text-zinc-400">
            {phase === "night" ? "Хаалт ба нээлт" : `${index + 1} / ${items.length}`}
            {phase !== "night" && item.isKey ? <span className="ml-2 bg-white text-zinc-950 font-black px-2 py-0.5 rounded-lg">Гол бараа</span> : null}
          </p>
        </div>
        {allowCancel ? (
          <button type="button" onClick={onCancel} className="text-sm font-bold text-zinc-300 px-3 py-2">Буцах</button>
        ) : (
          <span />
        )}
      </div>

      {phase === "count" && (
        <>
          <div className="flex-[1_0_auto]">
            {item.gramPack && isGramUnit(item.unit) ? (
              <div className="bg-zinc-950 border border-zinc-800 rounded-3xl p-4 space-y-3">
                <p className="text-lg font-black text-white">{item.name}</p>
                {item.referenceStock != null && <p className="text-xs text-sky-300">Сургалт: системийн үлдэгдэл {item.referenceStock} {displayUnit(item.unit)}</p>}
                <PackCountFields key={item.id} pack={item.gramPack} unit={item.unit} value={value} onChange={setValue} prefill={item.packPrefill ?? null} forceReal={recounting} />
              </div>
            ) : showBottleCount({ bottleCountEnabled: item.bottleCountEnabled }, item.bottleSizes || []) ? (
              <div className="bg-zinc-950 border border-zinc-800 rounded-3xl p-4 space-y-3">
                <p className="text-lg font-black text-white">{item.name}</p>
                {item.referenceStock != null && <p className="text-xs text-sky-300">Сургалт: системийн үлдэгдэл {item.referenceStock} {displayUnit(item.unit)}</p>}
                <BottleCountFields
                  key={item.id}
                  prefill={item.packPrefill ?? null}
                  forceReal={recounting}
                  sizes={item.bottleSizes || []}
                  density={item.densityGPerMl}
                  value={value}
                  onChange={setValue}
                />
              </div>
            ) : showRoughCount({
                allowRoughCount: item.allowRoughCount,
                parLevel: item.parLevel,
                lastPurchaseQty: item.lastPurchaseQty,
              }, false) ? (
              <div className="bg-zinc-950 border border-zinc-800 rounded-3xl p-4 space-y-3">
                <p className="text-lg font-black text-white">{item.name}</p>
                {item.referenceStock != null && <p className="text-xs text-sky-300">Сургалт: системийн үлдэгдэл {item.referenceStock} {displayUnit(item.unit)}</p>}
                <p className="text-xs text-zinc-400">{item.unit}</p>
                <RoughCountTaps
                  key={item.id}
                  item={item}
                  unit={item.unit}
                  value={value}
                  onChange={setValue}
                />
              </div>
            ) : (
            <CountPad
              name={item.name}
              unit={item.bottleCountEnabled ? "мл" : item.unit}
              value={value}
              onChange={setValue}
              hint={item.bottleCountEnabled ? BOTTLE_SETUP_FALLBACK : recounting ? "Дахин тоолно уу" : "Ойролцоогоор 2 минут"}
            />
            )}
            {item.unitPrice == null ? <p className="text-sm text-zinc-400">Үнэ алга</p> : null}
            {error ? <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div> : null}
          </div>
          <button type="button" onClick={submitCount} className="sticky bottom-2 z-10 shrink-0 h-14 rounded-2xl bg-white text-zinc-950 font-black shadow-lg">
            {index + 1 === items.length ? "Дуусгах" : "Дараах"}
          </button>
        </>
      )}


      {phase === "confirm" && (
        <div className="flex-[1_0_auto] bg-zinc-950 border border-zinc-800 rounded-3xl p-4 space-y-3">
          <p className="text-lg font-black text-white">{item.name}</p>
                {item.referenceStock != null && <p className="text-xs text-sky-300">Сургалт: системийн үлдэгдэл {item.referenceStock} {displayUnit(item.unit)}</p>}
          <p className="text-sm text-zinc-200">{IMPLAUSIBLE_COUNT_MESSAGE}</p>
          <p className="text-sm text-zinc-400 font-mono">Оруулсан тоо: {counts[item.id]} {displayUnit(item.unit)}</p>
          {error ? <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div> : null}
          <button
            type="button"
            onClick={() => remember(counts[item.id])}
            className="w-full h-14 rounded-2xl bg-white text-zinc-950 font-black"
          >
            Тийм, энэ тоо зөв
          </button>
          <button
            type="button"
            onClick={() => {
              setPhase("count");
              setRecounting(false);
              setValue("");
              setError("");
            }}
            className="w-full h-14 rounded-2xl border border-zinc-700 text-zinc-200 font-bold"
          >
            Дахин оруулах
          </button>
        </div>
      )}

      {phase === "waste" && gapNow && (
        <div className="flex-[1_0_auto] bg-zinc-950 border border-zinc-800 rounded-3xl p-4 space-y-3">
          <p className="text-lg font-black text-white">{item.name}</p>
                {item.referenceStock != null && <p className="text-xs text-sky-300">Сургалт: системийн үлдэгдэл {item.referenceStock} {displayUnit(item.unit)}</p>}
          <p className="text-sm text-zinc-200">{WASTE_QUESTION}</p>
          <p className="text-sm text-zinc-400">
            Зөрүү {Math.round((gapNow.gapQty || 0) * 1000) / 1000} {displayUnit(item.unit)}
            {gapNow.money != null ? ` / ${gapNow.money.toLocaleString()}₮` : " / Үнэ алга"}
          </p>
          <div className="grid grid-cols-1 gap-2">
            {WASTE_REASONS.map((row) => (
              <button
                key={row.label}
                type="button"
                onClick={() => {
                  setReason(row);
                  setValue("");
                  setPhase("wasteQty");
                  setError("");
                }}
                className="h-14 rounded-2xl bg-zinc-800 text-white font-bold"
              >
                {row.label}
              </button>
            ))}
            <button type="button" onClick={() => acceptWaste(0)} className="h-14 rounded-2xl border border-zinc-700 text-zinc-200 font-bold">
              Үгүй
            </button>
          </div>
        </div>
      )}

      {phase === "wasteQty" && reason && gapNow && (
        <>
          <div className="flex-[1_0_auto]">
            <CountPad
              name={item.name}
              unit={item.unit}
              value={value}
              onChange={setValue}
              hint={`${reason.label}. Хаягдлын тоо. Зөрүү: ${Math.round((gapNow.gapQty || 0) * 1000) / 1000} ${displayUnit(item.unit)}`}
            />
            {error ? <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div> : null}
          </div>
          <button
            type="button"
            onClick={() => {
              if (value.trim() === "" || !Number.isFinite(Number(value))) {
                setError("Хаягдлын тоог оруулна уу.");
                return;
              }
              acceptWaste(Number(value));
            }}
            className="shrink-0 h-14 rounded-2xl bg-white text-zinc-950 font-black"
          >
            Хадгалах
          </button>
        </>
      )}

      {phase === "night" && (
        <>
          <div className="flex-[1_0_auto] space-y-3">
            {nightPages.pageItems.map((row) => {
            const openQty = counts[row.id];
            const closeQty = row.closeQty;
            const night = closeQty == null || openQty == null ? null : nightDifference(closeQty, openQty);
            return (
              <div key={row.id} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                <p className="font-black text-white">{row.name}</p>
                <p className="text-sm text-zinc-300 mt-1">Хаалт: {closeQty ?? "алга"} {displayUnit(row.unit)} / {row.closeStaff || "ажилтан алга"}</p>
                <p className="text-sm text-zinc-300">Нээлт: {openQty} {displayUnit(row.unit)} / {openerName || "ажилтан алга"}</p>
                {night?.changed ? (
                  <p className="text-sm font-black text-amber-200 mt-2">{night.label} {night.diff}</p>
                ) : (
                  <p className="text-sm text-zinc-500 mt-2">Зөрүүгүй</p>
                )}
              </div>
            );
          })}
          <Pagination page={nightPages.page} totalPages={nightPages.totalPages} total={nightPages.total} onPage={nightPages.setPage} unit="бараа" />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => finish(counts, waste, unexplained)}
            className="shrink-0 h-14 w-full rounded-2xl bg-white text-zinc-950 font-black disabled:opacity-40"
          >
            {saving ? "Хадгалж байна..." : "Хадгалах"}
          </button>
          {unexplained.length > 0 ? (
            <p className="shrink-0 text-xs text-zinc-400">{UNEXPLAINED_LABEL}: {unexplained.length}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
