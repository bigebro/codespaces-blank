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
    const expired = await subscriptionBlockMessage(actor.client_id);
    if (expired) {
      return NextResponse.json({ ok: false, message: expired }, { status: 402 });
    }
    const upgrade = await starterUpgradeBlock(actor.client_id, "E-Tax экспорт");
    if (upgrade) {
      return NextResponse.json(
        { ok: false, success: false, code: "starter_upgrade", message: upgrade },
        { status: 402 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ ok: false, message: error?.message || "Алдаа гарлаа" }, { status: 500 });
  }
}
