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
      // Хуучин тохиолдлууд эхлэх өдрөөс хойших зан төлөвийг шалгана: туршилтын кафе 2026-12-01-ээс эхэлнэ.
      clientId: "Тест 3 өдөр",
      ...over,
    } as any,
    new Set(postponed),
  );
const kinds = (p: ReturnType<typeof plan>) => p.steps.map((s) => (s.kind === "empty_day" || s.kind === "sales" ? s.kind + ":" + s.day : s.kind));

// normal café: every past day has a shift and sales -> no flow
const normalDays = Array.from({ length: 24 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0"));
const normal = data({ shiftDays: normalDays, salesDays: normalDays, shifts: normalDays.map((d) => shift(d)), purchaseDays: ["2026-12-23"], countedItems: { "2026-12-24": 3 } });
{
  const p = plan(normal, { recipeMissing: true });
  assert.equal(p.status, "none", "only recipe/count missing keeps existing list");
  assert.equal(p.salesBlocking, false);
}

// 3 fully empty days: 22, 23, 24 (records on 1..21)
const before = normalDays.filter((d) => d <= "2026-12-21");
const three = data({ shiftDays: before, salesDays: before, shifts: before.map((d) => shift(d)), purchaseDays: ["2026-12-20"], countedItems: { "2026-12-21": 3 } });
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
  const p = plan(d, { recipeMissing: true });
  assert.deepEqual(kinds(p), ["recipes", "count", "result"]);
  const c = plan(d, { });
  assert.equal(c.steps.filter((s) => s.kind === "count").length, 1, "one count");
}

// café still selling: count step says after closing, does not block
{
  const d = data({
    ...filled,
    answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] },
    shifts: [...before.map((x) => shift(x)), shift(today, { is_active: true, end_time: null })],
  });
  const p = plan(d, { });
  const c = p.steps.find((s) => s.kind === "count");
  assert.ok(c && c.kind === "count" && c.stillSelling);
  assert.equal(p.salesBlocking, false);
}

// range ending in the past: no count
{
  const d = data({ ...filled, answers: { ...filled.answers, noPurchase: [{ from: "2026-12-22", to: "2026-12-24" }] } });
  const p = plan(d, { endDay: "2026-12-24" });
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
  const small = plan(data({ ...base, countedItems: { [today]: 3 } }), { });
  assert.deepEqual(kinds(small), ["count", "result"]);
  assert.equal(small.position, 4);
  assert.equal(small.total, 5);
  assert.equal(plan(data({ ...base, countedItems: { [today]: 6 } }), { }).status, "none");
  assert.equal(plan(data({ ...base, countedItems: { "2026-12-22": 10 } }), { }).status, "flow", "older full count does not cover the gap");
}

// all days closed: nothing to buy, count or show
{
  const d = data({ ...three, answers: { days: { "2026-12-22": "closed", "2026-12-23": "closed", "2026-12-24": "closed" }, noPurchase: [] } });
  const p = plan(d, { recipeMissing: true });
  assert.equal(p.status, "none");
  assert.ok(p.note.includes("хаалттай") && p.note.includes("тооллог"), "says why nothing else was asked");
}

// «Ажилласан» then «Борлуулалт байгаагүй»: still an open day, asks purchases then one count
{
  const days = { "2026-12-22": "closed" as const, "2026-12-23": "no_sales" as const, "2026-12-24": "closed" as const };
  const p = plan(data({ ...three, answers: { days, noPurchase: [] } }));
  assert.deepEqual(kinds(p), ["purchases", "count", "result"]);
  assert.equal(p.salesBlocking, false);
  const q = plan(data({ ...three, answers: { days, noPurchase: [{ from: "2026-12-23", to: "2026-12-23" }] } }));
  assert.equal(q.current?.kind, "count");
  assert.equal(q.position, p.position + 1, "progress moves forward");
  assert.equal(q.total, p.total);
}

// a receipt dated today answers the purchases step; one before the gap does not
{
  const today1 = plan(data({ ...filled, purchaseDays: [today] }));
  assert.equal(today1.current?.kind, "count");
  assert.equal(today1.costBlocking, false);
  assert.ok(today1.note.includes("Бараа авалт бүртгэгдсэн"));
  assert.equal(plan(data({ ...filled, purchaseDays: ["2026-12-22"] })).current?.kind, "purchases");
}

// shift days whose sales are imported later: nothing was answered, both steps still come
{
  const open = ["2026-12-22", "2026-12-23", "2026-12-24"];
  const all = [...before, ...open];
  const d = data({ ...three, shiftDays: all, shifts: all.map((x) => shift(x)) });
  assert.deepEqual(kinds(plan(d)), [...open.map((x) => "sales:" + x), "purchases", "count", "result"]);
  const after = plan(data({ ...d, salesDays: all }));
  assert.deepEqual(kinds(after), ["purchases", "count", "result"]);
  assert.equal(after.costBlocking, false, "asking alone does not hide profit");
  assert.equal(plan(data({ ...d, salesDays: all }), { priceMissing: 1 }).costBlocking, false);
  assert.ok(after.current?.kind === "purchases" && after.current.from === "2026-12-21" && after.current.to === "2026-12-24");
}

// 3 open days without purchase or count ask; 2 do not
{
  const mk = (n: number) => {
    const ds = normalDays.slice(-n);
    return data({ firstDay: ds[0], shiftDays: ds, salesDays: ds, shifts: ds.map((x) => shift(x)) });
  };
  assert.deepEqual(kinds(plan(mk(3))), ["purchases", "count", "result"]);
  assert.equal(plan(mk(2)).status, "none");
  assert.equal(plan(mk(2)).note, "", "nothing added for a café that answered nothing");
}

// daily 20% count: never asked for the full count, even with no purchase
{
  const daily = Object.fromEntries(normalDays.map((x) => [x, 2]));
  assert.equal(plan(data({ ...normal, countedItems: daily })).status, "none");
  assert.deepEqual(kinds(plan(data({ ...normal, purchaseDays: [], countedItems: daily }))), ["purchases", "result"]);
}

// past period: count is not asked and the reason is named
{
  const p = plan(filled, { endDay: "2026-12-24" });
  assert.deepEqual(kinds(p), ["purchases", "result"]);
  assert.ok(p.note.includes("өнөөдрийг хамраагүй"));
}

// a shift day without sales: «Борлуулалт байгаагүй» finishes it, undo asks again
{
  const d = data({ ...normal, salesDays: normalDays.slice(0, -1) });
  const p = plan(d);
  assert.deepEqual(kinds(p), ["sales:2026-12-24", "result"], "ordinary missing sales does not ask about purchases");
  assert.ok(p.current?.kind === "sales" && p.current.canSayNoSales && !p.current.hasSales);
  const said = plan(data({ ...d, answers: { days: { "2026-12-24": "no_sales" }, noPurchase: [] } }));
  assert.deepEqual(kinds(said), ["purchases", "count", "result"], "the café was open that day");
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


// --- эхлэх өдөр ба өглөөний дүрэм (анхдагч кафе: 2026-12-26) ---
{
  const live = (d: CatchupData | null, over: Record<string, unknown> = {}) => plan(d, { clientId: "Кафе Н", ...over });
  // old gaps ignored: 22, 23, 24 empty, today 25
  const p0 = live(three);
  assert.equal(p0.status, "none", "days before the start day are not asked");
  assert.equal(p0.salesBlocking, false);
  assert.equal(p0.yesterdayOnly, false);

  // old saved answer must not trigger purchases/count
  const oldAns = live(data({ ...three, answers: { days: { "2026-12-22": "worked", "2026-12-23": "worked", "2026-12-24": "worked" }, noPurchase: [] } }));
  assert.equal(oldAns.status, "none", "old saved answers trigger nothing");

  // old open shift ignored by the guide
  const oldOpen = live(data({ ...normal, shifts: [...normal.shifts, shift("2026-12-20", { is_active: true, end_time: null })] }));
  assert.equal(oldOpen.status, "none", "old open shift not asked");

  // old Z ignored by the guide
  const oldZ = live(normal, { zItems: [{ shiftId: "zold", day: "2026-12-23", state: "not_saved" }] });
  assert.equal(oldZ.status, "none", "old Z not asked by the guide");

  // test café override: same old gaps are asked
  const t = plan(three, { clientId: "Тест 3 өдөр" });
  assert.equal(t.status, "flow");
  assert.deepEqual(kinds(t).slice(0, 3), ["empty_day:2026-12-22", "empty_day:2026-12-23", "empty_day:2026-12-24"]);
  const g = plan(three, { clientId: "TEST Кафе Grok" });
  assert.equal(g.status, "flow", "second test café override");

  // start day boundary with a real café id: Dec 25 empty is not asked, Dec 26 empty is asked (today Dec 27 and Dec 28)
  const recorded = (skip: string[], extra: string[] = []) => {
    const ds = [...normalDays.filter((d) => !skip.includes(d)), ...extra];
    return data({ shiftDays: ds, salesDays: ds, shifts: ds.map((d) => shift(d)), purchaseDays: ["2026-12-23"], countedItems: { [extra[extra.length - 1] || "2026-12-24"]: 6 } });
  };
  for (const t of ["2026-12-27", "2026-12-28"]) {
    const extra = t === "2026-12-28" ? ["2026-12-25", "2026-12-26", "2026-12-27"] : ["2026-12-25", "2026-12-26"];
    const d25 = live(recorded(["2026-12-25"], extra), { today: t, endDay: t });
    assert.ok(!kinds(d25).some((k) => k.includes("2026-12-25")), t + ": Dec 25 empty not asked");
    assert.equal(d25.status, "none", t + ": only Dec 25 empty -> nothing asked");
    assert.equal(d25.salesBlocking, false);
    const d26 = live(recorded(["2026-12-26"], extra.filter((d) => d !== "2026-12-26")), { today: t, endDay: t });
    assert.ok(kinds(d26).includes("empty_day:2026-12-26"), t + ": Dec 26 empty asked");
    // a non-override café behaves like the real one; the test café asks about Dec 24
    const other = plan(recorded(["2026-12-25"], extra), { clientId: "Өөр кафе", today: t, endDay: t });
    assert.equal(other.status, "none", t + ": non-override café ignores Dec 25");
    const test = plan(recorded(["2026-12-24"], extra), { clientId: "TEST Кафе Grok", today: t, endDay: t });
    assert.ok(kinds(test).includes("empty_day:2026-12-24"), t + ": test café asks Dec 24");
  }

  const daysTo26 = normalDays;
  const miss25 = live(data({
    firstDay: "2026-12-01",
    shiftDays: [...daysTo26, "2026-12-25", "2026-12-27"],
    salesDays: [...daysTo26, "2026-12-25", "2026-12-27"],
    shifts: [...daysTo26, "2026-12-25", "2026-12-27"].map((d) => shift(d)),
    purchaseDays: ["2026-12-27"],
    countedItems: { "2026-12-27": 6 },
  }), { today: "2026-12-28", endDay: "2026-12-28" });
  assert.deepEqual(kinds(miss25).filter((k) => k.startsWith("empty")), ["empty_day:2026-12-26"], "start day itself is asked");
  assert.equal(miss25.salesBlocking, true, "day before yesterday unfinished hides profit");
  assert.equal(miss25.yesterdayOnly, false);

  // yesterday only, today 2026-12-27: 26 is start and yesterday, empty
  const yOnly = live(data({ ...normal, purchaseDays: ["2026-12-24"], countedItems: { "2026-12-24": 6 } }), { today: "2026-12-27", endDay: "2026-12-27" });
  assert.equal(yOnly.status, "flow");
  assert.equal(yOnly.current?.kind, "empty_day");
  assert.ok(yOnly.current && "day" in yOnly.current && yOnly.current.day === "2026-12-26");
  assert.equal(yOnly.salesBlocking, false, "yesterday only keeps profit");
  assert.equal(yOnly.yesterdayOnly, true);
  assert.equal(yOnly.position, 1);
  assert.equal(yOnly.total, 2, "empty yesterday + result");

  // yesterday plus the day before, today 2026-12-28: 26 and 27 empty (25 is before the start)
  const both = live(data({ ...normal }), { today: "2026-12-28", endDay: "2026-12-28" });
  assert.deepEqual(kinds(both).filter((k) => k.startsWith("empty")), ["empty_day:2026-12-26", "empty_day:2026-12-27"]);
  assert.equal(both.salesBlocking, true);
  assert.equal(both.yesterdayOnly, false);

  // yesterday answered then purchases: today 2026-12-27, 26 answered worked and sales in, no purchase after
  const yAns = live(data({
    ...normal,
    salesDays: [...normalDays, "2026-12-25", "2026-12-26"],
    shiftDays: [...normalDays, "2026-12-25", "2026-12-26"],
    shifts: [...normalDays, "2026-12-25", "2026-12-26"].map((d) => shift(d)),
    purchaseDays: ["2026-12-10"],
    countedItems: { "2026-12-20": 6 },
    answers: { days: { "2026-12-26": "worked" }, noPurchase: [] },
  }), { today: "2026-12-27", endDay: "2026-12-27" });
  assert.ok(yAns.steps.some((s) => s.kind === "purchases"), "purchases still asked");
  assert.equal(yAns.costBlocking, false, "purchase gap from yesterday only does not hide profit");
  assert.equal(yAns.yesterdayOnly, false, "yesterday answered: no morning line");

  // filled day before yesterday needs purchase: blocks
  const oldFill = live(data({
    ...normal,
    salesDays: [...normalDays, "2026-12-25", "2026-12-26", "2026-12-27"],
    shiftDays: [...normalDays, "2026-12-25", "2026-12-26", "2026-12-27"],
    shifts: [...normalDays, "2026-12-25", "2026-12-26", "2026-12-27"].map((d) => shift(d)),
    purchaseDays: ["2026-12-10"],
    countedItems: { "2026-12-27": 6 },
    answers: { days: { "2026-12-26": "worked", "2026-12-27": "worked" }, noPurchase: [] },
  }), { today: "2026-12-28", endDay: "2026-12-28" });
  assert.equal(oldFill.costBlocking, true, "filled day before yesterday needing purchase hides profit");
}


// «Тест 3 өдөр»: owner shift opened Dec 25 20:25 UB, still open on Dec 26; Dec 21–24 complete, counted Dec 25
{
  const done = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];
  const ownerOpen = shift("2026-12-25", { id: "owner", start_time: "2026-12-25T12:25:00Z", end_time: null, is_active: true, character_role: "Эзэн" });
  const mk = (closed: boolean, sales25: boolean) => data({
    firstDay: "2026-12-21",
    shiftDays: [...done, "2026-12-25"],
    salesDays: sales25 ? [...done, "2026-12-25"] : done,
    shifts: [...done.map((d) => shift(d)), closed ? { ...ownerOpen, is_active: false, end_time: "2026-12-26T02:00:00Z" } : ownerOpen],
    purchaseDays: ["2026-12-24"],
    countedItems: { "2026-12-25": 10 },
    ingredientCount: 10,
  });
  const over = { today: "2026-12-26", endDay: "2026-12-31", clientId: "Тест 3 өдөр" };
  const open = plan(mk(false, false), over);
  assert.equal(open.status, "flow");
  assert.deepEqual(kinds(open), ["sales:2026-12-25", "result"]);
  assert.equal(open.position, 1);
  assert.equal(open.total, 2);
  assert.equal(open.salesBlocking, false, "yesterday open shift keeps profit");
  assert.equal(open.yesterdayOnly, true);
  const steps = ownerNextSteps({
    ...stepsBase, today: "2026-12-26", endDay: "2026-12-31", clientId: "Тест 3 өдөр",
    shifts: mk(false, false).shifts,
    catchup: { state: "ready", salesBlocking: open.salesBlocking || open.costBlocking, show: true, yesterdayOnly: open.yesterdayOnly },
  } as any);
  assert.notEqual(steps.profitText, "—");
  assert.equal(steps.yesterdayLine, true);
  assert.equal(steps.blocking, false);
  // closed next morning, no sales entered: still asks that day's sales, profit still visible
  const closedNoSales = plan(mk(true, false), over);
  assert.deepEqual(kinds(closedNoSales), ["sales:2026-12-25", "result"]);
  assert.ok(closedNoSales.current?.kind === "sales" && closedNoSales.current.canSayNoSales);
  assert.equal(closedNoSales.yesterdayOnly, true);
  // closed and sales in: nothing left, no line
  const closedSales = plan(mk(true, true), over);
  assert.equal(closedSales.status, "none");
  assert.equal(closedSales.yesterdayOnly, false);
}

console.log("report catchup checks passed");
