import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runNightlyAuditForTenant } from "@/ai/memory/data_auditor";
import { createAlert } from "@/lib/alerts";
import { markPastDueTenants, getTenantBilling } from "@/lib/subscription";
import { runWeeklyBrief } from "@/core/packages/pkg_weekly_brief";
import { ubDayStartIso, ubDay } from "@/lib/ubDate";
import { ubClock } from "@/lib/lateShiftClose";
import { loadCountingSettings } from "@/lib/countingSettingsLoad";
import { noCountTwoDaysStatus } from "@/lib/countingSettings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

async function mapPool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

async function weeklyBriefDue(clientId: string) {
  const { data } = await supabaseAdmin
    .from("weekly_briefs")
    .select("created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.created_at) return true;
  return Date.now() - new Date(data.created_at).getTime() > 7 * 24 * 60 * 60 * 1000;
}


/** 02:00: өчигдөр эсвэл түүнээс өмнө эхэлсэн, хаагдаагүй ээлж. Нэг ээлжид нэг удаа мэдэгдэнэ. */
async function checkUnclosedShifts(clientId: string) {
  const todayStart = ubDayStartIso(ubDay(new Date()));
  const { data: open } = await supabaseAdmin
    .from("shifts")
    .select("id, character_role, start_time")
    .eq("client_id", clientId)
    .eq("is_active", true)
    .lt("start_time", todayStart)
    .order("start_time", { ascending: true })
    .limit(20);
  for (const shift of open || []) {
    const { data: existing } = await supabaseAdmin
      .from("agent_alerts")
      .select("id")
      .eq("client_id", clientId)
      .eq("kind", "unclosed_shift")
      .contains("payload", { shiftId: shift.id })
      .limit(1);
    if (existing && existing.length) continue;
    const who = String(shift.character_role || "").trim() || "—";
    const day = ubDay(shift.start_time);
    await createAlert({
      clientId,
      kind: "unclosed_shift",
      title: "Ээлж хаагдаагүй",
      body: `Ээлжийн ажилтан: ${who}. Ээлж (${Number(day.slice(5, 7))}-р сарын ${Number(day.slice(8, 10))}, ${ubClock(shift.start_time)}-ээс) шөнө 02:00-д хаагдаагүй байсан. Дараагийн ажилтан таблетаас тоолоод хааж болно.`,
      payload: { shiftId: shift.id, worker: who, day },
    });
  }
}

/** 02:00: 2 хоног дараалан тооллого хийгдээгүй бол эзэнд мэдэгдэл (in-app + web push) илгээнэ. Өдөрт дээд тал нь 1 удаа. */
async function checkNoStockCount(clientId: string) {
  const today = ubDay(new Date());
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const [loaded, countsRes, shiftsRes, ingRes] = await Promise.all([
    loadCountingSettings(clientId),
    supabaseAdmin
      .from("inventory_logs")
      .select("ingredient_id, date")
      .eq("client_id", clientId)
      .eq("type", "count")
      .gte("date", since)
      .limit(5000),
    supabaseAdmin
      .from("shifts")
      .select("start_time, end_time")
      .eq("client_id", clientId)
      .eq("is_active", false)
      .gte("start_time", since)
      .limit(1000),
    supabaseAdmin
      .from("ingredients")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId),
  ]);
  const ingCount = ingRes.count || 0;
  const perDay = new Map<string, Set<string>>();
  for (const row of countsRes.data || []) {
    if (!row.ingredient_id || !row.date) continue;
    const d = ubDay(row.date);
    (perDay.get(d) || perDay.set(d, new Set()).get(d)!).add(row.ingredient_id);
  }
  const fullNeed = Math.max(1, Math.ceil(ingCount * 0.8));
  const scheduleCounts = [...perDay.entries()].map(([day, ids]) => ({ day, full: ids.size >= fullNeed }));
  const closedShiftDays = (shiftsRes.data || []).map((s) => ubDay(s.end_time || s.start_time));
  const status = noCountTwoDaysStatus(loaded.settings, today, scheduleCounts, closedShiftDays, ingCount > 0);
  if (!status.overdue) return;

  const { data: existing } = await supabaseAdmin
    .from("agent_alerts")
    .select("id")
    .eq("client_id", clientId)
    .eq("kind", "no_stock_count")
    .contains("payload", { day: today })
    .limit(1);
  if (existing && existing.length) return;

  await createAlert({
    clientId,
    kind: "no_stock_count",
    title: status.title,
    body: status.body,
    payload: { day: today, days: status.days, lastCountDay: status.lastCountDay },
  });
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let pastDueUpdated = 0;
  try {
    pastDueUpdated = await markPastDueTenants();
  } catch (err) {
    console.error("past_due update failed:", err);
  }

  const { data: tenants, error: tenantErr } = await supabaseAdmin
    .from("tenants")
    .select("client_id")
    .neq("status", "past_due");

  if (tenantErr || !tenants) {
    return NextResponse.json({ error: tenantErr?.message || "No tenants" }, { status: 500 });
  }

  const results: { clientId: string; ok: boolean; anomalies?: number; error?: string }[] = [];

  await mapPool(tenants, 3, async (tenant) => {
    try {
      const billing = await getTenantBilling(tenant.client_id);
      if (billing?.pastDue) {
        results.push({ clientId: tenant.client_id, ok: true, error: "skipped_past_due" });
        return;
      }
      try {
        await checkUnclosedShifts(tenant.client_id);
      } catch (shiftErr) {
        console.error("[unclosed shift]", tenant.client_id, shiftErr);
      }
      try {
        await checkNoStockCount(tenant.client_id);
      } catch (countErr) {
        console.error("[no stock count]", tenant.client_id, countErr);
      }
      const stats = await runNightlyAuditForTenant(tenant.client_id);
      for (const finding of stats.findings) {
        await createAlert({
          clientId: tenant.client_id,
          kind: "finding",
          title: finding.title,
          body: finding.body,
          evidence: finding.evidenceLogIds,
          payload: {
            impact: finding.impact,
            evidenceLogIds: finding.evidenceLogIds,
            taskName: `Шалгах: ${finding.title}`,
            role: "Бүх ажилтан",
            reason: finding.body,
          },
        });
      }
      results.push({ clientId: tenant.client_id, ok: true, anomalies: stats.anomalies });
    } catch (err: unknown) {
      results.push({
        clientId: tenant.client_id,
        ok: false,
        error: err instanceof Error ? err.message : "failed",
      });
    }
    try {
      if (await weeklyBriefDue(tenant.client_id)) {
        await runWeeklyBrief(tenant.client_id);
      }
    } catch (briefErr) {
      console.error("[weekly brief]", tenant.client_id, briefErr);
    }
  });

  return NextResponse.json({
    success: true,
    pastDueUpdated,
    auditedTenantsCount: results.filter((r) => r.ok).length,
    results,
  });
}
