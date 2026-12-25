import { createClient } from '@supabase/supabase-js';

// Нууц үг сэргээх холбоосын hash-ыг Supabase клиент уншаад цэвэрлэхээс өмнө хадгалж авна (/update-password ашиглана).
if (typeof window !== "undefined") {
  const w = window as Window & { __operlinkArrivalHref?: string };
  if (w.__operlinkArrivalHref === undefined) w.__operlinkArrivalHref = window.location.href;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "Supabase environment variables are missing! " +
    "Make sure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY " +
    "are defined in your env setup."
  );
}

// «Намайг сана»: асаалттай (анхдагч) бол сесси localStorage-д хадгалагдаж хөтөч хаасан ч нэвтэрсэн хэвээр.
// Унтраалттай бол sessionStorage-д хадгалагдаж хөтчийг хаахад гарна.
const REMEMBER_KEY = "operlink_remember_me";

export function setRememberMe(remember: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
  } catch {
    // хадгалах боломжгүй бол анхдагчаар санана
  }
}

/** Сүүлд «Намайг сана»-г унтрааж нэвтэрсэн бол false, бусад тохиолдолд true. */
export function getRememberMe() {
  if (typeof window === "undefined") return true;
  return rememberMe();
}

// «Намайг сана» асаалттай нэвтэрсэн имэйл (нууц үг хэзээ ч хадгалахгүй).
const REMEMBERED_EMAIL_KEY = "operlink_remembered_email";

export function getRememberedEmail() {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

export function setRememberedEmail(email: string | null) {
  if (typeof window === "undefined") return;
  try {
    const clean = (email || "").trim();
    if (clean) window.localStorage.setItem(REMEMBERED_EMAIL_KEY, clean);
    else window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  } catch {
    // хадгалах боломжгүй
  }
}

function rememberMe() {
  try {
    return window.localStorage.getItem(REMEMBER_KEY) !== "0";
  } catch {
    return true;
  }
}

const authStorage = {
  getItem(key: string) {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    if (typeof window === "undefined") return;
    try {
      if (rememberMe()) {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      }
    } catch {
      // хадгалах боломжгүй
    }
  },
  removeItem(key: string) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    } catch {
      // устгах боломжгүй
    }
  },
};

// Create a single global instance of Supabase with fixed syntax 
export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,      
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: authStorage,
  }
});