import { getCachedAnalytics } from "@/lib/analyticsCache";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import type { OverviewPeriod } from "@/lib/overviewPeriod";

/** «хүнсний бус зардал», «OPEX», «үйл ажиллагааны зардал» тухай асуулт. */
export function isOpexQuestion(text: string): boolean {
  const t = String(text || "").toLowerCase();
  return /хүнсний\s*бус|\bopex\b|үйл\s*ажиллагааны\s*зардал|operating\s*expense/.test(t);
}

/** «задаргаа», «ямар зардлууд байсан бэ», «бусад зардалд юу орсон бэ» гэх мэт дэлгэрэнгүй асуулт. */
export function isOpexDetailRequest(text: string): boolean {
  const t = String(text || "").toLowerCase();
  return /задарг|дэлгэрэнгүй|ямар\s*(ямар\s*)?(зардал|зардл|зүйл|бараа)|юу\s*юу|юу\s*орсон|орсон|жагсаа|бусад/.test(t);
}

const OPEX_ANSWER_MARK = "Хүнсний бус зардал (OPEX) нийт";
const LABEL_DATES_RE = /(\d{4}-\d{2}-\d{2})\s*–\s*(\d{4}-\d{2}-\d{2})|\((\d{4}-\d{2}-\d{2})\)/;

/** Өмнөх хариулт OPEX-ийн хариулт эсэх. */
export function isOpexAnswer(text: string): boolean {
  return String(text || "").includes(OPEX_ANSWER_MARK);
}

/** Өмнөх OPEX хариултын эхний мөрөөс (хугацааны гарчиг) хугацааг сэргээнэ. */
export function periodFromOpexAnswer(text: string): OverviewPeriod | null {
  const label = String(text || "").split("\n")[0].trim();
  const m = label.match(LABEL_DATES_RE);
  if (!m) return null;
  const startDay = m[1] || m[3];
  const endDay = m[2] || m[3];
  return { startDay, endDay, label, source: "named" };
}

function mnt(value: number) {
  return `${Math.round(value).toLocaleString("en-US")} ₮`;
}

type OpexLine = { date: string; item: string; cost: number };

/**
 * Самбарын «Үйл ажиллагааны зардал» (financial_ladder.opex) болон opex_details-тэй ижил эх сурвалж.
 * Тоо зохиохгүй: бичлэг байхгүй бол шууд хэлнэ, татаж чадаагүй бол «—».
 * detail=true үед тухайн хугацааны бүх бодит мөрийг огноо, дүнтэй нь жагсаана.
 */
export async function buildOpexAnswer(clientId: string, period: OverviewPeriod, detail = false): Promise<string> {
  const { label } = period;
  try {
    const data: any = await getCachedAnalytics(clientId, ubDayStartIso(period.startDay), ubDayEndIso(period.endDay));
    const fin = data?.financial_ladder || {};
    const details: { item?: string; cost?: number; date?: string }[] = Array.isArray(data?.opex_details) ? data.opex_details : [];
    const total = Number(fin.opex);
    const depreciation = Number(fin.depreciation) || 0;

    if (!Number.isFinite(total)) {
      return `${label}\n\nХүнсний бус зардал (OPEX): —. Тоог одоогоор тодорхойлж чадсангүй.`;
    }

    const lines: OpexLine[] = details
      .filter((row) => (Number(row?.cost) || 0) !== 0)
      .map((row) => ({ date: String(row.date || "—"), item: String(row.item || "").trim() || "—", cost: Number(row.cost) || 0 }));
    const scaleLabel = fin.fixed_cost_label ? ` (${fin.fixed_cost_label})` : "";
    if (depreciation > 0) lines.push({ date: "—", item: `Үндсэн хөрөнгийн элэгдэл${scaleLabel}`, cost: depreciation });

    if (lines.length === 0 && Math.round(total) === 0) {
      return `${label}\n\nЭнэ хугацаанд хүнсний бус зардал (OPEX) бүртгэгдээгүй байна.`;
    }

    const head = `Хүнсний бус зардал (OPEX) нийт ${mnt(total)}.`;

    if (detail) {
      const sorted = [...lines].sort((a, b) => (a.date === b.date ? b.cost - a.cost : a.date.localeCompare(b.date)));
      const out = [label, "", `${head} Бүртгэлийн ${sorted.length} мөр:`];
      for (const row of sorted) out.push(`- ${row.date} · ${row.item} · ${mnt(row.cost)}`);
      const seen = new Map<string, number>();
      for (const row of lines) {
        if (row.date === "—") continue;
        const key = `${row.item}|${Math.round(row.cost)}`;
        seen.set(key, (seen.get(key) || 0) + 1);
      }
      const repeated = [...seen.entries()].filter(([, n]) => n > 1).map(([key, n]) => {
        const [item, cost] = key.split("|");
        return `${item} ${mnt(Number(cost))} (${n} удаа)`;
      });
      if (repeated.length > 0) {
        out.push("", `Анхаар: ижил нэр, ижил дүнтэй мөр давтагдсан байна: ${repeated.join(", ")}. Давхар бүртгэгдсэн эсэхийг шалгана уу.`);
      }
      return out.join("\n");
    }

    const byItem = new Map<string, number>();
    for (const row of lines) byItem.set(row.item, (byItem.get(row.item) || 0) + row.cost);
    const top = [...byItem.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const out = [label, "", head];
    const onlyRepeatsTotal = top.length === 1 && Math.round(top[0][1]) === Math.round(total) && top[0][0] === "—";
    if (top.length > 0 && !onlyRepeatsTotal) {
      const more = byItem.size > top.length ? ` Бүх мөрийг харахыг хүсвэл «задаргааг хараад өгөөч» гэж асууна уу.` : "";
      out.push(`Үүнээс: ${top.map(([name, cost]) => `${name} ${mnt(cost)}`).join(", ")}.${more}`);
    }
    return out.join("\n");
  } catch (err) {
    console.error("[opex answer]", err);
    return `${label}\n\nХүнсний бус зардал (OPEX)-ын тоог одоогоор татаж чадсангүй: —.`;
  }
}
