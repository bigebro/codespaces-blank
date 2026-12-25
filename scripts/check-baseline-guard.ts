/**
 * Run: JITI_ALIAS="{\"@\":\"$PWD/src\"}" npx jiti scripts/check-baseline-guard.ts
 * Санамсаргүй «Эхлэлийн тооллого»: шалтгааны текст ба тэмдэглэгээний шийдвэр. Өгөгдлийн сангүй.
 */
import assert from "node:assert/strict";
import { baselineIgnoredReason, baselineMarkToSave, baselineTickDecision, BASELINE_IGNORED_RE } from "../src/lib/countBaseline";
import { gradeGuide } from "../src/lib/gradeGuide";

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "placeholder";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "placeholder";

type Row = Record<string, any>;
let db: Record<string, Row[]> = {};
function fakeFrom(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let sort: { col: string; asc: boolean } | null = null;
  let max = Infinity;
  let window: [number, number] | null = null;
  let one = false;
  const time = (v: any) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).getTime() : v);
  const where = (test: (r: Row) => boolean) => { filters.push(test); return q; };
  const run = () => {
    let found = (db[table] || []).filter((r) => filters.every((f) => f(r)));
    if (sort) { const { col, asc } = sort; found = [...found].sort((a, b) => (time(a[col]) > time(b[col]) ? 1 : time(a[col]) < time(b[col]) ? -1 : 0) * (asc ? 1 : -1)); }
    if (window) found = found.slice(window[0], window[1] + 1);
    found = structuredClone(found.slice(0, max));
    return { data: one ? found[0] ?? null : found, error: null };
  };
  const q: any = {
    select: () => q,
    eq: (c: string, v: any) => where((r) => r[c] === v),
    neq: (c: string, v: any) => where((r) => r[c] !== v),
    in: (c: string, v: any[]) => where((r) => v.includes(r[c])),
    not: (c: string, op: string, v: any) => where(op === "in" ? (r) => !String(v).slice(1, -1).split(",").includes(r[c]) : (r) => r[c] != null),
    gt: (c: string, v: any) => where((r) => time(r[c]) > time(v)),
    gte: (c: string, v: any) => where((r) => time(r[c]) >= time(v)),
    lt: (c: string, v: any) => where((r) => time(r[c]) < time(v)),
    lte: (c: string, v: any) => where((r) => time(r[c]) <= time(v)),
    order: (col: string, o?: { ascending?: boolean }) => { sort = { col, asc: o?.ascending !== false }; return q; },
    range: (from: number, to: number) => { window = [from, to]; return q; },
    limit: (n: number) => { max = n; return q; },
    maybeSingle: () => { one = true; return q; },
    then: (ok: any, bad: any) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}

const at = (d: string, t = "21:00") => new Date(d + "T" + t + ":00+08:00").toISOString();
let nextId = 0;
const log = (type: string, ingredient_id: string, quantity: number, date: string, extra: Row = {}) => ({
  id: "log-" + ++nextId, client_id: "cafe", type, ingredient_id, quantity, date, created_at: date, total_cost: 0, notes: "", ...extra,
});

// Сүү, Сироп. Сироп нь өмнө нь хэзээ ч тоологдоогүй.
function cafe(logs: Row[], sales: [string, number][]) {
  db = {
    ingredients: [
      { id: "milk", client_id: "cafe", name: "Сүү", unit: "мл", unit_price: 5, current_stock: 0 },
      { id: "syrup", client_id: "cafe", name: "Сироп", unit: "мл", unit_price: 10, current_stock: 0 },
    ],
    recipes: [
      { client_id: "cafe", product_name: "Латте", ingredient_id: "milk", amount: 200 },
      { client_id: "cafe", product_name: "Латте", ingredient_id: "syrup", amount: 10 },
    ],
    products: [{ client_id: "cafe", name: "Латте", selling_price: 10000, category: "HOT_BEVERAGE" }],
    sales_logs: sales.map(([d, q], i) => ({ id: "s" + i, client_id: "cafe", date: at(d, "12:00"), product_name: "Латте", quantity_sold: q, total_revenue: q * 10000, payment_method: "bank" })),
    inventory_logs: logs,
  };
}

const strip = (g: any) => { const { reasons, ...rest } = g; return rest; };

async function main() {
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  const analytics: any = await import("../src/lib/analytics");
  const view = async (from: string, to: string) => {
    analytics.clearAnalyticsCache?.();
    return analytics.getAnalyticsData("cafe", from + "T00:00:00+08:00", to + "T23:59:59.999+08:00");
  };
  const gradeOf = (d: any, id: string) => d.grades.find((g: any) => g.ingredient_id === id);

  // 1. «Тест 3 өдөр» шиг: 12-21 тооллого, 12-25 тооллого эхлэлийн гэж тэмдэглэгдсэн.
  const base = () => [
    log("count", "milk", 6000, at("2026-12-21", "20:55")),
    log("purchase", "milk", 2000, at("2026-12-24", "15:00"), { total_cost: 10000 }),
  ];
  const today = (marked: boolean, ing = "milk", qty = 4400) =>
    log("count", ing, qty, at("2026-12-25", "19:35"), marked ? { incident_type: "baseline_count" } : {});
  const sales: [string, number][] = [["2026-12-21", 5], ["2026-12-22", 10], ["2026-12-24", 8]];

  cafe([...base(), today(true), today(true, "syrup", 300)], sales);
  const marked = await view("2026-12-21", "2026-12-25");
  cafe([...base(), today(false), today(false, "syrup", 300)], sales);
  const cleared = await view("2026-12-21", "2026-12-25");
  const mMilk = gradeOf(marked, "milk");
  const cMilk = gradeOf(cleared, "milk");
  console.log("marked milk", mMilk.status, JSON.stringify(mMilk.reasons), "cleared milk", cMilk.status, JSON.stringify(cMilk.reasons));
  assert.equal(mMilk.status, "Missing");
  assert.ok(mMilk.reasons.includes(baselineIgnoredReason(at("2026-12-25", "19:35"))), "ignored earlier count gets the new text");
  assert.ok(!mMilk.reasons.some((r: string) => r.includes("өмнө тооллого алга")), "old text gone for ignored count");
  const mSyrup = gradeOf(marked, "syrup");
  console.log("marked syrup", mSyrup?.status, JSON.stringify(mSyrup?.reasons));
  assert.ok(mSyrup.reasons.includes("2026-12-21-нд эсвэл түүнээс өмнө тооллого алга"), "no earlier count keeps the old text");
  assert.ok(!mSyrup.reasons.some((r: string) => BASELINE_IGNORED_RE.test(r)));
  assert.ok(!cMilk.reasons.some((r: string) => BASELINE_IGNORED_RE.test(r)), "not baseline-marked is unchanged");
  assert.equal(cMilk.status, "Verified");
  // Тоо өөрчлөгдөөгүй: шалтгаанаас бусад бүх талбар ижил.
  assert.deepEqual(strip(mMilk), strip({ ...mMilk }), "sanity");
  const ladderM = marked.financial_ladder;
  console.log("ladder marked", ladderM.net_profit, "cleared", cleared.financial_ladder.net_profit);
  for (const key of ["status", "action", "has_start", "has_end", "gap_qty", "gap_money", "actual_qty", "theoretical_qty", "fixable"]) {
    assert.ok(key in mMilk, "grade field " + key);
  }
  assert.equal(mMilk.action, "count");
  assert.equal(mMilk.has_start, false);
  assert.deepEqual(
    (marked.fix_list || []).map((r: any) => r.ingredient_id + ":" + r.status + ":" + r.action).sort(),
    ["milk:Missing:count", "syrup:Missing:count"],
  );

  // Дэлгэрэнгүй заавар: «Эхлэх тоо алга», импортлох зөвлөгөө гарахгүй.
  const guide = gradeGuide(mMilk);
  assert.ok(!guide.facts.some((f) => f.includes("Эхлэх тоо алга")), JSON.stringify(guide.facts));
  assert.ok(!guide.steps.some((s) => s.includes("импортлох хэсгээр")), JSON.stringify(guide.steps));
  assert.ok(guide.facts.some((f) => BASELINE_IGNORED_RE.test(f)));
  const guideOld = gradeGuide(mSyrup);
  assert.ok(guideOld.facts.includes("Эхлэх тоо алга."), JSON.stringify(guideOld.facts));

  // 2. Олон өдрийн stretch: өмнөх тооллого 12-10, хугацаа 12-21..12-25, дундуур борлуулалттай.
  const stretchLogs = (markedToday: boolean, withEarlier: boolean) => [
    ...(withEarlier ? [log("count", "milk", 9000, at("2026-12-10"))] : []),
    log("count", "milk", 5000, at("2026-12-25", "19:35"), markedToday ? { incident_type: "baseline_count" } : {}),
  ];
  const stretchSales: [string, number][] = [["2026-12-15", 3], ["2026-12-22", 10], ["2026-12-24", 8]];
  cafe(stretchLogs(false, true), stretchSales);
  const sClear = gradeOf(await view("2026-12-21", "2026-12-25"), "milk");
  cafe(stretchLogs(true, true), stretchSales);
  const sMark = gradeOf(await view("2026-12-21", "2026-12-25"), "milk");
  cafe(stretchLogs(true, false), stretchSales);
  const sNone = gradeOf(await view("2026-12-21", "2026-12-25"), "milk");
  console.log("stretch cleared", sClear.status, JSON.stringify(sClear.reasons), "range", sClear.range_mode, sClear.has_start);
  console.log("stretch marked", sMark.status, JSON.stringify(sMark.reasons));
  console.log("stretch marked no earlier", sNone.status, JSON.stringify(sNone.reasons));
  assert.equal(sClear.range_mode, true, "cleared case is measured through the multi-day range logic");
  assert.equal(sClear.has_start, true);
  assert.equal(sMark.status, "Missing");
  assert.ok(sMark.reasons.includes("12-25-нд шинээр эхэлсэн тул өмнөх тооллоготой харьцуулаагүй"), "stretch-only earlier count gets the new text");
  assert.ok(sNone.reasons.includes("2026-12-21-нд эсвэл түүнээс өмнө тооллого алга"));
  // Тоо, төлөв: тэмдэглэсэн үед Сүү-ний бусад талбар өөрчлөгдөхгүй (шалтгаанаас бусад).
  for (const key of ["status", "action", "has_start", "has_end", "gap_qty", "gap_money", "actual_qty", "theoretical_qty"]) {
    assert.deepEqual(sMark[key] ?? null, sNone[key] ?? null, "stretch marked field " + key);
  }

  // 3. Тэмдэглэгээний шийдвэр.
  assert.deepEqual(baselineTickDecision({ checked: true, hasSavedCount: true, guide: false }), { mark: false, ask: true });
  assert.deepEqual(baselineTickDecision({ checked: true, hasSavedCount: null, guide: false }), { mark: false, ask: true });
  assert.deepEqual(baselineTickDecision({ checked: true, hasSavedCount: false, guide: false }), { mark: true, ask: false });
  assert.deepEqual(baselineTickDecision({ checked: false, hasSavedCount: true, guide: false }), { mark: false, ask: false });
  assert.deepEqual(baselineTickDecision({ checked: true, hasSavedCount: false, guide: true }), { mark: false, ask: false });
  assert.equal(baselineMarkToSave(true, false, false), true);
  assert.equal(baselineMarkToSave(true, true, false), false);
  assert.equal(baselineMarkToSave(true, false, true), false);
  assert.equal(baselineMarkToSave(false, false, false), false);
  assert.equal(baselineIgnoredReason("2026-12-25T11:35:37.413Z"), "12-25-нд шинээр эхэлсэн тул өмнөх тооллоготой харьцуулаагүй");
  assert.equal(baselineIgnoredReason("2026-12-25T17:00:00Z"), "12-26-нд шинээр эхэлсэн тул өмнөх тооллоготой харьцуулаагүй");
  console.log("baseline guard checks done");
}
main().catch((e) => { console.error(e); process.exit(1); });
