import { getCachedAnalytics } from "@/lib/analyticsCache";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import type { OverviewPeriod } from "@/lib/overviewPeriod";

/** «хүнсний бус зардал», «OPEX», «үйл ажиллагааны зардал» тухай асуулт. */
export function isOpexQuestion(text: string): boolean {
  const t = String(text || "").toLowerCase();
  return /хүнсний\s*бус|\bopex\b|үйл\s*ажиллагааны\s*зардал|operating\s*expense/.test(t);
}

function mnt(value: number) {
  return `${Math.round(value).toLocaleString("en-US")} ₮`;
}

/**
 * Самбарын «Үйл ажиллагааны зардал» (financial_ladder.opex) болон opex_details-тэй ижил эх сурвалж.
 * Тоо зохиохгүй: бичлэг байхгүй бол шууд хэлнэ, татаж чадаагүй бол «—».
 */
export async function buildOpexAnswer(clientId: string, period: OverviewPeriod): Promise<string> {
  const { label } = period;
  try {
    const data: any = await getCachedAnalytics(clientId, ubDayStartIso(period.startDay), ubDayEndIso(period.endDay));
    const fin = data?.financial_ladder || {};
    const details: { category?: string; item?: string; cost?: number }[] = Array.isArray(data?.opex_details) ? data.opex_details : [];
    const total = Number(fin.opex);
    const depreciation = Number(fin.depreciation) || 0;
    const recorded = details.filter((row) => (Number(row?.cost) || 0) !== 0);

    if (!Number.isFinite(total)) {
      return `${label}\n\nХүнсний бус зардал (OPEX): —. Тоог одоогоор тодорхойлж чадсангүй.`;
    }
    if (recorded.length === 0 && Math.round(total) === 0) {
      return `${label}\n\nЭнэ хугацаанд хүнсний бус зардал (OPEX) бүртгэгдээгүй байна.`;
    }

    const byCategory = new Map<string, number>();
    for (const row of recorded) {
      const key = String(row.category || "Бусад").trim();
      byCategory.set(key, (byCategory.get(key) || 0) + (Number(row.cost) || 0));
    }
    if (depreciation > 0) {
      byCategory.set("Үндсэн хөрөнгийн элэгдэл", (byCategory.get("Үндсэн хөрөнгийн элэгдэл") || 0) + depreciation);
    }
    const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const lines = [label, "", `Хүнсний бус зардал (OPEX) нийт ${mnt(total)}.`];
    if (top.length > 0) {
      lines.push(`Үүнээс: ${top.map(([name, cost]) => `${name} ${mnt(cost)}`).join(", ")}.`);
    }
    return lines.join("\n");
  } catch (err) {
    console.error("[opex answer]", err);
    return `${label}\n\nХүнсний бус зардал (OPEX)-ын тоог одоогоор татаж чадсангүй: —.`;
  }
}
