"use client";

import { useEffect, useState } from "react";
import type { RangeMode } from "@/lib/ubDate";
import { supabase } from "@/lib/supabase";
import type { BetweenRow, BetweenSummary } from "@/lib/betweenCounts";

type Gap = { name?: string; unit?: string; qty?: number; money?: number | null };

const money = (v: unknown) => {
  const n = Number(v);
  return v === null || v === undefined || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("mn-MN") + " ₮";
};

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
  onThisMonth,
  onClose,
}: {
  cafeName: string;
  startDate: string;
  endDate: string;
  rangeMode?: RangeMode;
  liveAnalytics: any;
  ready: boolean;
  loading: boolean;
  onThisWeek: () => void;
  onThisMonth: () => void;
  onClose: () => void;
}) {
  const ladder = liveAnalytics?.financial_ladder || {};
  const hasRevenue = Number(ladder.revenue || 0) > 0;
  const show = ready && !loading;
  const eventGaps = topGaps(liveAnalytics?.unexplained_gaps);
  // Санхүүгийн хуудастай ижил: өртөг = est_cogs (баталгаажсан бодит + дутуу, шалгах барааны онолын).
  const cogs = ladder.est_cogs ?? (Number(ladder.actual_cogs || 0) + Number(ladder.unverified_theo || 0));
  // «Тайлбаргүй зөрүү» жагсаалтын мөрүүдийн ₮ нийлбэр (үнэгүй мөрийг оруулахгүй).
  const gapRows: Gap[] = Array.isArray(liveAnalytics?.unexplained_gaps) ? liveAnalytics.unexplained_gaps : [];
  const pricedGaps = gapRows.filter((row) => row?.money !== null && row?.money !== undefined && Number.isFinite(Number(row.money)));
  const gapTotal = gapRows.length === 0 ? 0 : pricedGaps.length ? pricedGaps.reduce((sum, row) => sum + Number(row.money), 0) : null;
  // unexplained_gaps хоосон бол BetweenCounts-тай ижил /api/inventory/between-counts-аас эхний ба сүүлийн тооллогын зөрүүг уншина (зөвхөн унших).
  const useFallback = show && gapRows.length === 0;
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
    }))
    .sort((a, b) => Math.abs(b.money || 0) - Math.abs(a.money || 0));
  const betweenSummary = between?.summary || null;
  const betweenTotal = betweenSummary && betweenSummary.pricedItems > 0 ? Number(betweenSummary.gapMoney) || 0 : betweenRows.length === 0 && between ? 0 : null;
  const gaps = useFallback ? betweenRows.slice(0, 5) : eventGaps;
  const shownTotal = useFallback ? betweenTotal : gapTotal;
  const signedMoney = (v: number | null) => {
    if (v === null || !Number.isFinite(v)) return "—";
    const rounded = Math.round(v);
    return (rounded > 0 ? "+" : "") + rounded.toLocaleString("mn-MN") + " ₮";
  };
  const stats: { label: string; value: string }[] = [
    { label: "Нийт орлого", value: show ? money(ladder.revenue) : "—" },
    { label: "Өртөг (түүхий эд)", value: show ? money(cogs) : "—" },
    { label: "Нийт ашиг", value: show ? money(ladder.gross_profit) : "—" },
    { label: "Нийт ашгийн хувь", value: show && hasRevenue ? String(ladder.gross_margin || "—") : "—" },
    { label: "Цэвэр ашиг", value: show ? money(ladder.net_profit) : "—" },
    { label: "Цэвэр ашгийн хувь", value: show && hasRevenue ? String(ladder.net_margin || "—") : "—" },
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
            <p className="text-sm text-zinc-400">{periodLabel(rangeMode, startDate, endDate)}</p>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 min-h-[40px] bg-zinc-900 border border-zinc-800 text-zinc-300 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer">
            Хаах
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onThisWeek}
            className={"flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer " + (rangeMode === "week" ? "bg-white text-zinc-950" : "bg-zinc-900 text-zinc-300 border border-zinc-800")}
          >
            Энэ 7 хоног
          </button>
          <button
            type="button"
            onClick={onThisMonth}
            className={"flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer " + (rangeMode === "month" ? "bg-white text-zinc-950" : "bg-zinc-900 text-zinc-300 border border-zinc-800")}
          >
            Энэ сар
          </button>
        </div>

             {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="flex items-center justify-center gap-2.5 py-2 text-sm font-bold text-zinc-300">
              <span className="h-4 w-4 rounded-full border-2 border-zinc-600 border-t-white animate-spin" />
              <span>Тооцоолж байна...</span>
            </div>
            <div className="grid grid-cols-2 gap-2 animate-pulse">
              {stats.map((s, i) => (
                <div key={s.label} className={"min-w-0 bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 sm:p-3 " + (i === 0 ? "col-span-2" : "")}>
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
            <div className="grid grid-cols-2 gap-2">
              {stats.map((s, i) => (
                <div key={s.label} className={"min-w-0 bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 sm:p-3 " + (i === 0 ? "col-span-2" : "")}>
                  <p className="text-xs text-zinc-400 font-bold">{s.label}</p>
                  <p className={(i === 0 ? "text-xl sm:text-2xl" : "text-base sm:text-lg") + " font-black text-white mt-0.5 tabular-nums break-words"}>{s.value}</p>
                </div>
              ))}
            </div>

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
              <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                <p className="text-sm font-black text-white">
                  Тайлбаргүй зөрүү
                  {useFallback && gaps.length > 0 && <span className="ml-1 text-xs font-normal text-zinc-500">(эхний ба сүүлийн тооллогоор)</span>}
                </p>
                <p className="text-sm font-black text-amber-200 tabular-nums">{show ? (useFallback ? (betweenLoading ? "…" : signedMoney(shownTotal)) : money(shownTotal)) : "—"}</p>
              </div>
              {!show ? (
                <p className="text-xs text-zinc-500">—</p>
              ) : useFallback && betweenLoading ? (
                <p className="text-xs text-zinc-500">Тооцоолж байна...</p>
              ) : gaps.length === 0 ? (
                <p className="text-xs text-zinc-400">Энэ хугацаанд тайлбаргүй зөрүү алга.</p>
              ) : (
                gaps.map((g, i) => (
                  <div key={g.name + g.unit} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-sm border-t border-zinc-800 pt-1.5">
                    <span className="min-w-0 break-words text-zinc-200">
                      {i + 1}. {g.name}
                    </span>
                    <span className="shrink-0 ml-auto text-zinc-300 tabular-nums">
                      {useFallback
                        ? (Math.round(g.qty * 100) / 100 > 0 ? "+" : "") + (Math.round(g.qty * 100) / 100).toLocaleString() + (g.unit ? " " + g.unit : "")
                        : g.qty
                          ? Math.round(g.qty * 100) / 100 + (g.unit ? " " + g.unit : "")
                          : "—"}{" "}
                      · {useFallback ? signedMoney(g.money) : money(g.money)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
