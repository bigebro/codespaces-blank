"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Image as ImageIcon, Loader2, ShieldCheck } from "lucide-react";
import SearchableSelect from "@/components/shared/SearchableSelect";
import { pickRevenue, type ZSaveLine, type ZUncertainLine } from "@/lib/zReport";

export type ZReviewContext = {
  deviceToken: string;
  workerToken: string;
  shiftId: string;
  imagePath: string;
  file: File;
};

type Phase =
  | { kind: "reading" }
  | { kind: "message"; tone: "warn" | "info"; text: string; retake: boolean }
  | { kind: "saved"; count: number; total: number; skipped: string[] }
  | { kind: "ask"; savedCount: number; savedTotal: number; savedIds: string[] };

type Pick = { product: string; qty: string; skip: boolean };

const FAIL = "Z тайланг уншихад алдаа гарлаа. Борлуулалтыг гараар оруулна уу.";
const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("mn-MN") + " ₮";

/** Ээлж хаасны дараа: Z зургийг уншиж, итгэлтэй мөрийг шууд хадгалж, эргэлзээтэйг л асууна. */
export default function ZReviewPanel({
  ctx,
  toBase64,
  uploadPhoto,
  onDone,
}: {
  ctx: ZReviewContext;
  toBase64: (file: File) => Promise<string>;
  uploadPhoto: (file: File) => Promise<string | null>;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "reading" });
  const [uncertain, setUncertain] = useState<ZUncertainLine[]>([]);
  const [menu, setMenu] = useState<{ name: string; price: number }[]>([]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [saving, setSaving] = useState(false);
  const started = useRef(false);

  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/kiosk/z-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceToken: ctx.deviceToken, workerToken: ctx.workerToken, shiftId: ctx.shiftId, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.message || FAIL);
    return data as Record<string, any>;
  };

  const read = async (file: File, imagePath: string) => {
    setPhase({ kind: "reading" });
    try {
      const imageBase64 = await toBase64(file);
      const data = await post({ action: "read", imageBase64, imagePath });
      const status = String(data.status || "");
      if (status === "photo_only") return onDone();
      if (status === "blocked" || status === "duplicate" || status === "no_lines") {
        return setPhase({ kind: "message", tone: status === "duplicate" ? "warn" : "info", text: data.message, retake: false });
      }
      if (status === "retake") return setPhase({ kind: "message", tone: "warn", text: data.message, retake: true });
      if (status === "saved") {
        return setPhase({ kind: "saved", count: data.saved?.count || 0, total: data.saved?.total || 0, skipped: [] });
      }
      if (status === "ask") {
        const list = (data.uncertain || []) as ZUncertainLine[];
        setUncertain(list);
        setMenu(data.menu || []);
        setPicks(Object.fromEntries(list.map((u) => [u.key, { product: u.suggestion || "", qty: String(u.qty), skip: false }])));
        return setPhase({
          kind: "ask",
          savedCount: data.saved?.count || 0,
          savedTotal: data.saved?.total || 0,
          savedIds: data.saved?.ids || [],
        });
      }
      setPhase({ kind: "message", tone: "warn", text: FAIL, retake: false });
    } catch (e: any) {
      setPhase({ kind: "message", tone: "warn", text: e?.message || FAIL, retake: false });
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void read(ctx.file, ctx.imagePath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retakeWith = async (file: File | undefined) => {
    if (!file) return;
    setPhase({ kind: "reading" });
    const path = await uploadPhoto(file);
    await read(file, path || ctx.imagePath);
  };

  const resolved = uncertain.every((u) => {
    const p = picks[u.key];
    return p && (p.skip || (p.product && Number(p.qty) > 0));
  });

  const confirm = async () => {
    if (phase.kind !== "ask" || !resolved) return;
    setSaving(true);
    const chosen: ZSaveLine[] = [];
    const skipped: string[] = [];
    for (const u of uncertain) {
      const p = picks[u.key];
      if (!p || p.skip || !p.product) {
        skipped.push(u.zName);
        continue;
      }
      const qty = Math.round(Number(p.qty));
      const menuPrice = menu.find((m) => m.name === p.product)?.price ?? null;
      const revenue = pickRevenue(qty, qty === u.qty ? u.amount : null, menuPrice);
      chosen.push({ zName: u.zName, productName: p.product, qty, revenue });
    }
    try {
      const data = await post({ action: "confirm", savedIds: phase.savedIds, picks: chosen, skipped });
      if (data.status === "duplicate") {
        setPhase({ kind: "message", tone: "warn", text: data.message, retake: false });
      } else {
        setPhase({
          kind: "saved",
          count: phase.savedCount + (data.saved?.count || 0),
          total: phase.savedTotal + (data.saved?.total || 0),
          skipped,
        });
      }
    } catch (e: any) {
      setPhase({ kind: "message", tone: "warn", text: e?.message || "Хадгалж чадсангүй.", retake: false });
    } finally {
      setSaving(false);
    }
  };

  const options = menu.map((m) => ({ value: m.name, label: m.name, sublabel: fmt(m.price) }));

  return (
    <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col overflow-hidden">
      <div className="shrink-0 mb-2">
        <h2 className="text-lg font-black text-zinc-200">Z тайлангийн борлуулалт</h2>
        <p className="text-xs text-zinc-400">Ээлж хаагдсан. Z тайлангийн зургаас борлуулалтыг уншиж байна.</p>
      </div>

      {phase.kind === "reading" && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-zinc-300" />
          <p className="text-sm text-zinc-300 font-bold">Z тайланг уншиж байна...</p>
        </div>
      )}

      {phase.kind === "message" && (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
          <p className={"text-sm font-bold max-w-sm " + (phase.tone === "warn" ? "text-amber-300" : "text-zinc-200")}>{phase.text}</p>
          {phase.retake && (
            <div className="flex gap-2 w-full max-w-sm">
              <input type="file" accept="image/*" capture="environment" id="z-retake-camera" className="hidden" onChange={(e) => void retakeWith(e.target.files?.[0])} />
              <label htmlFor="z-retake-camera" className="flex-1 bg-zinc-950 border border-zinc-700 p-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-sm font-bold text-zinc-200">
                <Camera className="h-4 w-4" />
                <span>Камер</span>
              </label>
              <input type="file" accept="image/*" id="z-retake-gallery" className="hidden" onChange={(e) => void retakeWith(e.target.files?.[0])} />
              <label htmlFor="z-retake-gallery" className="flex-1 bg-zinc-950 border border-zinc-700 p-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-sm font-bold text-zinc-200">
                <ImageIcon className="h-4 w-4" />
                <span>Цомог</span>
              </label>
            </div>
          )}
          <button type="button" onClick={onDone} className="w-full max-w-sm bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer">
            {phase.retake ? "Алгасах" : "Үргэлжлүүлэх"}
          </button>
        </div>
      )}

      {phase.kind === "saved" && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
          <ShieldCheck className="h-10 w-10 text-emerald-400" />
          <p className="text-base font-black text-white">
            Хадгаллаа: {phase.count} бүтээгдэхүүн, нийт {fmt(phase.total)}
          </p>
          {phase.skipped.length > 0 && <p className="text-xs text-zinc-400 max-w-sm">Хадгалаагүй мөр: {phase.skipped.join(", ")}</p>}
          <button type="button" onClick={onDone} className="w-full max-w-sm bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer">
            Дуусгах
          </button>
        </div>
      )}

      {phase.kind === "ask" && (
        <>
          <p className="text-xs text-zinc-300 mb-2 shrink-0">
            {phase.savedCount > 0 ? "Хадгаллаа: " + phase.savedCount + " бүтээгдэхүүн, нийт " + fmt(phase.savedTotal) + ". " : ""}
            Доорх мөрүүдийг цэсээс сонгох эсвэл «Алгасах» дарна уу.
          </p>
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {uncertain.map((u) => {
              const p = picks[u.key] || { product: "", qty: String(u.qty), skip: false };
              const set = (patch: Partial<Pick>) => setPicks((prev) => ({ ...prev, [u.key]: { ...p, ...patch } }));
              const zPrice = u.unitPrice ?? (u.amount !== null && u.qty ? u.amount / u.qty : null);
              return (
                <div key={u.key} className={"bg-zinc-950 border rounded-xl p-3 space-y-2 " + (p.skip ? "border-zinc-800 opacity-60" : "border-zinc-700")}>
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="font-bold text-white">Z: {u.zName}</span>
                    <span className="text-zinc-400">
                      {u.qty} ш · {fmt(u.amount)}
                    </span>
                  </div>
                  <p className="text-xs text-amber-300">
                    {u.reasons.join(". ")}
                    {u.menuPrice ? " · Цэсний үнэ " + fmt(u.menuPrice) + ", Z үнэ " + fmt(zPrice) : ""}
                  </p>
                  {!p.skip && (
                    <div className="flex gap-2 items-center">
                      <div className="flex-1 min-w-0">
                        <SearchableSelect options={options} value={p.product} onChange={(v) => set({ product: v })} placeholder="Цэснээс сонгох" allowCustom={false} />
                      </div>
                      <input
                        type="number"
                        min={1}
                        value={p.qty}
                        onChange={(e) => set({ qty: e.target.value })}
                        className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-2 text-sm text-zinc-200 font-mono"
                      />
                    </div>
                  )}
                  <button type="button" onClick={() => set({ skip: !p.skip })} className="text-xs font-bold text-zinc-300 underline underline-offset-2 cursor-pointer">
                    {p.skip ? "Буцааж сонгох" : "Алгасах"}
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={confirm}
            disabled={!resolved || saving}
            className="mt-2.5 shrink-0 w-full bg-white text-zinc-950 font-black py-3 rounded-xl text-sm disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Хадгалж байна..." : "Батлах"}
          </button>
        </>
      )}
    </div>
  );
}
