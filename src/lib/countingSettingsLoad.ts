import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { emptyCountingSettings, parseCountingSettings, type CountingSettings } from "@/lib/countingSettings";
import { classifyDays, CATCHUP_DAY_KIND, type DayAnswer } from "@/lib/reportCatchup";
import { addDaysStr, ubDay, ubDayStartIso } from "@/lib/ubDate";

/** Зөвхөн уншина. features багана байхгүй бол хоосон тохиргоо (хуучин зан төлөв). */
export async function loadCountingSettings(clientId: string): Promise<{ settings: CountingSettings; features: unknown; ok: boolean }> {
  const { data, error } = await supabaseAdmin.from("client_settings").select("features").eq("client_id", clientId).maybeSingle();
  if (error) return { settings: emptyCountingSettings(), features: {}, ok: false };
  const features = data?.features ?? {};
  return { settings: parseCountingSettings(features), features, ok: true };
}

async function allRows(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>) {
  const out: any[] = [];
  for (let offset = 0; offset < 8000; offset += 1000) {
    const { data, error } = await build(offset, offset + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

/** Тоолохоос өмнө: сүүлийн тооллогоос хойш борлуулалт ороогүй өдрүүд, сүүлийн худалдан авалтын өдөр. Зөвхөн уншина. */
export async function countPrecheck(clientId: string) {
  const today = ubDay(new Date());
  const { data: lastRows } = await supabaseAdmin
    .from("inventory_logs").select("date").eq("client_id", clientId).eq("type", "count").order("date", { ascending: false }).limit(1);
  const lastDay = lastRows?.[0]?.date ? ubDay(lastRows[0].date) : null;
  const startDay = lastDay && lastDay > addDaysStr(today, -31) ? lastDay : addDaysStr(today, -31);
  const from = ubDayStartIso(startDay);
  const [shifts, sales, answers, purchases] = await Promise.all([
    allRows((a, b) => supabaseAdmin.from("shifts").select("start_time").eq("client_id", clientId).gte("start_time", from).range(a, b)),
    allRows((a, b) => supabaseAdmin.from("sales_logs").select("date").eq("client_id", clientId).gte("date", from).range(a, b)),
    supabaseAdmin.from("agent_alerts").select("payload").eq("client_id", clientId).eq("kind", CATCHUP_DAY_KIND).limit(1000),
    supabaseAdmin.from("inventory_logs").select("date").eq("client_id", clientId).eq("type", "purchase").order("date", { ascending: false }).limit(1),
  ]);
  const dayAnswers: Record<string, DayAnswer> = {};
  for (const r of answers.data || []) {
    const p = (r.payload || {}) as Record<string, unknown>;
    if (p.answer === "worked" || p.answer === "closed" || p.answer === "no_sales") dayAnswers[String(p.day || "")] = p.answer;
  }
  const salesDays = [...new Set(sales.map((s) => ubDay(s.date)))];
  const shiftDays = [...new Set(shifts.map((s) => ubDay(s.start_time)))];
  const firstDay = [...salesDays, ...shiftDays].sort()[0] || startDay;
  const cls = classifyDays({ startDay, endDay: today, today, firstDay, shiftDays, salesDays, answers: dayAnswers });
  return {
    missingDays: [...new Set([...cls.empty, ...cls.workedNoSales])].sort(),
    lastPurchaseDay: purchases.data?.[0]?.date ? ubDay(purchases.data[0].date) : null,
  };
}

/** features-ийн бусад түлхүүр, бусад баганыг хөндөхгүйгээр counting-ийг хадгална. */
export async function saveCountingFeatures(clientId: string, features: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const { data: existing, error: readError } = await supabaseAdmin.from("client_settings").select("client_id").eq("client_id", clientId).maybeSingle();
  if (readError) return readError.message;
  if (existing) {
    const { error } = await supabaseAdmin.from("client_settings").update({ features, updated_at: nowIso }).eq("client_id", clientId);
    return error ? error.message : null;
  }
  const { error } = await supabaseAdmin.from("client_settings").insert({ client_id: clientId, features, updated_at: nowIso });
  return error ? error.message : null;
}
