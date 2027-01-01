"use client";

import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ubDay } from "@/lib/ubDate";
import { COMPLETE_PERIOD, INCOMPLETE_PERIOD, STATUS_LABEL, SURPLUS_NOTE, topFixActions, unlockLine, dashboardTrust, trustConfirmedLine } from "@/lib/honestDashboard";
import { gradeGuide } from "@/lib/gradeGuide";
import { nextMonthStartCount, NEXT_MONTH_START_TEXT } from "@/lib/ownerSteps";
import { itemPurchaseLine, itemReasonsLine } from "@/lib/dashboardFactsBlock";
import StretchGaps from "./StretchGaps";
import ErrorActions from "../../components/ErrorActions";
import ListSearch, { Pagination, usePagination } from "@/components/shared/ListSearch";
import ReportCatchup, { CatchupAnswerList } from "./ReportCatchup";
import { getPostponed, savePostponed } from "./catchupReturn";
import { missingRecipeList, profitLockState } from "@/lib/profitLock";
import { planCatchup, YESTERDAY_MISSING_TEXT, type CatchupAnswers, type CatchupData } from "@/lib/reportCatchup";
import { readCatchupData } from "@/lib/reportCatchupLoad";
import { ownerNextSteps, STEPS_FAILED_TEXT, STEPS_LOADING_TEXT, type LoadState, type OwnerStep } from "@/lib/ownerSteps";
import { readOwnerShifts, readOwnerZ, type OwnerShiftRow, type ZReviewRow } from "@/lib/ownerStepsLoad";
import type { ZMissingItem } from "@/lib/zSalesMissing";

const GRADE_CAP = 8;

type Grade = {
  ingredient_id: string;
  name: string;
  unit: string;
  status: "Verified" | "Check" | "Missing";
  reasons: string[];
  action: "count" | "price" | "duplicate" | "date" | null;
  fixable?: boolean;
  gap_qty?: number | null;
  theo_money?: number;
  purchase_value: number;
  gap_money: number | null;
  actual_money?: number;
  measured_from?: string | null;
  measured_until?: string | null;
  price_log_id?: string | null;
  future_log_id?: string | null;
  duplicate?: { a: LogRow; b: LogRow } | null;
  has_start?: boolean;
  has_end?: boolean;
  start_qty?: number | null;
  end_qty?: number | null;
  purchased_qty?: number | null;
  theoretical_qty?: number | null;
  actual_qty?: number | null;
  partial?: boolean;
  waste_spoilage?: number | null;
  waste_spill?: number | null;
  waste_testing?: number | null;
  waste_staff_meal?: number | null;
  waste_other?: number | null;
  unexplained_event_qty?: number | null;
  unexplained_event_money?: number | null;
  owner_confirmed?: boolean;
  unused?: boolean;
  prior_counts?: number;
};

type LogRow = { id: string; qty: number; cost: number; date: string; notes?: string };

const COLOR: Record<Grade["status"], string> = {
  Verified: "bg-emerald-500/15 text-emerald-300",
  Check: "bg-amber-500/15 text-amber-300",
  Missing: "bg-rose-500/15 text-rose-300",
};

const ACTION: Record<Exclude<Grade["action"], null>, string> = {
  count: "Тоолох даалгавар үүсгэх",
  price: "Үнэ оруулах",
  duplicate: "Шалгах",
  date: "Огноо засах",
};

function monthDay(day: string) {
  const iso = /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : ubDay(day);
  return iso.slice(5);
}

function money(value: number) {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded.toLocaleString()}₮`;
}

export default function DataGradePanel({
  liveAnalytics,
  onChanged,
  variant = "full",
  clientId = "",
  startDate = "",
  endDate = "",
  loading: analyticsLoading = false,
  onOpenStep,
  onReportFold,
  onYesterdayLine,
  onCatchupGo,
}: {
  liveAnalytics: any;
  onChanged: () => Promise<void> | void;
  variant?: "full" | "actions";
  clientId?: string;
  startDate?: string;
  endDate?: string;
  loading?: boolean;
  onOpenStep?: (target: "tasks" | "import" | "inventory" | "recipes") => void;
  /** Борлуулалт, өртөг дутуу үед true: бүтэн тайланг хураана. */
  onReportFold?: (fold: boolean) => void;
  /** Өчигдөр л дутуу, ашиг харагдана: бүтэн тайлангийн ашгийн хажууд мөр. */
  onYesterdayLine?: (show: boolean) => void;
  /** «Тайлангаа гүйцээх»: өөр таб руу тухайн өдөртэй нь очно. */
  onCatchupGo?: (tab: "import" | "tasks" | "inventory" | "settings", from?: string, to?: string) => void;
}) {
  const isActions = variant === "actions";
  const [shiftRows, setShiftRows] = useState<OwnerShiftRow[] | null>(null);
  const [shiftsState, setShiftsState] = useState<LoadState>("loading");
  const [zData, setZData] = useState<{ items: ZMissingItem[]; reviews: ZReviewRow[] } | null>(null);
  const [zState, setZState] = useState<LoadState>("loading");
  const [reloadNonce, setReloadNonce] = useState(0);
  const loadStepsData = useCallback(async () => {
    if (!isActions || !clientId) return;
    // Дахин ачаалахад өмнөх алхмууд дэлгэцээс алга болж анивчихгүй.
    setShiftsState((s) => (s === "ready" ? s : "loading"));
    setZState((s) => (s === "ready" ? s : "loading"));
    await Promise.all([
      readOwnerShifts(clientId).then(
        (rows) => {
          setShiftRows(rows);
          setShiftsState("ready");
        },
        () => setShiftsState("failed"),
      ),
      readOwnerZ(clientId).then(
        (data) => {
          setZData(data);
          setZState("ready");
        },
        () => setZState("failed"),
      ),
    ]);
  }, [isActions, clientId]);
  useEffect(() => {
    setShiftsState("loading");
    setZState("loading");
  }, [clientId]);
  useEffect(() => {
    void loadStepsData();
  }, [loadStepsData, liveAnalytics, reloadNonce]);
  // Салбар, хугацаа солигдоход өмнөх хугацааны өдрүүдийг шинэ хугацаанд бүү ашигла.
  const [catchupLoad, setCatchupLoad] = useState<{ key: string; data: CatchupData | null }>({ key: "", data: null });
  const [, setPostponeTick] = useState(0);
  const catchupStart = String(startDate || liveAnalytics?.period_start || "").slice(0, 10);
  const catchupEnd = String(endDate || liveAnalytics?.period_end || "").slice(0, 10);
  const catchupKey = `${clientId}|${catchupStart}|${catchupEnd}`;
  const catchupData = catchupLoad.key === catchupKey ? catchupLoad.data : null;
  const catchupState: LoadState = catchupLoad.key !== catchupKey ? "loading" : catchupLoad.data ? "ready" : "failed";
  useEffect(() => {
    if (!isActions || !clientId || !catchupStart || !catchupEnd) return;
    let alive = true;
    readCatchupData(clientId, catchupStart, catchupEnd).then(
      (d) => {
        if (alive) setCatchupLoad({ key: catchupKey, data: d });
      },
      () => {
        if (alive) setCatchupLoad({ key: catchupKey, data: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [isActions, clientId, catchupStart, catchupEnd, catchupKey, liveAnalytics, reloadNonce]);
  const saveAnswers = (answers: CatchupAnswers) =>
    setCatchupLoad((prev) => (prev.key === catchupKey && prev.data ? { key: prev.key, data: { ...prev.data, answers } } : prev));
  const postpone = (keys: Set<string>) => {
    savePostponed(catchupKey, keys);
    setPostponeTick((n) => n + 1);
  };
  const catchupToday = ubDay(new Date());
  // Энэ хугацаанд зарагдсан (хэрэглэсэн) барааны дутуу үнэ л алхам болно.
  const priceRows: Grade[] = (Array.isArray(liveAnalytics?.fix_list) ? liveAnalytics.fix_list : []).filter(
    (row: Grade) => row?.action === "price" && row.fixable !== false && Number(row.theoretical_qty || 0) > 0,
  );
  const catchupPlan = isActions
    ? planCatchup({
        data: catchupData,
        dataState: clientId ? catchupState : "failed",
        zItems: zData?.items ?? null,
        zReviews: zData?.reviews ?? null,
        zState: clientId ? zState : "failed",
        startDay: catchupStart,
        endDay: catchupEnd,
        today: catchupToday,
        recipeMissing: Boolean(liveAnalytics?.financial_ladder?.has_unmapped_recipes),
        priceMissing: priceRows.length,
        clientId,
      }, getPostponed(catchupKey))
    : null;
  const board = dashboardTrust(liveAnalytics);
  const trust = board.summary;
  const gap = Number(liveAnalytics?.verified_gap ?? liveAnalytics?.financial_ladder?.verified_gap ?? 0);
  const actual = Number(liveAnalytics?.financial_ladder?.actual_cogs || 0);
  const theo = Number(liveAnalytics?.financial_ladder?.theo_cogs || 0);
  // Эзэн баталсан бараа fix_list-ээс гарсан тул «Буцаах» товч харагдахын тулд grades-ээс нэмнэ.
  const confirmedRows: Grade[] = (Array.isArray(liveAnalytics?.grades) ? liveAnalytics.grades : []).filter((row: Grade) => row?.owner_confirmed);
  const allRows: Grade[] = [...(liveAnalytics?.fix_list || []), ...confirmedRows].filter((row) => !row.unused);
  const rows = allRows.filter((row) => row.fixable !== false || row.owner_confirmed);
  const lockedRows = allRows.filter((row) => row.fixable === false && !row.owner_confirmed);
  const lockedPager = usePagination(lockedRows, GRADE_CAP);
  const gradedTotal = Number(trust?.total ?? (liveAnalytics?.grades || []).length ?? 0);
  const losses = Number(liveAnalytics?.total_waste_loss || 0);
  const surpluses = Number(liveAnalytics?.total_surplus_savings || 0);
  const topRows = topFixActions(rows, 3);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(""); const [sent, setSent] = useState<string[]>([]);
  const [priceFor, setPriceFor] = useState<Grade | null>(null);
  const [price, setPrice] = useState("");
  const [dateFor, setDateFor] = useState<Grade | null>(null);
  const [date, setDate] = useState("");
  const [pairFor, setPairFor] = useState<Grade | null>(null);
  const [gradeQuery, setGradeQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const periodStart = String(liveAnalytics?.period_start || "");
  const periodEnd = String(liveAnalytics?.period_end || "");

  async function confirmGap(row: Grade, undo: boolean) {
    if (!periodStart || !periodEnd) return;
    setSavingId(row.ingredient_id);
    setError("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const res = await fetch("/api/inventory/confirm-gap", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + (sessionData.session?.access_token || ""),
        },
        body: JSON.stringify({ ingredient_id: row.ingredient_id, period_start: periodStart, period_end: periodEnd, undo }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.ok === false) throw new Error(json.message || "Хадгалагдсангүй.");
      await onChanged();
    } catch (err: any) {
      setError(err.message || "Хадгалагдсангүй.");
    } finally {
      setSavingId(null);
    }
  }

  const confirmControl = (row: Grade) => {
    if (!periodStart || !periodEnd) return null;
    if (row.owner_confirmed) {
      return (
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-bold px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300">Эзэн баталсан</span>
          <button
            type="button"
            disabled={savingId !== null}
            onClick={() => confirmGap(row, true)}
            className="text-xs font-bold px-3 py-2 rounded-xl border border-zinc-700 text-zinc-300 disabled:opacity-50"
          >
            {savingId === row.ingredient_id ? "Хадгалж байна" : "Буцаах"}
          </button>
        </div>
      );
    }
    if (row.status !== "Check" || row.gap_qty === null || row.gap_qty === undefined) return null;
    return (
      <button
        type="button"
        disabled={savingId !== null}
        onClick={() => confirmGap(row, false)}
        className="shrink-0 text-xs font-bold px-3 py-2 rounded-xl border border-amber-500/40 text-amber-200 disabled:opacity-50"
      >
        {savingId === row.ingredient_id ? "Хадгалж байна" : "Бодит зөрүү мөн — тайланд оруулах"}
      </button>
    );
  };

  async function callFix(body: Record<string, unknown>) {
    setError("");
    const { data: sessionData } = await supabase.auth.getSession();
    const res = await fetch("/api/inventory/fix", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token || ""}`,
      },
      body: JSON.stringify(body),
    });
      const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) throw new Error(json.message || "Засвар хадгалагдсангүй.");
    void onChanged();
  }

  async function run(key: string, body: Record<string, unknown>) {
    setBusy(key);
    try {
      await callFix(body);
      if (body.action === "count_task") { setNotice("Тоолох даалгавар таблет руу илгээгдлээ."); setSent((s) => [...s, ...((body.ingredientIds as string[]) || [])]); }
      setPriceFor(null);
      setDateFor(null);
      setPairFor(null);
    } catch (err: any) {
      setError(err.message || "Засвар хадгалагдсангүй.");
    } finally {
      setBusy(null);
    }
  }

  // Асуудалтай (Missing, Check) мөрүүд эхэнд, бүлэг дотроо анхны дараалал хэвээр.
  const gradeQ = gradeQuery.trim().toLowerCase();
  const gradeFiltered = rows
    .filter((row) => !gradeQ || String(row.name || "").toLowerCase().includes(gradeQ))
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.status === "Verified" ? 1 : 0) - (b.row.status === "Verified" ? 1 : 0) || a.i - b.i)
    .map((x) => x.row);
  const gradePager = usePagination(gradeFiltered, GRADE_CAP, gradeQ);
  const gradeVisible = gradePager.pageItems;

  const analyticsState: LoadState = liveAnalytics ? "ready" : analyticsLoading ? "loading" : "failed";
  const stepsResult = isActions
    ? ownerNextSteps({
        analytics: liveAnalytics,
        analyticsState,
        shifts: shiftRows,
        shiftsState: clientId ? shiftsState : "failed",
        zItems: zData?.items ?? null,
        zReviews: zData?.reviews ?? null,
        zState: clientId ? zState : "failed",
        startDay: String(startDate || liveAnalytics?.period_start || "").slice(0, 10),
        endDay: String(endDate || liveAnalytics?.period_end || "").slice(0, 10),
        catchup: catchupPlan
          ? {
              state: catchupPlan.status === "failed" ? "failed" : catchupPlan.status === "loading" ? "loading" : "ready",
              salesBlocking: catchupPlan.salesBlocking || catchupPlan.costBlocking,
              show: catchupPlan.status === "flow",
              yesterdayOnly: catchupPlan.yesterdayOnly,
            }
          : undefined,
        clientId,
      })
    : null;
  const foldReport = stepsResult?.status === "steps" && stepsResult.blocking;
  useEffect(() => {
    if (isActions) onReportFold?.(foldReport);
  }, [isActions, foldReport, onReportFold]);
  const yesterdayLine = Boolean(stepsResult?.yesterdayLine);
  useEffect(() => {
    if (isActions) onYesterdayLine?.(yesterdayLine);
  }, [isActions, yesterdayLine, onYesterdayLine]);

  if (!trust && variant === "full") return null;

  const actionButton = (row: Grade) => {
    const guide = gradeGuide(row);
    if (!row.action) return null;
    if (row.action === "count" && !guide.countTask) return null;
    return (
    <button
      type="button"
      disabled={busy === row.ingredient_id || (row.action === "count" && sent.includes(row.ingredient_id))}
      onClick={() => {
        if (row.action === "count") {
          run(row.ingredient_id, { action: "count_task", ingredientIds: [row.ingredient_id] });
        } else if (row.action === "price") {
          setPriceFor(row);
          setPrice("");
        } else if (row.action === "date") {
          setDateFor(row);
          setDate(ubDay(new Date()));
        } else if (row.action === "duplicate") {
          setPairFor(row);
        }
      }}
      className="shrink-0 bg-white text-zinc-950 font-bold text-xs px-3 py-2 rounded-xl disabled:opacity-50"
    >
      {busy === row.ingredient_id ? "Хадгалж байна" : row.action === "count" && sent.includes(row.ingredient_id) ? "Илгээсэн" : ACTION[row.action]}
    </button>
    );
  };

  const guideBlock = (row: Grade) => {
    const guide = gradeGuide(row);
    const periodEnd = String(endDate || liveAnalytics?.period_end || "").slice(0, 10);
    const startForNext = row.action === "count" && nextMonthStartCount(row, periodEnd, ubDay(new Date()));
    return (
      <div className="mt-2 space-y-1">
        {guide.facts.map((fact, index) => (
          <p key={`${row.ingredient_id}-fact-${index}`} className="text-xs text-zinc-300">{fact}</p>
        ))}
        {startForNext && <p className="text-xs font-bold text-amber-200">{NEXT_MONTH_START_TEXT}</p>}
        <ol className="list-decimal pl-4 text-xs text-zinc-200 space-y-1">
          {(startForNext ? guide.steps.filter((step) => !step.startsWith("Таблет дээр энэ барааг одоо тоол")) : guide.steps).map((step, index) => (
            <li key={`${row.ingredient_id}-step-${index}`}>{step}</li>
          ))}
        </ol>
      </div>
    );
  };

  const dialogs = (
    <>
      {priceFor && (
        <form
          className="bg-zinc-950 border border-zinc-700 rounded-xl p-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!priceFor.price_log_id) {
              setError("Үнэгүй орлогын мөр олдсонгүй.");
              return;
            }
            run(priceFor.ingredient_id, { action: "set_price", logId: priceFor.price_log_id, totalCost: Number(price) });
          }}
        >
          <p className="text-sm font-bold text-white">{priceFor.name}: нийт үнэ</p>
          <input
            type="number"
            min="0"
            required
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-white"
          />
          <div className="flex gap-2">
            <button type="submit" className="bg-white text-zinc-950 font-bold text-xs px-3 py-2 rounded-xl">Хадгалах</button>
            <button type="button" onClick={() => setPriceFor(null)} className="text-zinc-300 text-xs px-3 py-2">Болих</button>
          </div>
        </form>
      )}
      {dateFor && (
        <form
          className="bg-zinc-950 border border-zinc-700 rounded-xl p-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!dateFor.future_log_id) return;
            run(dateFor.ingredient_id, { action: "set_date", logId: dateFor.future_log_id, date });
          }}
        >
          <p className="text-sm font-bold text-white">{dateFor.name}: огноо засах</p>
          <input
            type="date"
            required
            value={date}
            max={ubDay(new Date())}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-white"
          />
          <div className="flex gap-2">
            <button type="submit" className="bg-white text-zinc-950 font-bold text-xs px-3 py-2 rounded-xl">Хадгалах</button>
            <button type="button" onClick={() => setDateFor(null)} className="text-zinc-300 text-xs px-3 py-2">Болих</button>
          </div>
        </form>
      )}
      {pairFor?.duplicate && (
        <div className="bg-zinc-950 border border-zinc-700 rounded-xl p-4 space-y-3">
          <p className="text-sm font-bold text-white">{pairFor.name}: аль мөрийг үлдээх вэ</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[pairFor.duplicate.a, pairFor.duplicate.b].map((row) => (
              <div key={row.id} className="border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200">
                <p>{ubDay(row.date)}</p>
                <p>{row.qty} {pairFor.unit} / {Math.round(row.cost || 0).toLocaleString()}₮</p>
                <p className="text-zinc-500 text-xs">{row.notes || "Тайлбаргүй"}</p>
                <button
                  type="button"
                  className="mt-2 bg-white text-zinc-950 font-bold text-xs px-3 py-2 rounded-xl"
                  onClick={() => {
                    if (!window.confirm("Нөгөө мөрийг устгах уу?")) return;
                    const drop = row.id === pairFor.duplicate?.a.id ? pairFor.duplicate?.b.id : pairFor.duplicate?.a.id;
                    run(pairFor.ingredient_id, { action: "delete_log", logId: drop });
                  }}
                >
                  Үүнийг үлдээх
                </button>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setPairFor(null)} className="text-zinc-300 text-xs">Болих</button>
        </div>
      )}
    </>
  );

  if (variant === "actions" && stepsResult) {
    // «Тайлангаа гүйцээх» гарвал «Эхлээд хийх 3 ажил»-ын оронд гарна (хоёулаа биш).
    if (catchupPlan?.status === "flow" && catchupData) {
      const priceRow = priceRows[0];
      return (
        <ReportCatchup
          clientId={clientId}
          plan={catchupPlan}
          answers={catchupData.answers}
          startDay={catchupStart}
          endDay={catchupEnd}
          recipeNames={missingRecipeList(profitLockState(liveAnalytics?.financial_ladder || {}))}
          priceStep={priceRow ? { name: priceRow.name, button: actionButton(priceRow) } : null}
          salesText={stepsResult.salesText}
          profitText={stepsResult.profitText}
          yesterdayLine={stepsResult.yesterdayLine}
          onGoTab={(tab, from, to) => onCatchupGo?.(tab, from, to)}
          onAnswers={saveAnswers}
          onReload={() => {
            setReloadNonce((n) => n + 1);
            void onChanged();
          }}
          onLater={(key) => postpone(new Set([...getPostponed(catchupKey), key]))}
          onResume={() => postpone(new Set())}
        >
          {error && <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div>}
          {dialogs}
        </ReportCatchup>
      );
    }
    const answerList = catchupData ? (
      <>
        {catchupPlan?.note && <p className="text-sm text-zinc-400">{catchupPlan.note}</p>}
        <CatchupAnswerList answers={catchupData.answers} startDay={catchupStart} endDay={catchupEnd} onAnswers={saveAnswers} />
      </>
    ) : null;
    // Юу ч үлдээгүй бол алхмууд алга болж, бүтэн тайлан өөрөө нээлттэй.
    if (stepsResult.status === "complete") return answerList;
    const stepButton = (step: OwnerStep) => {
      if (step.row && (step.kind === "price" || step.kind === "duplicate" || step.kind === "date")) return actionButton(step.row);
      return (
        <button
          type="button"
          onClick={() => {
            if (step.target === "tasks" || step.target === "import" || step.target === "inventory" || step.target === "recipes") onOpenStep?.(step.target);
          }}
          className="shrink-0 bg-white text-zinc-950 font-bold text-xs px-3 py-2 rounded-xl"
        >
          {step.button}
        </button>
      );
    };
    return (
      <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
        <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Борлуулалт</p>
              <p className="text-lg font-black text-white font-mono">{stepsResult.salesText}</p>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Ашиг</p>
              <p className="text-lg font-black text-white font-mono">{stepsResult.profitText}</p>
              {stepsResult.yesterdayLine && <p className="text-xs text-amber-200 mt-1">{YESTERDAY_MISSING_TEXT}</p>}
              {stepsResult.status === "steps" && stepsResult.blocking && <p className="text-xs text-zinc-400 mt-1">Доорх ажил дуусмагц гарна.</p>}
            </div>
        </div>
        <h3 className="text-base font-black text-white">Эхлээд хийх 3 ажил</h3>
        {stepsResult.status === "loading" && <p className="text-sm text-zinc-300">{STEPS_LOADING_TEXT}</p>}
        {stepsResult.status === "failed" && (
          <div className="text-rose-300 space-y-2">
            <p className="text-sm">{STEPS_FAILED_TEXT}</p>
            <button
              type="button"
              onClick={() => {
                setReloadNonce((n) => n + 1);
                if (!liveAnalytics) void onChanged();
              }}
              className="text-xs font-bold px-3 py-2 rounded-xl border border-zinc-700 text-zinc-200"
            >
              Дахин оролдох
            </button>
          </div>
        )}
        {stepsResult.status === "steps" &&
          stepsResult.steps.map((step) => (
            <div key={step.key} className="flex flex-col sm:flex-row sm:items-center gap-3 bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-zinc-100">{step.title}</p>
                {step.detail && <p className="text-xs text-zinc-400 mt-1">{step.detail}</p>}
              </div>
              {stepButton(step)}
            </div>
          ))}
        {stepsResult.status === "steps" && stepsResult.total > stepsResult.steps.length && (
          <p className="text-xs text-zinc-400">Бусад {stepsResult.total - stepsResult.steps.length} ажил эдгээрийн дараа гарна.</p>
        )}
        {error && <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div>}
        {notice && <p className="text-sm text-emerald-300">{notice}</p>}
        {dialogs}
        {answerList}
      </section>
    );
  }

  return (
    <section id="data-grade-panel" className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
      <div>
        <h3 className="text-base font-black text-white">Өгөгдлийн итгэл</h3>
        <p className="text-sm text-zinc-300 mt-1">
          {trustConfirmedLine(trust)}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
        <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
          <p className="text-zinc-400">Бодит өртөг, баталгаажсан</p>
          <p className="text-lg font-black text-white font-mono">{Math.round(actual).toLocaleString()}₮</p>
        </div>
        <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
          <p className="text-zinc-400">Онолын өртөг, адил бараа</p>
          <p className="text-lg font-black text-white font-mono">{Math.round(theo).toLocaleString()}₮</p>
        </div>
        <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800 sm:col-span-1">
          <p className="text-zinc-400">Цэвэр зөрүү</p>
          <p className={`text-lg font-black font-mono ${gap < 0 ? "text-emerald-300" : gap > 0 ? "text-rose-300" : "text-white"}`}>
            {money(gap)}
          </p>
        </div>
        <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
          <p className="text-zinc-400">Алдагдал</p>
          <p className="text-lg font-black text-rose-300 font-mono">{Math.round(losses).toLocaleString()}₮</p>
        </div>
        <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
          <p className="text-zinc-400">Илүүдэл</p>
          <p className="text-lg font-black text-amber-200 font-mono">{Math.round(surpluses).toLocaleString()}₮</p>
          <p className="text-xs text-zinc-400 mt-1">{SURPLUS_NOTE}</p>
        </div>
      </div>
      {error && <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div>}
      {notice && <p className="text-sm text-emerald-300">{notice}</p>}
      <div className="space-y-2">
        {rows.length > GRADE_CAP && <ListSearch value={gradeQuery} onChange={setGradeQuery} placeholder="Түүхий эд хайх..." />}
        {rows.length > 0 && gradeFiltered.length === 0 && <p className="text-sm text-zinc-400">Хайлтад тохирох түүхий эд олдсонгүй.</p>}
        {rows.length === 0 ? (
          <p className="text-sm text-zinc-400">{lockedRows.length || liveAnalytics?.stretch_gaps?.length
            ? "Одоо засах зүйл алга."
            : gradedTotal > 0
              ? "Засах зүйл алга. Бүх идэвхтэй бараа баталгаажсан."
              : "Энэ хугацаанд хэмжсэн бараа алга. Каталог, эхний болон эцсийн тооллого оруулсны дараа энд гарна."}</p>
        ) : (
          <>
          <div className="space-y-2">
          {gradeVisible.map((row) => (
            <div key={row.ingredient_id} className="flex flex-col sm:flex-row sm:items-center gap-3 bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-black px-2 py-1 rounded-lg ${COLOR[row.status] || COLOR.Check}`}>
                    {STATUS_LABEL[row.status] || row.status}
                  </span>
                  <span className="font-bold text-zinc-100 truncate">{row.name}</span>
                </div>
                     <p className="text-xs text-zinc-400 mt-1">{itemReasonsLine(row)}</p>
                {row.measured_from && (
                  <p className="text-xs text-amber-200/90 mt-1">
                    Хэмжсэн: {monthDay(row.measured_from)} – {monthDay(row.measured_until || row.measured_from)}
                  </p>
                )}
                <p className="text-xs text-zinc-500 mt-1">
                  {itemPurchaseLine(row)}
                </p>
                {guideBlock(row)}
              </div>
              {row.owner_confirmed ? confirmControl(row) : (
                <>
                  {actionButton(row)}
                  {confirmControl(row)}
                </>
              )}
            </div>
          ))}
          </div>
          <Pagination page={gradePager.page} totalPages={gradePager.totalPages} total={gradePager.total} onPage={gradePager.setPage} />
        </>
        )}
      </div>

      <StretchGaps rows={liveAnalytics?.stretch_gaps} singleDay={periodStart === periodEnd} />

      {lockedRows.length > 0 && (
        <details className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <summary className="text-sm font-bold text-zinc-300 cursor-pointer">
            Зөвхөн хуучин тооллогоор засна ({lockedRows.length})
          </summary>
          <p className="text-xs text-zinc-400 mt-2">
            Тооллогын өдөр өнгөрсөн тул одоо тоолох нь энэ сарыг засахгүй. Цаас эсвэл Excel дээр тухайн өдрийн тооллого байвал "Бөөнөөр Импортлох" хэсгийн "Агуулахын Босоо Тооллого"-оор тэр огноогоор оруулна уу.
          </p>
          <div className="space-y-2 mt-2">
            {lockedPager.pageItems.map((row) => (
              <div key={row.ingredient_id} className="flex flex-col sm:flex-row sm:items-center gap-3 border border-zinc-800 rounded-xl p-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-black px-2 py-1 rounded-lg ${COLOR[row.status] || COLOR.Check}`}>
                      {STATUS_LABEL[row.status] || row.status}
                    </span>
                    <span className="font-bold text-zinc-100 truncate">{row.name}</span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{(row.reasons || []).join(". ")}</p>
                  {guideBlock(row)}
                  <p className="text-xs text-zinc-500 mt-1">{itemPurchaseLine({ ...row, measured_from: null, gap_money: null })}</p>
                </div>
                {confirmControl(row)}
              </div>
            ))}
          </div>
          <div className="mt-2">
            <Pagination page={lockedPager.page} totalPages={lockedPager.totalPages} total={lockedPager.total} onPage={lockedPager.setPage} />
          </div>
        </details>
      )}

      {dialogs}
    </section>
  );
}
