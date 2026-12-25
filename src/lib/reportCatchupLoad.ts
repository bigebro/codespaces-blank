/** «Тайлангаа гүйцээх»-д хэрэгтэй уншилтууд. Зөвхөн уншина. Алдааг хоосон жагсаалт болгохгүй. */
import { supabase } from "@/lib/supabase";
import { readAllRows } from "@/lib/aiReadAll";
import { ubDay, ubDayStartIso } from "@/lib/ubDate";
import type { CatchupAnswers, CatchupData, CatchupShift } from "@/lib/reportCatchup";

async function earliestDay(clientId: string, table: "shifts" | "sales_logs", column: "start_time" | "date"): Promise<string | null> {
  const { data, error } = await supabase.from(table).select(column).eq("client_id", clientId).order(column, { ascending: true }).limit(1);
  if (error) throw new Error(error.message);
  const value = data?.[0] ? (data[0] as Record<string, string>)[column] : null;
  return value ? ubDay(value) : null;
}

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") };
}

export async function readCatchupAnswers(): Promise<CatchupAnswers> {
  const res = await fetch("/api/dashboard/report-catchup", { headers: await authHeader(), cache: "no-store" });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.ok || !out.answers) throw new Error(out.message || "Хариултууд ачаалагдсангүй.");
  return { days: out.answers.days || {}, noPurchase: Array.isArray(out.answers.noPurchase) ? out.answers.noPurchase : [] };
}

export async function saveCatchupAnswer(body: Record<string, unknown>): Promise<CatchupAnswers> {
  const res = await fetch("/api/dashboard/report-catchup", { method: "POST", headers: await authHeader(), body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.ok || !out.answers) throw new Error(out.message || "Хадгалж чадсангүй.");
  return { days: out.answers.days || {}, noPurchase: Array.isArray(out.answers.noPurchase) ? out.answers.noPurchase : [] };
}

/** Сонгосон хугацааны өдрүүд, анхны бүртгэл, хариултууд. 1000 мөрөөс олон борлуулалт ч өдрийг нуухгүй (хуудаслаж уншина). */
export async function readCatchupData(clientId: string, startDay: string, endDay: string): Promise<CatchupData> {
  const from = ubDayStartIso(startDay < endDay ? startDay : endDay);
  const [firsts, shifts, sales, logs, items, answers] = await Promise.all([
    Promise.all([
      earliestDay(clientId, "shifts", "start_time"),
      earliestDay(clientId, "sales_logs", "date"),
    ]),
    readAllRows<CatchupShift>((a, b) =>
      supabase
        .from("shifts")
        .select("id, start_time, end_time, is_active, character_role, pos_z_image_url")
        .eq("client_id", clientId)
        .order("start_time", { ascending: true })
        .range(a, b),
    ),
    readAllRows<{ date: string }>((a, b) =>
      supabase.from("sales_logs").select("date").eq("client_id", clientId).gte("date", from).order("date", { ascending: true }).range(a, b),
    ),
    readAllRows<{ date: string; type: string; ingredient_id: string | null }>((a, b) =>
      supabase
        .from("inventory_logs")
        .select("date, type, ingredient_id")
        .eq("client_id", clientId)
        .in("type", ["purchase", "count", "opening_recount"])
        .gte("date", from)
        .order("date", { ascending: true })
        .range(a, b),
    ),
    supabase.from("ingredients").select("id", { count: "exact", head: true }).eq("client_id", clientId),
    readCatchupAnswers(),
  ]);
  if (items.error) throw new Error(items.error.message);
  // Анхны ээлж эсвэл борлуулалт: зөвхөн бараа бүртгэж бэлдэж байсан өдрийг асуухгүй.
  const firstDay = firsts.filter((d): d is string => Boolean(d)).sort()[0] || null;
  const shiftDays = [...new Set(shifts.map((s) => ubDay(s.start_time)))];
  const salesDays = [...new Set(sales.map((s) => ubDay(s.date)))];
  const purchaseDays = [...new Set(logs.filter((l) => l.type === "purchase").map((l) => ubDay(l.date)))];
  const perDay: Record<string, Set<string>> = {};
  for (const l of logs) if (l.type !== "purchase" && l.ingredient_id) (perDay[ubDay(l.date)] ||= new Set()).add(l.ingredient_id);
  const countedItems = Object.fromEntries(Object.entries(perDay).map(([day, ids]) => [day, ids.size]));
  return { firstDay, shiftDays, salesDays, shifts, purchaseDays, countedItems, ingredientCount: items.count || 0, answers };
}
