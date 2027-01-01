"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import TabletSoloSetup from "@/features/onboarding/TabletSoloSetup";

export type StartStep = "ingredients" | "recipe" | "pos" | "staff" | "tablet" | "count" | "opex";

type Flags = {
  pricedIngredient: boolean | null;
  hasProduct: boolean | null;
  hasRecipe: boolean | null;
  hasStaff: boolean | null;
  tablet: boolean | null;
  firstCount: boolean | null;
  fixedCosts: boolean | null;
};

type Step = {
  key: StartStep;
  title: string;
  detail: string;
  done: boolean | null;
  optional?: boolean;
};

async function exists(table: string, filter: (q: any) => any) {
  const { count, error } = await filter(
    supabase.from(table).select("id", { count: "exact", head: true }),
  );
  if (error) return null;
  return (count || 0) > 0;
}

// Шинэ эзэнд эхний алхмуудыг харуулна. Зөвхөн уншина, юу ч бичихгүй.
export default function GettingStarted({
  clientId,
  pos,
  onOpenStep,
  onOpenIngredientImport,
}: {
  clientId: string;
  /** ПОС нэр холбох алхам: борлуулалт орсон эсэх, цэстэй холбогдоогүй нэрийн тоо (самбарын шар жагсаалттай ижил). */
  pos: { hasSales: boolean; unmapped: number };
  onOpenStep: (step: StartStep) => void;
  onOpenIngredientImport: () => void;
}) {
  const [flags, setFlags] = useState<Flags | null>(null);
  const [hidden, setHidden] = useState(false);
  const hideKey = `operlink_getting_started_hidden_${clientId}`;

  useEffect(() => {
    if (!clientId) return;
    if (typeof window !== "undefined" && localStorage.getItem(hideKey) === "1") {
      setHidden(true);
      return;
    }
    let cancelled = false;
    (async () => {
      const [pricedIngredient, hasProduct, hasRecipe, hasStaff, tablet, firstCount, fixedCosts] = await Promise.all([
        exists("ingredients", (q) => q.eq("client_id", clientId).gt("unit_price", 0)),
        exists("products", (q) => q.eq("client_id", clientId)),
        exists("recipes", (q) => q.eq("client_id", clientId)),
        exists("profiles", (q) => q.eq("client_id", clientId).neq("role", "owner")),
        exists("kiosk_devices", (q) =>
          q.eq("client_id", clientId).eq("is_active", true).is("pairing_code", null),
        ),
        exists("inventory_logs", (q) => q.eq("client_id", clientId).eq("type", "count")),
        exists("fixed_opex", (q) => q.eq("client_id", clientId).eq("is_active", true)),
      ]);
      if (cancelled) return;
      setFlags({ pricedIngredient, hasProduct, hasRecipe, hasStaff, tablet, firstCount, fixedCosts });
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, hideKey]);

  if (hidden || !flags) return null;

  const menuDone =
    flags.hasProduct === null || flags.hasRecipe === null ? null : flags.hasProduct && flags.hasRecipe;
  // Борлуулалт (ПОС импорт эсвэл Z тайлангаас гараар оруулсан) sales_logs-д хадгалагдана.
  const noSales = !pos.hasSales;
  const posDone = noSales ? false : pos.unmapped === 0;

  const steps: Step[] = [
    {
      key: "ingredients",
      title: "Түүхий эд нэмэх, үнэтэй нь",
      detail: "Нэр, нэгж, 1 нэгжийн үнээ оруулна. Дараагийн алхам үүн дээр тулна.",
      done: flags.pricedIngredient,
    },
    {
      key: "recipe",
      title: "Цэс ба жор",
      detail: "Цэсээ нэмээд цэс бүрийн орцыг тухайн нэгжээр нь бичнэ. Жишээ: сүү 200 мл.",
      done: menuDone,
    },
    {
      key: "pos",
      title: noSales ? "Борлуулалт оруулах, ПОС нэр холбох (заавал биш)" : "Борлуулалт оруулах, ПОС нэр холбох",
      detail: noSales
        ? "Одоогоор борлуулалт алга. Борлуулалтаа ПОС-оос импортлох эсвэл Z тайлангаас гараар оруулсны дараа нэрс цэстэй холбогдсон эсэхийг шалгана. Борлуулалт орох хүртэл энэ алхам заавал биш."
        : pos.unmapped > 0
          ? `${pos.unmapped} нэр цэстэй холбогдоогүй байна. «Менюний үнэ» хэсгийн шар жагсаалтаас холбоно.`
          : "Борлуулалт орсон, бүх нэр цэстэй холбогдсон.",
      done: posDone,
      optional: noSales,
    },
    {
      key: "staff",
      title: "Ажилтан нэмэх",
      detail: "Ажилтнаа нэр, үүрэг, PIN-тэй нь нэмнэ. Тэд таблет дээр өөрийн PIN-ээр ээлжиндээ орно.",
      done: flags.hasStaff,
    },
    {
      key: "tablet",
      title: "Таблет холбох",
      detail: "Эхлээд өөрийн 4 оронтой PIN-ээ тавина. Дараа нь кодыг таблет дээр оруулна.",
      done: flags.tablet,
    },
    {
      key: "count",
      title: "Анхны тооллого",
      detail: flags.hasRecipe && !flags.firstCount
          ? "Жор орсон байна. Одоо бодит үлдэгдлээ нэг удаа тоолж бичнэ үү. Үүнгүйгээр зөрүү гарахгүй. Таблет дээр ээлж хаасны дараа «Эхний тооллого» гарч ирнэ."
          : "Бодит үлдэгдлээ Агуулахын тооллого дээр бичнэ. Үүнгүйгээр зөрүү гарахгүй.",
      done: flags.firstCount,
    },
    {
      key: "opex",
      title: "Тогтмол зардал (заавал биш)",
      detail: "Түрээс, цалин зэрэг сар бүрийн тогтмол зардлаа Тохиргоо хэсэгт нэмнэ.",
      done: flags.fixedCosts,
      optional: true,
    },
  ];

  const required = steps.filter((s) => !s.optional);
  if (required.every((s) => s.done === true)) return null;

  const doneCount = steps.filter((s) => s.done === true).length;
  const next = steps.find((s) => !s.optional && s.done !== true);

  return (
    <div className="mb-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-black text-white">
            Эхлэх алхмууд <span className="ml-1 text-zinc-300 font-mono">{doneCount} / {steps.length}</span>
          </p>
          <p className="text-xs text-zinc-400 mt-0.5">
            Дарааллаар нь хийвэл самбар бодит тоо харуулна. Заавал хийх алхмууд дуусмагц энэ хэсэг өөрөө алга болно.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(hideKey, "1");
            setHidden(true);
          }}
          className="text-xs font-bold text-zinc-400 hover:text-white shrink-0"
        >
          Дараа нь
        </button>
      </div>
      <ol className="space-y-2">
        {steps.map((step, i) => (
          <li
            key={step.key}
            className={`flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border p-3 ${
              step.key === next?.key ? "border-zinc-600 bg-zinc-950" : "border-zinc-800 bg-zinc-950/60"
            }`}
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-zinc-100">
                {i + 1}. {step.title}
              </p>
              <p className="text-xs text-zinc-400">{step.detail}</p>
              {step.key === "tablet" && step.done !== true && <TabletSoloSetup clientId={clientId} />}
            </div>
            <span
              className={`text-xs font-black px-2 py-1 rounded-lg shrink-0 ${
                step.done === true
                  ? "bg-emerald-500/15 text-emerald-300"
                  : step.done === false
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {step.done === true ? "Хийгдсэн" : step.done === false ? "Хийгдээгүй" : "Шалгах"}
            </span>
            {step.done !== true && (
              <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenStep(step.key)}
                  className="rounded-xl bg-white px-3 py-1.5 text-xs font-black text-zinc-950"
                >
                  Нээх
                </button>
                {step.key === "ingredients" && (
                  <button
                    type="button"
                    onClick={onOpenIngredientImport}
                    className="text-[11px] leading-tight font-medium text-zinc-400 underline underline-offset-2 hover:text-zinc-100 text-left sm:text-right"
                  >
                    Олон бараатай бол Excel-ээр оруулах
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
