import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { fetchAll, norm, objectOf } from "@/lib/ingredientDuplicates";
import { ubDay } from "@/lib/ubDate";

type Row = Record<string, any>;

export type CountPlan = {
  overlaps: number;
  unitMismatch: boolean;
  groups: { keep: Row; remove: Row[]; quantity: number }[];
  pendingRemove: string[];
  resumed: boolean;
};

const time = (v: unknown) => {
  const n = v ? Date.parse(String(v)) : 0;
  return Number.isFinite(n) ? n : 0;
};
function newest(a: Row, b: Row) {
  return time(b.date) - time(a.date) || time(b.created_at) - time(a.created_at);
}

export function planCountMerge(rows: Row[], sourceId: string, targetId: string, sourceUnit: unknown, targetUnit: unknown): CountPlan {
  const counts = rows.filter((r) => r.type === "count");
  const existing = new Set(counts.map((r) => String(r.id)));
  const pending = new Set<string>();
  let resumed = false;
  for (const r of counts) {
    const marker = objectOf(objectOf(r.count_detail).mergeCombined);
    if (marker.sourceId === sourceId && marker.targetId === targetId) {
      resumed = true;
      for (const id of Array.isArray(marker.removeIds) ? marker.removeIds : []) {
        if (existing.has(String(id))) pending.add(String(id));
      }
    }
  }
  // Аль хэдийн нийлүүлсэн хэсэгчилсэн нэгтгэлийг дахин нэмэхгүй.
  const active = counts.filter((r) => {
    if (pending.has(String(r.id))) return false;
    const marker = objectOf(objectOf(r.count_detail).mergeCombined);
    return !(marker.sourceId === sourceId && marker.targetId === targetId);
  });

  const parent = active.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const seen = new Map<string, number>();
  const link = (key: string, i: number) => {
    const prev = seen.get(key);
    if (prev === undefined) seen.set(key, i);
    else parent[find(i)] = find(prev);
  };
  active.forEach((r, i) => {
    if (r.date) link("day:" + ubDay(String(r.date)), i);
    if (r.shift_id) link("shift:" + String(r.shift_id), i);
  });
  const groups = new Map<number, Row[]>();
  active.forEach((r, i) => {
    const root = find(i);
    const list = groups.get(root) || [];
    list.push(r);
    groups.set(root, list);
  });

  const unitMismatch = !norm(sourceUnit) || !norm(targetUnit) || norm(sourceUnit) !== norm(targetUnit);
  const plan: CountPlan = { overlaps: 0, unitMismatch, groups: [], pendingRemove: Array.from(pending), resumed };
  for (const list of Array.from(groups.values())) {
    const source = list.filter((r) => r.ingredient_id === sourceId).sort(newest);
    const target = list.filter((r) => r.ingredient_id === targetId).sort(newest);
    if (!source.length || !target.length) continue;
    plan.overlaps++;
    if (unitMismatch) continue;
    const ordered = [...list].sort(newest);
    const keep = ordered[0];
    // Нэг барааны давтан тооллого нь залруулга тул тус бүрийн сүүлийнхийг л нэмнэ.
    const quantity = Math.round((Number(source[0].quantity) + Number(target[0].quantity)) * 100) / 100;
    plan.groups.push({ keep, remove: ordered.slice(1), quantity });
  }
  return plan;
}

export async function loadCountPlan(clientId: string, sourceId: string, targetId: string, sourceUnit: unknown, targetUnit: unknown) {
  const rows = await fetchAll<Row>((a, b) =>
    supabaseAdmin.from("inventory_logs").select("*").eq("client_id", clientId).eq("type", "count")
      .in("ingredient_id", [sourceId, targetId]).order("id").range(a, b),
  );
  return planCountMerge(rows, sourceId, targetId, sourceUnit, targetUnit);
}

export function needsCountMerge(plan: CountPlan) {
  return plan.groups.length > 0 || plan.resumed;
}

async function removeRows(clientId: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabaseAdmin.from("inventory_logs").delete().eq("client_id", clientId).in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
}

export async function applyCountPlan(clientId: string, sourceId: string, targetId: string, plan: CountPlan) {
  await removeRows(clientId, plan.pendingRemove);
  for (const g of plan.groups) {
    const removeIds = g.remove.map((r) => r.id);
    const values: Row = {
      ingredient_id: targetId,
      quantity: g.quantity,
      notes: [g.keep.notes, "Нэгтгэсэн тооллого"].filter(Boolean).join(" · "),
    };
    if ("count_detail" in g.keep) {
      values.count_detail = {
        mergedCounts: [g.keep, ...g.remove].map((r) => ({
          id: r.id, ingredient_id: r.ingredient_id, quantity: r.quantity, date: r.date,
        })),
        mergeCombined: { sourceId, targetId, removeIds },
      };
      values.count_method = "exact";
    }
    const { error } = await supabaseAdmin.from("inventory_logs").update(values).eq("client_id", clientId).eq("id", g.keep.id);
    if (error) throw new Error(error.message);
    await removeRows(clientId, removeIds);
  }
}

export async function recalcMergedStock(clientId: string, targetId: string) {
  const { error } = await supabaseAdmin.rpc("recalc_ingredient_stock", { ingredient_id: targetId });
  if (!error) return;
  const rows = await fetchAll<Row>((a, b) =>
    supabaseAdmin.from("inventory_logs").select("id, type, quantity, date, created_at").eq("client_id", clientId)
      .eq("ingredient_id", targetId).order("id").range(a, b),
  );
  const latest = rows.filter((r) => r.type === "count").sort(newest)[0];
  if (!latest) return;
  const stock = rows.reduce(
    (sum, r) => r.type !== "count" && time(r.date) > time(latest.date) ? sum + (Number(r.quantity) || 0) : sum,
    Number(latest.quantity) || 0,
  );
  const res = await supabaseAdmin.from("ingredients").update({ current_stock: stock, last_counted_at: latest.date })
    .eq("client_id", clientId).eq("id", targetId);
  if (res.error) throw new Error(res.error.message);
}
