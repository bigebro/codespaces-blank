"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";
import { zDayLabel } from "@/lib/zSalesMissing";
import ZReportCell from "@/features/tasks/ZReportCell";
import { subscribeZQueue, zQueueVersion, zShiftQueue } from "@/features/tasks/zApproveQueue";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import {
  CATCHUP_TITLE,
  emptyDayQuestion,
  type CatchupAnswers,
  type CatchupPlan,
  type CatchupShift,
  type CatchupStep,
} from "@/lib/reportCatchup";
import { saveCatchupAnswer } from "@/lib/reportCatchupLoad";
import { useCatchupReturn } from "./catchupReturn";

type GoTab = (tab: "import" | "tasks" | "inventory" | "settings", from?: string, to?: string) => void;

const PRIMARY = "bg-white text-zinc-950 font-bold text-sm px-4 py-3 rounded-xl disabled:opacity-50";
const SECOND = "border border-zinc-600 text-zinc-100 font-bold text-sm px-4 py-3 rounded-xl disabled:opacity-50";
const LATER = "text-zinc-400 font-bold text-sm px-4 py-3";
const ANSWER_TEXT = { worked: "ажилласан", closed: "хаалттай байсан", no_sales: "борлуулалт байгаагүй" } as const;

function ShiftEndForm({ shiftId, onSaved }: { shiftId: string; onSaved: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const { data: session } = await supabase.auth.getSession();
      const res = await fetch("/api/dashboard/shift-end", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.session?.access_token || "") },
        body: JSON.stringify({ shiftId, end: value }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.message || "Хадгалж чадсангүй.");
      onSaved();
    } catch (e: any) {
      setErr(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      <input type="time" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Дууссан цаг" className="bg-zinc-800 text-zinc-200 rounded-lg px-2 py-2 text-sm border border-zinc-700" />
      <button type="button" disabled={busy || !value} onClick={save} className="bg-white text-zinc-950 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50">
        {busy ? "Хадгалж байна" : "Дууссан цаг хадгалах"}
      </button>
      {err && <p className="text-xs text-rose-300 w-full">{err}</p>}
    </div>
  );
}

/** Хариулсан өдрүүд: андуурсан бол буцаана. Урсгал дууссаны дараа ч тайлангийн дээр хураастай үлдэнэ. */
export function CatchupAnswerList({
  answers,
  startDay,
  endDay,
  onAnswers,
}: {
  answers: CatchupAnswers;
  startDay: string;
  endDay: string;
  onAnswers: (next: CatchupAnswers) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = [
    ...Object.entries(answers.days)
      .filter(([day]) => day >= startDay && day <= endDay)
      .map(([day, a]) => ({ key: day, text: `${zDayLabel(day)}: ${ANSWER_TEXT[a]}`, body: { kind: "day", day, answer: "undo" } })),
    ...answers.noPurchase
      .filter((r) => r.to >= startDay && r.from <= endDay)
      .map((r) => ({
        key: r.from + "~" + r.to,
        text: `${zDayLabel(r.from)}${r.from === r.to ? "" : " – " + zDayLabel(r.to)}: бараа аваагүй`,
        body: { kind: "purchase", from: r.from, to: r.to, answer: "undo" },
      })),
  ].sort((a, b) => (a.key < b.key ? 1 : -1));
  const pager = usePagination(rows, 5, startDay + endDay);
  if (!rows.length) return null;
  const undo = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      onAnswers(await saveCatchupAnswer(body));
    } catch (e: any) {
      setError(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="text-xs text-zinc-400">
      <summary className="cursor-pointer py-1">Таны хариулт ({rows.length})</summary>
      <div className="space-y-1 mt-1">
        {pager.pageItems.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-2">
            <span>{row.text}</span>
            <button type="button" disabled={busy} onClick={() => undo(row.body)} className="underline text-zinc-300 px-2 py-1 disabled:opacity-50">
              Буцаах
            </button>
          </div>
        ))}
        <Pagination page={pager.page} totalPages={pager.totalPages} total={pager.total} onPage={pager.setPage} />
        {error && <p className="text-rose-300">{error}</p>}
      </div>
    </details>
  );
}

/** Зөвхөн алхам үлдсэн үед харагдана. Өгөгдлийг эцэг хэсэг нэг удаа уншиж дамжуулна. */
export default function ReportCatchup({
  clientId,
  plan,
  answers,
  startDay,
  endDay,
  recipeNames,
  priceStep,
  salesText,
  profitText,
  yesterdayLine,
  children,
  onGoTab,
  onAnswers,
  onReload,
  onLater,
  onResume,
}: {
  clientId: string;
  plan: CatchupPlan;
  answers: CatchupAnswers;
  startDay: string;
  endDay: string;
  recipeNames: string;
  /** Үнэ дутуу эхний бараа, одоо байгаа «Үнэ оруулах» товчтой */
  priceStep: { name: string; button: React.ReactNode } | null;
  salesText: string;
  profitText: string;
  yesterdayLine?: boolean;
  children?: React.ReactNode;
  onGoTab: GoTab;
  onAnswers: (next: CatchupAnswers) => void;
  onReload: () => void;
  onLater: (key: string) => void;
  onResume: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const step = plan.current;
  const stepKey = step?.key || "";
  useEffect(() => {
    setImage(null);
    setError("");
  }, [stepKey]);
  if (!step) return null;

  async function answer(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      onAnswers(await saveCatchupAnswer(body));
    } catch (e: any) {
      setError(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  }
  const later = (
    <button type="button" disabled={busy} onClick={() => onLater(step.key)} className={LATER}>
      Дараа хийх
    </button>
  );
  const left = plan.steps.filter((s) => s.kind !== "result");
  const has = (kind: CatchupStep["kind"]) => left.some((s) => s.kind === kind);
  const missing = [
    has("empty_day") ? "ажилласан эсэх нь тодорхойгүй өдөр" : "",
    has("sales") ? "борлуулалт" : "",
    has("purchases") ? "бараа авсан эсэх" : "",
    has("recipes") ? "жор" : "",
    has("price") ? "барааны үнэ" : "",
    has("count") ? "бүх барааны тооллого" : "",
  ].filter(Boolean);

  return (
    <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-black text-white">{CATCHUP_TITLE}</h3>
        <span className="text-xs font-bold text-zinc-300 font-mono">{plan.position} / {plan.total}</span>
      </div>

      {step.kind === "empty_day" && (
        <div className="space-y-3">
          <p className="text-lg font-bold text-white">{emptyDayQuestion(step.day)}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" disabled={busy} onClick={() => answer({ kind: "day", day: step.day, answer: "worked" })} className={PRIMARY}>
              Ажилласан
            </button>
            <button type="button" disabled={busy} onClick={() => answer({ kind: "day", day: step.day, answer: "closed" })} className={SECOND}>
              Хаалттай байсан
            </button>
            {later}
          </div>
        </div>
      )}

      {step.kind === "sales" && (
        <SalesStep
          key={step.key}
          step={step}
          clientId={clientId}
          busy={busy}
          later={later}
          onImage={setImage}
          onGo={onGoTab}
          onNoSales={() => answer({ kind: "day", day: step.day, answer: "no_sales" })}
          onReload={onReload}
        />
      )}

      {step.kind === "purchases" && (
        <div className="space-y-3">
          <p className="text-lg font-bold text-white">Энэ хооронд бараа авсан уу?</p>
          <p className="text-sm text-zinc-300">{zDayLabel(step.from)}{step.from === step.to ? "" : " – " + zDayLabel(step.to)}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" disabled={busy} onClick={() => onGoTab("import", step.from, step.to)} className={PRIMARY}>
              Орлого нэмэх
            </button>
            <button type="button" disabled={busy} onClick={() => answer({ kind: "purchase", from: step.from, to: step.to, answer: "none" })} className={SECOND}>
              Аваагүй
            </button>
            {later}
          </div>
        </div>
      )}

      {step.kind === "recipes" && (
        <div className="space-y-3">
          <p className="text-lg font-bold text-white">Зарагдсан цэсийн жор оруулах</p>
          <p className="text-sm text-zinc-300">{recipeNames ? `Жоргүй: ${recipeNames}.` : "Энэ хугацаанд зарагдсан зарим цэс жоргүй байна."}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" onClick={() => onGoTab("settings")} className={PRIMARY}>
              Жор оруулах
            </button>
            {later}
          </div>
        </div>
      )}

      {step.kind === "price" && (
        <div className="space-y-3">
          <p className="text-lg font-bold text-white">{priceStep?.name || "Бараа"}: үнэ оруулах</p>
          <p className="text-sm text-zinc-300">Авсан барааны үнэ ороогүй байна.{step.left > 1 ? ` Нийт ${step.left} бараа үлдсэн.` : ""}</p>
          <div className="flex flex-wrap items-center gap-2">
            {priceStep?.button}
            {later}
          </div>
        </div>
      )}

      {step.kind === "count" && (
        <div className="space-y-3">
          <p className="text-lg font-bold text-white">Бүх барааг нэг удаа тоолох</p>
          <p className="text-sm text-zinc-300">
            Зөрүү нь сүүлийн тооллогоос хойших бүх өдрийг хамарна. Өдөр өдрөөр салгах боломжгүй.
          </p>
          {step.stillSelling && (
            <p className="text-sm text-amber-200">Өнөөдрийн борлуулалт үргэлжилж байна. Ээлж хаасны дараа тоолно. Ашиг үүнийг хүлээхгүй.</p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            {!step.stillSelling && (
              <button type="button" onClick={() => onGoTab("inventory")} className={PRIMARY}>
                Бүх бараа тоолох
              </button>
            )}
            {later}
          </div>
        </div>
      )}

      {step.kind === "result" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Борлуулалт</p>
              <p className="text-lg font-black text-white font-mono">{salesText}</p>
            </div>
            <div className="bg-zinc-950 rounded-xl p-3 border border-zinc-800">
              <p className="text-zinc-400">Ашиг</p>
              <p className="text-lg font-black text-white font-mono">{profitText}</p>
              {yesterdayLine && <p className="text-xs text-amber-200 mt-1">Өчигдрийн мэдээлэл дутуу байна</p>}
            </div>
          </div>
          {missing.length > 0 && (
            <>
              <p className="text-sm text-amber-200">Дутуу: {missing.join(", ")}.</p>
              <button type="button" onClick={onResume} className={PRIMARY}>
                Үлдсэн алхмыг хийх
              </button>
            </>
          )}
          {plan.note && <p className="text-sm text-zinc-400">{plan.note}</p>}
        </div>
      )}

      {error && <p className="text-sm text-rose-300">{error}</p>}
      {children}
      {image && (
        <button type="button" onClick={() => setImage(null)} className="block w-full">
          <img src={image} alt="Z тайлан" className="max-w-full rounded-xl border border-zinc-700" />
        </button>
      )}
      <CatchupAnswerList answers={answers} startDay={startDay} endDay={endDay} onAnswers={onAnswers} />
    </section>
  );
}

function SalesStep({
  step,
  clientId,
  busy,
  later,
  onImage,
  onGo,
  onNoSales,
  onReload,
}: {
  step: Extract<CatchupStep, { kind: "sales" }>;
  clientId: string;
  busy: boolean;
  later: React.ReactNode;
  onImage: (url: string) => void;
  onGo: GoTab;
  onNoSales: () => void;
  onReload: () => void;
}) {
  const who = (s: CatchupShift) => String(s.character_role || "").trim() || "—";
  // Z мөрүүд хадгалагдаж дуусмагц дараагийн алхам руу өөрөө шилжинэ.
  useSyncExternalStore(subscribeZQueue, zQueueVersion, zQueueVersion);
  // Хадгалалт дуусаад Z төлөв серверээс дахин уншигдсаны дараа л (hidden цэвэрлэгдэхэд) шинэчилнэ.
  const pending = step.zShifts.reduce((n, s) => {
    const q = zShiftQueue(s.id);
    return n + q.pending + (q.stale ? 0 : q.hidden.length);
  }, 0);
  const wasPending = useRef(0);
  const reloadRef = useRef(onReload);
  reloadRef.current = onReload;
  useEffect(() => {
    if (wasPending.current > 0 && pending === 0) reloadRef.current();
    wasPending.current = pending;
  }, [pending]);
  // Z зураг аль хэдийн орсон, хянах мөр хүлээж байгаа: мөр нээж батлах нь үндсэн үйлдэл.
  const reviewReady = step.pendingReview && step.zShifts.length > 0;
  const title = !step.hasSales
    ? `${zDayLabel(step.day)}-ний борлуулалт оруулах`
    : step.pendingReview
      ? `${zDayLabel(step.day)}-ний Z мөрийг батлах`
      : `${zDayLabel(step.day)}-ний ээлжийг хаах`;
  return (
    <div className="space-y-3">
      <p className="text-lg font-bold text-white">{title}</p>
      {step.openShifts.map((s) => (
        <p key={s.id} className="text-sm text-amber-200">{who(s)} ээлжээ хаагаагүй байна. Кафены таблет дээр өөрийн PIN-ээр орж хаана.</p>
      ))}
      {step.noEndShifts.map((s) => (
        <div key={s.id} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <p className="text-sm text-amber-200">{who(s)} ээлжийн дууссан цаг ороогүй байна.</p>
          <ShiftEndForm shiftId={s.id} onSaved={onReload} />
        </div>
      ))}
      {step.zShifts.map((s) => (
        <div key={s.id} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <p className="text-sm text-zinc-300 mb-2">{who(s)}: Z зургаа нээж, мөрүүдийг шалгаад батална.</p>
          <ZReportCell
            shiftId={s.id}
            clientId={clientId}
            stored={String(s.pos_z_image_url)}
            title={"ПОС Z-Тайлан: " + who(s)}
            onOpen={(m) => onImage(m.url)}
            primaryReview={reviewReady}
          />
        </div>
      ))}
    {!step.hasSales && !reviewReady && step.zShifts.length > 0 && (
        <p className="text-xs text-zinc-400">Z зураг уншигдахгүй байвал л борлуулалтыг файлаар оруулна.</p>
      )}
      <div className="flex flex-col sm:flex-row gap-2">
        {!step.hasSales && !reviewReady && (
          <button type="button" onClick={() => onGo("import", step.day)} className={step.zShifts.length ? SECOND : PRIMARY}>
            Борлуулалт оруулах
          </button>
        )}
        {step.canSayNoSales && (
          <button type="button" disabled={busy} onClick={onNoSales} className={SECOND}>
            Борлуулалт байгаагүй
          </button>
        )}
        {!reviewReady && (step.openShifts.length > 0 || step.zShifts.length > 0) && (
          <button type="button" onClick={onReload} className={SECOND}>
            Дахин шалгах
          </button>
        )}
        {later}
      </div>
      {!step.hasSales && reviewReady && (
        <button type="button" onClick={() => onGo("import", step.day)} className="text-left text-xs text-zinc-400 underline underline-offset-2">
          Зураг уншигдахгүй бол: Борлуулалт оруулах
        </button>
      )}
    </div>
  );
}

export function CatchupReturnBar({ activeTab, onBack }: { activeTab: string; onBack: () => void }) {
  const ret = useCatchupReturn();
  if (!ret || activeTab === "dashboard") return null;
  return (
    <div className="mb-4">
      <button type="button" onClick={onBack} className="w-full sm:w-auto bg-white text-zinc-950 font-bold text-sm px-4 py-3 rounded-xl">
        Тайлан руу буцах · дараагийн алхам
      </button>
    </div>
  );
}
