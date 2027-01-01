import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { applyCountPlan, loadCountPlan, needsCountMerge, recalcMergedStock } from "@/lib/mergeCounts";
import { beginUndoSnapshot, finishUndoSnapshot, type UndoHandle } from "@/lib/ingredientMergeUndo";

export const dynamic = "force-dynamic";

function normName(v: string | null | undefined) {
  return String(v || "").replace(/[\u00a0\s]+/g, " ").trim().toLowerCase();
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  return code === "42883" || code === "PGRST202" || msg.includes("merge_ingredients") || (msg.includes("function") && msg.includes("not"));
}

async function computePreview(clientId: string, sourceId: string, targetId: string) {
  const [
    sourceRes,
    targetRes,
    sourceRecipesRes,
    targetRecipesRes,
    logsRes,
    aliasesRes,
    bottlesRes,
    gapsRes,
    poRes,
    settingsRes,
  ] = await Promise.all([
    supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock").eq("client_id", clientId).eq("id", sourceId).maybeSingle(),
    supabaseAdmin.from("ingredients").select("id, name, unit, unit_price, current_stock").eq("client_id", clientId).eq("id", targetId).maybeSingle(),
    supabaseAdmin.from("recipes").select("id, product_name, amount").eq("client_id", clientId).eq("ingredient_id", sourceId),
    supabaseAdmin.from("recipes").select("id, product_name, amount").eq("client_id", clientId).eq("ingredient_id", targetId),
    supabaseAdmin.from("inventory_logs").select("id, type").eq("client_id", clientId).eq("ingredient_id", sourceId),
    supabaseAdmin.from("learned_aliases").select("id, phrase").eq("client_id", clientId).eq("ingredient_id", sourceId),
    supabaseAdmin.from("ingredient_bottle_sizes").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("ingredient_id", sourceId),
    supabaseAdmin.from("verified_gap_overrides").select("period_start, period_end").eq("client_id", clientId).eq("ingredient_id", sourceId),
    supabaseAdmin.from("purchase_orders").select("id, lines").eq("client_id", clientId),
    supabaseAdmin.from("client_settings").select("cup_ingredient_ids, features").eq("client_id", clientId).maybeSingle(),
  ]);

  if (!sourceRes.data || !targetRes.data) return null;

  const targetProductNames = new Set((targetRecipesRes.data || []).map((r) => normName(r.product_name)));
  const sourceRecipes = sourceRecipesRes.data || [];
  const recipeConflicts = sourceRecipes.filter((r) => targetProductNames.has(normName(r.product_name))).length;

  const logs = logsRes.data || [];
  const purchases = logs.filter((l) => l.type === "purchase").length;
  const stockLogs = logs.length - purchases;

  const purchaseOrders = (poRes.data || []).filter((po) => {
    if (!Array.isArray(po.lines)) return false;
    return po.lines.some((line: any) => line && (line.ingredient_id === sourceId || line.ingredientId === sourceId));
  }).length;

  const cups = Array.isArray(settingsRes.data?.cup_ingredient_ids) ? settingsRes.data.cup_ingredient_ids : [];
  const inCupCheck = cups.includes(sourceId);
  const gramPacks = (settingsRes.data?.features as any)?.counting?.gramPacks || {};
  const inGramPacks = Boolean(gramPacks && typeof gramPacks === "object" && sourceId in gramPacks);

  const countPlan = await loadCountPlan(clientId, sourceId, targetId, sourceRes.data.unit, targetRes.data.unit);

  return {
    source: sourceRes.data,
    target: targetRes.data,
    unitMismatch: normName(sourceRes.data.unit) !== normName(targetRes.data.unit),
    countOverlap: countPlan.overlaps,
    countUnitConflict: countPlan.overlaps > 0 && countPlan.unitMismatch,
    counts: {
      recipes: sourceRecipes.length,
      recipeConflicts,
      stockLogs,
      purchases,
      aliases: (aliasesRes.data || []).length,
      bottleSizes: bottlesRes.count || 0,
      gapOverrides: (gapsRes.data || []).length,
      purchaseOrders,
      inCupCheck,
      inGramPacks,
    },
  };
}

export async function GET(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  if (session.role !== "owner") return NextResponse.json({ ok: false, message: "Зөвхөн эзэн түүхий эд нэгтгэх эрхтэй." }, { status: 403 });

  const url = new URL(request.url);
  const sourceId = (url.searchParams.get("sourceId") || "").trim();
  const targetId = (url.searchParams.get("targetId") || "").trim();
  if (!sourceId || !targetId) return NextResponse.json({ ok: false, message: "Давхардсан болон үндсэн бараагаа сонгоно уу." }, { status: 400 });
  if (sourceId === targetId) return NextResponse.json({ ok: false, message: "Ижил барааг өөртэй нь нэгтгэж болохгүй." }, { status: 400 });

  try {
    const preview = await computePreview(session.clientId, sourceId, targetId);
    if (!preview) return NextResponse.json({ ok: false, message: "Сонгосон түүхий эд олдсонгүй." }, { status: 404 });
    return NextResponse.json({ ok: true, preview });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Шалгаж чадсангүй." }, { status: 500 });
  }
}

type MergeContext = { undo?: UndoHandle | null };

export async function POST(request: Request) {
  const context: MergeContext = {};
  let response: NextResponse;
  try {
    response = await performMerge(request, context);
  } catch (err) {
    if (context.undo) await finishUndoSnapshot(context.undo, true);
    throw err;
  }
  if (!context.undo) return response;
  const saved = await finishUndoSnapshot(context.undo, !response.ok);
  const json = await response.json();
  return NextResponse.json({ ...json, undoAvailable: saved && response.ok }, { status: response.status });
}

async function performMerge(request: Request, context: MergeContext) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  if (session.role !== "owner") return NextResponse.json({ ok: false, message: "Зөвхөн эзэн түүхий эд нэгтгэх эрхтэй." }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const sourceId = String(body.sourceId || "").trim();
  const targetId = String(body.targetId || "").trim();
  if (!sourceId || !targetId) return NextResponse.json({ ok: false, message: "Давхардсан болон үндсэн бараагаа сонгоно уу." }, { status: 400 });
  if (sourceId === targetId) return NextResponse.json({ ok: false, message: "Ижил барааг өөртэй нь нэгтгэж болохгүй." }, { status: 400 });

  try {
    const [srcCheck, tgtCheck] = await Promise.all([
      supabaseAdmin.from("ingredients").select("id, name, unit, unit_price").eq("client_id", session.clientId).eq("id", sourceId).maybeSingle(),
      supabaseAdmin.from("ingredients").select("id, name, unit, unit_price").eq("client_id", session.clientId).eq("id", targetId).maybeSingle(),
    ]);
    if (!srcCheck.data || !tgtCheck.data) return NextResponse.json({ ok: false, message: "Сонгосон түүхий эд олдсонгүй." }, { status: 404 });

    const countPlan = await loadCountPlan(session.clientId, sourceId, targetId, srcCheck.data.unit, tgtCheck.data.unit);
    const combineCounts = needsCountMerge(countPlan);
    context.undo = await beginUndoSnapshot(session.clientId, sourceId, targetId);

    // The existing RPC moves every count unchanged; combine overlapping counts in the TS path.
    const rpcRes = combineCounts
      ? null
      : await supabaseAdmin.rpc("merge_ingredients", {
          p_client_id: session.clientId,
          p_source_id: sourceId,
          p_target_id: targetId,
        });
    if (rpcRes && !rpcRes.error) {
      return NextResponse.json({ ok: true, atomic: true, summary: rpcRes.data });
    }
    if (rpcRes && !isMissingRpcError(rpcRes.error)) {
      return NextResponse.json({ ok: false, message: rpcRes.error.message || "Нэгтгэж чадсангүй." }, { status: 500 });
    }

    const clientId = session.clientId;
    let movedRecipes = 0;
    let mergedRecipes = 0;

    const [srcRecipesRes, tgtRecipesRes] = await Promise.all([
      supabaseAdmin.from("recipes").select("id, product_name, amount").eq("client_id", clientId).eq("ingredient_id", sourceId),
      supabaseAdmin.from("recipes").select("id, product_name, amount").eq("client_id", clientId).eq("ingredient_id", targetId),
    ]);
    if (srcRecipesRes.error) throw new Error(srcRecipesRes.error.message);
    if (tgtRecipesRes.error) throw new Error(tgtRecipesRes.error.message);

    const targetByProduct = new Map<string, { id: string; amount: number }>();
    for (const r of tgtRecipesRes.data || []) {
      targetByProduct.set(normName(r.product_name), { id: r.id, amount: Number(r.amount) || 0 });
    }

    for (const rec of srcRecipesRes.data || []) {
      const key = normName(rec.product_name);
      const existing = targetByProduct.get(key);
      if (existing) {
        const nextAmt = existing.amount + (Number(rec.amount) || 0);
        const up = await supabaseAdmin.from("recipes").update({ amount: nextAmt }).eq("id", existing.id).eq("client_id", clientId);
        if (up.error) throw new Error(up.error.message);
        existing.amount = nextAmt;
        const del = await supabaseAdmin.from("recipes").delete().eq("id", rec.id).eq("client_id", clientId);
        if (del.error) throw new Error(del.error.message);
        mergedRecipes += 1;
      } else {
        const up = await supabaseAdmin.from("recipes").update({ ingredient_id: targetId }).eq("id", rec.id).eq("client_id", clientId);
        if (up.error) throw new Error(up.error.message);
        targetByProduct.set(key, { id: rec.id, amount: Number(rec.amount) || 0 });
        movedRecipes += 1;
      }
    }

    if (combineCounts) await applyCountPlan(clientId, sourceId, targetId, countPlan);

    const logUp = await supabaseAdmin.from("inventory_logs").update({ ingredient_id: targetId }).eq("client_id", clientId).eq("ingredient_id", sourceId).select("id");
    if (logUp.error) throw new Error(logUp.error.message);
    const movedLogs = (logUp.data || []).length;

    const [srcAliasesRes, tgtAliasesRes] = await Promise.all([
      supabaseAdmin.from("learned_aliases").select("id, phrase").eq("client_id", clientId).eq("ingredient_id", sourceId),
      supabaseAdmin.from("learned_aliases").select("id, phrase").eq("client_id", clientId).eq("ingredient_id", targetId),
    ]);
    const targetPhrases = new Set((tgtAliasesRes.data || []).map((a) => normName(a.phrase)));
    let movedAliases = 0;
    for (const a of srcAliasesRes.data || []) {
      const p = normName(a.phrase);
      if (targetPhrases.has(p)) {
        await supabaseAdmin.from("learned_aliases").delete().eq("id", a.id).eq("client_id", clientId);
      } else {
        await supabaseAdmin.from("learned_aliases").update({ ingredient_id: targetId }).eq("id", a.id).eq("client_id", clientId);
        targetPhrases.add(p);
        movedAliases += 1;
      }
    }

    await supabaseAdmin.from("ingredient_bottle_sizes").update({ ingredient_id: targetId, updated_at: new Date().toISOString() }).eq("client_id", clientId).eq("ingredient_id", sourceId);

    const [srcGapsRes, tgtGapsRes] = await Promise.all([
      supabaseAdmin.from("verified_gap_overrides").select("period_start, period_end").eq("client_id", clientId).eq("ingredient_id", sourceId),
      supabaseAdmin.from("verified_gap_overrides").select("period_start, period_end").eq("client_id", clientId).eq("ingredient_id", targetId),
    ]);
    const targetGapKeys = new Set((tgtGapsRes.data || []).map((g) => g.period_start + "|" + g.period_end));
    for (const g of srcGapsRes.data || []) {
      const gk = g.period_start + "|" + g.period_end;
      if (targetGapKeys.has(gk)) {
        await supabaseAdmin.from("verified_gap_overrides").delete().eq("client_id", clientId).eq("ingredient_id", sourceId).eq("period_start", g.period_start).eq("period_end", g.period_end);
      } else {
        await supabaseAdmin.from("verified_gap_overrides").update({ ingredient_id: targetId }).eq("client_id", clientId).eq("ingredient_id", sourceId).eq("period_start", g.period_start).eq("period_end", g.period_end);
      }
    }

    const poRes = await supabaseAdmin.from("purchase_orders").select("id, lines").eq("client_id", clientId);
    for (const po of poRes.data || []) {
      if (!Array.isArray(po.lines)) continue;
      let changed = false;
      const nextLines = po.lines.map((line: any) => {
        if (!line || typeof line !== "object") return line;
        if (line.ingredient_id === sourceId) { changed = true; return { ...line, ingredient_id: targetId }; }
        if (line.ingredientId === sourceId) { changed = true; return { ...line, ingredientId: targetId }; }
        return line;
      });
      if (changed) {
        await supabaseAdmin.from("purchase_orders").update({ lines: nextLines }).eq("id", po.id).eq("client_id", clientId);
      }
    }

    const { data: settingsRow } = await supabaseAdmin.from("client_settings").select("cup_ingredient_ids, features").eq("client_id", clientId).maybeSingle();
    if (settingsRow) {
      let settingsChanged = false;
      let nextCups = settingsRow.cup_ingredient_ids as string[] | null;
      if (Array.isArray(nextCups) && nextCups.includes(sourceId)) {
        nextCups = Array.from(new Set(nextCups.map((id) => (id === sourceId ? targetId : id))));
        settingsChanged = true;
      }
      const nextFeatures = settingsRow.features && typeof settingsRow.features === "object" ? JSON.parse(JSON.stringify(settingsRow.features)) : null;
      const gramPacks = nextFeatures?.counting?.gramPacks;
      if (gramPacks && typeof gramPacks === "object" && sourceId in gramPacks) {
        if (!(targetId in gramPacks)) gramPacks[targetId] = gramPacks[sourceId];
        delete gramPacks[sourceId];
        settingsChanged = true;
      }
      if (settingsChanged) {
        await supabaseAdmin.from("client_settings").update({ cup_ingredient_ids: nextCups, features: nextFeatures, updated_at: new Date().toISOString() }).eq("client_id", clientId);
      }
    }

    if (!(Number(tgtCheck.data.unit_price) > 0) && Number(srcCheck.data.unit_price) > 0) {
      await supabaseAdmin.from("ingredients").update({ unit_price: srcCheck.data.unit_price }).eq("id", targetId).eq("client_id", clientId);
    }

    const delIng = await supabaseAdmin.from("ingredients").delete().eq("id", sourceId).eq("client_id", clientId);
    if (delIng.error) throw new Error(delIng.error.message);
    if (combineCounts) await recalcMergedStock(clientId, targetId);

    return NextResponse.json({
      ok: true,
      atomic: false,
      summary: { movedRecipes, mergedRecipes, movedLogs, movedAliases },
    });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "Нэгтгэж чадсангүй." }, { status: 500 });
  }
}
