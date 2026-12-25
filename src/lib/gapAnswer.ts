import { getCachedAnalytics } from "@/lib/analyticsCache";
import { loadBetweenCounts } from "@/lib/betweenCountsLoad";
import { findNamedGrade } from "@/lib/dashboardFactsBlock";
import { stretchLines } from "@/lib/countStretch";
import { displayUnit } from "@/lib/shiftCycle";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import type { OverviewPeriod } from "@/lib/overviewPeriod";

/** «тайлбаргүй зөрүү» (эсвэл «зөрөө») ерөнхий асуулт. */
export function isUnexplainedGapQuestion(text: string): boolean {
  return /тайлбаргүй\s*зөр/.test(String(text || "").toLowerCase());
}

function mnt(value: number, signed = false) {
  const n = Math.round(value);
  return `${signed && n > 0 ? "+" : ""}${n.toLocaleString("en-US")} ₮`;
}

/**
 * Самбартай ижил хоёр эх сурвалжаас шууд хариулна: баталгаажсан барааны зөрүү (хэмжигдэх эсэхтэй нь),
 * «Тооллого хоорондын бодит зарцуулалт» (цэвэр, дутсан, илүүдсэн, гол бараанууд).
 * Тодорхой нэг барааны асуулт бол null буцааж, барааны картын замд үлдээнэ.
 */
export async function buildGapAnswer(clientId: string, period: OverviewPeriod, userText: string): Promise<string | null> {
  const { label } = period;
  try {
    const data: any = await getCachedAnalytics(clientId, ubDayStartIso(period.startDay), ubDayEndIso(period.endDay));
    if (findNamedGrade(data?.grades || [], userText)) return null;
    const verifiedCount = Number(data?.financial_ladder?.verified_count) || 0;
    const between = await loadBetweenCounts(clientId, new Date(), { from: period.startDay, to: period.endDay });
    const { summary, rows } = between;

    const lines = [label, ""];
    if (verifiedCount === 0) {
      lines.push("Баталгаажсан барааны тайлбаргүй зөрүү: хэмжих боломжгүй. Эхлэх болон эцсийн тооллого хоёул бүхий баталгаажсан бараа алга.");
    } else {
      lines.push(`Баталгаажсан барааны тайлбаргүй зөрүү: ${mnt(Number(data?.total_unexplained_waste) || 0)}.`);
    }

    if (summary.measuredItems === 0) {
      lines.push("Тооллого хоорондын зөрүү: хоёр тооллоготой бараа алга тул тооцоолох боломжгүй.");
    } else if (summary.pricedItems === 0) {
      lines.push(`Тооллого хоорондын зөрүү: ${summary.measuredItems} / ${summary.totalItems} бараа хоёр тооллоготой ч нэгжийн үнэ алга тул ₮ дүн гаргаж чадсангүй.`);
    } else {
      lines.push(
        `Тооллого хоорондын тайлбаргүй зөрүү (${summary.measuredItems} / ${summary.totalItems} бараа хоёр тооллоготой): цэвэр ${mnt(summary.gapMoney, true)} (Дутсан ${mnt(summary.lossMoney)} · Илүүдсэн ${mnt(Math.abs(summary.surplusMoney))}).`,
      );
      const top = rows
        .filter((row) => row.countsAvailable >= 2 && row.gapMoney != null && Math.round(row.gapMoney) !== 0)
        .sort((a, b) => Math.abs(b.gapMoney || 0) - Math.abs(a.gapMoney || 0))
        .slice(0, 3);
      if (top.length > 0) {
        lines.push("Гол бараа:");
        for (const row of top) {
          const q = Math.round((row.unexplainedGap || 0) * 100) / 100;
          const unit = displayUnit(row.unit);
          lines.push(`- ${row.name}: ${q > 0 ? "+" : ""}${q.toLocaleString("en-US")}${unit ? ` ${unit}` : ""} (${mnt(row.gapMoney || 0, true)}, ${row.statusLabel})`);
        }
        if (top.some((row) => row.status === "Check")) {
          lines.push("«Шалгах» мөр баталгаажаагүй: тооллого эсвэл бүртгэлээ шалгана уу.");
        }
      }
      if (summary.noPriceItems > 0) lines.push(`Нэгжийн үнэ алга, дүнд ороогүй: ${summary.noPriceItems} бараа.`);
    }
    lines.push(...stretchLines(data?.stretch_gaps, 5));
    return lines.join("\n");
  } catch (err) {
    console.error("[gap answer]", err);
    return `${label}\n\nТайлбаргүй зөрүүг одоогоор татаж чадсангүй: —.`;
  }
}
