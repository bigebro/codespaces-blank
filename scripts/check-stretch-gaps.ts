/**
 * Run: JITI_ALIAS="{\"@\":\"$PWD/src\"}" npx jiti scripts/check-stretch-gaps.ts
 * Өгөгдлийн сангүй: supabase-ийг санах ойгоор орлуулна.
 * Сүү 50 ₮/г, латте 300 г, өдөрт 1 латте (12:00), тооллого 21:00. 1 латте = 15,000 ₮.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

const day = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
const at = (d: number, time = "21:00") => new Date(`${day(d)}T${time}:00+08:00`).toISOString();

let nextId = 0;
let clearCache = () => {};
const log = (type: string, ingredient_id: string, quantity: number, date: string, extra: Row = {}) => ({
  id: "log-" + ++nextId, client_id: "", type, ingredient_id, quantity, date, created_at: date, total_cost: 0, notes: "", ...extra,
});
const count = (d: number, qty: number, time = "21:00", ing = "milk") => log("count", ing, qty, at(d, time));

/** sold: латте зарсан өдрүүд. */
function cafe(id: string, sold: number[], logs: Row[], extra: Record<string, Row[]> = {}) {
  const own = (rows: Row[]) => rows.map((r): Row => ({ ...r, client_id: id }));
  db = {
    ingredients: own([
      { id: "milk", name: "Сүү", unit: "гр", unit_price: 50, current_stock: 0 },
      { id: "syrup", name: "Сироп", unit: "мл", unit_price: 10, current_stock: 0 },
    ]),
    recipes: own([{ product_name: "Латте", ingredient_id: "milk", amount: 300 }]),
    products: own([{ name: "Латте", selling_price: 9000, category: "HOT_BEVERAGE" }]),
    sales_logs: own(sold.map((d) => ({ date: at(d, "12:00"), product_name: "Латте", quantity_sold: 1, total_revenue: 9000, payment_method: "bank" }))),
    inventory_logs: own(logs),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, own(v)])),
  };
}

const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * 12 бараа, өдөрт 3-ыг ээлжлэн тоолно (25%). Өдөрт 10 латте, орлого, бүртгэсэн хаягдал, бодит дутагдал.
 * Эхний тооллого 12/4-7-нд, 10, 11-р барааг 12/17-ноос хойш тоолоогүй. 12/14 амралтын өдөр.
 */
async function rotating(view: (from: number, to: number) => Promise<any>) {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: "i" + i, price: 10 + i, use: 20 + i }));
  const open = (d: number) => d !== 14;
  const counted: Record<string, number[]> = {};
  const loss = (i: number, d: number) => (open(d) ? (i === 3 ? -4 : (i + d) % 3 === 0 ? 5 + i : 0) : 0);
  const waste = (i: number, d: number) => (open(d) && (i * 7 + d) % 11 === 0 ? 8 : 0);
  const logs: Row[] = [];
  for (const [i, item] of items.entries()) {
    let stock = 100000;
    for (const d of days(1, 22)) {
      const buy = open(d) && (i + 2 * d) % 9 === 0 ? 300 : 0;
      if (buy) logs.push(log("purchase", item.id, buy, at(d, "10:00"), { total_cost: buy * item.price }));
      if (waste(i, d)) logs.push(log("waste", item.id, -waste(i, d), at(d, "15:00"), { incident_type: "shift_waste" }));
      stock += buy - waste(i, d) - loss(i, d) - (open(d) ? 10 * item.use : 0);
      const opening = d === 4 + (i % 4);
      const rotation = d > 7 && open(d) && (d + i) % 4 === 0 && (i < 10 || d <= 17);
      if (opening || rotation) {
        logs.push(log("count", item.id, stock, at(d)));
        (counted[item.id] ||= []).push(d);
      }
    }
  }
  const load = () => {
    cafe("cafe", days(1, 22).filter(open), logs);
    db.sales_logs.forEach((s) => Object.assign(s, { quantity_sold: 10, total_revenue: 90000 }));
    db.ingredients = items.map((item) => ({ client_id: "cafe", id: item.id, name: item.id, unit: "гр", unit_price: item.price, current_stock: 0 }));
    db.recipes = items.map((item) => ({ client_id: "cafe", product_name: "Латте", ingredient_id: item.id, amount: item.use }));
  };
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  /** Өмнөх сүүлчийн тооллогоос хугацааны доторх сүүлчийн тооллого хүртэлх бодит дутагдал. */
  const due = (i: number, from: number, to: number) => {
    const start = counted["i" + i].filter((d) => d < from).pop()!;
    const end = counted["i" + i].filter((d) => d <= to).pop()!;
    return sum(days(start + 1, end).map((d) => loss(i, d))) * items[i].price;
  };
  const figures = async (from: number, to: number) => {
    load();
    clearCache();
    const data = await view(from, to);
    const fin = data.financial_ladder;
    const recipe = sum(items.map((item) => days(from, to).filter(open).length * 10 * item.use * item.price));
    const logged = sum(items.map((item, i) => sum(days(from, to).map((d) => waste(i, d))) * item.price));
    const losses = sum(items.map((_, i) => due(i, from, to)));
    assert.equal(fin.est_cogs, recipe + logged + losses, `cogs ${from}-${to}`);
    assert.equal(fin.gross_profit, fin.net_revenue - fin.est_cogs);
    return {
      cogs: fin.est_cogs, gross: fin.gross_profit, ebit: fin.ebit, tax: fin.tax, net: fin.net_profit, losses, logged,
      unexplained: data.total_unexplained_waste, verifiedGap: fin.verified_gap,
      // «Баталгаажсан зөрүү» бүртгэсэн хаягдлыг агуулдаг: энэ хугацаанд хаагдаагүй барааны хаягдал өртөгт орсон ч энд ороогүй.
      gapWithHeld: fin.verified_gap + sum(data.grades.filter((g: any) => g.status !== "Verified").map((g: any) => g.held_waste_money || 0)),
      later: data.stretch_gaps.filter((g: any) => g.kind === "later").length,
      open: data.stretch_gaps.filter((g: any) => g.kind === "open").length,
      openMoney: data.stretch_gaps.filter((g: any) => g.kind === "open").map((g: any) => g.money),
      held: data.grades.filter((g: any) => g.status !== "Verified" && g.gap_qty !== null).length,
    };
  };
  const week1 = await figures(8, 14);
  const week2 = await figures(15, 21);
  const both = await figures(8, 21);
  const thirds = [await figures(8, 10), await figures(11, 16), await figures(17, 21)];
  for (const key of ["cogs", "gross", "ebit", "losses", "logged", "unexplained", "gapWithHeld"] as const) {
    assert.equal(week1[key] + week2[key], both[key], "weeks " + key);
    assert.equal(sum(thirds.map((part) => part[key])), both[key], "thirds " + key);
  }
  for (const part of [week1, week2, both, ...thirds]) assert.equal(part.held, 0);
  // Татвар хугацаа бүрт бүхэлчлэгддэг тул цэвэр ашиг хэдхэн төгрөгөөр зөрж болно.
  assert.ok(Math.abs(week1.net + week2.net - both.net) <= 2);
  assert.ok(Math.abs(sum(thirds.map((part) => part.net)) - both.net) <= 3);
  assert.ok(week1.later > 0 && both.later > 0, "stretches that close later are listed");
  // 12/21-нд 3, 7-р бараа тоологдсон; 2, 6 нь 12/22-нд тоологдоно; үлдсэн 8 нь хараахан тоологдоогүй.
  assert.deepEqual([both.later, both.open], [2, 8]);
  assert.ok(both.openMoney.every((money: unknown) => money === null));
  if (process.env.PRINT) console.log(JSON.stringify([week1, week2, both, ...thirds].map((x) => [x.cogs, x.gross, x.ebit, x.tax, x.net, x.losses, x.logged, x.unexplained, x.verifiedGap, x.later, x.open])));
}

async function main() {
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  const { getAnalyticsData } = await import("../src/lib/analytics");
  const { clearAnalyticsCache } = await import("../src/lib/analyticsCache");
  clearCache = clearAnalyticsCache;
  const { formatFinanceSummaryAnswer } = await import("../src/lib/financeSummaryAnswer");
  const { renderOverviewFactsBlock, renderItemFactsBlock } = await import("../src/lib/dashboardFactsBlock");
  const { buildGapAnswer } = await import("../src/lib/gapAnswer");
  const { getFraudAndLeakagePackage } = await import("../src/core/packages/pkg_operations");
  const { stretchValue } = await import("../src/lib/countStretch");
  const { exportAuditExcel } = await import("../src/lib/exportAudit");
  const XLSX = await import("xlsx");

  let n = 0;
  const view = async (from: number, to = from) => getAnalyticsData("cafe", at(from, "00:00"), `${day(to)}T23:59:59.999+08:00`);
  const milk = (data: any) => data.grades.find((g: any) => g.ingredient_id === "milk");
  const gaps = (data: any) => data.stretch_gaps.map((g: any) => `${g.from.slice(8)}-${g.to.slice(8)}:${g.qty}:${g.money}`);
  /** [өртөг, баталгаажсан зөрүү ₮, статус, захын зөрүү] */
  const expect = async (label: string, from: number, to: number, cogs: number, gap: number, status: string, stretches: string[]) => {
    const data: any = await view(from, to);
    assert.deepEqual(
      [data.financial_ladder.est_cogs, data.financial_ladder.verified_gap, milk(data)?.status, gaps(data)],
      [cogs, gap, status, stretches],
      `${label} ${from}-${to}`,
    );
    assert.equal(data.financial_ladder.gross_profit, data.financial_ladder.net_revenue - cogs, label);
    n += 1;
    return data;
  };

  // 1. Нэг өдөр алгассан: 20-нд 1000, 22-нд 300. Жор 600, бодит 700, дутуу 100 г = 5,000 ₮.
  cafe("cafe", days(19, 22), [count(20, 1000), count(22, 300)]);
  const only = ["20-22:100:5000"];
  const d21: any = await expect("skip one", 21, 21, 15000, 0, "Check", only);
  await expect("skip one", 22, 22, 15000, 0, "Check", only);
  const both: any = await expect("skip one, inside", 21, 22, 35000, 5000, "Verified", []);
  assert.equal(both.total_unexplained_waste, 5000);
  assert.equal(d21.total_unexplained_waste, 0);
  assert.equal(milk(d21).stretch_only, true);
  assert.equal(milk(d21).action, null);
  assert.deepEqual(d21.fix_list, []);
  assert.equal(d21.all_inventory_data[0].gap, null);
  assert.equal(stretchValue(d21.stretch_gaps[0]), "12/20–12/22 нийт 100 гр дутуу (5,000 ₮), энэ өдрийн ашигт ороогүй");

  // Чат, AI, Excel.
  const chat = formatFinanceSummaryAnswer(d21, "x");
  assert.match(chat, /өртөг: 15,000 ₮/);
  assert.match(chat, /- Сүү: 12\/20–12\/22 нийт 100 гр дутуу \(5,000 ₮\)/);
  assert.doesNotMatch(formatFinanceSummaryAnswer(both, "x"), /ашигт ороогүй/);
  const facts = renderOverviewFactsBlock(d21, "x");
  assert.match(facts, /12\/20–12\/22 нийт 100 гр дутуу.*энэ өдрийн ашигт ороогүй/);
  assert.doesNotMatch(facts, /Сүү \(Шалгах\)/);
  assert.match(renderItemFactsBlock(milk(d21)), /жороор тооцсон.*12\/20–12\/22 нийт/);
  clearAnalyticsCache();
  const answer = await buildGapAnswer("cafe", { startDay: day(21), endDay: day(21), label: "x", source: "named" } as any, "тайлбаргүй зөрүү");
  assert.match(answer || "", /12\/20–12\/22 нийт 100 гр дутуу/);
  const tool: any = await getFraudAndLeakagePackage("cafe", at(22, "00:00"), `${day(22)}T23:59:59.999+08:00`);
  assert.equal(tool.totalUnexplainedWaste, 0);
  assert.match(tool.missing_items.map((m: any) => m.reason).join(), /12\/20–12\/22 нийт 100 гр дутуу/);

  const sheet = (data: any) => {
    const dir = mkdtempSync(join(tmpdir(), "stretch-"));
    const back = process.cwd();
    process.chdir(dir);
    try {
      exportAuditExcel(data, "cafe", day(21), day(21));
      const book = XLSX.read(readFileSync(join(dir, readdirSync(dir)[0])), { type: "buffer" });
      return XLSX.utils.sheet_to_csv(book.Sheets["Орлого_Үр_Дүн"]);
    } finally {
      process.chdir(back);
      rmSync(dir, { recursive: true, force: true });
    }
  };
  assert.match(sheet(d21), /Ашигт ороогүй тооллогын зөрүү[\s\S]*Сүү,"12\/20–12\/22 нийт 100 гр дутуу \(5,000 ₮\), энэ өдрийн ашигт ороогүй"/);
  assert.match(sheet(d21), /ӨРТӨГ \(COGS\),"15,000 ₮"/);
  assert.doesNotMatch(sheet(both), /Ашигт ороогүй/);

  // 2. Хоёр өдөр алгассан: 20 → 23, жор 900, дутуу 100.
  cafe("cafe", days(19, 23), [count(20, 1000), count(23, 0)]);
  for (const d of [21, 22, 23]) await expect("skip two", d, d, 15000, 0, "Check", ["20-23:100:5000"]);
  // Олон өдөр: хаалтын тооллого орсон тул бүхэл зөрүүг хасна (эхлэл нь хугацаанаас өмнө).
  await expect("closes inside", 22, 23, 35000, 5000, "Verified", []);
  // Эхлэлийг агуулсан ч хаалтыг агуулаагүй: дараа тоолсон гэж жагсаана, хасахгүй.
  const early: any = await expect("counted later", 21, 22, 30000, 0, "Check", ["20-23:100:5000"]);
  assert.equal(stretchValue(early.stretch_gaps[0]), "12/20–12/23 нийт 100 гр дутуу (5,000 ₮), дараа нь 12/23-нд тоолсон, энэ хугацааны ашигт ороогүй");
  assert.match(sheet(early), /Эдгээр нь энэ хугацааны ашигт ороогүй/);
  assert.match(formatFinanceSummaryAnswer(early, "x"), /дараа нь 12\/23-нд тоолсон/);
  await expect("skip two, inside", 21, 23, 50000, 5000, "Verified", []);

  // Урт хугацаа зөрүүг яг нэг удаа тоолно.
  cafe("cafe", days(19, 24), [count(18, 2000), count(20, 1400), count(23, 400), count(24, 100)]);
  await expect("longer", 19, 24, 95000, 5000, "Verified", []);

  // 3. Эхлэлийн захыг давсан, дотор нь хэмжсэн хоногтой: 20→22 дутуу 100, 22→23 зөрүүгүй.
  cafe("cafe", days(19, 23), [count(20, 1000), count(22, 300), count(23, 0)]);
  await expect("opened before, closes inside", 22, 23, 35000, 5000, "Verified", []);
  await expect("cross start, contains", 21, 23, 50000, 5000, "Verified", []);
  await expect("day after stretch", 23, 23, 15000, 0, "Verified", []);

  // 4. Төгсгөлийн захыг давсан: 20→21 зөрүүгүй, 21→23 дутуу 100.
  cafe("cafe", days(19, 23), [count(20, 1000), count(21, 700), count(23, 0)]);
  await expect("closing count after the range", 21, 22, 30000, 0, "Verified", ["21-23:100:5000"]);
  await expect("cross end, day before", 21, 21, 15000, 0, "Verified", []);
  await expect("cross end, contains", 21, 23, 50000, 5000, "Verified", []);

  // 5. Хоёр зах хоёулаа: хоёр талын зөрүү тус тусдаа.
  cafe("cafe", days(17, 25), [count(18, 3000), count(21, 2000), count(22, 1700), count(25, 700)]);
  await expect("both edges", 20, 23, 65000, 5000, "Verified", ["22-25:100:5000"]);

  // Хаалтын тооллогогүй: сүүлд тоолсон огноо, алдагдлын тоогүй. Хугацааны ашгаас юу ч хасахгүй.
  cafe("cafe", days(19, 23), [count(20, 1000)]);
  for (const [from, to] of [[21, 23], [22, 22]]) {
    const open: any = await view(from, to);
    assert.equal(open.financial_ladder.est_cogs, (to - from + 1) * 15000);
    assert.deepEqual(open.stretch_gaps.map((g: any) => [g.kind, g.money, stretchValue(g)]), [["open", null, "сүүлд 12/20-нд тоолсон, дараа нь тоолоогүй, зөрүү —"]]);
  }

  // 6. Орлого ба бүртгэсэн хаягдал зөрүүний хугацаанд: 1000 + 500 − 800 − 600 = 100, хаягдал 40 → 60 г.
  cafe("cafe", days(19, 22), [
    count(20, 1000),
    log("purchase", "milk", 500, at(21, "10:00"), { total_cost: 25000 }),
    log("waste", "milk", -40, at(21, "15:00"), { incident_type: "shift_waste" }),
    count(22, 800),
  ]);
  const bought: any = await view(22);
  assert.deepEqual(gaps(bought), ["20-22:60:3000"]);

  // 7. Бараа хэзээ ч тоологдоогүй / ганц тооллого: захын зөрүү үүсэхгүй.
  cafe("cafe", days(19, 22), []);
  await expect("never counted", 21, 21, 15000, 0, "Missing", []);
  cafe("cafe", days(19, 22), [count(20, 1000)]);
  await expect("one count, not counted again", 21, 21, 15000, 0, "Missing", ["20-:0:null"]);
  cafe("cafe", days(19, 22), [count(22, 1000)]);
  await expect("one later count", 21, 21, 15000, 0, "Missing", []);

  // 8. Өдөр бүр тоолдог: өчигдрийн эцсийн мөчид огноолсон өглөөний тооллого, ижил өдрийн дахин тооллого, амарсан өдөр.
  cafe("cafe", days(19, 22), [count(20, 1000), log("count", "milk", 700, new Date(`${day(21)}T23:59:59.999+08:00`).toISOString()), count(22, 250), count(22, 300, "21:30")]);
  await expect("daily", 21, 21, 15000, 0, "Verified", []);
  cafe("cafe", [19, 20, 22], [count(20, 1000), count(22, 700)]);
  await expect("closed day, no sales", 22, 22, 15000, 0, "Verified", []);
  await expect("viewing the closed day: as before", 21, 21, 0, 0, "Verified", []);
  // Дараа өглөө, борлуулалтаас өмнө тоолсон: тэр өдрийн хаалт гэж үзнэ.
  cafe("cafe", days(19, 22), [count(20, 1000), count(22, 700, "09:00")]);
  await expect("next morning", 21, 21, 15000, 0, "Verified", []);

  // 9. Эзний баталгаажуулалт: зөвхөн жороор тооцсон мөрөнд үйлчлэхгүй, урт хугацаанд хэвээр ажиллана.
  const confirm = (from: number, to: number) => ({ verified_gap_overrides: [{ ingredient_id: "milk", period_start: day(from), period_end: day(to), created_at: at(to) }] });
  cafe("cafe", days(19, 22), [count(20, 1000), count(22, 0)], confirm(21, 21));
  await expect("override on a stretch day", 21, 21, 15000, 0, "Check", ["20-22:400:20000"]);
  cafe("cafe", days(19, 22), [count(20, 1000), count(22, 0)], confirm(21, 22));
  await expect("override on whole stretch", 21, 22, 50000, 20000, "Verified", []);

  // Их зөрүүтэй (30%-иас дээш) зөрүү: хаалттай хугацаандаа «Шалгах», эзэн баталбал хасагдана. Хаягдал нь өртөгт нэг удаа.
  const big = [count(20, 2000), log("waste", "milk", -40, at(22, "15:00"), { incident_type: "shift_waste" }), count(23, 0)];
  cafe("cafe", days(19, 23), big);
  await expect("held stretch", 22, 23, 32000, 0, "Check", []);
  cafe("cafe", days(19, 23), big, confirm(22, 23));
  await expect("held stretch confirmed", 22, 23, 85000, 55000, "Verified", []);

  await rotating(view);

  console.log(`check-stretch-gaps: ${n} view checks ok`);
  void nextId;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
