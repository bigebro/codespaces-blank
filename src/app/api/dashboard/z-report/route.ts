import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ubDay } from "@/lib/ubDate";
import { Z_MSG } from "@/lib/zReport";
import { confirmPicks, readSidecar } from "@/lib/zReportServer";

export const dynamic = "force-dynamic";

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

// Эзэн Z тайлангийн эргэлзээтэй мөрийг цэснээс сонгож баталгаажуулна.
export async function POST(request: Request) {
  try {
    const actor = await ownerClient(request);
    if (!actor) return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const clientId = actor.client_id as string;
    const { data: shift } = await supabaseAdmin
      .from("shifts")
      .select("id, start_time, pos_z_image_url")
      .eq("id", String(body.shiftId || ""))
      .eq("client_id", clientId)
      .maybeSingle();
    if (!shift) return NextResponse.json({ ok: false, message: "Ээлж олдсонгүй." }, { status: 404 });
    const shiftImage = (shift.pos_z_image_url as string | null) || null;
    const sidecar = await readSidecar(shiftImage, clientId);
    if (!sidecar || sidecar.status !== "partial") {
      return NextResponse.json({ ok: false, message: "Баталгаажуулах мөр алга." }, { status: 400 });
    }
    const res = await confirmPicks({
      clientId,
      day: ubDay(shift.start_time),
      shiftImage,
      savedIds: Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids.map(String) : [],
      rawPicks: body.picks,
      skipped: body.skipped,
      resolvedKeys: Array.isArray(body.resolvedKeys) ? body.resolvedKeys.map(String) : [],
      prev: sidecar,
    });
    if (res.status === "duplicate") return NextResponse.json({ ok: true, status: "duplicate", message: Z_MSG.duplicate });
    return NextResponse.json({ ok: true, status: "saved", count: res.picks.length });
  } catch (e: any) {
    console.error("dashboard z-report error:", e?.message || e);
    return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
  }
}
