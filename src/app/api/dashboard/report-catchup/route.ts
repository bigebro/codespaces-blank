import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { ubDay } from "@/lib/ubDate";
import { CATCHUP_BUY_KIND, CATCHUP_DAY_KIND, CATCHUP_STATUS, type DayAnswer } from "@/lib/reportCatchup";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type AnswerRow = { id: string; kind: string; payload: Record<string, unknown> | null; created_at: string };

async function readRows(clientId: string): Promise<AnswerRow[]> {
  const { data, error } = await supabaseAdmin
    .from("agent_alerts")
    .select("id, kind, payload, created_at")
    .eq("client_id", clientId)
    .in("kind", [CATCHUP_DAY_KIND, CATCHUP_BUY_KIND])
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) throw new Error(error.message);
  return (data as AnswerRow[]) || [];
}

function collect(rows: AnswerRow[]) {
  const days: Record<string, DayAnswer> = {};
  const noPurchase: { from: string; to: string }[] = [];
  for (const row of rows) {
    const p = row.payload || {};
    if (row.kind === CATCHUP_DAY_KIND) {
      const day = String(p.day || "");
      const answer = p.answer;
      if (DAY.test(day) && (answer === "worked" || answer === "closed" || answer === "no_sales")) days[day] = answer;
    } else if (row.kind === CATCHUP_BUY_KIND && p.answer === "none") {
      const from = String(p.from || "");
      const to = String(p.to || "");
      if (DAY.test(from) && DAY.test(to)) noPurchase.push({ from, to });
    }
  }
  return { days, noPurchase };
}

async function owner(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return { error: NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 }) };
  if (session.role !== "owner") return { error: NextResponse.json({ ok: false, message: "Зөвхөн эзэн хариулна." }, { status: 403 }) };
  return { session };
}

export async function GET(request: Request) {
  const who = await owner(request);
  if (who.error) return who.error;
  try {
    return NextResponse.json({ ok: true, answers: collect(await readRows(who.session!.clientId)) });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Уншиж чадсангүй." }, { status: 500 });
  }
}

/**
 * Хариулт хадгалах. Нэг өдөрт нэг мөр: байгаа мөрийг шинэчилж, давхардсаныг устгана.
 * answer "undo" бол тухайн өдрийн хариултыг арилгана. client_id зөвхөн session-оос.
 */
export async function POST(request: Request) {
  const who = await owner(request);
  if (who.error) return who.error;
  const clientId = who.session!.clientId;
  const body = await request.json().catch(() => ({}));
  const today = ubDay(new Date());
  try {
    const rows = await readRows(clientId);
    if (body.kind === "day") {
      const day = String(body.day || "");
      const answer = String(body.answer || "");
      if (!DAY.test(day)) return NextResponse.json({ ok: false, message: "Огноо буруу байна." }, { status: 400 });
      if (day >= today) return NextResponse.json({ ok: false, message: "Өнөөдөр болон ирээдүйн өдрийг асуухгүй." }, { status: 400 });
      if (!["worked", "closed", "no_sales", "undo"].includes(answer)) return NextResponse.json({ ok: false, message: "Хариулт буруу байна." }, { status: 400 });
      const mine = rows.filter((r) => r.kind === CATCHUP_DAY_KIND && String(r.payload?.day || "") === day);
      if (answer === "undo") {
        if (mine.length) {
          const { error } = await supabaseAdmin.from("agent_alerts").delete().eq("client_id", clientId).eq("kind", CATCHUP_DAY_KIND).in("id", mine.map((r) => r.id));
          if (error) throw new Error(error.message);
        }
      } else if (mine.length) {
        const { error } = await supabaseAdmin.from("agent_alerts").update({ payload: { day, answer } }).eq("client_id", clientId).eq("id", mine[0].id);
        if (error) throw new Error(error.message);
        if (mine.length > 1) {
          await supabaseAdmin.from("agent_alerts").delete().eq("client_id", clientId).eq("kind", CATCHUP_DAY_KIND).in("id", mine.slice(1).map((r) => r.id));
        }
      } else {
        const { error } = await supabaseAdmin.from("agent_alerts").insert({
          client_id: clientId,
          kind: CATCHUP_DAY_KIND,
          title: "Тайлангаа гүйцээх",
          body: day,
          payload: { day, answer },
          status: CATCHUP_STATUS,
        });
        if (error) throw new Error(error.message);
        // Давхар дарахад хоёр мөр орсон бол хамгийн эхнийхийг үлдээж, сүүлийнхийг устгана.
        const again = (await readRows(clientId)).filter((r) => r.kind === CATCHUP_DAY_KIND && String(r.payload?.day || "") === day);
        if (again.length > 1) {
          await supabaseAdmin.from("agent_alerts").delete().eq("client_id", clientId).eq("kind", CATCHUP_DAY_KIND).in("id", again.slice(1).map((r) => r.id));
        }
      }
    } else if (body.kind === "purchase") {
      const from = String(body.from || "");
      const to = String(body.to || "");
      const answer = String(body.answer || "");
      if (!DAY.test(from) || !DAY.test(to) || from > to) return NextResponse.json({ ok: false, message: "Огноо буруу байна." }, { status: 400 });
      if (!["none", "undo"].includes(answer)) return NextResponse.json({ ok: false, message: "Хариулт буруу байна." }, { status: 400 });
      const mine = rows.filter((r) => r.kind === CATCHUP_BUY_KIND && String(r.payload?.from || "") === from && String(r.payload?.to || "") === to);
      if (answer === "undo" || mine.length) {
        if (mine.length && (answer === "undo" || mine.length > 1)) {
          const drop = answer === "undo" ? mine : mine.slice(1);
          if (drop.length) {
            const { error } = await supabaseAdmin.from("agent_alerts").delete().eq("client_id", clientId).eq("kind", CATCHUP_BUY_KIND).in("id", drop.map((r) => r.id));
            if (error) throw new Error(error.message);
          }
        }
      }
      if (answer === "none" && !mine.length) {
        const { error } = await supabaseAdmin.from("agent_alerts").insert({
          client_id: clientId,
          kind: CATCHUP_BUY_KIND,
          title: "Тайлангаа гүйцээх",
          body: from + " – " + to,
          payload: { from, to, answer: "none" },
          status: CATCHUP_STATUS,
        });
        if (error) throw new Error(error.message);
      }
    } else {
      return NextResponse.json({ ok: false, message: "Хүсэлт буруу байна." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, answers: collect(await readRows(clientId)) });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Хадгалж чадсангүй." }, { status: 500 });
  }
}
