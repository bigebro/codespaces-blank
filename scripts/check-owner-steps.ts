// Run: JITI_ALIAS={"@":"$PWD/src"} npx jiti scripts/check-owner-steps.ts
import assert from "node:assert/strict";
import { ownerNextSteps, countStillPossible, OWNER_STEPS_CAP } from "../src/lib/ownerSteps";

const today = "2026-12-25";
const base = () => ({
  analytics: {
    financial_ladder: { revenue: 20000, net_profit: 12000, est_cogs: 5000, has_unmapped_recipes: false },
    fix_list: [],
    grades: [],
  },
  analyticsState: "ready" as const,
  shifts: [] as any[],
  shiftsState: "ready" as const,
  zItems: [] as any[],
  zReviews: [] as any[],
  zState: "ready" as const,
  startDay: "2026-12-01",
  endDay: "2026-12-25",
  today,
  // Хуучин тохиолдлууд эхлэх өдрөөс хойших зан төлөвийг шалгана.
  clientId: "Тест 3 өдөр",
});

// nothing left
{
  const r = ownerNextSteps(base());
  assert.equal(r.status, "complete");
  assert.equal(r.steps.length, 0);
  assert.equal(r.salesText, "20,000 ₮");
  assert.equal(r.profitText, "12,000 ₮");
}

// order: open shift, missing Z, pending Z, count, recipe
{
  const i: any = base();
  i.shifts = [{ start_time: "2026-12-24T01:00:00Z", is_active: true, end_time: null, character_role: "TEST Бариста" }];
  i.zItems = [
    { shiftId: "z1", day: "2026-12-22", image: "", state: "not_saved" },
    { shiftId: "z2", day: "2026-12-21", image: "", state: "review" },
  ];
  i.analytics.fix_list = [{ ingredient_id: "milk", name: "Сүү", unit: "l", status: "Missing", action: "count", fixable: true, has_end: false, reasons: [] }];
  i.analytics.financial_ladder.has_unmapped_recipes = true;
  i.analytics.financial_ladder.unmatched_sales_names = ["Hot Milk Chocolate"];
  const r = ownerNextSteps(i);
  assert.equal(r.status, "steps");
  assert.deepEqual(r.steps.map((s) => s.kind), ["open_shift", "missing_z", "pending_z"]);
  assert.equal(r.total, 5);
  assert.equal(r.steps.length, OWNER_STEPS_CAP);
  assert.equal(r.profitText, "—");
  assert.equal(r.salesText, "20,000 ₮", "sales shown even when data missing");
  assert.deepEqual(r.steps.map((s) => s.target), ["tasks", "import", "tasks"]);
}

// cap of 3 and later kinds appear when earlier ones are absent
{
  const i: any = base();
  i.zReviews = [{ shiftId: "r1", day: "2026-12-20", lines: 2 }];
  i.analytics.fix_list = [
    { ingredient_id: "a", name: "A", status: "Missing", action: "count", fixable: true, has_end: false, purchase_value: 10 },
    { ingredient_id: "b", name: "B", status: "Missing", action: "count", fixable: true, has_end: false, purchase_value: 5 },
    { ingredient_id: "c", name: "C", status: "Check", action: "price", fixable: true, purchase_value: 1 },
  ];
  const r = ownerNextSteps(i);
  assert.deepEqual(r.steps.map((s) => s.kind), ["pending_z", "count", "count"]);
  assert.equal(r.total, 4);
}

// open shift outside a past period is not asked; stale closed shift is not open
{
  const i: any = base();
  i.startDay = "2026-12-01";
  i.endDay = "2026-12-10";
  i.shifts = [
    { start_time: "2026-12-25T01:00:00Z", is_active: true, end_time: null },
    { start_time: "2026-12-05T01:00:00Z", is_active: false, end_time: "2026-12-05T10:00:00Z" },
  ];
  assert.equal(ownerNextSteps(i).status, "complete");
  i.shifts.push({ start_time: "2026-12-05T01:00:00Z", is_active: true, end_time: null });
  assert.deepEqual(ownerNextSteps(i).steps.map((s) => s.kind), ["open_shift"]);
}

// today's running shift is normal work, not a step
{
  const i: any = base();
  i.shifts = [{ start_time: "2026-12-25T01:00:00Z", is_active: true, end_time: null }];
  assert.equal(ownerNextSteps(i).status, "complete");
}

// only counts left: sales and costs are in, so profit follows the existing lock and the report stays open
{
  const i: any = base();
  i.analytics.fix_list = [{ ingredient_id: "a", name: "A", status: "Missing", action: "count", fixable: true, has_end: false }];
  const r = ownerNextSteps(i);
  assert.equal(r.status, "steps");
  assert.equal(r.blocking, false);
  assert.equal(r.profitText, "12,000 ₮");
  i.zReviews = [{ shiftId: "r1", day: "2026-12-20", lines: 1 }];
  assert.equal(ownerNextSteps(i).blocking, true);
  assert.equal(ownerNextSteps(i).profitText, "—");
}

// missing Z outside picked period ignored
{
  const i: any = base();
  i.startDay = "2026-12-01";
  i.endDay = "2026-12-10";
  i.zItems = [{ shiftId: "z9", day: "2026-12-22", image: "", state: "no_photo" }];
  assert.equal(ownerNextSteps(i).status, "complete");
}

// no past-count ask
{
  const past: any = { ingredient_id: "p", name: "P", status: "Missing", action: "count", fixable: false, has_end: false };
  assert.equal(countStillPossible(past, "2026-12-10", today), false);
  const i: any = base();
  i.endDay = "2026-12-10";
  i.analytics.fix_list = [{ ...past, fixable: true }];
  assert.equal(ownerNextSteps(i).steps.some((s) => s.kind === "count"), false, "period ended before today");
  const joined: any = { ingredient_id: "j", name: "J", status: "Check", action: "count", fixable: true, stretch_only: true, stretches: [{ kind: "later" }] };
  assert.equal(countStillPossible(joined, today, today), false, "joined uncounted days already closed by a later count");
  const open: any = { ingredient_id: "o", name: "O", status: "Check", action: "count", fixable: true, stretch_only: true, has_end: false, stretches: [{ kind: "open" }] };
  assert.equal(countStillPossible(open, today, today), true, "not yet counted, can count now");
}

// failed load never looks like nothing left
for (const key of ["analyticsState", "shiftsState", "zState"] as const) {
  const i: any = base();
  i[key] = "failed";
  const r = ownerNextSteps(i);
  assert.equal(r.status, "failed", key);
  assert.equal(r.profitText, "—");
}
{
  const i: any = base();
  i.zState = "loading";
  assert.equal(ownerNextSteps(i).status, "loading");
}

// profit lock reused: unmapped recipe keeps profit —
{
  const i: any = base();
  i.analytics.financial_ladder.has_unmapped_recipes = true;
  const r = ownerNextSteps(i);
  assert.equal(r.profitText, "—");
  assert.equal(r.steps[0]?.kind, "recipe");
  assert.equal(r.steps[0]?.target, "recipes");
}


// --- эхлэх өдөр (анхдагч кафе) ---
{
  const live = (over: Record<string, unknown> = {}) => ({ ...base(), clientId: "Кафе Н", ...over });
  // old open shift visible but not blocking
  const i: any = live();
  i.shifts = [{ start_time: "2026-12-20T01:00:00Z", is_active: true, end_time: null, character_role: "Батаа" }];
  const r = ownerNextSteps(i);
  assert.equal(r.status, "steps");
  assert.deepEqual(r.steps.map((s) => s.kind), ["open_shift"], "old open shift stays visible");
  assert.equal(r.blocking, false, "old open shift does not block");
  assert.equal(r.profitText, "12,000 ₮");
  assert.equal(r.yesterdayLine, false);

  // old Z item visible but not blocking
  const z: any = live();
  z.zItems = [{ shiftId: "zold", day: "2026-12-23", image: "", state: "not_saved" }];
  const rz = ownerNextSteps(z);
  assert.ok(rz.steps.some((s) => s.kind === "missing_z"), "old Z stays visible");
  assert.equal(rz.blocking, false);
  assert.equal(rz.profitText, "12,000 ₮");

  // test café override: old Z blocks
  const zt: any = live({ clientId: "Тест 3 өдөр" });
  zt.zItems = [{ shiftId: "zold", day: "2026-12-23", image: "", state: "not_saved" }];
  assert.equal(ownerNextSteps(zt).blocking, true, "test café starts 2026-12-01");

  // yesterday only open shift, today 2026-12-27 (yesterday = start day 26)
  const y: any = live({ today: "2026-12-27", endDay: "2026-12-27" });
  y.shifts = [{ start_time: "2026-12-26T01:00:00Z", is_active: true, end_time: null, character_role: "Батаа" }];
  const ry = ownerNextSteps(y);
  assert.equal(ry.blocking, false);
  assert.equal(ry.profitText, "12,000 ₮");
  assert.equal(ry.yesterdayLine, true);
  assert.ok(ry.steps.some((s) => s.kind === "open_shift"));

  // yesterday plus day before, today 2026-12-28
  const b: any = live({ today: "2026-12-28", endDay: "2026-12-28" });
  b.zItems = [
    { shiftId: "a", day: "2026-12-26", image: "", state: "not_saved" },
    { shiftId: "b", day: "2026-12-27", image: "", state: "not_saved" },
  ];
  const rb = ownerNextSteps(b);
  assert.equal(rb.blocking, true);
  assert.equal(rb.profitText, "—");
  assert.equal(rb.yesterdayLine, false);

  // catchup yesterday only
  const c: any = live({ today: "2026-12-26", endDay: "2026-12-26", catchup: { state: "ready", salesBlocking: false, show: true, yesterdayOnly: true } });
  const rc = ownerNextSteps(c);
  assert.equal(rc.profitText, "12,000 ₮");
  assert.equal(rc.yesterdayLine, true);
  assert.equal(rc.blocking, false);
}

console.log("owner steps checks passed");
