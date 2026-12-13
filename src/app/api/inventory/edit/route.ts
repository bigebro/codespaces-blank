import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const WASTE_TYPES = new Set(["spoilage", "testing", "staff_meal", "other", "spill", "spilled"]);

/** Зөвхөн эзэн. Эрхийг клиентээс биш, токен + profiles-оос шалгана. */
async function ownerOnly(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data: auth } = await supabaseAdmin.auth.getUser(token);
  if (!auth.user) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("id, client_id, role, email")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!profile?.client_id || profile.role !== "owner") return null;
  return { id: profile.id as string, clientId: String(profile.client_id), email: String(profile.email || auth.user.email || "") };
}

function readNumber(raw: unknown): number | null | "bad" {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return "bad";
  return n;
}

/** Хуучин бичлэгийн тэмдэгтийг хадгална: хаягдал хасах, орлого/тооллого нэмэх. */
function signedQty(type: string, oldQty: number, input: number) {
  const t = String(type || "").toLowerCase();
  if (WASTE_TYPES.has(t)) return -Math.abs(input);
  if (t === "purchase" || t === "count") return Math.abs(input);
  return oldQty < 0 ? -Math.abs(input) : Math.abs(input);
}

export async function POST(request: Request) {
  try {
    const actor = await ownerOnly(request);
    if (!actor) return NextResponse.json({ ok: false, message: "Хуучин бичлэгийг зөвхөн эзэн засна." }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const logId = String(body.logId || "");
    if (!logId) return NextResponse.json({ ok: false, message: "Бичлэг сонгогдоогүй." }, { status: 400 });

    const qtyIn = readNumber(body.quantity);
    const costIn = readNumber(body.totalCost);
    if (qtyIn === "bad") return NextResponse.json({ ok: false, message: "Хэмжээ буруу байна." }, { status: 400 });
    if (costIn === "bad") return NextResponse.json({ ok: false, message: "Үнэ буруу байна." }, { status: 400 });

    const { data: log } = await supabaseAdmin
      .from("inventory_logs")
      .select("id, client_id, type, quantity, total_cost")
      .eq("id", logId)
      .eq("client_id", actor.clientId)
      .maybeSingle();
    if (!log) return NextResponse.json({ ok: false, message: "Бичлэг олдсонгүй." }, { status: 404 });

    const update: Record<string, number> = {};
    const edits: { field: string; old_value: string | null; new_value: string }[] = [];
    const oldQty = Number(log.quantity) || 0;
    if (qtyIn !== null) {
      const next = signedQty(String(log.type || ""), oldQty, qtyIn);
      if (next !== oldQty) {
        update.quantity = next;
        edits.push({ field: "quantity", old_value: String(oldQty), new_value: String(next) });
      }
    }
    if (costIn !== null) {
      if (log.type !== "purchase") {
        return NextResponse.json({ ok: false, message: "Үнийг зөвхөн орлогын бичлэг дээр засна." }, { status: 400 });
      }
      const oldCost = log.total_cost == null ? null : Number(log.total_cost);
      if (oldCost !== costIn) {
        update.total_cost = costIn;
        edits.push({ field: "total_cost", old_value: oldCost == null ? null : String(oldCost), new_value: String(costIn) });
      }
    }
    if (edits.length === 0) return NextResponse.json({ ok: true, unchanged: true, log, edits: [] });

    const { data: saved, error } = await supabaseAdmin
      .from("inventory_logs")
      .update(update)
      .eq("id", logId)
      .eq("client_id", actor.clientId)
      .select("*")
      .single();
    if (error || !saved) return NextResponse.json({ ok: false, message: error?.message || "Засвар хадгалагдсангүй." }, { status: 500 });

    const rows = edits.map((row) => ({
      ...row,
      client_id: actor.clientId,
      log_id: logId,
      edited_by: actor.id,
      edited_by_email: actor.email || null,
    }));
    const { data: logged, error: logError } = await supabaseAdmin.from("inventory_log_edits").insert(rows).select("*");
    if (logError) {
      return NextResponse.json({ ok: false, message: `Засвар хадгалагдсан ч түүх бичигдсэнгүй: ${logError.message}`, log: saved }, { status: 500 });
    }
    return NextResponse.json({ ok: true, log: saved, edits: logged || [] });
  } catch (err: any) {
    return NextResponse.json({ ok: false, message: err?.message || "Засвар хадгалагдсангүй." }, { status: 500 });
  }
}
