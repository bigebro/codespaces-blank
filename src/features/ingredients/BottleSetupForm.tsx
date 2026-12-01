"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/countSchema";
import { DEFAULT_SYRUP_DENSITY, calibrateDensity } from "@/lib/bottleCount";

type SizeRow = { id?: string; label: string; full_ml: string; empty_weight_g: string };

export default function BottleSetupForm({
  clientId,
  ingredient,
  onIngredientPatch,
}: {
  clientId: string;
  ingredient: any;
  onIngredientPatch: (patch: Record<string, unknown>) => void;
}) {
  const [ready, setReady] = useState(true);
  const [sizes, setSizes] = useState<SizeRow[]>([]);
  const [calibrateWeight, setCalibrateWeight] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("ingredient_bottle_sizes")
        .select("id, label, full_ml, empty_weight_g")
        .eq("ingredient_id", ingredient.id)
        .order("label", { ascending: true });
      if (cancelled) return;
      if (error && isMissingSchemaError(error)) {
        setReady(false);
        return;
      }
      setSizes(
        (data || []).map((row) => ({
          id: row.id,
          label: row.label || "",
          full_ml: String(row.full_ml ?? ""),
          empty_weight_g: String(row.empty_weight_g ?? ""),
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [ingredient.id]);

  if (!ready) return null;

  const enabled = Boolean(ingredient.bottle_count_enabled);

  async function persist(nextEnabled = enabled, nextDensity = ingredient.density_g_per_ml, nextUnit = ingredient.unit, nextSizes = sizes) {
    setNotice("");
    const payload: Record<string, unknown> = {
      bottle_count_enabled: nextEnabled,
      density_g_per_ml: nextDensity == null || nextDensity === "" ? null : Number(nextDensity),
      unit: nextUnit,
    };
    const { error } = await supabase.from("ingredients").update(payload).eq("id", ingredient.id);
    if (error) {
      if (isMissingSchemaError(error)) {
        setReady(false);
        return;
      }
      setNotice(error.message);
      return;
    }
    onIngredientPatch(payload);
    const keptIds: string[] = [];
    for (const row of nextSizes) {
      const full = Number(String(row.full_ml).replace(",", "."));
      const empty = Number(String(row.empty_weight_g).replace(",", "."));
      const label = row.label.trim() || `${full} мл`;
      if (!(full > 0) || !(empty > 0)) continue;
      const record = {
        client_id: clientId,
        ingredient_id: ingredient.id,
        label,
        full_ml: full,
        empty_weight_g: empty,
        updated_at: new Date().toISOString(),
      };
      if (row.id) {
        const { error: updateError } = await supabase.from("ingredient_bottle_sizes").update(record).eq("id", row.id);
        if (updateError) {
          setNotice(updateError.message);
          return;
        }
        keptIds.push(row.id);
      } else {
        const { data, error: insertError } = await supabase.from("ingredient_bottle_sizes").insert(record).select("id").single();
        if (insertError) {
          setNotice(insertError.message);
          return;
        }
        if (data?.id) keptIds.push(data.id);
      }
    }
    const { data: existing } = await supabase.from("ingredient_bottle_sizes").select("id").eq("ingredient_id", ingredient.id);
    const removed = (existing || []).map((row) => row.id).filter((id) => !keptIds.includes(id));
    if (removed.length) await supabase.from("ingredient_bottle_sizes").delete().in("id", removed);
    setNotice("Хадгаллаа.");
  }

  return (
    <div className="border-t border-zinc-800 pt-3 space-y-2">
      <label className="flex items-center gap-2 text-sm text-white font-bold">
        <input
          type="checkbox"
          checked={enabled}
          onChange={async (event) => {
            const next = event.target.checked;
            let unit = ingredient.unit;
            if (next && !["мл", "ml"].includes(String(unit || "").trim().toLowerCase())) {
              if (window.confirm("Лаазны тооллого мл-ээр хадгалагдана. Нэгжийг мл болгох уу?")) unit = "мл";
            }
            onIngredientPatch({ bottle_count_enabled: next, unit });
            if (next && sizes.length === 0) setSizes([{ label: "", full_ml: "700", empty_weight_g: "" }]);
            await persist(next, ingredient.density_g_per_ml, unit);
          }}
        />
        Лаазны тооллого
      </label>
      {enabled ? (
        <>
          <label className="block text-xs text-zinc-400">
            Нягт (г/мл)
            <input
              inputMode="decimal"
              value={ingredient.density_g_per_ml ?? DEFAULT_SYRUP_DENSITY}
              onChange={(event) => onIngredientPatch({ density_g_per_ml: event.target.value })}
              className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white"
            />
          </label>
          <div className="space-y-2">
            {sizes.map((row, index) => (
              <div key={row.id || `new-${index}`} className="grid grid-cols-3 gap-2">
                <input
                  placeholder="Нэр"
                  value={row.label}
                  onChange={(event) => setSizes(sizes.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))}
                  className="col-span-3 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white"
                />
                <input
                  placeholder="Бүтэн мл"
                  value={row.full_ml}
                  onChange={(event) => setSizes(sizes.map((item, i) => (i === index ? { ...item, full_ml: event.target.value } : item)))}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-2 text-sm text-white"
                />
                <input
                  placeholder="Хоосон г"
                  value={row.empty_weight_g}
                  onChange={(event) => setSizes(sizes.map((item, i) => (i === index ? { ...item, empty_weight_g: event.target.value } : item)))}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-2 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => setSizes(sizes.filter((_, i) => i !== index))}
                  className="text-xs font-bold text-zinc-300"
                >
                  Устгах
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSizes([...sizes, { label: "", full_ml: "", empty_weight_g: "" }])}
              className="text-xs font-bold text-zinc-300"
            >
              Хэмжээ нэмэх
            </button>
          </div>
          <label className="block text-xs text-zinc-400">
            Тохируулах: бүтэн битүүмжтэй савны жин (г)
            <input
              inputMode="decimal"
              value={calibrateWeight}
              onChange={(event) => setCalibrateWeight(event.target.value)}
              className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const first = sizes[0];
              const full = first ? Number(String(first.full_ml).replace(",", ".")) : 0;
              const empty = first ? Number(String(first.empty_weight_g).replace(",", ".")) : 0;
              const weight = Number(String(calibrateWeight).replace(",", "."));
              const density = calibrateDensity(weight, empty, full);
              if (density == null) {
                setNotice("Тохируулахын тулд хоосон жин, бүтэн мл, бүтэн жинг оруулна уу.");
                return;
              }
              onIngredientPatch({ density_g_per_ml: density });
              setNotice(`Нягт ${density} г/мл боллоо.`);
            }}
            className="text-xs font-bold text-zinc-300"
          >
            Тохируулах
          </button>
          <button
            type="button"
            onClick={() => persist()}
            className="w-full bg-zinc-800 text-white font-bold text-sm py-2 rounded-xl"
          >
            Лаазны тохиргоо хадгалах
          </button>
        </>
      ) : null}
      {notice ? <p className="text-xs text-zinc-300">{notice}</p> : null}
    </div>
  );
}
