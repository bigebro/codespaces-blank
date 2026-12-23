"use client";

import { useEffect, useRef, useState } from "react";
import { addDaysStr, mondayOf, ubDay, ubDayEndIso, ubDayStartIso, type RangeMode } from "@/lib/ubDate";
import { supabase } from "@/lib/supabase";
import type { BetweenRow, BetweenSummary } from "@/lib/betweenCounts";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import TaxModeSwitch from "./TaxModeSwitch";

type Gap = { name?: string; unit?: string; qty?: number; money?: number | null; ingredientId?: string | null };
type GapView = { name: string; unit: string; qty: number; money: number | null; pct?: number | null };

/** «Тоолсон: 97% (512,137 ₮) · Жороор: 3% (15,080 ₮)». Нийт 0 бол хувь харуулахгүй; хувь нь 100%-д нийлнэ. */
export function cogsShareLine(counted: unknown, recipe: unknown) {
  const a = Math.round(Number(counted) || 0);
  const b = Math.round(Number(recipe) || 0);
  const total = a + b;
  const fmt = (n: number) => n.toLocaleString("mn-MN") + " ₮";
  if (!(total > 0)) return "Тоолсон: " + fmt(a) + " · Жороор: " + fmt(b);
  const aPct = Math.round((a / total) * 100);
  return "Тоолсон: " + aPct + "% (" + fmt(a) + ") · Жороор: " + (100 - aPct) + "% (" + fmt(b) + ")";
}

const money = (v: unknown) => {
  const n = Number(v);
  return v === null || v === undefined || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("mn-MN") + " ₮";
};

function gapSignLabel(v: number | null) {
  if (v === null || !Number.isFinite(v)) return "—";
  const rounded = Math.round(v);
  if (rounded === 0) return "0 ₮";
  const dir = rounded > 0 ? "дутуу" : "илүү";
  return Math.abs(rounded).toLocaleString("mn-MN") + " ₮ " + dir;
}

/** Тоо хэмжээ чиглэлийн үггүй (340 гр). Чиглэлийг ₮-ийн ард л харуулна. */
function gapQtyAbs(qty: number, unit: string) {
  const rounded = Math.round(qty * 100) / 100;
  if (!Number.isFinite(rounded) || rounded === 0) return "—";
  return Math.abs(rounded).toLocaleString() + (unit ? " " + unit : "");
}

const num = (v: unknown) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};

/** Зөрүү ÷ тоолсон бодит зарцуулалт × 100 (нэг төрлийн нэгж/₮). Хуваагч 0 буюу сөрөг бол null. */
function lossPct(gap: unknown, actual: unknown) {
  const g = num(gap);
  const a = num(actual);
  return g === null || a === null || !(a > 0) ? null : (g / a) * 100;
}

function lossPctLabel(pct: number | null | undefined) {
  return pct === null || pct === undefined || !Number.isFinite(pct) ? "—" : Math.abs(pct).toFixed(1) + "%";
}

function periodLabel(mode: RangeMode | undefined, start: string, end: string) {
  if (!start) return "—";
  if (mode === "day") return start;
  if (mode === "week") return "7 хоног: " + start + " – " + end;
  if (mode === "month") return start.slice(0, 4) + " оны " + Number(start.slice(5, 7)) + " сар";
  if (mode === "year") return start.slice(0, 4) + " он";
  return start + " – " + end;
}

/** Тайлбаргүй зөрүүг түүхий эдээр нэгтгээд ₮-ийн нөлөөгөөр эрэмбэлнэ (тооцоолсон утгыг л нэмнэ). */
function topGaps(rows: Gap[] | null | undefined, limit = 5) {
  const byName = new Map<string, { name: string; unit: string; qty: number; money: number | null }>();
  for (const row of rows || []) {
    const name = String(row?.name || "").trim() || "—";
    const unit = String(row?.unit || "");
    const key = name + "|" + unit;
    const prev = byName.get(key) || { name, unit, qty: 0, money: null };
    prev.qty += Number(row?.qty) || 0;
    if (row?.money !== null && row?.money !== undefined && Number.isFinite(Number(row.money))) {
      prev.money = (prev.money || 0) + Number(row.money);
    }
    byName.set(key, prev);
  }
  return [...byName.values()].sort((a, b) => Math.abs(b.money || 0) - Math.abs(a.money || 0)).slice(0, limit);
}

/** Эзний 1 дэлгэцийн товч тайлан: уулзалтад харуулах, дэлгэцийн зураг авахад зориулсан. Шинэ санхүүгийн тооцоо хийхгүй. */
export default function OwnerSummary({
  cafeName,
  startDate,
  endDate,
  rangeMode,
  liveAnalytics,
  ready,
  loading,
  onThisWeek,
  onLastWeek,
  onThisMonth,
  onClose,
  onTaxChanged,
}: {
  cafeName: string;
  startDate: string;
  endDate: string;
  rangeMode?: RangeMode;
  liveAnalytics: any;
  ready: boolean;
  loading: boolean;
  onThisWeek: () => void;
  onLastWeek: () => void;
  onThisMonth: () => void;
  onClose: () => void;
  onTaxChanged?: () => Promise<void> | void;
}) {
  const ladder = liveAnalytics?.financial_ladder || {};
  const todayUb = ubDay(new Date());
  const thisMonday = mondayOf(todayUb);
  const lastMonday = addDaysStr(thisMonday, -7);
  const isThisWeek = rangeMode === "week" && startDate === thisMonday;
  const isLastWeek = rangeMode === "week" && startDate === lastMonday;
  // Нээхэд «Энэ 7 хоног» дээр борлуулалт 0 байвал «Өнгөрсөн 7 хоног»-т борлуулалт байгаа эсэхийг нэг удаа шалгана.
  const autoLastWeek = useRef<"pending" | "done">("pending");
  const userPicked = useRef(false);
  useEffect(() => {
    if (autoLastWeek.current === "done" || !ready || loading) return;
    if (!isThisWeek || Number(ladder.revenue || 0) > 0) {
      autoLastWeek.current = "done";
      return;
    }
    if (!cafeName) return;
    autoLastWeek.current = "done";
    (async () => {
      const { data, error } = await supabase
        .from("sales_logs")
        .select("quantity_sold, total_revenue")
        .eq("client_id", cafeName.trim())
        .gte("date", ubDayStartIso(lastMonday))
        .lte("date", ubDayEndIso(addDaysStr(lastMonday, 6)))
        .or("quantity_sold.gt.0,total_revenue.gt.0")
        .limit(1);
      // Гараар өөр хугацаа сонгосон бол автоматаар солихгүй.
      if (!error && Array.isArray(data) && data.length > 0 && autoLastWeek.current === "done" && !userPicked.current) onLastWeek();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, loading, isThisWeek, ladder.revenue, cafeName]);
  const loggedWasteTotal =
    (Number(liveAnalytics?.total_logged_spoilage) || 0) +
    (Number(liveAnalytics?.total_logged_spill) || 0) +
    (Number(liveAnalytics?.total_logged_testing) || 0) +
    (Number(liveAnalytics?.total_logged_staff_meal) || 0) +
    (Number(liveAnalytics?.total_logged_other) || 0);
  const hasRevenue = Number(ladder.revenue || 0) > 0;
  const show = ready && !loading;
  const eventGaps = topGaps(liveAnalytics?.unexplained_gaps);

  // Санхүүгийн хуудастай ижил: өртөг = est_cogs (тоолсон бодит + жороор тооцсон).
  const actualCogs = Number(ladder.actual_cogs || 0);
  const unverifiedTheo = Number(ladder.unverified_theo || 0);
  const cogs = ladder.est_cogs ?? actualCogs + unverifiedTheo;
  const cogsBreakdown = !show ? null : cogsShareLine(actualCogs, unverifiedTheo);

  // Жоргүй зарагдсан POS бүтээгдэхүүнүүд
  const unmatchedNames: string[] = Array.isArray(ladder.unmatched_sales_names)
    ? ladder.unmatched_sales_names.map((n: unknown) => String(n || "").trim()).filter(Boolean)
    : [];
  const [showUnmatched, setShowUnmatched] = useState(false);
  const unmatchedPage = usePagination(unmatchedNames, 6);

  // Санхүүгийн хуудасны 4-р алхамтай яг ижил хувь тэнцүүлсэн үйл ажиллагааны зардал
  const opexValue = Number(ladder.opex ?? ladder.adjusted_opex ?? 0);
  const opexDisplay = !show ? "—" : opexValue === 0 ? "Оруулаагүй" : money(opexValue);
  const opexDays = Number(ladder.opex_days);
  const opexSub = show && opexValue > 0 && Number.isFinite(opexDays) && opexDays > 0 ? Math.round(opexDays) + " хоног" : null;

  // Ашиг бүрэн бус эсэхийг сануулах: жоргүй бараа ба/эсвэл ороогүй урсгал зардал.
  const missingRecipeCount = unmatchedNames.length;
  const proratedOpex = opexValue;
  const totalRevenue = Number(ladder.revenue || 0);
  const rawPct = ladder.missing_recipe_revenue_pct;
  const missingRecipeRevenuePct = rawPct === null || rawPct === undefined || !Number.isFinite(Number(rawPct)) || !(totalRevenue > 0) ? null : Number(rawPct);
  const pctText =
    missingRecipeRevenuePct === null
      ? ""
      : " (орлогын " + (missingRecipeRevenuePct < 1 ? missingRecipeRevenuePct.toFixed(1) : String(Math.round(missingRecipeRevenuePct))) + "%)";
  const incompleteNotice = !show
    ? null
    : missingRecipeCount > 0 && proratedOpex === 0
      ? missingRecipeCount + " барааны жор ороогүй" + pctText + " · Урсгал зардал ороогүй — ашиг бүрэн бус"
      : missingRecipeCount > 0
        ? missingRecipeCount + " барааны жор ороогүй" + pctText + " — ашиг бүрэн бус"
        : proratedOpex === 0
          ? "Урсгал зардал ороогүй — цэвэр ашиг бүрэн бус"
          : null;
  const grossApprox = show && missingRecipeCount > 0 ? "~" : "";
  const netApprox = show && (missingRecipeCount > 0 || proratedOpex === 0) ? "~" : "";

  // «Тайлбаргүй зөрүү» жагсаалтын мөрүүдийн ₮ нийлбэр (үнэгүй мөрийг оруулахгүй).
  const gapRows: Gap[] = Array.isArray(liveAnalytics?.unexplained_gaps) ? liveAnalytics.unexplained_gaps : [];
  const pricedGaps = gapRows.filter((row) => row?.money !== null && row?.money !== undefined && Number.isFinite(Number(row.money)));
  const gapTotal = gapRows.length === 0 ? 0 : pricedGaps.length ? pricedGaps.reduce((sum, row) => sum + Number(row.money), 0) : null;

  // unexplained_gaps хоосон бол BetweenCounts-тай ижил /api/inventory/between-counts-аас эхний ба сүүлийн тооллогын зөрүүг уншина (зөвхөн унших).
  // Баталгаажсан тооллоготой бараа байвал «Шаталсан Тайлан»-тай ижил эх сурвалж: grades (Verified) + total_unexplained_waste.
  const verifiedCount = Number(ladder.verified_count || 0);
  const gradeRows: any[] = Array.isArray(liveAnalytics?.grades) ? liveAnalytics.grades : [];
  const useVerifiedGrades = show && verifiedCount > 0 && gradeRows.some((g) => g?.status === "Verified" && g?.unexplained_money !== undefined);
  const verifiedGapRows = gradeRows
    .filter((g) => g?.status === "Verified" && g?.unexplained_money !== null && g?.unexplained_money !== undefined && Number(g.unexplained_money) !== 0)
    .map((g) => ({
      name: String(g.name || "").trim() || "—",
      unit: String(g.unit || ""),
      qty: Number(g.unexplained_qty) || 0,
      money: Number(g.unexplained_money) || 0,
      // Барааны тайлбаргүй зөрүү ÷ тухайн барааны тоолсон бодит зарцуулалт.
      pct: lossPct(g.unexplained_qty, g.actual_qty),
    }))
    .sort((a, b) => Math.abs(b.money) - Math.abs(a.money));
  const verifiedGapTotal = Number(liveAnalytics?.total_unexplained_waste) || 0;

  // Баталгаажсан бараа байхгүй, unexplained_gaps хоосон бол BetweenCounts-аас эхний ба сүүлийн тооллогын зөрүүг уншина (зөвхөн унших).
  const useFallback = show && !useVerifiedGrades && gapRows.length === 0;
  const [between, setBetween] = useState<{ rows: BetweenRow[]; summary: BetweenSummary | null } | null>(null);
  const [betweenLoading, setBetweenLoading] = useState(false);
  useEffect(() => {
    if (!useFallback) return;
    let cancelled = false;
    setBetweenLoading(true);
    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const query = new URLSearchParams();
        if (startDate) query.set("from", startDate);
        if (endDate) query.set("to", endDate);
        query.set("span", "first_to_last");
        const res = await fetch("/api/inventory/between-counts" + (query.toString() ? "?" + query.toString() : ""), {
          headers: { Authorization: "Bearer " + (sessionData.session?.access_token || "") },
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(json.rows)) throw new Error(json.error || "Тооцоо ачааллагдсангүй.");
        if (!cancelled) setBetween({ rows: json.rows, summary: json.summary || null });
      } catch {
        if (!cancelled) setBetween(null);
      } finally {
        if (!cancelled) setBetweenLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [useFallback, startDate, endDate, liveAnalytics]);

  const betweenRows = (between?.rows || [])
    .filter((row) => row.countsAvailable >= 2 && row.unexplainedGap != null && Number.isFinite(Number(row.unexplainedGap)) && Number(row.unexplainedGap) !== 0)
    .map((row) => ({
      name: String(row.name || "").trim() || "—",
      unit: String(row.unit || ""),
      qty: Number(row.unexplainedGap) || 0,
      money: row.gapMoney != null && Number.isFinite(Number(row.gapMoney)) ? Number(row.gapMoney) : null,
      pct: lossPct(row.unexplainedGap, row.actualUsage),
    }))
    .sort((a, b) => Math.abs(b.money || 0) - Math.abs(a.money || 0));
  const betweenSummary = between?.summary || null;
  const betweenTotal = betweenSummary && betweenSummary.pricedItems > 0 ? Number(betweenSummary.gapMoney) || 0 : betweenRows.length === 0 && between ? 0 : null;
  // Ээлжийн бүртгэлээс ирсэн зөрүү: тухайн барааны grades.actual_qty-тай (ingredientId эсвэл нэрээр) харьцуулна.
  const eventGapRows: GapView[] = eventGaps.map((g) => {
    const ids = new Set(gapRows.filter((row) => String(row?.name || "").trim() === g.name && row?.ingredientId).map((row) => String(row.ingredientId)));
    const grade = gradeRows.find((row) => ids.has(String(row?.ingredient_id))) || gradeRows.find((row) => String(row?.name || "").trim() === g.name);
    return { ...g, pct: grade ? lossPct(g.qty, grade.actual_qty) : null };
  });
  const gaps: GapView[] = useVerifiedGrades ? verifiedGapRows : useFallback ? betweenRows : eventGapRows;

  // Нийт хувь = тайлбаргүй зөрүү ₮ ÷ тоолсон (баталгаажсан) орцын бодит өртөг ₮. Зөвхөн тоолсон бараагаар.
  const positiveSum = (values: unknown[]) => values.reduce<number>((sum, v) => sum + Math.max(0, num(v) || 0), 0);
  const countedCost = useVerifiedGrades
    ? positiveSum(gradeRows.filter((g) => g?.status === "Verified").map((g) => g?.actual_money))
    : useFallback
      ? positiveSum((between?.rows || []).filter((row) => row.countsAvailable >= 2 && row.gapMoney != null).map((row) => row.actualMoney))
      : positiveSum(
          gradeRows
            .filter((g) => g?.status === "Verified" || gapRows.some((row) => row?.ingredientId && String(row.ingredientId) === String(g?.ingredient_id)))
            .map((g) => g?.actual_money),
        );
  const shownTotal = useVerifiedGrades ? verifiedGapTotal : useFallback ? betweenTotal : gapTotal;
  const overallLossPct = lossPct(shownTotal, countedCost);
  const gapPager = usePagination(gaps, 5);

  // Шар «Шалгах» (status "Check") бараа: баталгаажсан нийлбэрт ороогүй. Тайлбаргүй зөрүү = gap_qty − бүртгэсэн хаягдал (тэмдэгтэй, gradeGuide-тай ижил).
  const reviewRows = (useVerifiedGrades ? gradeRows.filter((g) => g?.status === "Check") : [])
    .map((g) => {
      const gap = num(g.gap_qty);
      const logged = [g.waste_spoilage, g.waste_spill, g.waste_testing, g.waste_staff_meal, g.waste_other].reduce<number>((sum, v) => sum + (num(v) || 0), 0);
      const unexpl = num(g.unexplained_qty) ?? (gap === null ? null : gap - logged);
      const surplus = unexpl !== null && unexpl < 0;
      const price = num(g.unit_price) ?? num(g.price);
      const moneyAbs = num(g.unexplained_money) ?? (unexpl !== null && price !== null ? unexpl * price : null);
      return {
        name: String(g.name || "").trim() || "—",
        unit: String(g.unit || ""),
        qty: unexpl,
        surplus,
        money: moneyAbs === null ? null : Math.abs(moneyAbs),
        pct: unexpl === null ? null : surplus ? lossPct(Math.abs(unexpl), g.theoretical_qty) : lossPct(unexpl, g.actual_qty),
      };
    })
    .sort((a, b) => (b.money || 0) - (a.money || 0));
  const reviewPager = usePagination(reviewRows, 5);

  const stats: { label: string; value: string; sub?: string | null; muted?: boolean; key: string }[] = [
    { key: "revenue", label: "Нийт орлого", value: show ? money(ladder.revenue) : "—" },
    { key: "cogs", label: "Өртөг (түүхий эд)", value: show ? money(cogs) : "—", sub: cogsBreakdown },
    { key: "gross", label: "Нийт ашиг", value: show ? grossApprox + money(ladder.gross_profit) : "—", sub: show && Number(ladder.estimated_vat_10pct) > 0 ? "НӨАТ 10% хассан" : null },
    { key: "gross_margin", label: "Нийт ашгийн хувь", value: show && hasRevenue ? String(ladder.gross_margin || "—") : "—" },
    { key: "opex", label: "Үйл ажиллагааны зардал", value: opexDisplay, sub: opexSub, muted: show && opexValue === 0 },
    {
      key: "net",
      label: "Цэвэр ашиг",
      value: show ? netApprox + money(ladder.net_profit) : "—",
      sub: show && hasRevenue
        ? Number(ladder.estimated_vat_10pct) > 0 && Number(ladder.tax) > 0
          ? "НӨАТ ба татвар хассан"
          : Number(ladder.estimated_vat_10pct) > 0
            ? "НӨАТ 10% хассан"
            : Number(ladder.tax) > 0
              ? Number(ladder.tax_pct) === 10
                ? "10% татвар хассан"
                : "1% татвар хассан"
              : "Татвар тооцоогүй"
        : null,
    },
    { key: "net_margin", label: "Цэвэр ашгийн хувь", value: show && hasRevenue ? String(ladder.net_margin || "—") : "—" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[95vh] overflow-y-auto overflow-x-hidden bg-zinc-950 border border-zinc-800 rounded-3xl p-4 sm:p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Товч тайлан</p>
            <h2 className="text-xl font-black text-white truncate">{cafeName || "—"}</h2>
                      <p className="text-sm text-zinc-400">
              {periodLabel(rangeMode, startDate, endDate)}
              {show && Number(ladder.sales_day_count) > 0 && ladder.sales_first_day && ladder.sales_last_day
                ? ` (борлуулалт: ${
                    Number(ladder.sales_day_count) === 1
                      ? String(ladder.sales_first_day).slice(5)
                      : String(ladder.sales_first_day).slice(5) + " – " + String(ladder.sales_last_day).slice(5)
                  } (${Number(ladder.sales_day_count)} өдөр))`
                : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 min-h-[40px] bg-zinc-900 border border-zinc-800 text-zinc-300 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer">
            Хаах
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              userPicked.current = true;
              onThisWeek();
            }}
            className={"flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer " + (isThisWeek ? "bg-white text-zinc-950" : "bg-zinc-900 text-zinc-300 border border-zinc-800")}
          >
            Энэ 7 хоног
          </button>
          <button
            type="button"
            onClick={() => {
              userPicked.current = true;
              onLastWeek();
            }}
            className={"flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer " + (isLastWeek ? "bg-white text-zinc-950" : "bg-zinc-900 text-zinc-300 border border-zinc-800")}
          >
            Өнгөрсөн 7 хоног
          </button>
          <button
            type="button"
            onClick={() => {
              userPicked.current = true;
              onThisMonth();
            }}
            className={"flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer " + (rangeMode === "month" ? "bg-white text-zinc-950" : "bg-zinc-900 text-zinc-300 border border-zinc-800")}
          >
            Энэ сар
          </button>
        </div>

        {onTaxChanged ? (
          <TaxModeSwitch
            clientId={cafeName}
            currentMode={String(ladder.tax_mode || "auto")}
            onChanged={onTaxChanged}
            compact
          />
        ) : null}

        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="flex items-center justify-center gap-2.5 py-2 text-sm font-bold text-zinc-300">
              <span className="h-4 w-4 rounded-full border-2 border-zinc-600 border-t-white animate-spin" />
              <span>Тооцоолж байна...</span>
            </div>
            <div className="grid grid-cols-2 gap-2 animate-pulse">
              {stats.map((s, i) => (
                <div key={s.key} className={"min-w-0 bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 sm:p-3 " + (i === 0 ? "col-span-2" : "")}>
                  <p className="text-xs text-zinc-500 font-bold">{s.label}</p>
                  <div className={(i === 0 ? "h-7 w-36" : "h-5 w-24") + " bg-zinc-800 rounded-lg mt-2"} />
                </div>
              ))}
            </div>
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2.5 animate-pulse">
              <div className="flex justify-between gap-2">
                <p className="text-sm font-black text-zinc-400">Тайлбаргүй зөрүү</p>
                <div className="h-4 w-20 bg-zinc-800 rounded-lg" />
              </div>
              <div className="h-4 w-full bg-zinc-800 rounded-lg" />
              <div className="h-4 w-4/5 bg-zinc-800 rounded-lg" />
            </div>
          </div>
        ) : (
          <>
            {incompleteNotice && (
              <div className="rounded-xl bg-amber-950/40 border border-amber-800/70 px-3 py-2">
                <p className="text-xs font-bold text-amber-200 leading-snug break-words">{incompleteNotice}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {stats.map((s, i) => (
                <div key={s.key} className={"min-w-0 bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 sm:p-3 " + (i === 0 ? "col-span-2" : "")}>
                  <p className="text-xs text-zinc-400 font-bold">{s.label}</p>
                  <p className={(i === 0 ? "text-xl sm:text-2xl" : "text-base sm:text-lg") + " font-black mt-0.5 tabular-nums break-words " + (s.muted ? "text-zinc-500" : "text-white")}>
                    {s.value}
                  </p>
                  {s.sub && <p className="text-[11px] text-zinc-500 mt-1 leading-snug break-words">{s.sub}</p>}
                  {s.key === "cogs" && show && unmatchedNames.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowUnmatched((v) => !v)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-950/70 border border-amber-800/70 px-2 py-0.5 text-[11px] font-bold text-amber-200 hover:bg-amber-900/60 cursor-pointer"
                    >
                      <span>{unmatchedNames.length} бүтээгдэхүүн жоргүй</span>
                    </button>
                  )}
                </div>
              ))}
            </div>

            {show && showUnmatched && unmatchedNames.length > 0 && (
              <div className="bg-amber-950/25 border border-amber-900/60 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-amber-200">Жоргүй бүтээгдэхүүнүүд ({unmatchedNames.length})</p>
                  <button
                    type="button"
                    onClick={() => setShowUnmatched(false)}
                    className="text-[11px] font-bold text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Нуух
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400">Эдгээр бүтээгдэхүүнд жор бүртгэгдээгүй тул онолын өртөгт ороогүй.</p>
                <div className="divide-y divide-zinc-800/80">
                  {unmatchedPage.pageItems.map((name, idx) => (
                    <div key={name + idx} className="py-1.5 text-xs text-zinc-200 break-words">
                      {(unmatchedPage.page - 1) * 6 + idx + 1}. {name}
                    </div>
                  ))}
                </div>
                <Pagination page={unmatchedPage.page} totalPages={unmatchedPage.totalPages} total={unmatchedNames.length} unit="цэс" onPage={unmatchedPage.setPage} />
              </div>
            )}

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
              <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                <p className="text-sm font-black text-white">
                  Тайлбаргүй зөрүү
                  {useVerifiedGrades && <span className="ml-1 text-xs font-normal text-zinc-500">(зөвхөн баталгаажсан {verifiedCount} бараагаар)</span>}
                  {useFallback && gaps.length > 0 && <span className="ml-1 text-xs font-normal text-zinc-500">(эхний ба сүүлийн тооллогоор)</span>}
                </p>
                <p className="text-sm font-black text-amber-200 tabular-nums">
                  {show ? (useFallback && betweenLoading ? "…" : gapSignLabel(shownTotal)) : "—"}
                  {show && !(useFallback && betweenLoading) && shownTotal !== null && (
                    <span className="ml-1 text-xs font-normal text-zinc-400">· Орцын {lossPctLabel(overallLossPct)}</span>
                  )}
                </p>
              </div>
              {show && (
                <p className="text-[11px] text-zinc-500 leading-snug break-words">
                  Бүртгэгдсэн хаягдал: {money(loggedWasteTotal)} · Нийт алдагдал: {money(loggedWasteTotal + Math.max(0, Number(shownTotal) || 0))}{" "}
                    (орцын {lossPctLabel(lossPct(loggedWasteTotal + Math.max(0, Number(shownTotal) || 0), countedCost))})
                </p>
              )}
              {!show ? (
                <p className="text-xs text-zinc-500">—</p>
              ) : useFallback && betweenLoading ? (
                <p className="text-xs text-zinc-500">Тооцоолж байна...</p>
              ) : gaps.length === 0 ? (
                <p className="text-xs text-zinc-400">Энэ хугацаанд тайлбаргүй зөрүү алга.</p>
              ) : (
                <>
                  {gapPager.pageItems.map((g, i) => (
                    <div key={g.name + g.unit} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-sm border-t border-zinc-800 pt-1.5">
                      <span className="min-w-0 break-words text-zinc-200">
                        {(gapPager.page - 1) * 5 + i + 1}. {g.name}
                      </span>
                      <span className="shrink-0 ml-auto text-zinc-300 tabular-nums">
                        {gapQtyAbs(g.qty, g.unit)} ({lossPctLabel(g.pct)}) · {gapSignLabel(g.money)}
                      </span>
                    </div>
                  ))}
                  <Pagination page={gapPager.page} totalPages={gapPager.totalPages} total={gaps.length} unit="бараа" onPage={gapPager.setPage} />
                </>
              )}
              {show && reviewRows.length > 0 && (
                <div className="border-t border-zinc-800 pt-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <p className="text-xs font-bold text-amber-300">Шалгах {reviewRows.length} бараа (тайланд ороогүй)</p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setTimeout(() => document.getElementById("data-grade-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                      }}
                      className="text-xs font-bold text-zinc-300 underline underline-offset-2 cursor-pointer"
                    >
                      Өгөгдлийн итгэл →
                    </button>
                  </div>
                  {reviewPager.pageItems.map((r) => (
                    <div key={r.name + r.unit} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-sm">
                      <span className="min-w-0 break-words text-zinc-200">{r.name} —</span>
                      <span className={"shrink-0 ml-auto tabular-nums " + (r.surplus ? "text-sky-300" : "text-amber-300")}>
                        {r.qty === null ? "—" : gapQtyAbs(r.qty, r.unit)} ({lossPctLabel(r.pct)}) ·{" "}
                        {r.money === null ? "—" : Math.round(r.money).toLocaleString("mn-MN") + " ₮"}
                        {r.qty === null || Math.round(r.qty * 100) === 0 ? "" : r.surplus ? " илүүдэл" : " дутуу"}
                      </span>
                    </div>
                  ))}
                  <Pagination page={reviewPager.page} totalPages={reviewPager.totalPages} total={reviewRows.length} unit="бараа" onPage={reviewPager.setPage} />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
