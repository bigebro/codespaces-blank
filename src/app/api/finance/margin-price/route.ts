import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { starterUpgradeBlock, subscriptionBlockMessage } from "@/lib/subscription";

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
  if (!profile?.client_id || profile.role !== "owner") return null;
  return profile;
}

export async function POST(request: Request) {
  try {
    const actor = await ownerClient(request);
    if (!actor) {
      return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    const expired = await subscriptionBlockMessage(actor.client_id);
    if (expired) {
      return NextResponse.json({ ok: false, message: expired }, { status: 402 });
    }
    const upgrade = await starterUpgradeBlock(actor.client_id, "Маржин хамгаалагчийн үнэ батлах");
    if (upgrade) {
      return NextResponse.json(
        { ok: false, success: false, code: "starter_upgrade", message: upgrade },
        { status: 402 },
      );
    }

    const productId = String(body.productId || "");
    const sellingPrice = Number(body.sellingPrice);
    if (!productId || !Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return NextResponse.json({ ok: false, message: "Үнэ буруу байна." }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("products")
      .update({ selling_price: sellingPrice })
      .eq("id", productId)
      .eq("client_id", actor.client_id)
      .select("id")
      .maybeSingle();
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ ok: false, message: "Бараа олдсонгүй." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ ok: false, message: error?.message || "Алдаа гарлаа" }, { status: 500 });
  }
}
