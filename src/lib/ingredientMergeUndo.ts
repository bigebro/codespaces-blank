import { createHash } from "crypto";
import { isDeepStrictEqual } from "util";
import { supabaseAdmin as db } from "@/lib/supabaseAdmin";
import { fetchAll, isMissingTable, objectOf } from "@/lib/ingredientDuplicates";
import { isMissingSchemaError } from "@/lib/countSchema";
import { clearAnalyticsCache } from "@/lib/analyticsCache";

type Row = Record<string, any>;
const TABLES = ["recipes", "inventory_logs", "learned_aliases", "ingredient_bottle_sizes", "verified_gap_overrides", "purchase_orders"] as const;
type Table = typeof TABLES[number];
type Change = { key: string; before: Row | null; after: Row | null };
type State = {
  ingredients: Record<string, Row | null>;
  tables: Record<Table, Record<string, Row>>;
  settings: Row;
  purchaseOrderIds: string[];
};
export const UNDO_MS = 7 * 86400000;

export class UndoConflict extends Error {}

function stable(v: any): string {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  }
  return JSON.stringify(v ?? null);
}
const same = (a: any, b: any) => isDeepStrictEqual(a ?? null, b ?? null);
const hash = (v: any) => createHash("sha256").update(stable(v)).digest("hex").slice(0, 24);

function keyOf(table: Table, row: Row): string {
  if (table === "verified_gap_overrides") {
    return JSON.stringify([row.ingredient_id, row.period_start, row.period_end]);
  }
  return String(row.id);
}

function gapKey(row: Row) {
  return {
    client_id: row.client_id,
    ingredient_id: row.ingredient_id,
    period_start: row.period_start,
    period_end: row.period_end,
  };
}

function settingsPart(row: Row | null, sourceId: string, targetId: string): Row {
  const cups = Array.isArray(row?.cup_ingredient_ids) ? (row!.cup_ingredient_ids as string[]) : [];
  const packs = objectOf(objectOf(objectOf(row?.features).counting).gramPacks);
  const out: Row = { cups: {}, packs: {} };
  for (const id of [sourceId, targetId]) {
    out.cups[id] = cups.includes(id);
    if (Object.prototype.hasOwnProperty.call(packs, id)) out.packs[id] = packs[id];
  }
  return out;
}

async function capture(clientId: string, sourceId: string, targetId: string, previousOrderIds: string[] = []): Promise<State> {
  const ids = [sourceId, targetId];
  const ingredientRes = await db.from("ingredients").select("*").eq("client_id", clientId).in("id", ids);
  if (ingredientRes.error) throw new Error(ingredientRes.error.message);
  const ingredients: Record<string, Row | null> = { [sourceId]: null, [targetId]: null };
  for (const row of ingredientRes.data || []) ingredients[row.id] = row;

  const previousOrders = new Set(previousOrderIds);
  const tables = {} as State["tables"];
  await Promise.all(TABLES.map(async (table) => {
    let rows: Row[];
    try {
      if (table === "purchase_orders") {
        const all = await fetchAll<Row>((a, b) => db.from(table).select("*").eq("client_id", clientId).order("id").range(a, b));
        rows = all.filter((po) => previousOrders.has(String(po.id)) ||
          (Array.isArray(po.lines) && po.lines.some((l: any) => l && (ids.includes(l.ingredient_id) || ids.includes(l.ingredientId)))));
      } else {
        rows = await fetchAll<Row>((a, b) => {
          let q = db.from(table).select("*").eq("client_id", clientId).in("ingredient_id", ids);
          if (table === "verified_gap_overrides") {
            q = q.order("ingredient_id").order("period_start").order("period_end");
          } else {
            q = q.order("id");
          }
          return q.range(a, b);
        });
      }
    } catch (err: any) {
      if (["ingredient_bottle_sizes", "verified_gap_overrides", "purchase_orders", "learned_aliases"].includes(table) && isMissingSchemaError(err)) {
        rows = [];
      } else {
        throw err;
      }
    }
    tables[table] = {};
    for (const row of rows) tables[table][keyOf(table, row)] = row;
  }));

  const settings = await db.from("client_settings").select("cup_ingredient_ids, features").eq("client_id", clientId).maybeSingle();
  if (settings.error) throw new Error(settings.error.message);

  return {
    ingredients,
    tables,
    settings: settingsPart(settings.data, sourceId, targetId),
    purchaseOrderIds: Object.keys(tables.purchase_orders),
  };
}

export type UndoHandle = { id: string; clientId: string; sourceId: string; targetId: string; before: State };

export async function beginUndoSnapshot(clientId: string, sourceId: string, targetId: string): Promise<UndoHandle | null> {
  const probe = await db.from("ingredient_merges").select("id").eq("client_id", clientId).limit(1);
  if (probe.error) {
    if (isMissingTable(probe.error)) return null;
    throw new Error(probe.error.message);
  }
  const before = await capture(clientId, sourceId, targetId);
  const source = before.ingredients[sourceId];
  const target = before.ingredients[targetId];
  if (!source || !target) throw new Error("Сонгосон түүхий эд олдсонгүй.");

  const { data, error } = await db.from("ingredient_merges").insert({
    client_id: clientId,
    source_id: sourceId,
    target_id: targetId,
    status: "pending",
    snapshot: {
      version: 1,
      sourceName: source.name,
      targetName: target.name,
      source,
      target,
      before: before.tables,
      beforeSettings: before.settings,
    },
  }).select("id").single();
  if (error) {
    if (isMissingTable(error)) return null;
    throw new Error(error.message);
  }
  return { id: data.id, clientId, sourceId, targetId, before };
}

export async function finishUndoSnapshot(handle: UndoHandle, failed = false): Promise<boolean> {
  const { id, clientId, sourceId, targetId, before } = handle;
  try {
    const after = await capture(clientId, sourceId, targetId, before.purchaseOrderIds);
    const changes = {} as Record<Table, Change[]>;
    for (const table of TABLES) {
      const keys = new Set([...Object.keys(before.tables[table]), ...Object.keys(after.tables[table])]);
      changes[table] = [];
      for (const key of Array.from(keys)) {
        const b = before.tables[table][key] ?? null;
        const a = after.tables[table][key] ?? null;
        if (!same(a, b)) changes[table].push({ key, before: b, after: a });
      }
    }
    const changed =
      !same(before.ingredients, after.ingredients) ||
      !same(before.settings, after.settings) ||
      TABLES.some((t) => changes[t].length > 0);

    if (failed && !changed) {
      await db.from("ingredient_merges").delete().eq("id", id).eq("client_id", clientId);
      return true;
    }

    const baseline: Record<string, Record<string, string>> = {};
    for (const table of ["inventory_logs", "recipes"] as const) {
      baseline[table] = {};
      for (const [key, row] of Object.entries(after.tables[table])) baseline[table][key] = hash(row);
    }

    const source = before.ingredients[sourceId]!;
    const target = before.ingredients[targetId]!;
    const movedLogs = changes.inventory_logs.filter((c) => c.before?.ingredient_id === sourceId);
    const snapshot = {
      version: 1,
      sourceName: source.name,
      targetName: target.name,
      source,
      target,
      recipes: changes.recipes.filter((c) => c.before).map((c) => ({
        id: c.before!.id,
        ingredient_id: c.before!.ingredient_id,
        amount: c.before!.amount,
      })),
      stockLogIds: movedLogs.filter((c) => c.before!.type !== "purchase").map((c) => c.before!.id),
      purchaseIds: movedLogs.filter((c) => c.before!.type === "purchase").map((c) => c.before!.id),
      aliases: changes.learned_aliases.map((c) => c.before).filter(Boolean),
      combinedCounts: changes.inventory_logs
        .filter((c) => c.before?.type === "count" && (!c.after || c.before.ingredient_id === c.after.ingredient_id))
        .map((c) => c.before),
      changes,
      ingredients: {
        [sourceId]: { before: source, after: after.ingredients[sourceId] },
        [targetId]: { before: target, after: after.ingredients[targetId] },
      },
      settings: { before: before.settings, after: after.settings },
      purchaseOrderIds: before.purchaseOrderIds,
      baseline,
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await db.from("ingredient_merges").update({ snapshot, status: "completed" })
        .eq("id", id).eq("client_id", clientId);
      if (!error) return true;
    }
    return false;
  } catch {
    return false;
  }
}

const conflictText = "Буцаах боломжгүй. Нэгтгэсний дараа эдгээр түүхий эдэд шинэ эсвэл өөрчлөгдсөн бүртгэл үүссэн байна.";

export async function undoMerge(clientId: string, id: string) {
  const { data: merge, error } = await db.from("ingredient_merges").select("*").eq("client_id", clientId).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!merge) throw new UndoConflict("Нэгтгэсэн бүртгэл олдсонгүй.");
  if (merge.undone_at || merge.status === "undone") throw new UndoConflict("Энэ нэгтгэлийг аль хэдийн буцаасан байна.");
  if (merge.status === "restoring") throw new UndoConflict("Энэ нэгтгэлийг буцааж байна. Түр хүлээнэ үү.");
  if (merge.status !== "completed" && merge.status !== "restore_failed") {
    throw new UndoConflict("Энэ нэгтгэлийн хадгалсан мэдээлэл бүрэн бус тул буцаах боломжгүй.");
  }
  const retry = merge.status === "restore_failed";
  if (!retry && Date.now() - Date.parse(merge.created_at) > UNDO_MS) {
    throw new UndoConflict("Нэгтгэлийг буцаах 7 хоногийн хугацаа дууссан байна.");
  }

  const sourceId = String(merge.source_id);
  const targetId = String(merge.target_id);
  const ids = [sourceId, targetId];
  const snap = merge.snapshot as Row;

  const claim = await db.from("ingredient_merges").update({ status: "restoring" })
    .eq("id", id).eq("client_id", clientId).eq("status", merge.status).select("id");
  if (claim.error) throw claim.error;
  if (!claim.data?.length) throw new UndoConflict("Энэ нэгтгэлийг буцааж байна. Түр хүлээнэ үү.");

  let writing = retry;
  const allowed = (current: any, before: any, after: any) => same(current, after) || (retry && same(current, before));

  try {
    const later = await fetchAll<Row>((a, b) => db.from("ingredient_merges")
      .select("id, source_id, target_id, created_at, status, undone_at")
      .eq("client_id", clientId).is("undone_at", null)
      .in("status", ["completed", "restoring", "restore_failed"])
      .gte("created_at", merge.created_at).order("id").range(a, b));
    if (later.some((m) => m.id !== id &&
      [m.source_id, m.target_id].some((x) => ids.includes(String(x))))) {
      throw new UndoConflict("Буцаах боломжгүй. Эдгээр түүхий эдийг дараа нь дахин нэгтгэсэн байна. Эхлээд сүүлийн нэгтгэлийг буцаана уу.");
    }

    const current = await capture(clientId, sourceId, targetId, snap.purchaseOrderIds || []);
    for (const ingId of ids) {
      const c = snap.ingredients[ingId];
      const now = current.ingredients[ingId];
      if (allowed(now, c.before, c.after)) continue;
      if (retry && now) {
        // Stock triggers may have changed stock during a partially completed undo.
        const strip = (row: Row | null) => {
          if (!row) return row;
          const copy = { ...row };
          delete copy.current_stock;
          delete copy.last_counted_at;
          return copy;
        };
        if (same(strip(now), strip(c.before)) || same(strip(now), strip(c.after))) continue;
      }
      throw new UndoConflict(conflictText);
    }
    for (const table of TABLES) {
      for (const c of (snap.changes[table] || []) as Change[]) {
        if (!allowed(current.tables[table][c.key], c.before, c.after)) throw new UndoConflict(conflictText);
      }
    }
    for (const table of ["inventory_logs", "recipes"] as const) {
      const base: Record<string, string> = snap.baseline?.[table] || {};
      const changed = new Set(((snap.changes[table] || []) as Change[]).map((c) => c.key));
      const keys = new Set([...Object.keys(base), ...Object.keys(current.tables[table])]);
      for (const key of Array.from(keys)) {
        if (changed.has(key)) continue;
        const row = current.tables[table][key];
        if (!row || !(key in base) || hash(row) !== base[key]) throw new UndoConflict(conflictText);
      }
    }
    if (!allowed(current.settings, snap.settings.before, snap.settings.after)) throw new UndoConflict(conflictText);

    writing = true;

    // Recreate the duplicate first so foreign keys can point to it.
    if (!current.ingredients[sourceId]) {
      const res = await db.from("ingredients").insert(snap.source);
      if (res.error) throw res.error;
    }

    for (const table of TABLES) {
      const changes = (snap.changes[table] || []) as Change[];
      const pending = changes.filter((c) => !same(current.tables[table][c.key], c.before));

      for (const c of pending.filter((x) => !x.before)) {
        let q = db.from(table).delete().eq("client_id", clientId);
        q = table === "verified_gap_overrides" ? q.match(gapKey(c.after!)) : q.eq("id", c.after!.id);
        const res = await q;
        if (res.error) throw res.error;
      }

      for (const c of pending.filter((x) => x.before && current.tables[table][x.key])) {
        const currentRow = current.tables[table][c.key];
        let q = db.from(table).update(c.before!).eq("client_id", clientId);
        q = table === "verified_gap_overrides" ? q.match(gapKey(currentRow)) : q.eq("id", currentRow.id);
        const res = await q;
        if (res.error) throw res.error;
      }

      const inserts = pending.filter((x) => x.before && !current.tables[table][x.key]).map((x) => x.before!);
      for (let i = 0; i < inserts.length; i += 200) {
        const res = await db.from(table).insert(inserts.slice(i, i + 200));
        if (res.error) throw res.error;
      }
    }

    if (!same(snap.settings.before, snap.settings.after)) {
      const res = await db.from("client_settings").select("cup_ingredient_ids, features").eq("client_id", clientId).maybeSingle();
      if (res.error) throw res.error;
      if (res.data) {
        const before = snap.settings.before;
        let cups = Array.isArray(res.data.cup_ingredient_ids) ? [...res.data.cup_ingredient_ids] : null;
        const features = JSON.parse(JSON.stringify(objectOf(res.data.features)));
        const packsChanged = !same(before.packs, snap.settings.after.packs);
        for (const ingId of ids) {
          if (before.cups[ingId] !== snap.settings.after.cups[ingId]) {
            cups = (cups || []).filter((x: string) => x !== ingId);
            if (before.cups[ingId]) cups.push(ingId);
          }
          if (packsChanged) {
            features.counting = objectOf(features.counting);
            features.counting.gramPacks = objectOf(features.counting.gramPacks);
            if (Object.prototype.hasOwnProperty.call(before.packs, ingId)) features.counting.gramPacks[ingId] = before.packs[ingId];
            else delete features.counting.gramPacks[ingId];
          }
        }
        const update: Row = { cup_ingredient_ids: cups, updated_at: new Date().toISOString() };
        if (packsChanged) update.features = features;
        const saved = await db.from("client_settings").update(update).eq("client_id", clientId);
        if (saved.error) throw saved.error;
      }
    }

    // Restore ingredient rows last because inventory log triggers recalculate stock.
    for (const ingId of ids) {
      const original = snap.ingredients[ingId].before as Row;
      const res = await db.from("ingredients").update(original).eq("client_id", clientId).eq("id", ingId);
      if (res.error) throw res.error;
    }

    const done = await db.from("ingredient_merges")
      .update({ status: "undone", undone_at: new Date().toISOString() })
      .eq("id", id).eq("client_id", clientId);
    if (done.error) throw done.error;
    clearAnalyticsCache(clientId);
    return { sourceId, targetId, sourceName: snap.sourceName as string, targetName: snap.targetName as string };
  } catch (err) {
    await db.from("ingredient_merges")
      .update({ status: writing ? "restore_failed" : "completed" })
      .eq("id", id).eq("client_id", clientId);
    throw err;
  }
}
