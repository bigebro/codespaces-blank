import { createHmac, timingSafeEqual } from "crypto";

// Эзэн самбараас киоск руу орох дүрмүүд. Шийдвэрийг зөвхөн сервер гаргана:
// гарын үсэгтэй httpOnly cookie, түгжээ, хуваалцсан төхөөрөмжийн тэмдэг.

export const LOCK_COOKIE = "operlink_dash_lock";
export const OWNER_KIOSK_COOKIE = "operlink_owner_kiosk";
export const SHARED_COOKIE = "operlink_shared_device";
export const OWNER_KIOSK_PURPOSE = "owner_kiosk";
/** 30 хоног: киоск дотор үлдээгээд маргааш нээхэд өөрийнх нь утас түгжигдэхгүй. Ажилтны PIN орвол шууд хүчингүй. */
export const OWNER_KIOSK_HOURS = 24 * 30;
export const SHARED_MAX_AGE = 60 * 60 * 24 * 365;
export const LOCK_MAX_AGE = 60 * 60 * 24 * 14;

type OwnerClaims = { pur: string; uid: string; cid: string; exp: number };

function secretOf(secret?: string) {
  const value = secret ?? process.env.KIOSK_TOKEN_SECRET ?? "";
  if (!value) throw new Error("KIOSK_TOKEN_SECRET missing");
  return value;
}

export function signOwnerKiosk(uid: string, cid: string, now = Date.now(), secret?: string) {
  const claims: OwnerClaims = { pur: OWNER_KIOSK_PURPOSE, uid, cid, exp: now + OWNER_KIOSK_HOURS * 3600 * 1000 };
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = createHmac("sha256", secretOf(secret)).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** Гарын үсэг, зориулалт, хугацааг шалгана. Ажилтны токен (pur байхгүй) хэзээ ч тэнцэхгүй. */
export function readOwnerKiosk(token: string | null | undefined, now = Date.now(), secret?: string): { uid: string; cid: string } | null {
  const [body, sig, extra] = String(token || "").split(".");
  if (!body || !sig || extra !== undefined) return null;
  let expected: string;
  try {
    expected = createHmac("sha256", secretOf(secret)).update(body).digest("base64url");
  } catch {
    return null;
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<OwnerClaims>;
    if (c.pur !== OWNER_KIOSK_PURPOSE || !c.uid || !c.cid || typeof c.exp !== "number" || c.exp < now) return null;
    return { uid: c.uid, cid: c.cid };
  } catch {
    return null;
  }
}

export function cookieValue(header: string | null | undefined, name: string): string {
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

export type BrowserState = {
  locked: boolean;
  shared: boolean;
  owner: { uid: string; cid: string } | null;
};

export function readBrowserState(cookieHeader: string | null | undefined, now = Date.now(), secret?: string): BrowserState {
  return {
    locked: cookieValue(cookieHeader, LOCK_COOKIE) === "1",
    shared: cookieValue(cookieHeader, SHARED_COOKIE) === "1",
    owner: readOwnerKiosk(cookieValue(cookieHeader, OWNER_KIOSK_COOKIE), now, secret),
  };
}

/** Киоск ачаалахад түгжих үү. Эзний cookie хүчинтэй, хуваалцаагүй, түгжээгүй, төхөөрөмж нь тухайн салбарынх үед л түгжихгүй. */
export function shouldLockOnKioskLoad(s: BrowserState, deviceClientId: string | null | undefined): boolean {
  if (s.locked || s.shared || !s.owner) return true;
  if (!deviceClientId || deviceClientId !== s.owner.cid) return true;
  return false;
}

/** «Самбар» товч харагдах уу. */
export function ownerKioskAllowed(s: BrowserState, deviceClientId: string | null | undefined): boolean {
  return !shouldLockOnKioskLoad(s, deviceClientId);
}

/** Самбарын «Киоск» товч эзний горим өгөх үү. */
export function canGrantOwnerKiosk(input: { role: string | null | undefined; locked: boolean; shared: boolean }): boolean {
  return ownerKioskRefusal(input) === null;
}

/** Эзний горим өгөөгүй шалтгаан: самбар дээр нэг мөрөөр хэлнэ. */
export type OwnerKioskRefusal = "not_owner" | "locked" | "shared" | "other_cafe";

export function ownerKioskRefusal(input: { role: string | null | undefined; locked: boolean; shared: boolean }): OwnerKioskRefusal | null {
  if (!isOwnerRole(input.role)) return "not_owner";
  // Хуваалцсан тэмдгийг түрүүлж хэлнэ: түгжээг тайлсан ч тэр нь үлддэг.
  if (input.shared) return "shared";
  if (input.locked) return "locked";
  return null;
}

/** «Энэ миний төхөөрөмж»: зөвхөн эзэн, нууц үгээ зөв оруулаад, өөрөө сонгосон үед. */
export function canClearShared(input: { role: string | null | undefined; passwordOk: boolean; myDevice: unknown }): boolean {
  return input.passwordOk && input.myDevice === true && isOwnerRole(input.role);
}

export function isOwnerRole(role: string | null | undefined): boolean {
  return String(role || "").trim().toLowerCase() === "owner";
}

export type DeviceChoice = "reuse" | "create" | "other_cafe";

/** Самбараас ирсэн төхөөрөмжийн токеныг хэрхэн ашиглах. */
export function chooseDevice(
  sentToken: string,
  found: { client_id: string | null; is_active: boolean | null } | null,
  ownerClientId: string,
): DeviceChoice {
  if (!sentToken || !found) return "create";
  if (found.client_id === ownerClientId) return found.is_active ? "reuse" : "create";
  return "other_cafe";
}

export const cookieBase = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };

type CookieJar = { cookies: { set: (name: string, value: string, opts: Record<string, unknown>) => void } };

export function markSharedDevice(res: CookieJar) {
  res.cookies.set(SHARED_COOKIE, "1", { ...cookieBase, maxAge: SHARED_MAX_AGE });
  res.cookies.set(OWNER_KIOSK_COOKIE, "", { ...cookieBase, maxAge: 0 });
  res.cookies.set(LOCK_COOKIE, "1", { ...cookieBase, maxAge: LOCK_MAX_AGE });
}

export function clearSharedDevice(res: CookieJar) {
  res.cookies.set(SHARED_COOKIE, "", { ...cookieBase, maxAge: 0 });
}

export function clearOwnerKiosk(res: CookieJar) {
  res.cookies.set(OWNER_KIOSK_COOKIE, "", { ...cookieBase, maxAge: 0 });
}
