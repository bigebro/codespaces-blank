"use client";
import dynamic from "next/dynamic";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Coffee, ShieldAlert, CheckCircle2 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { mapAuthError } from "@/lib/authErrors";

// Холбоосын мэдээлэл: src/lib/supabase.ts клиент үүсэхээс өмнө хадгалсан хаяг.
const arrivalHref =
  typeof window !== "undefined"
    ? ((window as Window & { __operlinkArrivalHref?: string }).__operlinkArrivalHref ?? window.location.href)
    : "";

function readLinkParams(href: string) {
  const params = new URLSearchParams();
  if (!href) return params;
  const url = new URL(href);
  if (url.hash.length > 1) {
    new URLSearchParams(url.hash.substring(1)).forEach((v, k) => params.set(k, v));
  }
  // Supabase шиг query параметр hash-ыг дарж бичнэ.
  url.searchParams.forEach((v, k) => params.set(k, v));
  return params;
}

const arrivalParams = readLinkParams(arrivalHref);
// Хүчингүй/хугацаа дууссан холбоос: #error=access_denied&error_code=otp_expired&...
const arrivalHasError = Boolean(
  arrivalParams.get("error") || arrivalParams.get("error_code") || arrivalParams.get("error_description"),
);
// Хүчинтэй сэргээх холбоос: implicit урсгал #access_token=...&type=recovery, PKCE ?code=...
const arrivalIsRecovery =
  !arrivalHasError &&
  ((Boolean(arrivalParams.get("access_token")) && arrivalParams.get("type") === "recovery") ||
    Boolean(arrivalParams.get("code")));

type LinkState = "checking" | "ready" | "invalid";

function UpdatePasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [linkState, setLinkState] = useState<LinkState>("checking");

  useEffect(() => {
    if (arrivalHasError) {
      setLinkState("invalid");
      return;
    }
    let cancelled = false;
    // getSession нь URL-ээс сессийг уншиж дуустал хүлээдэг.
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setLinkState((prev) => {
        if (prev === "ready") return prev;
        return arrivalIsRecovery && data.session ? "ready" : "invalid";
      });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (!cancelled && event === "PASSWORD_RECOVERY") setLinkState("ready");
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      // Updates the password securely using Supabase Auth [2]
      const { error } = await supabase.auth.updateUser({
        password: password,
      });

      if (error) throw error;
      // Сэргээх холбоосоор аль хэдийн нэвтэрсэн тул дахин нэвтрэхийг хүсэхгүй, самбар руу оруулна.
      setSuccessMsg("Нууц үг амжилттай солигдлоо! Самбар руу шилжиж байна...");
      setTimeout(() => router.replace("/dashboard"), 2000);
    } catch (err: any) {
      const e = err as { name?: string; code?: string; message?: string } | null;
      if (
        e?.name === "AuthSessionMissingError" ||
        e?.code === "session_not_found" ||
        /session missing|session_not_found/i.test(String(e?.message || ""))
      ) {
        // Холбоосын сесс дууссан бол маягтын оронд шинэ холбоос авах замыг харуулна.
        setLinkState("invalid");
      } else {
        setErrorMsg(mapAuthError(err, "Нууц үг солиход алдаа гарлаа."));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-900/40 p-8 rounded-2xl border border-zinc-900 shadow-2xl backdrop-blur-md">
        <div className="flex flex-col items-center mb-8">
          <div className="bg-zinc-800/60 p-3.5 rounded-2xl border border-zinc-700/20 mb-3">
            <Coffee className="h-8 w-8 text-zinc-200" />
          </div>
          <h2 className="text-2xl font-black text-white">
            Шинэ Нууц Үг Тохируулах
          </h2>
          <p className="text-zinc-500 text-xs mt-1 uppercase tracking-wider font-bold">
            Нууц үг сэргээх
          </p>
        </div>

        {errorMsg && (
          <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 p-4 rounded-xl mb-6 flex items-start gap-2.5">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold leading-relaxed">{errorMsg}</p>
          </div>
        )}

        {successMsg && (
          <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-4 rounded-xl mb-6 flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold leading-relaxed">
              {successMsg}
            </p>
          </div>
        )}

        {linkState === "checking" && (
          <p className="text-zinc-400 text-xs font-semibold text-center">
            Холбоосыг шалгаж байна...
          </p>
        )}

        {linkState === "invalid" && (
          <div className="space-y-5 text-center">
            <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 p-4 rounded-xl flex items-start gap-2.5 text-left">
              <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold leading-relaxed">
                {arrivalHasError
                  ? "Нууц үг сэргээх холбоос хүчингүй болсон эсвэл хугацаа нь дууссан байна. Шинэ холбоос авна уу."
                  : "Нууц үг сэргээх холбоос олдсонгүй. Имэйлээр ирсэн холбоосоо нээнэ үү, эсвэл шинэ холбоос авна уу."}
              </p>
            </div>
            <Link
              href="/login?forgot=1"
              className="block w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3.5 rounded-xl transition duration-150 text-sm shadow-lg"
            >
              Шинэ холбоос авах
            </Link>
          </div>
        )}

        {linkState === "ready" && !successMsg && (
        <form onSubmit={handleUpdate} className="space-y-5">
          <div>
            <label className="block text-zinc-400 text-xs font-bold uppercase tracking-wider mb-2">
              Шинэ нууц үг
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Шинэ нууц үгээ бичнэ үү"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-zinc-700 text-sm font-semibold transition"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3.5 rounded-xl transition duration-150 text-sm shadow-lg mt-4"
          >
            {loading ? "Хадгалж байна..." : "Нууц Үг Шинэчлэх"}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return <UpdatePasswordPage />;
}
