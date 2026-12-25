import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { canClearShared, clearSharedDevice, readBrowserState, shouldLockOnKioskLoad } from "@/lib/ownerKiosk";

export const dynamic = "force-dynamic";

const COOKIE = "operlink_dash_lock";

function locked(value: boolean) {
  const res = NextResponse.json({ locked: value });
  if (value) {
    res.cookies.set(COOKIE, "1", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 14 });
  } else {
    res.cookies.set(COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  }
  return res;
}

export async function GET(request: Request) {
  return NextResponse.json({ locked: request.headers.get("cookie")?.includes(`${COOKIE}=1`) === true });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (body.unlock !== true) {
    // Эзэн самбараас орсон, хуваалцаагүй, түгжээгүй төхөөрөмж бол түгжихгүй. Бусад бүх тохиолдолд урьдын адил түгжинэ.
    try {
      const state = readBrowserState(request.headers.get("cookie"));
      const deviceToken = String(body?.deviceToken || "").trim();
      let deviceClientId: string | null = null;
      if (state.owner && !state.locked && !state.shared && deviceToken) {
        const { data, error } = await supabaseAdmin
          .from("kiosk_devices")
          .select("client_id, is_active")
          .eq("device_token", deviceToken)
          .maybeSingle();
        if (!error && data?.is_active) deviceClientId = data.client_id;
      }
      if (!shouldLockOnKioskLoad(state, deviceClientId)) return NextResponse.json({ locked: false });
    } catch {
      // Тодорхойгүй бол түгжинэ.
    }
    return locked(true);
  }

  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const password = String(body.password || "");
  if (!token || !password) return NextResponse.json({ locked: true, message: "Нууц үг дутуу." }, { status: 401 });
  const { data: auth } = await supabaseAdmin.auth.getUser(token);
  const email = auth.user?.email;
  if (!email) return NextResponse.json({ locked: true, message: "Нэвтрэлт олдсонгүй." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const check = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!check.ok) {
    return NextResponse.json({ locked: true, message: "Эзний нууц үг буруу байна." }, { status: 401 });
  }
  const res = locked(false);
  // Хуваалцсан тэмдэг нь зөвхөн эзэн «Энэ миний төхөөрөмж» гэж сонгосон үед арилна.
  if (body.myDevice === true && auth.user) {
    const { data: profile } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
    if (canClearShared({ role: profile?.role, passwordOk: true, myDevice: body.myDevice })) clearSharedDevice(res);
  }
  return res;
}
