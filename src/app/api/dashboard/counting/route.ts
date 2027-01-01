import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { countPrecheck, loadCountingSettings, saveCountingFeatures } from "@/lib/countingSettingsLoad";
import {
  mergeCountingSettings,
  missedCountReminder,
  noCountTwoDaysStatus,
  type CountFrequency,
  type GramPack,
} from "@/lib/countingSettings";
import { isGramUnit } from "@/lib/packCount";
import { loadPackPrefills } from "@/lib/packPrefillLoad";
import { ubDay } from "@/lib/ubDate";
import { countGap, isRealWasteLog } from "@/lib/shiftCycle";
import { calculateMatchScore } from "@/lib/autoReconcile";

export const dynamic = "force-dynamic";

async function rows(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>) {
  const out: any[] = [];
  for (let offset = 0; offset < 8000; offset += 1000) {
    const { data, error } = await build(offset, offset + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

function clean(v: string) {
  return String(v || "").replace(/[\u00a0\s]+/g, " ").trim().toLowerCase();
}

async function scheduleInfo(clientId: string) {
  const since = new Date(Date.now() - 120 * 86400000).toISOString();
  const [counts, shifts, ingredients] = await Promise.all([
    rows((a, b) => supabaseAdmin.from("inventory_logs").select("ingredient_id, date").eq("client_id", clientId).eq("type", "count").gte("date", since).range(a, b)),
    rows((a, b) => supabaseAdmin.from("shifts").select("is_active, start_time, end_time").eq("client_id", clientId).eq("is_active", false).gte("start_time", since).range(a, b)),
    supabaseAdmin.from("ingredients").select("id", { count: "exact", head: true }).eq("client_id", clientId),
  ]);
  const perDay = new Map<string, Set<string>>();
  for (const c of counts) {
    if (!c.ingredient_id || !c.date) continue;
    const d = ubDay(c.date);
    (perDay.get(d) || perDay.set(d, new Set()).get(d)!).add(c.ingredient_id);
  }
  const fullNeed = Math.max(1, Math.ceil((ingredients.count || 0) * 0.8));
  return {
    scheduleCounts: [...perDay.entries()].map(([day, ids]) => ({ day, full: ids.size >= fullNeed })),
    closedShiftDays: shifts.map((s) => ubDay(s.end_time || s.start_time)),
    hasIngredients: (ingredients.count || 0) > 0,
  };
}

/** Бүтэн тооллогын нарийвчлал: хүлээгдэж буй тоотой хол зөрсөн бараа. Хүлээгдэж буй тоог буцаахгүй. */
async function review(clientId: string, entered: { id: string; qty: number }[]) {
  const ids = entered.map((e) => e.id);
  if (!ids.length) return [];
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const nowIso = new Date().toISOString();
  const [ings, counts, logs, sales, recipes] = await Promise.all([
    rows((a, b) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price").eq("client_id", clientId).in("id", ids).range(a, b)),
    rows((a, b) => supabaseAdmin.from("inventory_logs").select("ingredient_id, quantity, date, created_at").eq("client_id", clientId).eq("type", "count").in("ingredient_id", ids).gte("date", since).order("date", { ascending: false }).range(a, b)),
    rows((a, b) => supabaseAdmin.from("inventory_logs").select("ingredient_id, type, quantity, notes, incident_type, date").eq("client_id", clientId).neq("type", "count").in("ingredient_id", ids).gte("date", since).range(a, b)),
    rows((a, b) => supabaseAdmin.from("sales_logs").select("product_name, quantity_sold, date").eq("client_id", clientId).gte("date", since).range(a, b)),
    rows((a, b) => supabaseAdmin.from("recipes").select("product_name, ingredient_id, amount").eq("client_id", clientId).range(a, b)),
  ]);
  const out: { id: string; name: string; direction: "more" | "less" }[] = [];
  for (const e of entered) {
    const ing = ings.find((i) => i.id === e.id);
    if (!ing) continue;
    const prev = counts.find((c) => c.ingredient_id === e.id);
    if (!prev) continue;
    const prevAt = new Date(prev.date).getTime();
    const after = (d: string) => new Date(d).getTime() > prevAt;
    const purchases = logs.filter((l) => l.ingredient_id === e.id && l.type === "purchase" && after(l.date)).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    const waste = logs.filter((l) => l.ingredient_id === e.id && l.type !== "purchase" && after(l.date) && isRealWasteLog(l)).reduce((s, l) => s + Math.abs(Number(l.quantity) || 0), 0);
    const mine = recipes.filter((r) => r.ingredient_id === e.id);
    let usage = 0;
    for (const sale of sales) {
      if (!sale.date || !after(sale.date)) continue;
      const sold = Number(sale.quantity_sold) || 0;
      const exact = mine.find((r) => clean(r.product_name) === clean(sale.product_name));
      if (exact) { usage += sold * (Number(exact.amount) || 0); continue; }
      if (recipes.some((r) => clean(r.product_name) === clean(sale.product_name))) continue;
      let best = 0;
      let score = 0;
      for (const r of mine) {
        const sc = calculateMatchScore(String(sale.product_name || ""), String(r.product_name || ""));
        if (sc >= 0.8 && sc > score) { score = sc; best = Number(r.amount) || 0; }
      }
      usage += sold * best;
    }
    const price = Number(ing.unit_price) > 0 ? Number(ing.unit_price) : null;
    const gap = countGap({
      previousQty: (Number(prev.quantity) || 0) - waste,
      purchasesBetween: purchases,
      thisQty: e.qty,
      recipeUsage: usage,
      unitPrice: price,
    });
    if (!gap.needsRecount) continue;
    // gapQty > 0: тоолсон нь хүлээгдэж буйгаас бага.
    out.push({ id: e.id, name: String(ing.name), direction: gap.gapQty > 0 ? "less" : "more" });
  }
  return out;
}

async function startingInfo(clientId: string) {
  const { count } = await supabaseAdmin.from("inventory_logs").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("type", "count");
  const { data: open } = await supabaseAdmin.from("shifts").select("id").eq("client_id", clientId).eq("is_active", true).limit(1);
  const ings = await rows((a, b) => supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock").eq("client_id", clientId).order("name").range(a, b));
  return {
    hasCounts: (count || 0) > 0,
    shiftOpen: (open || []).length > 0,
    items: ings.map((i) => ({ id: i.id, name: i.name, unit: i.unit || "", unitPrice: Number(i.unit_price) > 0 ? Number(i.unit_price) : null, stock: i.current_stock == null ? null : Number(i.current_stock) })),
  };
}

export async function GET(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  const url = new URL(request.url);
  const want = url.searchParams.get("want") || "settings";
  try {
    const loaded = await loadCountingSettings(session.clientId);
    if (want === "prefill") {
      return NextResponse.json(
        { ok: true, gramPacks: loaded.settings.gramPacks || {}, packPrefills: await loadPackPrefills(session.clientId) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const today = ubDay(new Date());
    const info = await scheduleInfo(session.clientId);
    const reminder = missedCountReminder(loaded.settings, today, info.scheduleCounts, info.closedShiftDays);
    const noCount = noCountTwoDaysStatus(loaded.settings, today, info.scheduleCounts, info.closedShiftDays, info.hasIngredients);
    const body: Record<string, unknown> = {
      ok: true,
      settings: loaded.settings,
      storageOk: loaded.ok,
      reminder: reminder.missed ? reminder.text : null,
      noCountAlert: noCount.overdue
        ? { days: noCount.days, lastCountDay: noCount.lastCountDay, title: noCount.title, body: noCount.body }
        : null,
      canEdit: session.role === "owner",
      trainingReference: (loaded.features as any)?.training?.showReferenceStock === true,
    };
    if (want === "count") {
      body.packPrefills = await loadPackPrefills(session.clientId);
      body.precheck = await countPrecheck(session.clientId);
      body.starting = await startingInfo(session.clientId);
    }
    if (want === "gram") {
      const ings = await rows((a, b) => supabaseAdmin.from("ingredients").select("id, name, unit").eq("client_id", session.clientId).order("name").range(a, b));
      body.gramItems = ings.filter((i) => isGramUnit(i.unit)).map((i) => ({ id: i.id, name: i.name, unit: i.unit }));
    }
    return NextResponse.json(body);
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Уншиж чадсангүй." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const action = String(body.action || "");
  try {
    if (action === "review") {
      const entered = (Array.isArray(body.counts) ? body.counts : [])
        .map((c: any) => ({ id: String(c?.id || ""), qty: Number(c?.qty) }))
        .filter((c: { id: string; qty: number }) => c.id && Number.isFinite(c.qty));
      return NextResponse.json({ ok: true, off: await review(session.clientId, entered) });
    }
    if (session.role !== "owner") return NextResponse.json({ ok: false, message: "Зөвхөн эзэн өөрчилнө." }, { status: 403 });
    const loaded = await loadCountingSettings(session.clientId);
    if (!loaded.ok) return NextResponse.json({ ok: false, message: "Тохиргоо хадгалах боломжгүй байна." }, { status: 500 });
    const next = { ...loaded.settings, gramPacks: { ...loaded.settings.gramPacks } };
    if (action === "frequency") {
      const f = body.frequency;
      if (f !== "daily" && f !== "weekly" && f !== "month_end" && f !== null) return NextResponse.json({ ok: false, message: "Сонголт буруу." }, { status: 400 });
      next.frequency = f as CountFrequency | null;
      const wd = Number(body.weekday);
      if (Number.isInteger(wd) && wd >= 1 && wd <= 7) next.weekday = wd;
      if (typeof body.hasStaff === "boolean") next.hasStaff = body.hasStaff;
    } else if (action === "gramPack") {
      const id = String(body.ingredientId || "");
      const { data: ing } = await supabaseAdmin.from("ingredients").select("id, unit").eq("id", id).eq("client_id", session.clientId).maybeSingle();
      if (!ing) return NextResponse.json({ ok: false, message: "Бараа олдсонгүй." }, { status: 404 });
      if (body.pack == null) delete next.gramPacks[id];
      else {
        const packG = Number(body.pack.packG);
        const emptyBagG = Number(body.pack.emptyBagG ?? 0);
        if (!(packG > 0) || !(emptyBagG >= 0)) return NextResponse.json({ ok: false, message: "Баглааны хэмжээг зөв оруулна уу." }, { status: 400 });
        next.gramPacks[id] = { packG, emptyBagG } as GramPack;
      }
    } else if (action === "training") {
      const features = loaded.features && typeof loaded.features === "object" && !Array.isArray(loaded.features) ? { ...(loaded.features as Record<string, unknown>) } : {};
      features.training = { showReferenceStock: body.enabled === true };
      const saveError = await saveCountingFeatures(session.clientId, features);
      if (saveError) return NextResponse.json({ ok: false, message: saveError }, { status: 500 });
      return NextResponse.json({ ok: true, trainingReference: body.enabled === true });
    } else if (action === "startingDone") {
      next.startingDone = ubDay(new Date());
    } else if (action === "startingSave") {
      const list = (Array.isArray(body.counts) ? body.counts : [])
        .map((c: any) => ({ id: String(c?.id || ""), qty: Number(c?.qty) }))
        .filter((c: { id: string; qty: number }) => c.id && Number.isFinite(c.qty) && c.qty >= 0);
      if (!list.length) return NextResponse.json({ ok: false, message: "Тооллого алга." }, { status: 400 });
      const ids = [...new Set(list.map((c: { id: string }) => c.id))];
      const { data: own } = await supabaseAdmin.from("ingredients").select("id").eq("client_id", session.clientId).in("id", ids);
      if ((own || []).length !== ids.length) return NextResponse.json({ ok: false, message: "Бараа олдсонгүй." }, { status: 403 });
      const { count } = await supabaseAdmin.from("inventory_logs").select("id", { count: "exact", head: true }).eq("client_id", session.clientId).eq("type", "count");
      const baseline = (count || 0) === 0;
      const nowIso = new Date().toISOString();
      const logs = list.map((c: { id: string; qty: number }) => ({
        client_id: session.clientId,
        ingredient_id: c.id,
        quantity: c.qty,
        type: "count",
        notes: "Эхний тооллого",
        worker_name: session.fullName || "Эзэн",
        date: nowIso,
        ...(baseline ? { incident_type: "baseline_count" } : {}),
      }));
      const { error } = await supabaseAdmin.from("inventory_logs").insert(logs);
      if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
      next.startingDone = ubDay(new Date());
    } else {
      return NextResponse.json({ ok: false, message: "Үйлдэл танигдаагүй." }, { status: 400 });
    }
    const features = mergeCountingSettings(loaded.features, next);
    const saveError = await saveCountingFeatures(session.clientId, features);
    if (saveError) return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
    return NextResponse.json({ ok: true, settings: next });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Алдаа гарлаа." }, { status: 500 });
  }
}
