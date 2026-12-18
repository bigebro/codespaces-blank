import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ubDay } from "@/lib/ubDate";
import { Z_MSG } from "@/lib/zReport";
import { confirmPicks, readSidecar } from "@/lib/zReportServer";
import { sanitizeName } from "@/lib/autoReconcile";
import { clearAnalyticsCache } from "@/lib/analyticsCache";

const MENU_CATEGORIES = ["HOT_BEVERAGE", "COLD_BEVERAGE", "FOOD_PREP", "BAKERY_DESSERT", "RETAIL_FMCG", "GENERAL"];

// Z мөрийг батлахаас өмнөх цэсний үйлдэл: үнийг Z-ийн үнээр шинэчлэх эсвэл шинэ цэс нэмэх. Зөвхөн эзний салбарт.
async function applyMenuAction(clientId: string, action: any): Promise<{ ok: true; product: { name: string; price: number } | null } | { ok: false; message: string }> {
  if (!action || typeof action !== "object") return { ok: true, product: null };
  const price = Math.round(Number(action.price));
  if (!Number.isFinite(price) || price <= 0) return { ok: false, message: "Үнэ буруу байна." };
  const name = String(action.productName || "").trim().slice(0, 120);
  if (!name) return { ok: false, message: "Цэсний нэр хоосон байна." };
  const { data: rows, error } = await supabaseAdmin.from("products").select("id, name, selling_price").eq("client_id", clientId);
  if (error) throw new Error(error.message);
  const existing = (rows || []).find((p: any) => sanitizeName(String(p.name || "")) === sanitizeName(name));

  if (action.type === "update_price") {
    if (!existing) return { ok: false, message: "Цэс олдсонгүй." };
    const { error: upErr } = await supabaseAdmin.from("products").update({ selling_price: price }).eq("id", existing.id).eq("client_id", clientId);
    if (upErr) throw new Error(upErr.message);
    clearAnalyticsCache(clientId);
    return { ok: true, product: { name: existing.name, price } };
  }
  if (action.type === "create") {
    // Ижил нэртэй цэс байвал шинээр үүсгэхгүй, байгаа цэстэй холбоно.
    if (existing) return { ok: true, product: { name: existing.name, price: Number(existing.selling_price) || 0 } };
    const category = MENU_CATEGORIES.includes(String(action.category)) ? String(action.category) : "GENERAL";
    const { error: insErr } = await supabaseAdmin.from("products").insert({ client_id: clientId, name, category, selling_price: price });
    if (insErr) throw new Error(insErr.message);
    clearAnalyticsCache(clientId);
    return { ok: true, product: { name, price } };
  }
  return { ok: false, message: "Үйлдэл буруу." };
}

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
    const menu = await applyMenuAction(clientId, body.menuAction);
    if (!menu.ok) return NextResponse.json({ ok: false, message: menu.message }, { status: 400 });
    // Шинэ эсвэл байгаа цэстэй холбосон бол сонголтын нэрийг цэсний бодит нэрээр солино.
    const rawPicks =
      menu.product && Array.isArray(body.picks)
        ? body.picks.map((p: any) => ({ ...p, productName: menu.product?.name }))
        : body.picks;
    const res = await confirmPicks({
      clientId,
      day: ubDay(shift.start_time),
      shiftImage,
      savedIds: Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids.map(String) : [],
      rawPicks,
      skipped: body.skipped,
      resolvedKeys: Array.isArray(body.resolvedKeys) ? body.resolvedKeys.map(String) : [],
      prev: sidecar,
    });
    if (res.status === "duplicate") return NextResponse.json({ ok: true, status: "duplicate", message: Z_MSG.duplicate, product: menu.product });
    return NextResponse.json({ ok: true, status: "saved", count: res.picks.length, product: menu.product });
  } catch (e: any) {
    console.error("dashboard z-report error:", e?.message || e);
    return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
  }
}
