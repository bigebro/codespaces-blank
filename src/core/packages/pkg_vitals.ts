// src/core/packages/pkg_vitals.ts
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { formatUbDateTime } from "@/lib/formatUbTime";
import { readAllRows, checkedRow } from "@/lib/aiReadAll";
import { ubMonthStartIso } from "@/lib/ubDate";
import { isRealWasteLog } from "@/lib/shiftCycle";

export interface BusinessVitals {
  monthToDateRevenue: number;
  totalLoggedWasteMNT: number;
  currentCashBalance: number;
  currentBankBalance: number;
  activeShiftStatus: {
    isOpen: boolean;
    workerRole?: string;
    startTime?: string;
  };
}

export async function getVitals(clientId: string): Promise<BusinessVitals> {
  const now = new Date();
  const startOfMonth = ubMonthStartIso(now);

  const [sales, wastes, settings, activeShift] = await Promise.all([
    readAllRows((from, to) =>
      supabaseAdmin
        .from("sales_logs")
        .select("total_revenue")
        .eq("client_id", clientId.trim())
        .gte("date", startOfMonth)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    readAllRows((from, to) =>
      supabaseAdmin
        .from("inventory_logs")
        .select("type, incident_type, quantity, total_cost, ingredient_id")
        .eq("client_id", clientId.trim())
        .in("type", ["spoilage", "staff_meal", "testing", "other"])
        .gte("date", startOfMonth)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    supabaseAdmin
      .from("client_settings")
      .select("initial_cash, initial_bank")
      .eq("client_id", clientId.trim())
      .maybeSingle()
      .then(checkedRow),
    supabaseAdmin
      .from("shifts")
      .select("character_role, start_time")
      .eq("client_id", clientId.trim())
      .eq("is_active", true)
      .order("start_time", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(checkedRow),
  ]);

  const wasteIds = Array.from(new Set((wastes || []).map((w) => w.ingredient_id).filter(Boolean)));
  const unitPrice = new Map<string, number>();
  if (wasteIds.length > 0) {
    const ings = await readAllRows<{ id: string; unit_price: number | null }>((from, to) =>
      supabaseAdmin
        .from("ingredients")
        .select("id, unit_price")
        .eq("client_id", clientId.trim())
        .in("id", wasteIds)
        .order("id", { ascending: true })
        .range(from, to),
    );
    for (const ing of ings) unitPrice.set(ing.id, Number(ing.unit_price) || 0);
  }

  const mtdRevenue = (sales || []).reduce(
    (sum, s) => sum + (Number(s.total_revenue) || 0),
    0
  );

  // Тайлбаргүй зөрүү бүртгэсэн хаягдалд орохгүй. Өртөг нь 0 эсвэл хоосон бол тоо × нэгжийн үнэ.
  const mtdWaste = (wastes || []).reduce((sum, w) => {
    if (!isRealWasteLog(w)) return sum;
    const stored = Math.abs(Number(w.total_cost) || 0);
    const cost = stored > 0 ? stored : Math.abs(Number(w.quantity) || 0) * (unitPrice.get(w.ingredient_id) || 0);
    return sum + cost;
  }, 0);

  return {
    monthToDateRevenue: Math.round(mtdRevenue),
    totalLoggedWasteMNT: Math.round(mtdWaste),
    currentCashBalance: Number(settings?.initial_cash) || 0,
    currentBankBalance: Number(settings?.initial_bank) || 0,
    activeShiftStatus: activeShift
      ? {
          isOpen: true,
          workerRole: activeShift.character_role,
          startTime: formatUbDateTime(activeShift.start_time),
        }
      : { isOpen: false },
  };
}