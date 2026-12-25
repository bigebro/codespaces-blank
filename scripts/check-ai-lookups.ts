// Run: JITI_ALIAS="{\"@\":\"$PWD/src\"}" npx jiti scripts/check-ai-lookups.ts
// Fake database client only. No network, no model call.
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ||= "stub-key-not-real";
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:9";
const FAIL = "Мэдээллийг татаж чадсангүй. Энэ нь өгөгдөл байхгүй гэсэн үг биш.";
const CID = "stub-cafe";

type Tables = Record<string, any[]>;
let tables: Tables = {};
let failTables = new Set<string>();
let failRpc = false;

function ts(v: unknown) {
  const s = String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + "T00:00:00+08:00");
  return Date.parse(s);
}
function cmp(a: unknown, b: unknown) {
  const ta = ts(a), tb = ts(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && typeof a === "string" && /\d{4}-\d{2}-\d{2}/.test(a)) return ta - tb;
  return a === b ? 0 : (a as any) > (b as any) ? 1 : -1;
}

function fakeFrom(table: string) {
  let rows = [...(tables[table] || [])];
  const fail = failTables.has(table);
  let single = false;
  const q: any = {
    select() { return q; },
    eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
    neq(c: string, v: unknown) { rows = rows.filter((r) => r[c] !== v); return q; },
    gte(c: string, v: unknown) { rows = rows.filter((r) => cmp(r[c], v) >= 0); return q; },
    lte(c: string, v: unknown) { rows = rows.filter((r) => cmp(r[c], v) <= 0); return q; },
    gt(c: string, v: unknown) { rows = rows.filter((r) => cmp(r[c], v) > 0); return q; },
    lt(c: string, v: unknown) { rows = rows.filter((r) => cmp(r[c], v) < 0); return q; },
    in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
    is(c: string, v: unknown) { rows = rows.filter((r) => (r[c] ?? null) === v); return q; },
    not(c: string, _op: string, v: string) {
      const list = String(v).replace(/[()]/g, "").split(",");
      rows = rows.filter((r) => !list.includes(String(r[c])));
      return q;
    },
    or() { return q; },
    order(c: string, o?: { ascending?: boolean }) {
      const asc = o?.ascending !== false;
      rows = [...rows].sort((a, b) => cmp(a[c], b[c]) * (asc ? 1 : -1));
      return q;
    },
    limit(n: number) { rows = rows.slice(0, n); return q; },
    range(from: number, to: number) { rows = rows.slice(from, Math.min(to + 1, from + 1000)); return q; },
    maybeSingle() { single = true; return q; },
    single() { single = true; return q; },
    insert() { throw new Error("write blocked in check"); },
    update() { throw new Error("write blocked in check"); },
    delete() { throw new Error("write blocked in check"); },
    upsert() { throw new Error("write blocked in check"); },
    then(resolve: (v: any) => void, reject?: (e: any) => void) {
      try {
        if (fail) return resolve({ data: null, error: { message: "stub failure" } });
        const capped = rows.slice(0, 1000);
        resolve(single ? { data: capped[0] ?? null, error: null } : { data: capped, error: null });
      } catch (e) { reject ? reject(e) : resolve({ data: null, error: { message: String(e) } }); }
    },
  };
  return q;
}

let failures = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("ok   " + name); } catch (err) {
    failures += 1;
    console.log("FAIL " + name + ": " + (err instanceof Error ? err.message.split("\n")[0] : String(err)));
  }
}

async function main() {
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  (supabaseAdmin as any).rpc = async (name: string) => {
    if (name === "ai_memory_vector_dim") return { data: 768, error: null };
    if (failRpc) return { data: null, error: { message: "stub failure" } };
    return { data: [], error: null };
  };
  const genai = await import("../src/lib/ai/genai");
  void genai;

  const { executeAiTool } = await import("../src/ai/tools/execution.tools");
  const { matchRecipeNames } = await import("../src/lib/aiNameMatch");
  const ctx: any = { clientId: CID, userId: "u", role: "owner" };
  const run = (tool: string, args: any = {}) => executeAiTool(ctx, tool, args);

  const sales: any[] = [];
  // 1200 rows on 2026-12-10, each 100₮ => 120,000₮
  for (let i = 0; i < 1200; i++) {
    sales.push({ id: String(i).padStart(6, "0"), client_id: CID, date: `2026-12-10T${String(1 + (i % 12)).padStart(2, "0")}:00:00+08:00`, product_name: "Латте", quantity_sold: 1, total_revenue: 100, payment_method: "cash" });
  }
  const base: Tables = {
    sales_logs: sales,
    products: [{ id: "p1", client_id: CID, name: "Латте", category: "coffee", selling_price: 100 }],
    recipes: [{ id: "r1", client_id: CID, product_name: "Латте", ingredient_id: "i1", amount: 10 }],
    ingredients: [{ id: "i1", client_id: CID, name: "Сүү", unit: "мл", unit_price: 5, current_stock: 100 }],
    inventory_logs: [],
    shifts: [],
    profiles: [],
    fixed_opex: [],
    fixed_assets: [],
    client_settings: [{ client_id: CID, tax_mode: "auto", category_margins: {} }],
    learned_menus: [],
    suppliers: [],
    verified_gap_overrides: [],
  };
  base.shifts = [{ id: "s1", client_id: CID, character_role: "Тест", start_time: "2026-12-10T09:00:00+08:00", end_time: "2026-12-10T18:00:00+08:00", is_active: false }];
  const reset = () => { tables = JSON.parse(JSON.stringify(base)); failTables = new Set(); failRpc = false; };

  const readTools: Array<[string, any, string[]]> = [
    ["skill_analyze_profitability", { startDate: "2026-12-01", endDate: "2026-12-20" }, ["sales_logs", "ingredients", "recipes", "inventory_logs", "fixed_opex", "fixed_assets", "client_settings"]],
    ["skill_evaluate_pricing_strategy", {}, ["products", "recipes", "ingredients", "sales_logs", "client_settings"]],
    ["skill_reconcile_cashflow", { startDate: "2026-12-01", endDate: "2026-12-20" }, ["sales_logs", "inventory_logs", "client_settings", "fixed_assets", "fixed_opex"]],
    ["skill_detect_fraud_and_leakage", { startDate: "2026-12-01", endDate: "2026-12-20" }, ["inventory_logs", "ingredients", "sales_logs", "recipes"]],
    ["skill_forecast_procurement", {}, ["ingredients", "recipes", "sales_logs"]],
    ["skill_review_shift_handovers", {}, ["shifts"]],
    ["skill_review_shift_handovers", { startDate: "2026-12-10", endDate: "2026-12-10" }, ["shifts"]],
    ["skill_review_shift_handovers", {}, ["inventory_logs"]],
    ["skill_propose_shift_plan", {}, ["sales_logs", "profiles", "shifts"]],
    ["action_propose_purchase_order", {}, ["ingredients", "recipes", "sales_logs"]],
    ["action_get_sales", { startDate: "2026-12-10", endDate: "2026-12-10" }, ["sales_logs"]],
    ["action_get_sales", { startDate: "2026-12-10", product: "Латте" }, ["products", "learned_menus"]],
    ["skill_analyze_staff_performance", { startDate: "2026-12-01", endDate: "2026-12-20" }, ["shifts", "profiles", "inventory_logs"]],
    ["action_get_current_stock", {}, ["ingredients"]],
    ["action_get_recipes", {}, ["recipes", "ingredients"]],
    ["action_get_menu", {}, ["products"]],
    ["action_get_purchases", { startDate: "2026-12-01", endDate: "2026-12-20" }, ["inventory_logs"]],
    ["action_get_opening_counts", {}, ["ingredients", "inventory_logs"]],
    ["skill_forecast_demand", {}, ["sales_logs", "recipes", "products"]],
    ["skill_menu_matrix", {}, ["products", "recipes", "ingredients", "sales_logs", "client_settings"]],
  ];

  for (const [tool, args, failFor] of readTools) {
    for (const t of failFor) {
      await check(`failed read ${tool} (${t}${args.startDate ? " " + args.startDate : ""})`, async () => {
        reset();
        failTables = new Set([t]);
        const res: any = await run(tool, args);
        assert.equal(res.success, false, "expected failure, got " + JSON.stringify(res).slice(0, 200));
        assert.ok(String(res.error).includes(FAIL), "error text: " + res.error);
      });
    }
  }

  await check("failed read skill_search_business_memory", async () => {
    reset();
    failRpc = true;
    // embedding call needs network/key; stub it by making rpc fail before? embedding runs first.
    const res: any = await run("skill_search_business_memory", { query: "дүрэм" });
    assert.equal(res.success, false, JSON.stringify(res).slice(0, 200));
    assert.ok(String(res.error).includes(FAIL), "error text: " + res.error);
  });

  await check("more than 1000 sales rows all counted", async () => {
    reset();
    const res: any = await run("action_get_sales", { startDate: "2026-12-10", endDate: "2026-12-10" });
    assert.equal(res.success, true, JSON.stringify(res).slice(0, 300));
    assert.equal(res.data.totals.rows, 1200);
    assert.equal(res.data.totals.revenue, 120000);
    const p: any = await run("skill_analyze_profitability", { startDate: "2026-12-10", endDate: "2026-12-10" });
    assert.equal(p.success, true, JSON.stringify(p).slice(0, 300));
    const rev = (p.data.menu_performance || []).reduce((s: number, m: any) => s + m.total_revenue, 0);
    assert.equal(rev, 120000);
  });

  await check("names: case, spaces, look-alikes, exact wins, two candidates, sizes", () => {
    assert.deepEqual(matchRecipeNames("латте", ["Латте"]).names, ["Латте"]);
    assert.deepEqual(matchRecipeNames("Hot  Milk", ["Hot Milk"]).names, ["Hot Milk"]);
    assert.deepEqual(matchRecipeNames("HotMilk", ["Hot Milk"]).names, ["Hot Milk"]);
    // Latin "c" inside a Cyrillic word
    assert.deepEqual(matchRecipeNames("cүү", ["Сүү"]).names, ["Сүү"]);
    const exact = matchRecipeNames("Латте", ["Латте", "латте"]);
    assert.deepEqual(exact.names, ["Латте"]);
    assert.equal(exact.ambiguous, false);
    const two = matchRecipeNames("латте", ["Латте", "ЛАТТЕ "]);
    assert.equal(two.ambiguous, true);
    assert.equal(two.names.length, 2);
    assert.deepEqual(matchRecipeNames("Латте", ["Латте M", "Латте L"]).names, []);
    assert.deepEqual(matchRecipeNames("Латте M", ["Латте", "Латте M", "Латте L"]).names, ["Латте M"]);
    assert.deepEqual(matchRecipeNames("латте l", ["Латте", "Латте M", "Латте L"]).names, ["Латте L"]);
  });

  await check("ambiguous sale locks profit", async () => {
    reset();
    tables.recipes = [
      { id: "r1", client_id: CID, product_name: "Латте", ingredient_id: "i1", amount: 10 },
      { id: "r2", client_id: CID, product_name: "латте ", ingredient_id: "i1", amount: 20 },
    ];
    tables.sales_logs = [{ id: "1", client_id: CID, date: "2026-12-10T10:00:00+08:00", product_name: "ЛАТТЕ", quantity_sold: 2, total_revenue: 200, payment_method: "cash" }];
    const p: any = await run("skill_analyze_profitability", { startDate: "2026-12-10", endDate: "2026-12-10" });
    assert.equal(p.success, true, JSON.stringify(p).slice(0, 300));
    assert.ok(p.data.ambiguous_recipe_names?.length, "ambiguous names not listed");
    if (p.data.pnl?.profit_locked !== true) {
      console.log("     note: profit_locked=" + p.data.pnl?.profit_locked + " netProfit=" + p.data.pnl?.netProfit + " note=" + p.data.pnl?.profit_note);
    }
    assert.equal(p.data.pnl?.profit_locked, true);
  });

  await check("waste: cost 0 uses quantity × unit price; unexplained gap not logged waste", async () => {
    reset();
    tables.inventory_logs = [
      { id: "w1", client_id: CID, date: "2026-12-10T12:00:00+08:00", type: "spoilage", ingredient_id: "i1", quantity: 3, total_cost: 0 },
      { id: "w2", client_id: CID, date: "2026-12-10T13:00:00+08:00", type: "other", incident_type: "unexplained_gap", ingredient_id: "i1", quantity: 10, total_cost: 50 },
    ];
    const f: any = await run("skill_detect_fraud_and_leakage", { startDate: "2026-12-10", endDate: "2026-12-10" });
    assert.equal(f.success, true, JSON.stringify(f).slice(0, 300));
    assert.equal(f.data.totalLoggedWaste, 15, "logged waste " + f.data.totalLoggedWaste);
  });

  await check("forecast averages daily totals", async () => {
    reset();
    // Same weekday: 2026-12-01 (Tue) two rows 100+300 = 400; 2026-12-08 (Tue) one row 100. Daily-total average 250; per-row average ~167.
    tables.sales_logs = [
      { id: "1", client_id: CID, date: "2026-12-01T10:00:00+08:00", product_name: "Латте", quantity_sold: 1, total_revenue: 100 },
      { id: "2", client_id: CID, date: "2026-12-01T11:00:00+08:00", product_name: "Латте", quantity_sold: 3, total_revenue: 300 },
      { id: "3", client_id: CID, date: "2026-12-08T10:00:00+08:00", product_name: "Латте", quantity_sold: 1, total_revenue: 100 },
    ];
    const { proposeShiftPlan } = await import("../src/ai/skills/restaurantSkills");
    const plan: any = await proposeShiftPlan(CID);
    const tuesdays = plan.schedule.filter((d: any) => new Date(d.date + "T12:00:00+08:00").getUTCDay() === 2);
    assert.ok(tuesdays.length, "no Tuesday in plan");
    for (const d of tuesdays) assert.equal(d.forecastRevenue, 250, d.date + " forecast " + d.forecastRevenue);

    const fd: any = await run("skill_forecast_demand", {});
    assert.equal(fd.success, true);
    const latte = fd.data.byProduct.find((p: any) => p.product === "Латте");
    for (const d of latte.daily) {
      if (new Date(d.date + "T12:00:00+08:00").getUTCDay() === 2 && !d.holiday) assert.equal(d.units, 3, "demand " + d.date + " " + d.units);
    }
  });

  await check("month start is Ulaanbaatar", async () => {
    reset();
    // 2026-11-30 17:00 UTC = 2026-12-01 01:00 UB. Sale at 2026-12-01 00:30 UB belongs to December.
    const RealDate = Date;
    const fixed = RealDate.parse("2026-11-30T17:00:00Z");
    class FakeDate extends RealDate {
      constructor(...args: any[]) {
        if (args.length === 0) super(fixed);
        else super(...(args as [any]));
      }
      static now() { return fixed; }
    }
    (globalThis as any).Date = FakeDate;
    try {
      tables.sales_logs = [
        { id: "1", client_id: CID, date: "2026-12-01T00:30:00+08:00", product_name: "Латте", quantity_sold: 1, total_revenue: 700 },
        { id: "2", client_id: CID, date: "2026-11-30T23:30:00+08:00", product_name: "Латте", quantity_sold: 1, total_revenue: 5000 },
      ];
      for (const tool of ["skill_analyze_profitability", "skill_reconcile_cashflow", "skill_detect_fraud_and_leakage", "skill_analyze_staff_performance"]) {
        const p: any = await run(tool, {});
        assert.equal(p.success, true, tool + " " + JSON.stringify(p).slice(0, 300));
        assert.equal(p.data.startDay, "2026-12-01", tool + " startDay " + p.data.startDay);
      }
      const p: any = await run("skill_analyze_profitability", {});
      const rev = (p.data.menu_performance || []).reduce((s: number, m: any) => s + m.total_revenue, 0);
      assert.equal(rev, 700, "revenue " + rev);
      const o: any = await run("action_get_opening_counts", {});
      assert.equal(o.data.startDay, "2026-12-01", "opening " + o.data.startDay);
    } finally {
      (globalThis as any).Date = RealDate;
    }
  });

  await check("results carry covered dates; empty names them", async () => {
    reset();
    const p: any = await run("skill_analyze_profitability", { startDate: "2026-12-10", endDate: "2026-12-12" });
    assert.equal(p.data.startDay, "2026-12-10");
    assert.equal(p.data.endDay, "2026-12-12");
    const e: any = await run("action_get_purchases", { startDate: "2026-12-02", endDate: "2026-12-03" });
    assert.equal(e.success, true);
    assert.ok(String(e.data.message).includes("2026-12-02 – 2026-12-03"), e.data.message);
    assert.ok(String(e.data.message).includes("бүртгэгдээгүй"), e.data.message);
    const s: any = await run("action_get_sales", { startDate: "2026-12-22", endDate: "2026-12-22" });
    assert.ok(String(s.data.message).includes("2026-12-22"), s.data.message);
  });

  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
