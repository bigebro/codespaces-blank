import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  OWNER_KIOSK_COOKIE,
  OWNER_KIOSK_HOURS,
  canGrantOwnerKiosk,
  chooseDevice,
  clearOwnerKiosk,
  cookieBase,
  ownerKioskAllowed,
  readBrowserState,
  signOwnerKiosk,
} from "@/lib/ownerKiosk";

export const dynamic = "force-dynamic";

async function deviceByToken(token: string) {
  if (!token) return { row: null, error: null };
  const { data, error } = await supabaseAdmin
    .from("kiosk_devices")
    .select("id, client_id, is_active")
    .eq("device_token", token)
    .maybeSingle();
  return { row: data as { id: string; client_id: string | null; is_active: boolean | null } | null, error };
}

// Киоск: энэ хөтөч эзэн болж орсон бөгөөд түгжээгүй, хуваалцаагүй эсэх.
export async function GET(request: Request) {
  try {
    const state = readBrowserState(request.headers.get("cookie"));
    const token = (request.headers.get("x-kiosk-device") || "").trim();
    const { row, error } = await deviceByToken(token);
    if (error) return NextResponse.json({ ownerKiosk: false });
    const active = row && row.is_active ? row.client_id : null;
    return NextResponse.json({ ownerKiosk: ownerKioskAllowed(state, active) });
  } catch {
    return NextResponse.json({ ownerKiosk: false });
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  // Самбараас гарахад эзний cookie-г арилгана.
  if (body?.clear === true) {
    const res = NextResponse.json({ ok: true });
    clearOwnerKiosk(res);
    return res;
  }
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return NextResponse.json({ ok: false, message: "Нэвтрэлт олдсонгүй." }, { status: 401 });
    const { data: auth } = await supabaseAdmin.auth.getUser(token);
    if (!auth.user) return NextResponse.json({ ok: false, message: "Нэвтрэлт олдсонгүй." }, { status: 401 });
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, client_id, role")
      .eq("id", auth.user.id)
      .maybeSingle();
    if (profileError) return NextResponse.json({ ok: false, message: "Киоск нээж чадсангүй. Дахин оролдоно уу." }, { status: 500 });
    if (!profile?.client_id) return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });

    const state = readBrowserState(request.headers.get("cookie"));
    const plain = () => {
      const res = NextResponse.json({ ok: true, ownerKiosk: false });
      clearOwnerKiosk(res);
      return res;
    };
    if (!canGrantOwnerKiosk({ role: profile.role, locked: state.locked, shared: state.shared })) return plain();

    const sent = String(body?.deviceToken || "").trim();
    const { row, error } = await deviceByToken(sent);
    if (error) return NextResponse.json({ ok: false, message: "Киоск нээж чадсангүй. Дахин оролдоно уу." }, { status: 500 });
    const choice = chooseDevice(sent, row, profile.client_id);
    // Өөр салбарт холбогдсон төхөөрөмжийн токеныг солихгүй, энгийн киоск нээлт гэж үзнэ.
    if (choice === "other_cafe") return plain();

    let deviceToken = sent;
    if (choice === "create") {
      deviceToken = "kiosk_" + crypto.randomUUID().replace(/-/g, "");
      const { error: insertError } = await supabaseAdmin.from("kiosk_devices").insert([
        {
          client_id: profile.client_id,
          device_name: "Эзний төхөөрөмж",
          device_token: deviceToken,
          pairing_code: null,
          pairing_expires_at: null,
          is_active: true,
        },
      ]);
      if (insertError) return NextResponse.json({ ok: false, message: "Киоск нээж чадсангүй. Дахин оролдоно уу." }, { status: 500 });
    }

    const res = NextResponse.json({ ok: true, ownerKiosk: true, deviceToken, clientId: profile.client_id });
    res.cookies.set(OWNER_KIOSK_COOKIE, signOwnerKiosk(profile.id, profile.client_id), {
      ...cookieBase,
      maxAge: OWNER_KIOSK_HOURS * 3600,
    });
    return res;
  } catch {
    return NextResponse.json({ ok: false, message: "Киоск нээж чадсангүй. Дахин оролдоно уу." }, { status: 500 });
  }
}
