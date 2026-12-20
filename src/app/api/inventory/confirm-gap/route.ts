import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { ubDay } from "@/lib/ubDate";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Owner confirms (or undoes) that a yellow Check gap is real, for one period. */
export async function POST(request: Request) {
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const { data: auth } = token ? await supabaseAdmin.auth.getUser(token) : { data: { user: null } };
    if (!auth.user) return NextResponse.json({ ok: false, message: "Нэвтрэх шаардлагатай." }, { status: 401 });
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("client_id, role")
      .eq("id", auth.user.id)
      .maybeSingle();
    if (!profile?.client_id || profile.role !== "owner") {
      return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    const clientId = String(profile.client_id).trim();
    const ingredientId = String(body.ingredient_id || "").trim();
    const periodStart = ubDay(String(body.period_start || ""));
    const periodEnd = ubDay(String(body.period_end || ""));
    if (!ingredientId || !DAY.test(periodStart) || !DAY.test(periodEnd)) {
      return NextResponse.json({ ok: false, message: "Бараа эсвэл хугацаа буруу байна." }, { status: 400 });
    }
    const key = { client_id: clientId, ingredient_id: ingredientId, period_start: periodStart, period_end: periodEnd };
    const { error } = body.undo
      ? await supabaseAdmin.from("verified_gap_overrides").delete().match(key)
      : await supabaseAdmin
          .from("verified_gap_overrides")
          .upsert({ ...key, confirmed_by: auth.user.id }, { onConflict: "client_id,ingredient_id,period_start,period_end", ignoreDuplicates: true });
    if (error) return NextResponse.json({ ok: false, message: "Хадгалагдсангүй. Дараа дахин оролдоно уу." }, { status: 500 });
    clearAnalyticsCache(clientId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, message: "Хадгалагдсангүй. Дараа дахин оролдоно уу." }, { status: 500 });
  }
}
