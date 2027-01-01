"use client";

import BottleCountFields from "@/features/kiosk/BottleCountFields";
import RoughCountTaps from "@/features/kiosk/RoughCountTaps";
import { showBottleCount, sizesFromIngredient, type BottleSize } from "@/lib/bottleCount";
import { showRoughCount } from "@/lib/roughCount";
import PackCountFields from "@/features/kiosk/PackCountFields";
import { isGramUnit } from "@/lib/packCount";
import type { GramPack } from "@/lib/countingSettings";
import type { PackPrefill } from "@/lib/packPrefill";

type Item = {
  bottle_count_enabled?: boolean | null;
  bottleCountEnabled?: boolean | null;
  density_g_per_ml?: number | null;
  densityGPerMl?: number | null;
  bottle_sizes?: any[] | null;
  bottleSizes?: BottleSize[] | null;
  allow_rough_count?: boolean | null;
  allowRoughCount?: boolean | null;
  par_level?: number | null;
  parLevel?: number | null;
  last_purchase_qty?: number | null;
  lastPurchaseQty?: number | null;
  unit?: string;
  gramPack?: GramPack | null;
  gram_pack?: GramPack | null;
  pack_prefill?: PackPrefill | null;
  packPrefill?: PackPrefill | null;
};

export default function CountEntryFields({
  item,
  sizes,
  value,
  onChange,
  compact = false,
  disabled = false,
  fallbackValue = "",
  inputClassName,
  placeholder,
}: {
  item: Item;
  sizes?: BottleSize[] | null;
  value: string | undefined;
  onChange: (next: string) => void;
  compact?: boolean;
  disabled?: boolean;
  fallbackValue?: string;
  inputClassName?: string;
  placeholder?: string;
}) {
  const bottleSizes = sizes || sizesFromIngredient(item);
  const raw = value ?? "";
  if (showBottleCount(item, bottleSizes)) {
    return (
      <BottleCountFields
        compact={compact}
        disabled={disabled}
        prefill={item.packPrefill ?? item.pack_prefill ?? null}
        sizes={bottleSizes}
        density={item.densityGPerMl ?? item.density_g_per_ml}
        value={raw}
        onChange={onChange}
      />
    );
  }
  const gramPack = item.gramPack ?? item.gram_pack ?? null;
  if (gramPack && isGramUnit(item.unit)) {
    return (
      <PackCountFields
        compact={compact}
        disabled={disabled}
        pack={gramPack}
        unit={item.unit}
        value={raw}
        onChange={onChange}
        prefill={item.packPrefill ?? item.pack_prefill ?? null}
      />
    );
  }
  if (showRoughCount(item, false)) {
    return (
      <RoughCountTaps
        item={item}
        unit={item.unit}
        value={raw}
        onChange={onChange}
        compact={compact}
        disabled={disabled}
      />
    );
  }
  return (
    <input
      type="number"
      step="any"
      min="0"
      disabled={disabled}
      value={value !== undefined ? value : fallbackValue}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder || (item.bottle_count_enabled || item.bottleCountEnabled ? "мл" : "Тоо...")}
      className={
        inputClassName ||
        "w-24 bg-zinc-900 border border-zinc-700 focus:border-white rounded-xl py-1.5 px-2 text-right text-white font-mono font-black text-sm outline-none"
      }
    />
  );
}
