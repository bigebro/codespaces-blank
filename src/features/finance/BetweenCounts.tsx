"use client";

import React, { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ubDay } from "@/lib/ubDate";
import { displayUnit } from "@/lib/shiftCycle";
import { BETWEEN_COUNTS_NOTE, BETWEEN_COUNTS_TITLE, type BetweenRow, type BetweenSummary } from "@/lib/betweenCounts";
import ErrorActions from "../../components/ErrorActions";
import ListSearch, { Pagination, usePagination } from "@/components/shared/ListSearch";

const BETWEEN_CAP = 8;

const COLOR: Record<string, string> = {
  Verified: "bg-emerald-500/15 text-emerald-300",
  Check: "bg-amber-500/15 text-amber-300",
};

function monthDay(value: string | null) {
  if (!value) return "—";
  return ubDay(value).slice(5);
}

function qty(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return (Math.round(value * 100) / 100).toLocaleString();
}

function signedQty(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? "+" : ""}${rounded.toLocaleString()}`;
}

function money(value: number | null, signed = false) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return `${signed && rounded > 0 ? "+" : ""}${rounded.toLocaleString()}₮`;
}

export default function BetweenCounts({
  refreshKey,
  startDate,
  endDate,
}: {
  refreshKey?: unknown;
  startDate?: string;
  endDate?: string;
}) {
  const [data, setData] = useState<{ rows: BetweenRow[]; summary: BetweenSummary; baselineAt?: string | null } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const query = new URLSearchParams();
        if (startDate) query.set("from", startDate);
        if (endDate) query.set("to", endDate);
        const res = await fetch(`/api/inventory/between-counts${query.toString() ? `?${query}` : ""}`, {
          headers: { Authorization: `Bearer ${sessionData.session?.access_token || ""}` },
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(json.rows)) throw new Error(json.error || "Тооцоо ачааллагдсангүй.");
        if (alive) {
          setData({ rows: json.rows, summary: json.summary, baselineAt: json.baselineAt || null });
          setError("");
        }
      } catch (e: any) {
        if (alive) setError(e?.message || "Тооцоо ачааллагдсангүй.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshKey, startDate, endDate]);

  const measured = (data?.rows || []).filter((row) => row.countsAvailable >= 2);
  // Асуудалтай (Check) мөрүүд эхэндээ: сервер аль хэдийн Check-ийг эхэнд эрэмбэлсэн, энд тогтвортойгоор баталгаажуулна.
  const issueRank = (row: BetweenRow) => (row.status === "Verified" ? 1 : 0);
  const q = query.trim().toLowerCase();
  const filtered = measured
    .filter((row) => !q || String(row.name || "").toLowerCase().includes(q))
    .map((row, i) => ({ row, i }))
    .sort((a, b) => issueRank(a.row) - issueRank(b.row) || a.i - b.i)
    .map((x) => x.row);
  const pager = usePagination(filtered, BETWEEN_CAP, q);
  const visible = pager.pageItems;
  const waiting = (data?.rows || []).filter((row) => row.countsAvailable < 2);
  const summary = data?.summary;
  // Бүртгэсэн хаягдал ₮: үнэтэй, хоёр тооллоготой мөрүүдийн loggedWaste × unitPrice (зөрүүний тооцоог өөрчлөхгүй).
  const loggedWasteMoney = measured
    .filter((row) => row.unitPrice != null && row.loggedWaste != null)
    .reduce((sum, row) => sum + Math.round((Number(row.loggedWaste) || 0) * (Number(row.unitPrice) || 0)), 0);
  const totalLossMoney = loggedWasteMoney + Math.max(0, Number(summary?.lossMoney) || 0);

  return (
    <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div>
        <h3 className="text-base font-black text-white">{BETWEEN_COUNTS_TITLE}</h3>
        <p className="text-sm text-zinc-400 mt-1">{BETWEEN_COUNTS_NOTE}</p>
        <p className="text-xs text-zinc-500 mt-1">
          Хоёр тооллого хоёул сонгосон хугацаанд байх ёстой.
          {data?.baselineAt ? ` Эхлэлийн тооллого: ${monthDay(data.baselineAt)}. Түүнээс өмнөх тооллогыг харьцуулахгүй.` : ""}
        </p>
      </div>
      {error && <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div>}
      {!data && !error && <p className="text-sm text-zinc-400">Ачааллаж байна...</p>}
      {data && summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Хоёр тооллоготой бараа</p>
              <p className="text-lg font-black text-white font-mono">{summary.measuredItems} / {summary.totalItems}</p>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Бодит зарцуулалт, үнэтэй бараа</p>
              <p className="text-lg font-black text-white font-mono">{summary.pricedItems ? money(summary.actualMoney) : "—"}</p>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Тайлбаргүй зөрүү, цэвэр</p>
              <p className={`text-lg font-black font-mono ${summary.gapMoney > 0 ? "text-rose-300" : summary.gapMoney < 0 ? "text-emerald-300" : "text-white"}`}>
                {summary.pricedItems ? money(summary.gapMoney, true) : "—"}
              </p>
              {summary.pricedItems > 0 && (
                <p className="text-xs text-zinc-400 mt-1">
                  Дутсан {money(summary.lossMoney)} · Илүүдсэн {money(Math.abs(summary.surplusMoney))}
                </p>
              )}
              <p className="text-xs text-zinc-400 mt-1">Нийт алдагдал: {money(totalLossMoney)}</p>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Бүртгэсэн хаягдал</p>
              <p className="text-lg font-black text-white font-mono">{money(loggedWasteMoney)}</p>
              {summary.noPriceItems > 0 && (
                <span className="mt-1 inline-flex rounded-full bg-amber-950/70 border border-amber-800/70 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                  Үнэ алга, дүнд ороогүй: {summary.noPriceItems}
                </span>
              )}
            </div>
          </div>

          {measured.length === 0 ? (
            <p className="text-sm text-zinc-400">Сонгосон хугацаанд хоёр тооллоготой бараа алга. Хугацаагаа уртасгах эсвэл бараа дахин тоологдсоны дараа энд гарна.</p>
          ) : (
            <>
            {measured.length > BETWEEN_CAP && (
              <ListSearch value={query} onChange={setQuery} placeholder="Түүхий эд хайх..." />
            )}
            {filtered.length === 0 && <p className="text-sm text-zinc-400">Хайлтад тохирох түүхий эд олдсонгүй.</p>}
            {/* Утсан дээр (sm-ээс бага): хүснэгтийн оронд мөр бүрийг карт болгож харуулна. */}
            <div className="sm:hidden space-y-2">
              {visible.map((row) => (
                <div key={row.ingredientId} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-zinc-100 break-words">{row.name}</p>
                      <p className="text-xs text-zinc-400 font-mono">
                        {monthDay(row.fromDate)} – {monthDay(row.toDate)}
                      </p>
                    </div>
                    <span className={`shrink-0 text-xs font-black px-2 py-1 rounded-lg whitespace-nowrap ${row.status ? COLOR[row.status] : "text-zinc-400"}`}>
                      {row.statusLabel}
                    </span>
                  </div>
                  {row.reasons.length > 0 && <p className="text-xs text-zinc-400">{row.reasons.join(". ")}</p>}
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-zinc-400">Эхний</dt>
                    <dd className="text-right font-mono text-zinc-200">{qty(row.startQty)}</dd>
                    <dt className="text-zinc-400">Орлого</dt>
                    <dd className="text-right font-mono text-zinc-200">{qty(row.purchasedQty)}</dd>
                    <dt className="text-zinc-400">Эцсийн</dt>
                    <dd className="text-right font-mono text-zinc-200">{qty(row.endQty)}</dd>
                    <dt className="text-zinc-400">Бодит зарцуулалт</dt>
                    <dd className="text-right font-mono text-white font-bold">
                      {qty(row.actualUsage)} {displayUnit(row.unit)}
                    </dd>
                    <dt className="text-zinc-400">Жороор</dt>
                    <dd className="text-right font-mono text-zinc-200">{qty(row.expectedUsage)}</dd>
                    <dt className="text-zinc-400">Бүртгэсэн хаягдал</dt>
                    <dd className="text-right font-mono text-zinc-200">{qty(row.loggedWaste)}</dd>
                  </dl>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 border-t border-zinc-800 pt-2 text-sm">
                    <span className="text-zinc-300">Тайлбаргүй зөрүү</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        (row.unexplainedGap || 0) > 0 ? "text-rose-300" : (row.unexplainedGap || 0) < 0 ? "text-emerald-300" : "text-zinc-200"
                      }`}
                    >
                      {signedQty(row.unexplainedGap)} {displayUnit(row.unit)} · {money(row.gapMoney, true)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-zinc-900">
                  <tr className="text-left text-xs text-zinc-400 border-b border-zinc-800">
                    <th className="py-2 pr-3">Бараа</th>
                    <th className="py-2 px-2">Тооллого</th>
                    <th className="py-2 px-2 text-right">Эхний</th>
                    <th className="py-2 px-2 text-right">Орлого</th>
                    <th className="py-2 px-2 text-right">Эцсийн</th>
                    <th className="py-2 px-2 text-right">Бодит зарцуулалт</th>
                    <th className="py-2 px-2 text-right">Жороор</th>
                    <th className="py-2 px-2 text-right">Бүртгэсэн хаягдал</th>
                    <th className="py-2 px-2 text-right">Тайлбаргүй зөрүү</th>
                    <th className="py-2 px-2 text-right">Дүн</th>
                    <th className="py-2 pl-2">Төлөв</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.ingredientId} className="border-b border-zinc-800/60 align-top">
                      <td className="py-2 pr-3">
                        <p className="font-bold text-zinc-100">{row.name}</p>
                        {row.reasons.length > 0 && <p className="text-xs text-zinc-400 mt-0.5">{row.reasons.join(". ")}</p>}
                      </td>
                      <td className="py-2 px-2 font-mono text-zinc-300 whitespace-nowrap">
                        {monthDay(row.fromDate)} – {monthDay(row.toDate)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200">{qty(row.startQty)}</td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200">{qty(row.purchasedQty)}</td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200">{qty(row.endQty)}</td>
                      <td className="py-2 px-2 text-right font-mono text-white font-bold whitespace-nowrap">
                        {qty(row.actualUsage)} {displayUnit(row.unit)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200">{qty(row.expectedUsage)}</td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200">{qty(row.loggedWaste)}</td>
                      <td className={`py-2 px-2 text-right font-mono font-bold ${(row.unexplainedGap || 0) > 0 ? "text-rose-300" : (row.unexplainedGap || 0) < 0 ? "text-emerald-300" : "text-zinc-200"}`}>
                        {signedQty(row.unexplainedGap)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-zinc-200 whitespace-nowrap">{money(row.gapMoney, true)}</td>
                      <td className="py-2 pl-2">
                        <span className={`text-xs font-black px-2 py-1 rounded-lg whitespace-nowrap ${row.status ? COLOR[row.status] : "text-zinc-400"}`}>
                          {row.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={pager.page} totalPages={pager.totalPages} total={pager.total} onPage={pager.setPage} />
            </>
          )}

          {waiting.length > 0 && (
            <details className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <summary className="text-sm font-bold text-zinc-300 cursor-pointer">
                Хоёр тооллого хүрээгүй ({waiting.length})
              </summary>
              <div className="space-y-1 mt-2">
                {waiting.map((row) => (
                  <p key={row.ingredientId} className="text-xs text-zinc-400">
                    <span className="text-zinc-200 font-bold">{row.name}</span>
                    {" · "}
                    {row.toDate ? `Сүүлд тоолсон ${monthDay(row.toDate)}` : row.reasons[0]?.includes("шинээр эхэлсэн") ? row.reasons[0] : "Тооллого алга"}
                    {" · Зарцуулалт: —"}
                  </p>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
