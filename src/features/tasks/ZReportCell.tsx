"use client";

import { useCallback, useEffect, useState } from "react";
import { SignedImg, signStored } from "@/components/shared/SignedImg";
import { supabase } from "@/lib/supabase";
import { pickRevenue, zSidecarPath, type ZSaveLine, type ZUncertainLine } from "@/lib/zReport";

type ZRow = { zName: string; productName: string; qty: number; revenue: number };
type Sidecar = {
  status?: string;
  image_path?: string;
  business_date?: string;
  report_total?: number | null;
  saved?: ZRow[];
  picked?: ZRow[];
  skipped?: string[];
  uncertain?: ZUncertainLine[];
  menu?: { name: string; price: number }[];
  reason?: string;
};
type LinePick = { product: string; qty: string };

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "—" : Math.round(Number(n)).toLocaleString("mn-MN") + " ₮";

const STATUS: Record<string, string> = {
  pending: "Уншиж байна",
  saved: "Борлуулалт хадгалсан",
  partial: "Хянах мөр байна",
  retake: "Зураг уншигдаагүй",
  no_lines: "Бүтээгдэхүүний мөргүй тайлан",
  duplicate: "Тухайн өдөр борлуулалт орсон байсан",
};

const NOTE: Record<string, string> = {
  retake: "Z тайланг уншиж чадсангүй. Борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.",
  no_lines: "Z тайланд бүтээгдэхүүн тус бүрийн мөр алга. Борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.",
  duplicate: "Энэ өдрийн борлуулалт аль хэдийн орсон байсан тул Z тайлангаас хадгалаагүй.",
};

/** Эзний ээлжийн жагсаалт: Z зураг + уншсан мөрүүд. Төлөв үргэлж серверийн JSON-оос уншигдана (хуудас шинэчилсэн, өөр төхөөрөмжөөс ч хэвээр). */
export default function ZReportCell({
  shiftId,
  clientId,
  onReview,
  stored,
  title,
  onOpen,
}: {
  shiftId: string;
  clientId?: string;
  onReview?: (shiftId: string, needsReview: boolean) => void;
  stored: string;
  title: string;
  onOpen: (modal: { url: string; title: string; subtitle?: string }) => void;
}) {
  const [data, setData] = useState<Sidecar | null>(null);
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<Record<string, LinePick>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [liveMenu, setLiveMenu] = useState<{ name: string; price: number }[]>([]);

  const load = useCallback(async () => {
    const path = stored.split("?")[0];
    if (/^https?:\/\//i.test(path)) return null;
    try {
      const url = await signStored(zSidecarPath(path));
      if (!url) return null;
      const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return null;
      const json = await res.json();
      return json && typeof json === "object" ? (json as Sidecar) : null;
    } catch {
      return null;
    }
  }, [stored]);

  useEffect(() => {
    let cancel = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const json = await load();
      if (cancel) return;
      if (json) setData(json);
      tries += 1;
      // Уншиж байх хооронд 6 секунд тутам шинэчилнэ (хамгийн ихдээ ~4 минут).
      if (json?.status === "pending" && tries < 40) timer = setTimeout(tick, 6000);
    };
    void tick();
    return () => {
      cancel = true;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  const needsReview = data?.status === "partial" && (data.uncertain || []).length > 0;

  // Хянах мөр нээгдэхэд одоогийн цэсийг шинээр татна: хуучин JSON-ы цэс хоосон байсан ч сонголт гарна.
  useEffect(() => {
    if (!open || !needsReview || !clientId) return;
    let cancel = false;
    void (async () => {
      const { data: rows, error } = await supabase.from("products").select("name, selling_price").eq("client_id", clientId);
      if (cancel) return;
      if (error) {
        setErr("Цэсийг ачаалж чадсангүй. Хуудсаа шинэчилнэ үү.");
        return;
      }
      setLiveMenu((rows || []).map((p: any) => ({ name: String(p.name || ""), price: Number(p.selling_price) || 0 })).filter((p) => p.name));
    })();
    return () => {
      cancel = true;
    };
  }, [open, needsReview, clientId]);
  useEffect(() => {
    if (data) onReview?.(shiftId, needsReview);
  }, [data, needsReview, onReview, shiftId]);

  const image = data?.image_path || stored;
  const lines: ZRow[] = [...(data?.saved || []), ...(data?.picked || [])];
  const total = lines.reduce((s, l) => s + (Number(l.revenue) || 0), 0);
  const uncertain = data?.uncertain || [];
  const menu = [...liveMenu, ...(data?.menu || []).filter((m) => !liveMenu.some((l) => l.name === m.name))];
  const label = data ? STATUS[data.status || ""] || "—" : "";
  const subtitle = data ? label + " · Z нийт " + fmt(data.report_total) + " · Хадгалсан " + fmt(total) : undefined;

  const pickOf = (u: ZUncertainLine): LinePick => picks[u.key] || { product: u.suggestion || "", qty: String(u.qty) };

  // Нэг мөрийг баталж эсвэл алгасана. Серверт бичигдсэний дараа л мөр жагсаалтаас гарна.
  const resolve = async (u: ZUncertainLine, skip: boolean) => {
    const p = pickOf(u);
    const qty = Math.round(Number(p.qty));
    if (!skip && (!p.product || !(qty > 0))) {
      setErr("Цэснээс бүтээгдэхүүн сонгож, тоог бөглөнө үү.");
      return;
    }
    setBusy(u.key);
    setErr("");
    try {
      const { data: session } = await supabase.auth.getSession();
      const chosen: ZSaveLine[] = [];
      if (!skip) {
        const menuPrice = menu.find((m) => m.name === p.product)?.price ?? null;
        chosen.push({ zName: u.zName, productName: p.product, qty, revenue: pickRevenue(qty, qty === u.qty ? u.amount : null, menuPrice) });
      }
      const res = await fetch("/api/dashboard/z-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.session?.access_token || "") },
        body: JSON.stringify({ shiftId, picks: chosen, skipped: skip ? [u.zName] : [], resolvedKeys: [u.key] }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.message || "Хадгалж чадсангүй.");
      if (out.status === "duplicate") setErr(out.message || "Давхар тоолохгүй.");
      const fresh = await load();
      if (fresh) setData(fresh);
    } catch (e: any) {
      setErr(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onOpen({ url: image, title, subtitle })}
          className="h-10 w-10 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950 cursor-pointer"
          title="Томруулах"
        >
          <SignedImg stored={image} alt="Z" className="h-full w-full object-cover" />
        </button>
        {data && (
          <button type="button" onClick={() => setOpen((v) => !v)} className={"text-left text-xs underline underline-offset-2 cursor-pointer " + (uncertain.length ? "text-amber-300" : "text-zinc-300")}>
            {label}
            {uncertain.length ? " · " + uncertain.length + " мөр" : lines.length ? " · " + lines.length + " мөр, " + fmt(total) : ""}
          </button>
        )}
      </div>
      {open && data && (
        <div className="w-72 bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-xs text-left space-y-1">
          <p className="text-zinc-400">
            Өдөр: {data.business_date || "—"} · Z нийт: {fmt(data.report_total)}
          </p>
          {data.status === "pending" && <p className="text-zinc-300">Z тайланг уншиж байна. Түр хүлээгээд дахин нээнэ үү.</p>}
          {data.status === "retake" && data.reason === "no_menu" ? (
            <p className="text-amber-300">Цэсэнд бүтээгдэхүүн алга байсан тул Z тайланг тулгаж чадсангүй. Эхлээд цэсээ оруулаад борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.</p>
          ) : (
            NOTE[data.status || ""] && <p className="text-amber-300">{NOTE[data.status || ""]}</p>
          )}
          {uncertain.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-amber-300">Доорх мөрүүдийг цэснээс сонгож «Батлах» эсвэл «Алгасах» дарна уу.</p>
              {uncertain.map((u) => {
                const p = pickOf(u);
                return (
                  <div key={u.key} className="border border-zinc-800 rounded-lg p-1.5 space-y-1">
                    <div className="flex justify-between gap-2 text-zinc-200">
                      <span className="truncate font-bold">Z: {u.zName}</span>
                      <span className="shrink-0">
                        {u.qty} ш · {fmt(u.amount)}
                      </span>
                    </div>
                    <p className="text-amber-300">{(u.reasons || []).join(". ")}</p>
                    <div className="flex gap-1">
                      <select
                        value={p.product}
                        onChange={(e) => setPicks((prev) => ({ ...prev, [u.key]: { ...p, product: e.target.value } }))}
                        className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded px-1 py-1 text-zinc-200"
                      >
                        <option value="">Цэснээс сонгох</option>
                        {menu.map((m) => (
                          <option key={m.name} value={m.name}>
                            {m.name} · {fmt(m.price)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={p.qty}
                        onChange={(e) => setPicks((prev) => ({ ...prev, [u.key]: { ...p, qty: e.target.value } }))}
                        className="w-14 bg-zinc-900 border border-zinc-700 rounded px-1 py-1 text-zinc-200 font-mono"
                      />
                    </div>
                    <div className="flex gap-1">
                      <button type="button" disabled={busy !== null} onClick={() => void resolve(u, false)} className="flex-1 bg-white text-zinc-950 font-bold py-1 rounded disabled:opacity-40 cursor-pointer">
                        {busy === u.key ? "Хадгалж байна..." : "Батлах"}
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => void resolve(u, true)} className="flex-1 bg-zinc-900 border border-zinc-700 text-zinc-300 font-bold py-1 rounded disabled:opacity-40 cursor-pointer">
                        Алгасах
                      </button>
                    </div>
                  </div>
                );
              })}
              {err && <p className="text-rose-400">{err}</p>}
            </div>
          )}
          {lines.map((l, i) => (
            <div key={i} className="flex justify-between gap-2 text-zinc-200">
              <span className="truncate">
                {l.productName}
                {l.zName && l.zName !== l.productName ? " (Z: " + l.zName + ")" : ""}
              </span>
              <span className="shrink-0">
                {l.qty} ш · {fmt(l.revenue)}
              </span>
            </div>
          ))}
          {(data.skipped || []).length > 0 && <p className="text-amber-300">Алгассан: {(data.skipped || []).join(", ")}</p>}
          {!lines.length && !uncertain.length && data.status !== "pending" && <p className="text-zinc-500">Хадгалсан мөр алга.</p>}
        </div>
      )}
    </div>
  );
}
