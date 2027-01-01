"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import TabletSoloSetup from "@/features/onboarding/TabletSoloSetup";
import StarterTemplateModal from "@/features/onboarding/StarterTemplateModal";

export type StartStep = "ingredients" | "recipe" | "pos" | "staff" | "tablet" | "count" | "opex";

type Flags = {
  pricedIngredient: boolean | null;
  hasProduct: boolean | null;
  hasRecipe: boolean | null;
  hasStaff: boolean | null;
  tablet: boolean | null;
  firstCount: boolean | null;
  firstShift: boolean | null;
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

// Шинэ эзэнд эхлэх товч жагсаалт болон стандарт кафе цэс ачаалах боломжийг харуулна.
export default function GettingStarted({
  clientId,
  pos,
  onOpenStep,
  onOpenIngredientImport,
  onTemplateLoaded,
}: {
  clientId: string;
  /** ПОС нэр холбох алхам: борлуулалт орсон эсэх, цэстэй холбогдоогүй нэрийн тоо (самбарын шар жагсаалттай ижил). */
  pos: { hasSales: boolean; unmapped: number };
  onOpenStep: (step: StartStep) => void;
  onOpenIngredientImport: () => void;
  onTemplateLoaded?: () => void;
}) {
  const [flags, setFlags] = useState<Flags | null>(null);
  const [hidden, setHidden] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [templateNotice, setTemplateNotice] = useState("");
  const hideKey = `operlink_getting_started_hidden_${clientId}`;

  const loadFlags = useCallback(async () => {
    if (!clientId) return;
    const [pricedIngredient, hasProduct, hasRecipe, hasStaff, tablet, firstCount, firstShift, fixedCosts] =
      await Promise.all([
        exists("ingredients", (q) => q.eq("client_id", clientId).gt("unit_price", 0)),
        exists("products", (q) => q.eq("client_id", clientId)),
        exists("recipes", (q) => q.eq("client_id", clientId)),
        exists("profiles", (q) => q.eq("client_id", clientId).neq("role", "owner")),
        exists("kiosk_devices", (q) =>
          q.eq("client_id", clientId).eq("is_active", true).is("pairing_code", null),
        ),
        exists("inventory_logs", (q) => q.eq("client_id", clientId).eq("type", "count")),
        exists("shifts", (q) => q.eq("client_id", clientId)),
        exists("fixed_opex", (q) => q.eq("client_id", clientId).eq("is_active", true)),
      ]);
    setFlags({ pricedIngredient, hasProduct, hasRecipe, hasStaff, tablet, firstCount, firstShift, fixedCosts });
  }, [clientId]);

  useEffect(() => {
    if (!clientId) return;
    if (typeof window !== "undefined" && localStorage.getItem(hideKey) === "1") {
      setHidden(true);
      return;
    }
    setHidden(false);
    void loadFlags();
  }, [clientId, hideKey, loadFlags]);

  if (hidden || !flags) return null;

  const menuDone =
    flags.hasProduct === null || flags.hasRecipe === null ? null : flags.hasProduct && flags.hasRecipe;
  const noSales = !pos.hasSales;
  const posDone = noSales ? false : pos.unmapped === 0;

  const steps: Step[] = [
    {
      key: "recipe",
      title: "Цэс ба жор нэмэх",
      detail: "Стандарт кафе цэс (S/M/L кофе, цай) ачаалаад дараа нь засах эсвэл өөрөө гараар оруулна.",
      done: menuDone,
    },
    {
      key: "ingredients",
      title: "Түүхий эд ба 1 нэгжийн үнэ",
      detail: "Нэр, нэгж, 1 нэгжийн үнээ оруулна. Стандарт цэс ачаалсан бол үнээ нэмж засна.",
      done: flags.pricedIngredient,
    },
    {
      key: "count",
      title: "Анхны тооллого",
      detail:
        flags.hasRecipe && !flags.firstCount
          ? "Жор орсон байна. Бодит үлдэгдлээ нэг удаа тоолж бичнэ үү. Үүнгүйгээр зөрүү гарахгүй."
          : "Бодит үлдэгдлээ Агуулахын тооллого дээр бичнэ. Үүнгүйгээр зөрүү гарахгүй.",
      done: flags.firstCount,
    },
    {
      key: "staff",
      title: "Ажилтан нэмэх",
      detail: "Ажилтнаа нэр, үүрэг, PIN-тэй нь нэмнэ. Тэд таблет дээр өөрийн PIN-ээр ээлжиндээ орно.",
      done: flags.hasStaff,
    },
    {
      key: "tablet",
      title: "Анхны ээлж нээх",
      detail: flags.tablet
        ? "Таблет холбогдсон байна. Киоск дээр эхний ээлжээ нээгээд хаахад бэлэн."
        : "Эхлээд таблетаа холбоод (эсвэл өөрөө ээлж нээх тохиргоо хийгээд) анхны ээлжээ нээнэ.",
      done: flags.firstShift,
    },
    ...(noSales
      ? []
      : [
          {
            key: "pos" as StartStep,
            title: "ПОС нэр холбох",
            detail:
              pos.unmapped > 0
                ? `${pos.unmapped} нэр цэстэй холбогдоогүй байна. «Менюний үнэ» хэсгийн шар жагсаалтаас холбоно.`
                : "Борлуулалт орсон, бүх нэр цэстэй холбогдсон.",
            done: posDone,
            optional: false,
          },
        ]),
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

  const doneCount = required.filter((s) => s.done === true).length;
  const next = required.find((s) => s.done !== true);

  return (
    <div className="mb-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-black text-white">
            Эхлэх алхмууд <span className="ml-1 text-zinc-300 font-mono">{doneCount} / {required.length}</span>
          </p>
          <p className="text-xs text-zinc-400 mt-0.5">
            Шинэ кафен тохиргооны товч жагсаалт. Заавал хийх алхмууд дуусмагц энэ хэсэг өөрөө алга болно.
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

      {templateNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200 flex items-center justify-between gap-2">
          <span>{templateNotice}</span>
          <button type="button" onClick={() => setTemplateNotice("")} className="text-emerald-300 hover:text-white shrink-0">
            Хаах
          </button>
        </div>
      )}

      {showTemplate && (
        <StarterTemplateModal
          onClose={() => setShowTemplate(false)}
          onLoaded={(summary) => {
            setShowTemplate(false);
            setTemplateNotice(summary);
            void loadFlags();
            onTemplateLoaded?.();
          }}
        />
      )}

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
              {step.key === "tablet" && flags.tablet !== true && step.done !== true && (
                <TabletSoloSetup clientId={clientId} />
              )}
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
                <div className="flex flex-wrap items-center gap-1.5">
                  {step.key === "recipe" && (
                    <button
                      type="button"
                      onClick={() => setShowTemplate((v) => !v)}
                      className="rounded-xl border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-black text-emerald-200 transition"
                    >
                      Стандарт кафе цэс ачаалах
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenStep(step.key)}
                    className="rounded-xl bg-white px-3 py-1.5 text-xs font-black text-zinc-950"
                  >
                    Нээх
                  </button>
                </div>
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
