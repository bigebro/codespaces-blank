import { after } from "next/server";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireKioskWorker } from "@/lib/kioskAuth";
import { buildCyclePlan } from "@/lib/cyclePlan";
import { countPrecheck, loadCountingSettings, saveCountingFeatures } from "@/lib/countingSettingsLoad";
import { mergeCountingSettings } from "@/lib/countingSettings";
import { loadKioskPhase4 } from "@/lib/phase4Load";
import { buildCountLog, displaySourceNote, openingInsertDecision } from "@/lib/shiftCycle";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { convertToIngredientUnit } from "@/lib/units";
import { isMissingSchemaError, withDefaultCountDetail, withoutCountMethodFields } from "@/lib/countSchema";
import { zPhotoMissingMarker, CHECK_MOVED_NOTE, CHECK_SALES_NOTE, answeredEndIso, closeLogDate, closedSameNight, canPostponeCount, checklistRows, isPostponedMarker, pendingCountDate, postponedMarker, postponedState, hoursAsk, isLateClose, lateClosePrompt, preferUncountedClose, lateCloseRowDate, prefillEndClock } from "@/lib/lateShiftClose";
import { shiftCloserMarker } from "@/lib/shiftAccountability";
import { bestIngredientMatch } from "@/lib/importNameMatch";
import { ubDay } from "@/lib/ubDate";

function closeRowId(shiftId: string, index: number) {
  const hex = createHash("sha256").update(`close:${shiftId}:${index}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


// Цагийн асуултын нөхцөл: closeInfo болон close хоёуланд сервер өөрөө шалгана.
async function serverHoursAsk(
  worker: { clientId: string; workerId: string; workerName: string; role: string },
  shift: { id: string; start_time: string | null; character_role: string | null },
  nowIso: string,
) {
  const [{ data: profile }, { data: shiftLogs }, { data: past }] = await Promise.all([
    supabaseAdmin.from("profiles").select("salary_type, role").eq("id", worker.workerId).eq("client_id", worker.clientId).maybeSingle(),
    supabaseAdmin.from("inventory_logs").select("staff_id").eq("client_id", worker.clientId).eq("shift_id", shift.id).limit(2000),
    supabaseAdmin
      .from("shifts")
      .select("character_role, start_time, end_time, is_active")
      .eq("client_id", worker.clientId)
      .eq("character_role", String(shift.character_role || ""))
      .eq("is_active", false)
      .order("start_time", { ascending: false })
      .limit(60),
  ]);
  const staff = new Set((shiftLogs || []).map((row: { staff_id?: string | null }) => row.staff_id).filter(Boolean));
  const name = String(shift.character_role || "");
  const prefill = prefillEndClock(past || [], name, shift.start_time);
  return hoursAsk({
    startTime: shift.start_time,
    nowIso,
    salaryType: profile?.salary_type ?? "hourly",
    role: profile?.role ?? worker.role,
    staffCount: Math.max(1, staff.size),
    prefill,
    askEmpty: !prefill && Boolean(prefillEndClock(past || [], name)),
    samePerson: worker.workerName === String(shift.character_role || ""),
  });
}

// Хойшлуулсан тооллого: хаагдсан ээлжүүд ба барааны тооллого сүүлд бичигдсэн цаг (огнооны хүрээнээс үл хамаарна).
async function loadPostponed(clientId: string) {
  const [closed, last] = await Promise.all([
    supabaseAdmin.from("shifts").select("id, start_time, is_active, closing_checklist").eq("client_id", clientId).eq("is_active", false).order("start_time", { ascending: false }).limit(60),
    supabaseAdmin.from("inventory_logs").select("created_at").eq("client_id", clientId).eq("type", "count").not("ingredient_id", "is", null).order("created_at", { ascending: false }).limit(1),
  ]);
  if (closed.error || last.error) return null;
  return { closed: closed.data || [], ...postponedState(closed.data || [], last.data?.[0]?.created_at || null) };
}

/** Ижил хойшлуулалтын ижил мөр үргэлж ижил id-тэй: давхар товшилт хоёр дахь удаагаа бичигдэхгүй. */
function rowId(key: string) {
  const h = createHash("sha256").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const dynamic = "force-dynamic";

const LOG_TYPES = new Set([
  "count",
  "purchase",
  "spoilage",
  "staff_meal",
  "testing",
  "sale",
  "other",
]);

function cost0(row: { total_cost?: unknown }) {
  return Number(row.total_cost) || 0;
}

function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, message, ...extra }, { status });
}

async function weightedPrice(ingredientId: string, addedQty: number, addedCost: number) {
  const { data: ing } = await supabaseAdmin
    .from("ingredients")
    .select("unit_price, current_stock")
    .eq("id", ingredientId)
    .maybeSingle();
  if (!ing || addedQty <= 0 || addedCost <= 0) return;
  const price = Number(ing.unit_price) || 0;
  const stock = Number(ing.current_stock) || 0;
  const before = Math.max(0, stock - addedQty);
  const next = price <= 0 || before <= 0 ? addedCost / addedQty : (before * price + addedCost) / (before + addedQty);
  if (!Number.isFinite(next) || next < 0) return;
  if (price > 0 && (next > price * 10 || next < price / 10)) return;
  await supabaseAdmin
    .from("ingredients")
    .update({ unit_price: Math.round(next * 100) / 100 })
    .eq("id", ingredientId);
}

async function duplicatePurchase(clientId: string, ingredientId: string, qty: number, cost: number) {
  const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabaseAdmin
    .from("inventory_logs")
    .select("id, date")
    .eq("client_id", clientId)
    .eq("ingredient_id", ingredientId)
    .eq("type", "purchase")
    .eq("quantity", qty)
    .eq("total_cost", cost)
    .gte("date", since)
    .limit(1);
  return data?.[0] || null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const worker = await requireKioskWorker(body.deviceToken, body.workerToken);
    if (!worker) return fail("Таблет нэвтрэлт хүчингүй. Дахин PIN оруулна уу.", 401);

    const action = String(body.action || "");
    const nowIso = new Date().toISOString();

    if (action === "logs.checkDuplicate") {
      const ingredientId = String(body.ingredient_id || body.ingredientId || "");
      if (!ingredientId) return fail("Бараа олдсонгүй.");
      const { data: ing } = await supabaseAdmin
        .from("ingredients")
        .select("id, unit, client_id")
        .eq("id", ingredientId)
        .maybeSingle();
      if (!ing || ing.client_id !== worker.clientId) return fail("Бараа олдсонгүй.");
      const qty = convertToIngredientUnit(Number(body.quantity), body.input_unit, ing.unit || "");
      if (!Number.isFinite(qty)) return fail("Тоо хэмжээ буруу байна. Хоосон эсвэл үсэг бичсэн байна.");
      const existing = await duplicatePurchase(worker.clientId, ingredientId, Math.abs(qty), Number(body.total_cost) || 0);
      return NextResponse.json({ ok: true, duplicate: Boolean(existing) });
    }

    const needsShift = action === "logs.insert" || action === "ingredient.create" || action === "cycle.plan";
    const { data: openShiftRow } = needsShift
  ? await supabaseAdmin
      .from("shifts")
      .select("id")
      .eq("client_id", worker.clientId)
      .eq("is_active", true)
      .eq("character_role", worker.workerName)
      .order("start_time", { ascending: false })
      .limit(1)
      .maybeSingle()
  : { data: null };
    let shiftId = openShiftRow?.id || null;
    if (action === "logs.insert" && typeof body.shift_id === "string" && body.shift_id) {
      // Товч дарах үед авсан ээлж: дараалалд хүлээсэн бичлэг өөр ээлжид орохгүй.
      const { data: captured } = await supabaseAdmin
        .from("shifts")
        .select("id, character_role")
        .eq("id", body.shift_id)
        .eq("client_id", worker.clientId)
        .maybeSingle();
      if (!captured || String(captured.character_role || "") !== worker.workerName) return fail("Ээлж олдсонгүй. Дахин нэвтэрнэ үү.", 409);
      shiftId = captured.id;
    }

    if (action === "logs.insert") {
      const rows = Array.isArray(body.logs) ? body.logs : [];
      if (rows.length === 0) return fail("Хадгалах мөр алга.");
      if (rows.length > 80) return fail("Нэг дор хэт олон мөр байна.");
      if (shiftId && rows.some((row: { incident_type?: string | null }) => row.incident_type === "opening_recount")) {
        const { data: existingOpening, error: existingError } = await supabaseAdmin
          .from("inventory_logs")
          .select("id")
          .eq("client_id", worker.clientId)
          .eq("shift_id", shiftId)
          .eq("incident_type", "opening_recount")
          .limit(1);
        if (existingError) return fail(existingError.message, 500);
        const decision = openingInsertDecision({
          rows,
          existingOpening: (existingOpening || []).length > 0,
        });
        if (!decision.write) return NextResponse.json({ ok: true, ids: decision.ids });
      }
      // Дахин оролдлого давхар хадгалахгүй: клиент өөрөө үүсгэсэн id.
      const clientIds = rows.map((row: { id?: unknown }) => (typeof row.id === "string" ? row.id : ""));
      if (clientIds.some(Boolean)) {
        if (!clientIds.every((id: string) => UUID_RE.test(id))) return fail("Бүртгэлийн дугаар буруу байна.");
        const { data: existingIds, error: existingIdsError } = await supabaseAdmin
          .from("inventory_logs")
          .select("id, client_id")
          .in("id", clientIds);
        if (existingIdsError) return fail(existingIdsError.message, 500);
        if ((existingIds || []).some((r: { client_id: string }) => r.client_id !== worker.clientId)) {
          return fail("Энэ бүртгэлийн дугаар өөр кафед хамаарна.", 409, { code: "foreign_id" });
        }
        if ((existingIds || []).length === clientIds.length) {
          return NextResponse.json({ ok: true, ids: clientIds, already: true });
        }
        if ((existingIds || []).length > 0) return fail("Зарим мөр аль хэдийн хадгалагдсан байна. Жагсаалтаа шалгана уу.", 409);
      }
      const prepared: Record<string, any>[] = [];
      for (const row of rows) {
        const type = String(row.type || "");
        if (!LOG_TYPES.has(type)) return fail("Буруу бүртгэлийн төрөл.");
        const when = row.date ? new Date(row.date) : new Date(nowIso);
        if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 5 * 60 * 1000) {
          return fail("Ирээдүйн огноо зөвшөөрөгдөхгүй.");
        }
        let qty = Number(row.quantity);
        if (!Number.isFinite(qty)) return fail("Тоо хэмжээ буруу байна. Хоосон эсвэл үсэг бичсэн байна.");
        let ingredientId = row.ingredient_id || null;
        if (ingredientId) {
          const { data: ing } = await supabaseAdmin
            .from("ingredients")
            .select("id, unit, client_id")
            .eq("id", ingredientId)
            .maybeSingle();
          if (!ing || ing.client_id !== worker.clientId) return fail("Бараа олдсонгүй.");
          qty = convertToIngredientUnit(qty, row.input_unit, ing.unit || "");
        }
        if (type === "purchase" && !ingredientId && row.is_food !== false && row.non_food_item) {
          // «Орц» гэж сонгосон, каталогт байхгүй нэр: зөвхөн тэр үед шинэ орц үүсгэнэ.
          if (row.create_ingredient === true) {
            const newName = String(row.non_food_item).trim();
            const { data: sameName } = await supabaseAdmin
              .from("ingredients")
              .select("id, unit")
              .eq("client_id", worker.clientId)
              .ilike("name", newName.replace(/[%_]/g, "\\$&"))
              .limit(1)
              .maybeSingle();
            if (sameName) {
              ingredientId = sameName.id;
              qty = convertToIngredientUnit(qty, row.input_unit, sameName.unit || "");
            } else {
              const unitPrice = Math.abs(qty) > 0 && cost0(row) > 0 ? Math.round((cost0(row) / Math.abs(qty)) * 100) / 100 : 0;
              const { data: created, error: createError } = await supabaseAdmin
                .from("ingredients")
                .insert([{ client_id: worker.clientId, name: newName, unit: ["ш", "гр", "кг", "мл", "л"].includes(String(row.new_unit || "")) ? String(row.new_unit) : "ш", unit_price: unitPrice, current_stock: 0 }])
                .select("id")
                .single();
              if (createError || !created) return fail(createError?.message || "Шинэ орц үүсгэж чадсангүй.", 500);
              ingredientId = created.id;
            }
          } else {
            return fail(`"${row.non_food_item}" аль орц болохыг сонгоно уу.`, 409, { code: "needs_match" });
          }
        }
        const cost = Number(row.total_cost) || 0;
        if (type === "purchase" && ingredientId && !body.confirmDuplicate) {
          const existing = await duplicatePurchase(worker.clientId, ingredientId, Math.abs(qty), cost);
          if (existing) {
            return fail("Сүүлийн 45 хоногт ийм орлого бүртгэгдсэн байна. Давхардаж байвал баталгаажуулна уу.", 409, {
              code: "duplicate",
            });
          }
        }
        prepared.push({
          ...(typeof row.id === "string" && row.id ? { id: row.id } : {}),
          client_id: worker.clientId,
          ingredient_id: ingredientId,
          non_food_item: ingredientId ? null : row.non_food_item || null,
          quantity: qty,
          total_cost: cost,
          type,
          payment_method: row.payment_method || null,
          image_url: row.image_url || null,
          is_ebarimt: row.is_ebarimt === true,
          incident_type: row.incident_type ?? null,
          reported_against_worker: row.reported_against_worker || null,
          notes: displaySourceNote(String(row.notes || "")).slice(0, 500),
          worker_name: worker.workerName,
          created_by: worker.workerId,
          staff_id: worker.workerId,
          shift_id: shiftId,
          date: when.toISOString(),
        });
        const method = String(row.count_method || "");
        if (method === "exact" || method === "rough" || method === "bottle") {
          prepared[prepared.length - 1].count_method = method;
          if (row.count_detail && typeof row.count_detail === "object") {
            prepared[prepared.length - 1].count_detail = row.count_detail;
          }
        }
      }
      let inserted = await supabaseAdmin.from("inventory_logs").insert(withDefaultCountDetail(prepared)).select("id");
      if (inserted.error && isMissingSchemaError(inserted.error)) {
        inserted = await supabaseAdmin.from("inventory_logs").insert(withoutCountMethodFields(prepared)).select("id");
      }
      if (inserted.error?.code === "23505" && clientIds.some(Boolean)) {
        // Зэрэг ирсэн давтан хүсэлт: бүгд энэ кафед хадгалагдсан бол амжилттай.
        const { data: saved } = await supabaseAdmin.from("inventory_logs").select("id").eq("client_id", worker.clientId).in("id", clientIds);
        if ((saved || []).length === clientIds.length) return NextResponse.json({ ok: true, ids: clientIds, already: true });
        return fail("Энэ бүртгэлийн дугаар өөр кафед хамаарна.", 409, { code: "foreign_id" });
      }
      const { data, error } = inserted;
      if (error) return fail(error.message, 500);
      const aliases = Array.isArray(body.aliases) ? body.aliases : [];
      clearAnalyticsCache(worker.clientId);
      after(async () => {
        try {
          for (const row of prepared) {
            if (row.type === "purchase" && row.ingredient_id && row.total_cost > 0 && row.quantity > 0) {
              await weightedPrice(row.ingredient_id, row.quantity, row.total_cost);
            }
          }
          await Promise.all(
            aliases.map((alias: { phrase?: string; ingredient_id?: string }) => {
              const phrase = String(alias.phrase || "").trim().toLowerCase();
              if (phrase.length < 2 || !alias.ingredient_id) return Promise.resolve();
              return supabaseAdmin.from("learned_aliases").upsert(
                [{ client_id: worker.clientId, phrase, ingredient_id: alias.ingredient_id }],
                { onConflict: "client_id,phrase" },
              );
            }),
          );
        } catch (err) {
          console.error("[kiosk logs.insert after]", err);
        }
      });
      return NextResponse.json({ ok: true, ids: (data || []).map((row) => row.id) });
    }

    if (action === "logs.delete") {
      const id = String(body.id || "");
      if (!id || id.startsWith("temp-")) return fail("Устгах бүртгэл олдсонгүй.");
      const { data: existing } = await supabaseAdmin
        .from("inventory_logs")
        .select("id, created_by, worker_name")
        .eq("id", id)
        .eq("client_id", worker.clientId)
        .maybeSingle();
      if (!existing) return fail("Устгах бүртгэл олдсонгүй.");
      const owns =
        existing.created_by === worker.workerId ||
        (!existing.created_by && existing.worker_name === worker.workerName);
      if (!owns) return fail("Зөвхөн өөрийн бүртгэлийг буцаана.", 403);
      const { error } = await supabaseAdmin.from("inventory_logs").delete().eq("id", id).eq("client_id", worker.clientId);
      if (error) return fail(error.message, 500);
      if (body.aliasId) {
        await supabaseAdmin.from("learned_aliases").delete().eq("id", body.aliasId).eq("client_id", worker.clientId);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "shift.start") {
      const { data, error } = await supabaseAdmin
        .from("shifts")
        .insert([
          {
            client_id: worker.clientId,
            character_role: worker.workerName,
            is_active: true,
            start_notes: String(body.start_notes || "Ээлж хэвийн хүлээн авсан.").slice(0, 500),
            start_evidence_image: body.start_evidence_image || null,
            daily_tasks_checklist: body.daily_tasks_checklist || [],
          },
        ])
        .select("*")
        .single();
      if (error || !data) return fail(error?.message || "Ээлж үүсгэж чадсангүй.", 500);
      return NextResponse.json({ ok: true, shift: data });
    }

    if (action === "shift.patch") {
      const id = String(body.id || "");
      const patch: Record<string, unknown> = {};
      if ("daily_tasks_checklist" in body) patch.daily_tasks_checklist = body.daily_tasks_checklist;
      const { error } = await supabaseAdmin
        .from("shifts")
        .update(patch)
        .eq("id", id)
        .eq("client_id", worker.clientId)
        .eq("is_active", true);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true });
    }

    if (action === "shift.closeInfo") {
      const id = String(body.id || "");
      const { data: shift } = await supabaseAdmin
        .from("shifts")
        .select("id, start_time, character_role")
        .eq("id", id)
        .eq("client_id", worker.clientId)
        .eq("is_active", true)
        .maybeSingle();
      if (!shift) return fail("Ээлж аль хэдийн хаагдсан эсвэл олдсонгүй.", 409);
      const prompt = lateClosePrompt(shift.start_time, nowIso);
      if (!prompt) return NextResponse.json({ ok: true, prompt: null, hours: { ask: false, question: null, prefill: null } });
      const hours = await serverHoursAsk(worker, { id, start_time: shift.start_time, character_role: shift.character_role }, nowIso);
      // Өнөөдрийн борлуулалт эхэлсэн эсэх (зөвхөн уншина).
      const { data: todaySales } = await supabaseAdmin
        .from("sales_logs")
        .select("id")
        .eq("client_id", worker.clientId)
        .gte("date", ubDay(nowIso) + "T00:00:00+08:00")
        .limit(1);
      const preferUncounted = preferUncountedClose(shift.start_time, nowIso, (todaySales || []).length > 0);
      return NextResponse.json({ ok: true, prompt, hours, preferUncounted });
    }

    if (action === "shift.close") {
      const id = String(body.id || "");
      const counts = Array.isArray(body.counts) ? body.counts : [];
      const extraIds = [
        ...(Array.isArray(body.waste) ? body.waste : []),
        ...(Array.isArray(body.unexplained) ? body.unexplained : []),
      ].map((row: any) => String(row.ingredientId || row.ingredient_id || "")).filter(Boolean);
      const ids = [...counts.map((c: any) => String(c.ingredient_id || "")).filter(Boolean), ...extraIds];
      const postponed = body.postpone_count === true;
      if (counts.some((c: any) => !c.ingredient_id)) return fail("Бараа дутуу байна.");
      if (ids.length > 0) {
        const { data: own } = await supabaseAdmin.from("ingredients").select("id").eq("client_id", worker.clientId).in("id", [...new Set(ids)]);
        const ownIds = new Set((own || []).map((r: any) => r.id));
        if (ids.some((x: string) => !ownIds.has(x))) return fail("Бараа олдсонгүй.", 403);
      }
      const { data: openShift } = await supabaseAdmin.from("shifts").select("id, start_time, character_role").eq("id", id).eq("client_id", worker.clientId).eq("is_active", true).maybeSingle();
      if (!openShift) {
        // Давтан хүсэлт: энэ ээлж аль хэдийн хаагдсан бол дахин юу ч бичихгүй, амжилттай гэж хариулна.
        const { data: closedShift } = await supabaseAdmin.from("shifts").select("id, is_active").eq("id", id).eq("client_id", worker.clientId).maybeSingle();
        if (closedShift && closedShift.is_active === false) {
          // Энэ хүсэлтийн мөр хадгалагдсан эсэхийг шалгана: өөр газраас хаагдсан бол тооллого, касс ороогүй гэж үнэнээр хэлнэ.
          const { data: ownRow } = await supabaseAdmin.from("inventory_logs").select("id").eq("client_id", worker.clientId).eq("id", closeRowId(id, 0)).maybeSingle();
          if (ownRow) return NextResponse.json({ ok: true, already: true });
          return fail("Энэ ээлж өмнө нь хаагдсан байна. Одоо оруулсан тооллого, касс хадгалагдаагүй.", 409, { code: "closed_elsewhere" });
        }
        return fail("Ээлж аль хэдийн хаагдсан эсвэл олдсонгүй.", 409);
      }
      // Өмнөх бизнесийн өдрийн ээлжийг маргааш нь хаавал тооллого, хаягдал, зөрүү, касс тухайн өдрийн төгсгөлд бичигдэнэ.
      const logDate = closeLogDate(openShift.start_time, nowIso);
      // Цагийн ажилтан дууссан цагаа оруулсан бол ээлжийн дуусах цаг нь тэр.
      // Хожуу хаалтад цаг оруулаагүй бол end_time хоосон (цаг тодорхойгүй). Тухайн өдөртөө хаавал хаасан агшин хэвээр.
      const late = isLateClose(openShift.start_time, nowIso);
      // Тооллогогүй хаалт: зөвхөн эзний өөрийн сонголт. Үүргийг сервер өөрөө профайлаас уншина.
      if (postponed && !canPostponeCount(worker.role)) return fail("Тооллогогүй ээлж хаах эрх зөвхөн эзэнд бий. Тоолоод хаана уу.", 403);
      if (!postponed && counts.length === 0) return fail("Эхлээд тооллогоо дуусгана уу.");
      if (postponed && counts.length > 0) return fail("Тооллогогүй хаалтад тооллого илгээхгүй.");
      let endTime: string | null = late && !closedSameNight(openShift.start_time, nowIso) ? null : nowIso;
      if (late && typeof body.end_time_answer === "string" && body.end_time_answer.trim()) {
        const allowed = await serverHoursAsk(worker, { id, start_time: openShift.start_time, character_role: openShift.character_role }, nowIso);
        if (allowed.ask) {
          const answered = answeredEndIso(String(openShift.start_time || ""), body.end_time_answer);
          if (!answered) return fail("Дууссан цаг буруу байна. Ээлж эхэлснээс хойшхи цагийг бичнэ үү.");
          endTime = answered;
        }
      }
      // Хожуу хаалт: logDate-ээс хойш бүртгэлтэй барааг олж, тэдгээрийн мөрийг хаасан агшнаар бичнэ.
      const movedIds = new Set<string>();
      let salesBeforeCount = false;
      if (late) {
        const closeIds = [...new Set(ids)];
        if (closeIds.length) {
          const { data: moved, error: movedError } = await supabaseAdmin
            .from("inventory_logs")
            .select("ingredient_id")
            .eq("client_id", worker.clientId)
            .in("ingredient_id", closeIds)
            .gt("date", logDate)
            .limit(5000);
          if (movedError) return fail("Хаалтыг хадгалж чадсангүй. Дахин оролдоно уу.", 500);
          for (const row of moved || []) if (row.ingredient_id) movedIds.add(String(row.ingredient_id));
        }
        const { data: salesAfter, error: salesError } = await supabaseAdmin
          .from("sales_logs")
          .select("id")
          .eq("client_id", worker.clientId)
          .gt("date", logDate)
          .limit(1);
        if (salesError) return fail("Хаалтыг хадгалж чадсангүй. Дахин оролдоно уу.", 500);
        salesBeforeCount = (salesAfter || []).length > 0;
      }
      const rowDate = (ingredientId: string | null | undefined) => lateCloseRowDate(late, ingredientId, movedIds, logDate, nowIso);
      const logs: Record<string, unknown>[] = [];
      for (const item of counts) {
        const qty = Number(item.quantity);
        if (!Number.isFinite(qty) || qty < 0) return fail("Хаалтын тоо буруу байна.");
        const method = String(item.count_method || "");
        logs.push(buildCountLog({
          clientId: worker.clientId,
          ingredientId: item.ingredient_id,
          quantity: qty,
          now: rowDate(item.ingredient_id),
          workerName: worker.workerName,
          workerId: worker.workerId,
          shiftId: id,
          incidentType: "daily_cycle_count",
          notes: (`Ээлж хаалтын тооллого: ${item.name || ""}` +
            (late && movedIds.has(String(item.ingredient_id)) ? CHECK_MOVED_NOTE : "") +
            (salesBeforeCount ? CHECK_SALES_NOTE : "")).slice(0, 500),
          countMethod: method === "exact" || method === "rough" || method === "bottle" ? method : undefined,
          countDetail: item.count_detail && typeof item.count_detail === "object" ? item.count_detail : undefined,
        }));
      }
      for (const item of Array.isArray(body.waste) ? body.waste : []) {
        const type = String(item.type || "");
        if (!["spoilage", "testing", "staff_meal", "other"].includes(type)) return fail("Хаягдлын төрөл буруу.");
        const qty = Number(item.qty ?? item.quantity);
        if (!Number.isFinite(qty) || qty < 0) return fail("Хаягдлын тоо буруу.");
        if (qty === 0) continue;
        logs.push({
          client_id: worker.clientId,
          ingredient_id: item.ingredientId || item.ingredient_id,
          quantity: -Math.abs(qty),
          type,
          incident_type: "shift_waste",
          notes: String(item.reason || "Хаягдал").slice(0, 500),
          worker_name: worker.workerName,
          created_by: worker.workerId,
          staff_id: worker.workerId,
          shift_id: id,
          date: rowDate(item.ingredientId || item.ingredient_id),
        });
      }
      // Хойшлуулсан хаалт: тайлбаргүй зөрүү бичихгүй.
      for (const item of postponed ? [] : Array.isArray(body.unexplained) ? body.unexplained : []) {
        const qty = Number(item.qty ?? item.quantity);
        if (!Number.isFinite(qty) || qty === 0) continue;
        const cost = item.money == null ? null : Number(item.money);
        logs.push({
          client_id: worker.clientId,
          ingredient_id: item.ingredientId || item.ingredient_id,
          quantity: qty,
          total_cost: cost != null && Number.isFinite(cost) ? cost : null,
          type: "other",
          incident_type: "unexplained_gap",
          notes: "Тайлбаргүй зөрүү",
          worker_name: worker.workerName,
          created_by: worker.workerId,
          staff_id: worker.workerId,
          shift_id: id,
          date: rowDate(item.ingredientId || item.ingredient_id),
        });
      }
      const cash = Number(body.cash);
      if (Number.isFinite(cash) && cash >= 0) {
        logs.push({
          client_id: worker.clientId,
          ingredient_id: null,
          non_food_item: "Кассын хаалтын үлдэгдэл",
          quantity: 1,
          total_cost: cash,
          type: "count",
          payment_method: "cash",
          notes: `Кассын тоолсон бэлэн мөнгө: ${cash}`,
          worker_name: worker.workerName,
          created_by: worker.workerId,
          staff_id: worker.workerId,
          shift_id: id,
          date: logDate,
        });
      }
      // Мөр бүрийн id ээлжээс тогтмол үүснэ: хаалт дундаасаа тасарч дахин илгээгдвэл мөр давхардахгүй.
      logs.forEach((row, index) => {
        row.id = closeRowId(id, index);
      });
      if (logs.length) {
        let inserted = await supabaseAdmin.from("inventory_logs").insert(withDefaultCountDetail(logs));
        if (inserted.error && isMissingSchemaError(inserted.error)) {
          inserted = await supabaseAdmin.from("inventory_logs").insert(withoutCountMethodFields(logs));
        }
        if (inserted.error?.code === "23505") {
          const rowIds = logs.map((row) => row.id as string);
          const { data: saved } = await supabaseAdmin.from("inventory_logs").select("id").eq("client_id", worker.clientId).in("id", rowIds);
          const have = new Set((saved || []).map((r: { id: string }) => r.id));
          const missing = logs.filter((row) => !have.has(row.id as string));
          if (missing.length === logs.length) return fail("Хаалтын бүртгэлийн дугаар давхцаж байна.", 409);
          if (missing.length) {
            let again = await supabaseAdmin.from("inventory_logs").insert(withDefaultCountDetail(missing));
            if (again.error && isMissingSchemaError(again.error)) again = await supabaseAdmin.from("inventory_logs").insert(withoutCountMethodFields(missing));
            if (again.error) return fail(again.error.message, 500);
          }
        } else if (inserted.error) return fail(inserted.error.message, 500);
      }
      const { error: shiftError } = await supabaseAdmin
        .from("shifts")
        .update({
          is_active: false,
          end_time: endTime,
          pos_z_image_url: body.pos_z_image_url || null,
          closing_checklist: [
            ...(postponed
              ? [...(Array.isArray(body.closing_checklist) ? body.closing_checklist.filter((r: any) => r && !r.ingredient_id) : []), postponedMarker(nowIso)]
              : Array.isArray(body.closing_checklist) ? body.closing_checklist : []),
            // Зураггүй хаасан бол хэн хаасныг тэмдэглэнэ: эзний «Борлуулалт ороогүй ээлж» жагсаалтад гарна.
            ...(body.pos_z_image_url ? [] : [zPhotoMissingMarker(nowIso, worker.workerName)]),
            // Хэн хаасныг үргэлж тэмдэглэнэ. counted_at нь хаасан агшин тул хаасан цагийг хойшлуулахгүй.
            shiftCloserMarker(nowIso, worker.workerName, String(openShift.character_role || "")),
          ],
        })
        .eq("id", id)
        .eq("client_id", worker.clientId);
      if (shiftError) return fail(shiftError.message, 500);
      return NextResponse.json({ ok: true });
    }

    if (action === "ingredient.create") {
      const name = String(body.name || "").trim();
      const unit = ["ш", "мл", "гр"].includes(body.unit) ? body.unit : "ш";
      const qty = Number(body.qty);
      const cost = Number(body.cost) || 0;
      if (!name || !Number.isFinite(qty) || qty <= 0) return fail("Шинэ барааны нэр, тоо буруу.");
      if (!(cost > 0)) return fail("Шинэ барааны үнийг оруулна уу. Үнэгүй бараа бүртгэхгүй.", 400);
      const { data: catalog } = await supabaseAdmin
        .from("ingredients")
        .select("id, name")
        .eq("client_id", worker.clientId)
        .limit(5000);
      const near = bestIngredientMatch(name, (catalog || []) as { id: string; name: string }[]);
      if (near && near.exact) return fail(`"${near.name}" аль хэдийн бүртгэлтэй. Тэр барааг сонгоно уу.`, 409);
      if (near && body.confirm_similar !== true) {
        return fail(`Ойролцоо нэртэй "${near.name}" бүртгэлтэй. Тэр бараа мөн бол буцаад сонгоно уу. Өөр бараа бол дахин батална уу.`, 409, { code: "similar_name", similar: near.name });
      }
      const unitPrice = Math.round((cost / qty) * 100) / 100;
      const { data: created, error } = await supabaseAdmin
        .from("ingredients")
        .insert([{ client_id: worker.clientId, name, unit, unit_price: unitPrice, current_stock: 0 }])
        .select("id")
        .single();
      if (error || !created) return fail(error?.message || "Бараа үүсгэж чадсангүй.", 500);
      const { data: log, error: logError } = await supabaseAdmin
        .from("inventory_logs")
        .insert([
          {
            client_id: worker.clientId,
            ingredient_id: created.id,
            quantity: qty,
            total_cost: cost,
            type: "purchase",
            payment_method: "bank",
            image_url: body.image_url || null,
            is_ebarimt: false,
            notes: "Таблет дээр шинээр үүсгэж орлого авсан",
            worker_name: worker.workerName,
            created_by: worker.workerId,
            staff_id: worker.workerId,
            shift_id: shiftId,
            date: nowIso,
          },
        ])
        .select("id")
        .single();
      if (logError) return fail(logError.message, 500);
      const { data: fresh } = await supabaseAdmin
        .from("ingredients")
        .select("current_stock")
        .eq("id", created.id)
        .maybeSingle();
      if ((Number(fresh?.current_stock) || 0) === 0) {
        await supabaseAdmin.from("ingredients").update({ current_stock: qty }).eq("id", created.id);
      }
      return NextResponse.json({ ok: true, id: created.id, logId: log?.id });
    }

    if (action === "alias.upsert") {
      const phrase = String(body.phrase || "").trim().toLowerCase();
      if (phrase.length < 2 || !body.ingredient_id) return fail("Холбох нэр дутуу.");
      const { data, error } = await supabaseAdmin
        .from("learned_aliases")
        .upsert([{ client_id: worker.clientId, phrase, ingredient_id: body.ingredient_id }], { onConflict: "client_id,phrase" })
        .select("id")
        .single();
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true, id: data?.id });
    }

    if (action === "task.complete") {
      const taskId = String(body.id || "");
      const { data: task } = await supabaseAdmin
        .from("tasks")
        .select("id, task_type, client_id")
        .eq("id", taskId)
        .maybeSingle();
      if (!task || task.client_id !== worker.clientId) return fail("Даалгавар олдсонгүй.");
      if (task.task_type === "count") {
        const { error } = await supabaseAdmin
          .from("tasks")
          .update({ is_active: false })
          .eq("id", taskId)
          .eq("client_id", worker.clientId);
        if (error) return fail(error.message, 500);
      }
      return NextResponse.json({ ok: true });
    }

    // Ээлж хаалттай үед: эзэнд хойшлуулсан тооллогоо оруулах эсэхийг асууна. Бусдад асуухгүй.
    if (action === "count.pendingInfo" || action === "count.postponed" || action === "count.beforeOpen") {
      const owner = canPostponeCount(worker.role);
      if (!owner && action !== "count.pendingInfo") return fail("Хойшлуулсан тооллогыг зөвхөн эзэн оруулна.", 403);
      if (!owner) return NextResponse.json({ ok: true, ask: false });
      const [state, open] = await Promise.all([
        loadPostponed(worker.clientId),
        supabaseAdmin.from("shifts").select("id").eq("client_id", worker.clientId).eq("is_active", true).limit(1),
      ]);
      if (!state || open.error) return fail("Шалгаж чадсангүй. Дахин оролдоно уу.", 500);
      const shiftOpen = (open.data || []).length > 0;
      if (action === "count.pendingInfo") return NextResponse.json({ ok: true, ask: state.pending && !shiftOpen });
      if (!state.pending || !state.shift?.id) return NextResponse.json({ ok: true, skipped: true });
      if (action === "count.postponed") {
        if (state.laterAt && ubDay(state.laterAt) === ubDay(nowIso)) return NextResponse.json({ ok: true, skipped: true });
        const checklist = checklistRows(state.shift.closing_checklist).map((r) => (isPostponedMarker(r) ? { ...r, later_at: nowIso } : r));
        const { error } = await supabaseAdmin.from("shifts").update({ closing_checklist: checklist }).eq("id", state.shift.id).eq("client_id", worker.clientId);
        if (error) return fail(error.message, 500);
        return NextResponse.json({ ok: true });
      }
      if (shiftOpen) return fail("Ээлж нээлттэй байна. Тооллогоо ээлж хаахдаа хийнэ үү.", 409);
      const rows = Array.isArray(body.counts) ? body.counts : [];
      const waste = Array.isArray(body.waste) ? body.waste : [];
      const countIds = rows.map((c: any) => String(c?.ingredient_id || ""));
      if (!rows.length || countIds.some((x: string) => !x)) return fail("Эхлээд тооллогоо дуусгана уу.");
      if (new Set(countIds).size !== countIds.length) return fail("Нэг бараа хоёр удаа орсон байна.");
      const allIds = [...new Set([...countIds, ...waste.map((w: any) => String(w?.ingredientId || w?.ingredient_id || ""))])];
      const { data: own } = await supabaseAdmin.from("ingredients").select("id").eq("client_id", worker.clientId).in("id", allIds);
      if ((own || []).length !== allIds.length) return fail("Бараа олдсонгүй.", 403);
      const logDate = pendingCountDate(state.closed, nowIso);
      const [moved, sales] = await Promise.all([
        supabaseAdmin.from("inventory_logs").select("ingredient_id").eq("client_id", worker.clientId).in("ingredient_id", allIds).gt("date", logDate).limit(5000),
        supabaseAdmin.from("sales_logs").select("id").eq("client_id", worker.clientId).gt("date", logDate).limit(1),
      ]);
      if (moved.error || sales.error) return fail("Тооллогыг хадгалж чадсангүй. Дахин оролдоно уу.", 500);
      const movedIds = new Set<string>((moved.data || []).map((r: any) => String(r.ingredient_id || "")));
      const salesBefore = (sales.data || []).length > 0;
      const rowDate = (ingredientId: string) => lateCloseRowDate(true, ingredientId, movedIds, logDate, nowIso);
      const key = (kind: string, ingredientId: string) => rowId(`${worker.clientId}|${state.postponedAt}|${kind}|${ingredientId}`);
      const out: Record<string, unknown>[] = [];
      for (const item of rows) {
        const qty = Number(item.quantity);
        if (!Number.isFinite(qty) || qty < 0) return fail("Тооллогын тоо буруу байна.");
        const ingredientId = String(item.ingredient_id);
        const method = String(item.count_method || "");
        out.push({ id: key("count", ingredientId), ...buildCountLog({
          clientId: worker.clientId, ingredientId, quantity: qty, now: rowDate(ingredientId),
          workerName: worker.workerName, workerId: worker.workerId, shiftId: null, incidentType: "daily_cycle_count",
          notes: (`Хойшлуулсан тооллого: ${item.name || ""}` + (movedIds.has(ingredientId) ? CHECK_MOVED_NOTE : "") + (salesBefore ? CHECK_SALES_NOTE : "")).slice(0, 500),
          countMethod: method === "exact" || method === "rough" || method === "bottle" ? method : undefined,
          countDetail: item.count_detail && typeof item.count_detail === "object" ? item.count_detail : undefined,
        }) });
      }
      for (const [index, item] of waste.entries()) {
        const type = String(item.type || "");
        if (!["spoilage", "testing", "staff_meal", "other"].includes(type)) return fail("Хаягдлын төрөл буруу.");
        const qty = Number(item.qty ?? item.quantity);
        if (!Number.isFinite(qty) || qty < 0) return fail("Хаягдлын тоо буруу.");
        if (qty === 0) continue;
        const ingredientId = String(item.ingredientId || item.ingredient_id);
        out.push({ id: key(`waste${index}`, ingredientId), client_id: worker.clientId, ingredient_id: ingredientId, quantity: -Math.abs(qty), type, incident_type: "shift_waste", notes: String(item.reason || "Хаягдал").slice(0, 500), worker_name: worker.workerName, created_by: worker.workerId, staff_id: worker.workerId, date: rowDate(ingredientId) });
      }
      let inserted = await supabaseAdmin.from("inventory_logs").insert(withDefaultCountDetail(out));
      if (inserted.error && isMissingSchemaError(inserted.error)) inserted = await supabaseAdmin.from("inventory_logs").insert(withoutCountMethodFields(out));
      if (inserted.error?.code === "23505") {
        // Зэрэг ирсэн хоёр дахь хүсэлт: бүх мөр аль хэдийн хадгалагдсан бол амжилттай, үгүй бол мэдэгдэнэ.
        const { data: saved } = await supabaseAdmin.from("inventory_logs").select("id").eq("client_id", worker.clientId).in("id", out.map((r) => r.id as string));
        if ((saved || []).length === out.length) return NextResponse.json({ ok: true, skipped: true });
        return fail("Тооллого өөр дэлгэцээс хадгалагдсан байна. Жагсаалтаа дахин шалгана уу.", 409);
      }
      if (inserted.error) return fail(inserted.error.message, 500);
      clearAnalyticsCache(worker.clientId);
      return NextResponse.json({ ok: true });
    }

    if (action === "count.starting") {
      const rows = Array.isArray(body.counts) ? body.counts : [];
      const list = rows
        .map((c: any) => ({ id: String(c?.ingredient_id || ""), qty: Number(c?.quantity) }))
        .filter((c: { id: string; qty: number }) => c.id && Number.isFinite(c.qty) && c.qty >= 0);
      if (!list.length) return fail("Тооллого алга.");
      const ids = [...new Set(list.map((c: { id: string }) => c.id))];
      if (ids.length !== list.length) return fail("Нэг бараа хоёр удаа орсон байна.");
      const { data: own } = await supabaseAdmin.from("ingredients").select("id").eq("client_id", worker.clientId).in("id", ids);
      if ((own || []).length !== ids.length) return fail("Бараа олдсонгүй.", 403);
      const { data: open } = await supabaseAdmin.from("shifts").select("id").eq("client_id", worker.clientId).eq("is_active", true).limit(1);
      if ((open || []).length > 0) return fail("Ээлж нээлттэй байна. Эхний тооллогыг ээлж хаасны дараа хийнэ.", 409);
      const { count } = await supabaseAdmin.from("inventory_logs").select("id", { count: "exact", head: true }).eq("client_id", worker.clientId).eq("type", "count");
      const baseline = (count || 0) === 0;
      const logs = list.map((c: { id: string; qty: number }) => ({
        client_id: worker.clientId,
        ingredient_id: c.id,
        quantity: c.qty,
        type: "count",
        notes: "Эхний тооллого",
        worker_name: worker.workerName,
        created_by: worker.workerId,
        staff_id: worker.workerId,
        date: nowIso,
        ...(baseline ? { incident_type: "baseline_count" } : {}),
      }));
      const { error } = await supabaseAdmin.from("inventory_logs").insert(logs);
      if (error) return fail(error.message, 500);
      const loaded = await loadCountingSettings(worker.clientId);
      if (loaded.ok) {
        const next = { ...loaded.settings, startingDone: ubDay(nowIso) };
        await saveCountingFeatures(worker.clientId, mergeCountingSettings(loaded.features, next));
      }
      clearAnalyticsCache(worker.clientId);
      return NextResponse.json({ ok: true });
    }

    if (action === "cycle.plan") {
      const plan = await buildCyclePlan(worker.clientId, body.activeShiftId || shiftId);
      let precheckInfo = null;
      if (plan.precheck) {
        try {
          precheckInfo = await countPrecheck(worker.clientId);
        } catch {
          precheckInfo = null;
        }
      }
      return NextResponse.json({ ok: true, ...plan, precheckInfo });
    }

    if (action === "phase4.home") {
      const home = await loadKioskPhase4(worker.clientId, worker.workerId);
      return NextResponse.json({ ok: true, ...home });
    }

    return fail("Үйлдэл танигдаагүй.");
  } catch (err) {
    console.error("[kiosk ops]", err);
    return fail("Хадгалахад алдаа гарлаа.", 500);
  }
}
