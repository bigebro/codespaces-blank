// Run: JITI_ALIAS={"@":"$PWD/src"} npx jiti scripts/check-report-catchup.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyDays, emptyDayQuestion, pastDaysInRange, planCatchup, type CatchupData } from "../src/lib/reportCatchup";
import { ownerNextSteps } from "../src/lib/ownerSteps";

const today = "2026-12-25";
const shift = (day: string, extra: Record<string, unknown> = {}) => ({
  id: "s" + day,
  start_time: day + "T02:00:00Z",
  end_time: day + "T12:00:00Z",
  is_active: false,
  character_role: "Батаа",
  pos_z_image_url: null,
  ...extra,
});
const data = (over: Partial<CatchupData> = {}): CatchupData => ({
  firstDay: "2026-12-01",
  shiftDays: [],
  salesDays: [],
  shifts: [],
  purchaseDays: [],
  countedItems: {},
  ingredientCount: 10,
  answers: { days: {}, noPurchase: [] },
  ...over,
});
const plan = (d: CatchupData | null, over: Record<string, unknown> = {}, postponed: string[] = []) =>
  planCatchup(
    {
      data: d,
      dataState: d ? "ready" : "loading",
      zItems: [],
      zReviews: [],
      zState: "ready",
      startDay: "2026-12-01",
      endDay: today,
      today,
      ...over,
    } as any,
    new Set(postponed),
  );
const kinds = (p: ReturnType<typeof plan>) => p.steps.map((s) => (s.kind === "empty_day" || s.kind === "sales" ? s.kind + ":" + s.day : s.kind));

// normal café: every past day has a shift and sales -> no flow
const normalDays = Array.from({ length: 24 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0"));
const normal = data({ shiftDays: normalDays, salesDays: normalDays, shifts: normalDays.map((d) => shift(d)), purchaseDays: ["2026-12-10"], countedItems: { "2026-12-24": 3 } });
{
  const p = plan(normal, { recipeMissing: true, countDue: true });
  assert.equal(p.status, "none", "only recipe/count missing keeps existing list");
  assert.equal(p.salesBlocking, false);
}

// 3 fully empty days: 22, 23, 24 (records on 1..21)
const before = normalDays.filter((d) => d <= "2026-12-21");
const three = data({ shiftDays: before, salesDays: before, shifts: before.map((d) => shift(d)), purchaseDays: ["2026-12-10"] });
{
  const p = plan(three);
  assert.equal(p.status, "flow");
  assert.deepEqual(kinds(p).slice(0, 3), ["empty_day:2026-12-22", "empty_day:2026-12-23", "empty_day:2026-12-24"]);
  assert.equal(p.current?.kind, "empty_day");
  assert.equal(p.salesBlocking, true);
  assert.equal(emptyDayQuestion("2026-12-23"), "12-р сарын 23-нд кафе ажилласан уу?");
  assert.ok(!kinds(p).some((k) => k.includes(today)), "today not asked");
}

// ownerNextSteps: empty days block profit and are not "complete"
const stepsBase = {
  analytics: { financial_ladder: { revenue: 20000, net_profit: 12000, est_cogs: 5000 }, fix_list: [], grades: [] },
  analyticsState: "ready" as const,
  shifts: [],
  shiftsState: "ready" as const,
  zItems: [],
  zReviews: [],
  zState: "ready" as const,
  startDay: "2026-12-01",
  endDay: today,
  today,
};
{
  const r = ownerNextSteps({ ...stepsBase, catchup: { state: "ready", salesBlocking: true, show: true } });
  assert.equal(r.status, "steps");
  assert.equal(r.profitText, "—");
  assert.equal(ownerNextSteps({ ...stepsBase, catchup: { state: "failed", salesBlocking: false, show: false } }).status, "failed");
  assert.equal(ownerNextSteps({ ...stepsBase, catchup: { state: "loading", salesBlocking: false, show: false } }).status, "loading");
  assert.equal(ownerNextSteps(stepsBase).status, "complete", "without catchup input unchanged");
}

// one closed and two worked: 22 closed, 23+24 worked -> sales steps oldest first
{
  const d = data({ ...three, answers: { days: { "2026-12-22": "closed", "2026-12-23": "worked", "2026-12-24": "worked" }, noPurchase: [] } });
  const p = plan(d);
  assert.deepEqual(kinds(p).filter((k) => k.startsWith("sales") || k.startsWith("empty")), ["sales:2026-12-23", "sales:2026-12-24"]);
  assert.equal(p.salesBlocking, true);
}

// leaving halfway and returning: same saved data gives the same next step (fresh state)
{
  const saved = data({ ...three, answers: { days: { "2026-12-22": "closed" }, noPurchase: [] } });
  const a = plan(saved);
  const b = plan(JSON.parse(JSON.stringify(saved)));
  assert.equal(a.current?.key, "empty:2026-12-23");
  assert.equal(b.current?.key, a.current?.key);
  assert.equal(a.position, 2, "the saved answer counts as a finished step");
  assert.equal(a.total, 4);
}

// «Дараа хийх» moves on but skipped sales keep blocking
{
  const p = plan(three, {}, ["empty:2026-12-22"]);
  assert.equal(p.current?.key, "empty:2026-12-23");
  assert.equal(p.salesBlocking, true);
}

// real data wins over «Хаалттай байсан»
{
  const d = data({ ...three, salesDays: [...before, "2026-12-22"], answers: { days: { "2026-12-22": "closed" }, noPurchase: [] } });
  const p = plan(d);
  assert.ok(!kinds(p).includes("empty_day:2026-12-22"));
  assert.ok(!kinds(p).includes("sales:2026-12-22"));
}

// worked days filled with sales: flow continues to purchases (derived from saved answers)
const filled = data({
  ...three,
  salesDays: [...before, "2026-12-23", "2026-12-24"],
  answers: { days: { "2026-12-22": "closed", "2026-12-23": "worked", "2026-12-24": "worked" }, noPurchase: [] },
});
{
  const p = plan(filled);
  assert.equal(p.status, "flow");
  assert.equal(p.current?.kind, "purchases");
  assert.equal(p.salesBlocking, false);
  assert.equal(p.costBlocking, true, "purchases skipped keep profit —");
  const none = plan(data({ ...filled, answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] } }));
  assert.notEqual(none.current?.kind, "purchases", "«Аваагүй» remembered");
  const bought = plan(data({ ...filled, purchaseDays: ["2026-12-10", "2026-12-23"] }));
  assert.notEqual(bought.current?.kind, "purchases", "purchase recorded in the gap");
}

// recipes then one count
{
  const d = data({ ...filled, answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] } });
  const p = plan(d, { recipeMissing: true, countDue: true });
  assert.deepEqual(kinds(p), ["recipes", "count", "result"]);
  const c = plan(d, { countDue: true });
  assert.equal(c.steps.filter((s) => s.kind === "count").length, 1, "one count");
}

// café still selling: count step says after closing, does not block
{
  const d = data({
    ...filled,
    answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] },
    shifts: [...before.map((x) => shift(x)), shift(today, { is_active: true, end_time: null })],
  });
  const p = plan(d, { countDue: true });
  const c = p.steps.find((s) => s.kind === "count");
  assert.ok(c && c.kind === "count" && c.stillSelling);
  assert.equal(p.salesBlocking, false);
}

// range ending in the past: no count
{
  const d = data({ ...filled, answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] } });
  const p = plan(d, { countDue: true, endDay: "2026-12-24" });
  assert.ok(!p.steps.some((s) => s.kind === "count"), "past range: count today cannot repair");
}

// days before first record and future not asked
{
  assert.deepEqual(pastDaysInRange("2026-12-01", "2026-12-31", today, "2026-12-20"), ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
  assert.deepEqual(pastDaysInRange("2026-12-01", today, today, null), []);
  const c = classifyDays({ startDay: "2026-12-01", endDay: today, today, firstDay: "2026-12-23", shiftDays: [], salesDays: [], answers: {} });
  assert.deepEqual(c.empty, ["2026-12-23", "2026-12-24"]);
}

// loading / failed never complete
{
  assert.equal(plan(null).status, "loading");
  assert.equal(plan(three, { dataState: "failed" }).status, "failed");
  assert.equal(plan(three, { zState: "failed" }).status, "failed");
  assert.equal(plan(three, { zState: "loading" }).status, "loading");
}

// leftover open shift from earlier day starts the flow
{
  const d = data({ ...normal, shifts: [...normal.shifts, shift("2026-12-23", { is_active: true, end_time: null })] });
  const p = plan(d);
  assert.equal(p.status, "flow");
  assert.ok(p.steps.some((s) => s.kind === "sales" && s.openShifts.length === 1));
}

// save route: owner and café check, alerts list excludes answers
{
  const route = readFileSync("src/app/api/dashboard/report-catchup/route.ts", "utf8");
  assert.ok(route.includes("resolveTenantFromRequest"));
  assert.ok(route.includes('session.role !== "owner"'));
  assert.ok(route.includes("who.session!.clientId"));
  assert.ok(!/body\.client_?[iI]d/.test(route), "client id never from body");
  const alerts = readFileSync("src/app/api/alerts/route.ts", "utf8");
  assert.ok(alerts.includes("report_catchup_day,report_catchup_purchase"));
  const load = readFileSync("src/lib/reportCatchupLoad.ts", "utf8");
  assert.ok(load.includes("readAllRows"), "paged reads");
}

// a small daily count does not finish the full count, a full count ends the flow
{
  const answers = { days: { "2026-12-23": "worked" as const }, noPurchase: [{ from: "2026-12-23", to: "2026-12-23" }] };
  const base = { ...normal, answers };
  const small = plan(data({ ...base, countedItems: { [today]: 3 } }), { countDue: true });
  assert.deepEqual(kinds(small), ["count", "result"]);
  assert.equal(small.position, 4);
  assert.equal(small.total, 5);
  assert.equal(plan(data({ ...base, countedItems: { [today]: 6 } }), { countDue: true }).status, "none");
  assert.equal(plan(data({ ...base, countedItems: { "2026-12-22": 10 } }), { countDue: true }).status, "flow", "older full count does not cover the gap");
}

// all days closed: nothing to buy, count or show
{
  const d = data({ ...three, answers: { days: { "2026-12-22": "closed", "2026-12-23": "closed", "2026-12-24": "closed" }, noPurchase: [] } });
  assert.equal(plan(d, { recipeMissing: true, countDue: true }).status, "none");
}

// a shift day without sales: «Борлуулалт байгаагүй» finishes it, undo asks again
{
  const d = data({ ...normal, salesDays: normalDays.slice(0, -1) });
  const p = plan(d);
  assert.deepEqual(kinds(p), ["sales:2026-12-24", "result"], "ordinary missing sales does not ask about purchases");
  assert.ok(p.current?.kind === "sales" && p.current.canSayNoSales && !p.current.hasSales);
  assert.equal(plan(data({ ...d, answers: { days: { "2026-12-24": "no_sales" }, noPurchase: [] } })).status, "none");
  const z = plan(d, { zItems: [{ shiftId: "s2026-12-24", day: "2026-12-24", state: "missing" }] });
  assert.ok(z.current?.kind === "sales" && !z.current.canSayNoSales, "a Z report exists");
}

// sales already in, shift still open: no second import offered
{
  const p = plan(data({ ...normal, shifts: [shift("2026-12-24", { is_active: true, end_time: null })] }));
  assert.ok(p.current?.kind === "sales" && p.current.hasSales && !p.current.canSayNoSales);
}

// missing price is a step inside the flow only
{
  assert.equal(plan(normal, { priceMissing: 2 }).status, "none");
  const p = plan(filled, { priceMissing: 2 });
  assert.ok(p.steps.some((s) => s.kind === "price" && s.left === 2));
  const later = plan(data({ ...filled, answers: { ...filled.answers, noPurchase: [{ from: "2026-12-23", to: "2026-12-24" }] } }), { priceMissing: 2 }, ["price"]);
  assert.equal(later.costBlocking, true, "skipped price keeps profit —");
}

// everything postponed ends on the result, still naming what is left
{
  const p = plan(three, {}, ["empty:2026-12-22", "empty:2026-12-23", "empty:2026-12-24"]);
  assert.equal(p.current?.kind, "result");
  assert.equal(p.position, p.total);
  assert.equal(p.salesBlocking, true);
}

// hooks run on every render; the panel reads once
{
  const ui = readFileSync("src/features/finance/ReportCatchup.tsx", "utf8");
  const flow = ui.slice(ui.indexOf("export default function ReportCatchup"), ui.indexOf("function SalesStep"));
  const early = flow.indexOf("if (!step) return null");
  assert.ok(early > 0 && !/\buse[A-Z]\w*\(/.test(flow.slice(early)), "no hook after the early return");
  assert.ok(!ui.includes("readCatchupData"));
}

console.log("report catchup checks passed");
