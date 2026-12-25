import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { ownerCanFillEnd, ownerEndIso, shiftClosedAt } from "@/lib/lateShiftClose";

export const dynamic = "force-dynamic";

// Нэвтэрсэн эзэн/менежер. client_id зөвхөн session-оос.
async function ownerClient(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data: auth } = await supabaseAdmin.auth.getUser(token);
  if (!auth.user) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("id, client_id, role")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!profile?.client_id || (profile.role !== "owner" && profile.role !== "manager")) return null;
  return profile;
}

// Эзэн: дуусах цаг нь тодорхойгүй хаагдсан ээлжид цагийн ажилтны дууссан цагийг оруулна.
export async function POST(request: Request) {
  try {
    const actor = await ownerClient(request);
    if (!actor) return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });
    const clientId = actor.client_id as string;
    const body = await request.json().catch(() => ({}));
    const shiftId = String(body.shiftId || "");
    const { data: shift } = await supabaseAdmin
      .from("shifts")
      .select("id, start_time, end_time, is_active, character_role, closing_checklist")
      .eq("id", shiftId)
      .eq("client_id", clientId)
      .maybeSingle();
    if (!shift) return NextResponse.json({ ok: false, message: "Ээлж олдсонгүй." }, { status: 404 });
    if (shift.end_time) return NextResponse.json({ ok: false, message: "Энэ ээлжийн дуусах цаг аль хэдийн орсон байна." }, { status: 409 });
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, email, role, salary_type")
      .eq("client_id", clientId);
    if (!ownerCanFillEnd(shift, profiles || [])) {
      return NextResponse.json({ ok: false, message: "Энэ ээлжид дуусах цаг оруулах боломжгүй." }, { status: 400 });
    }
    const endIso = ownerEndIso(String(shift.start_time), String(body.end || ""), shiftClosedAt(shift.closing_checklist));
    if (!endIso) {
      return NextResponse.json(
        { ok: false, message: "Дууссан цаг буруу байна. Ээлж эхэлснээс хойш, ээлжийн өдөртөө, хаагдсан агшнаас өмнөх цагийг бичнэ үү." },
        { status: 400 },
      );
    }
    // Зөвхөн хоосон end_time-г бөглөнө: хоёр удаа хадгалахад эхнийх нь л бичигдэнэ.
    const { data: updated, error } = await supabaseAdmin
      .from("shifts")
      .update({ end_time: endIso })
      .eq("id", shiftId)
      .eq("client_id", clientId)
      .eq("is_active", false)
      .is("end_time", null)
      .select("id");
    if (error) return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
    if (!updated || !updated.length) {
      return NextResponse.json({ ok: false, message: "Энэ ээлжийн дуусах цаг аль хэдийн орсон байна." }, { status: 409 });
    }
    clearAnalyticsCache(clientId);
    return NextResponse.json({ ok: true, end_time: endIso });
  } catch {
    return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
  }
}
