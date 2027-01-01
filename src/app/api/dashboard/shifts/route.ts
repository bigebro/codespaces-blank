import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { loadCountingSettings, saveCountingFeatures } from "@/lib/countingSettingsLoad";
import { closedMoment, missingParts, onTimeResult, parseClosingHour, shiftCloserName } from "@/lib/shiftAccountability";
import { ubClock } from "@/lib/lateShiftClose";
import { ubDay } from "@/lib/ubDate";

export const dynamic = "force-dynamic";

function dayText(iso: string) {
  const d = ubDay(iso);
  return `${Number(d.slice(5, 7))}-р сарын ${Number(d.slice(8, 10))}`;
}

/** Эзэнд: хаах цаг, сүүлийн ээлжүүдийг хэн хаасан, юу дутуу, цагтаа хаасан эсэх. Зөвхөн уншина. */
export async function GET(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  try {
    const loaded = await loadCountingSettings(session.clientId);
    const closingHour = parseClosingHour(loaded.features);
    const since = new Date(Date.now() - 8 * 86400000).toISOString();
    const { data, error } = await supabaseAdmin
      .from("shifts")
      .select("id, character_role, start_time, end_time, is_active, pos_z_image_url, closing_checklist")
      .eq("client_id", session.clientId)
      .gte("start_time", since)
      .order("start_time", { ascending: false })
      .limit(60);
    if (error) throw new Error(error.message);
    const lines: { id: string; text: string; tone: "warn" | "ok" }[] = [];
    for (const s of data || []) {
      const owner = String(s.character_role || "").trim() || "—";
      if (s.is_active) {
        lines.push({ id: s.id, text: `Хаагдаагүй ээлж: ${owner}, ${dayText(s.start_time)} ${ubClock(s.start_time)}-ээс`, tone: "warn" });
        continue;
      }
      const closer = shiftCloserName(s.closing_checklist);
      const who = !closer ? "Хэн хаасан нь тэмдэглэгдээгүй" : closer === owner ? `${owner} өөрөө хаасан` : `Ээлжийн ажилтан: ${owner}. Хаасан: ${closer}`;
      const missing = missingParts(s);
      const closedAt = closedMoment(s);
      const timing = onTimeResult(s.start_time, closedAt, closingHour);
      const timingText = timing === "on_time" ? "Цагтаа хаасан" : timing === "late" ? `Хоцорч хаасан (${closedAt ? ubClock(closedAt) : "—"})` : "";
      const parts = [`${dayText(s.start_time)}: ${who}`, missing.length ? `Дутуу: ${missing.join(", ")}` : "Дутуу зүйлгүй", timingText].filter(Boolean);
      lines.push({ id: s.id, text: parts.join(". "), tone: missing.length || timing === "late" ? "warn" : "ok" });
    }
    return NextResponse.json({ ok: true, closingHour, canEdit: session.role === "owner", lines: lines.slice(0, 8) });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Уншиж чадсангүй." }, { status: 500 });
  }
}

/** Эзэн хаах цагийг тохируулна. features.shifts.closingHour. Бусад түлхүүрийг хөндөхгүй. */
export async function POST(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  if (session.role !== "owner") return NextResponse.json({ ok: false, message: "Зөвхөн эзэн өөрчилнө." }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const raw = body.closingHour == null ? "" : String(body.closingHour).trim();
  if (raw && !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) return NextResponse.json({ ok: false, message: "Цаг буруу байна." }, { status: 400 });
  const loaded = await loadCountingSettings(session.clientId);
  if (!loaded.ok) return NextResponse.json({ ok: false, message: "Тохиргоо хадгалах боломжгүй байна." }, { status: 500 });
  const features = loaded.features && typeof loaded.features === "object" && !Array.isArray(loaded.features) ? { ...(loaded.features as Record<string, unknown>) } : {};
  const shifts = features.shifts && typeof features.shifts === "object" && !Array.isArray(features.shifts) ? { ...(features.shifts as Record<string, unknown>) } : {};
  if (raw) shifts.closingHour = raw;
  else delete shifts.closingHour;
  features.shifts = shifts;
  const err = await saveCountingFeatures(session.clientId, features);
  if (err) return NextResponse.json({ ok: false, message: err }, { status: 500 });
  return NextResponse.json({ ok: true, closingHour: raw || null });
}
