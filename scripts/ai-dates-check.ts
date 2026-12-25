// Run: JITI_ALIAS={"@":"$PWD/src"} jiti scripts/ai-dates-check.ts
// Before/after: JITI_ALIAS={"@":"/tmp/ol-ai1-base/src"} jiti scripts/ai-dates-check.ts --root /tmp/ol-ai1-base
// Uses stub data only. No database, no model call.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const rootArg = process.argv.indexOf("--root");
const ROOT = rootArg >= 0 ? path.resolve(process.argv[rootArg + 1]) : process.cwd();
const load = (rel: string) => import(path.join(ROOT, rel));
const exists = (rel: string) => { try { readFileSync(path.join(ROOT, rel)); return true; } catch { return false; } };

const NOW = new Date("2026-12-25T10:00:00+08:00");
const DASH = { start: "2026-12-01", end: "2026-12-31" };

let failures = 0;
function check(name: string, fn: () => void) {
  try { fn(); console.log("ok   " + name); } catch (err) {
    failures += 1;
    console.log("FAIL " + name + ": " + (err instanceof Error ? err.message.split("\n")[0] : String(err)));
  }
}

/** Stub supabase: filters in memory, pages with range, records nothing outside. */
function stubDb(tables: Record<string, any[]>, opts: { failTables?: string[] } = {}) {
  const calls: string[] = [];
  return {
    calls,
    from(table: string) {
      calls.push(table);
      let rows = [...(tables[table] || [])];
      const fail = (opts.failTables || []).includes(table);
      const q: any = {
        select() { return q; },
        eq(col: string, v: unknown) { rows = rows.filter((r) => r[col] === v); return q; },
        gte(col: string, v: string) { rows = rows.filter((r) => Date.parse(r[col]) >= Date.parse(v)); return q; },
        lte(col: string, v: string) { rows = rows.filter((r) => Date.parse(r[col]) <= Date.parse(v)); return q; },
        order(col: string, o?: { ascending?: boolean }) {
          const asc = o?.ascending !== false;
          rows.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
          return q;
        },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        range(from: number, to: number) { rows = rows.slice(from, to + 1); return q; },
        then(resolve: (v: any) => void) {
          resolve(fail ? { data: null, error: { message: "stub failure" } } : { data: rows, error: null });
        },
      };
      return q;
    },
  };
}

const CID = "stub-cafe";
function salesRow(id: number, iso: string, product: string, qty: number, rev: number, client = CID) {
  return { id: String(id).padStart(6, "0"), client_id: client, date: iso, product_name: product, quantity_sold: qty, total_revenue: rev };
}


/** Unchanged code does not export fastRoute/keywordFallback: same rules, copied from router.agent.ts at 2da973c. */
async function baselineRouter(root: string) {
  const overview = await load("src/ai/agents/overview.ts");
  const facts = await load("src/lib/dashboardFactsBlock.ts");
  const CFO_WORDS = ["орлого", "ашиг", "үнийн", "үнэ", "касс", "банк", "татвар", "маржин", "мөнгө", "санхүү", "revenue", "profit", "cash", "price", "pricing", "борлуулалт", "худалдан авалт", "худалдаж ав", "татан авалт"];
  const COO_WORDS = ["хаягдал", "нөөц", "жор", "цэс", "захиалга", "бэлтгэл", "хулгай", "stock", "inventory", "waste", "recipe", "menu", "орц", "тооллого", "тоолсон", "count", "үлдэгдэл"];
  const HR_WORDS = ["цалин", "ээлж", "ндш", "ажилтан", "payroll", "shift", "staff", "цагийн"];
  const COUNT_WORDS = ["тооллого", "тоолсон", "count", "үлдэгдэл"];
  const hits = (t: string, w: string[]) => w.reduce((n, x) => n + (t.includes(x) ? 1 : 0), 0);
  const forcesCoo = (t: string) => COUNT_WORDS.some((w) => t.includes(w)) || (t.includes("ээлж") && t.includes("хаалт"));
  void root;
  function fastRoute(userText: string) {
    const text = userText.trim().toLowerCase();
    if (!text) return "GENERAL";
    if (text.length <= 24 && /^(hi|hello|hey|thanks|сайн уу|сайн байн|баярлалаа)\b/.test(text)) return "GENERAL";
    if (overview.isOverviewQuestion(text) || facts.isGradeStatusQuestion(text)) return "CFO";
    if (forcesCoo(text)) return "COO";
    const scores: Record<string, number> = { CFO: hits(text, CFO_WORDS), COO: hits(text, COO_WORDS), HR: hits(text, HR_WORDS) };
    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    if (ranked[0][1] > 0 && ranked[0][1] > ranked[1][1]) return ranked[0][0];
    if (ranked[0][1] === 0 && overview.isOverviewQuestion(text)) return "CFO";
    return null;
  }
  function keywordFallback(userText: string) {
    const text = userText.trim().toLowerCase();
    if (forcesCoo(text)) return "COO";
    const scores: Record<string, number> = { CFO: hits(text, CFO_WORDS), COO: hits(text, COO_WORDS), HR: hits(text, HR_WORDS) };
    const best = Math.max(scores.CFO, scores.COO, scores.HR);
    if (best === 0) return "COO";
    if (scores.COO === best) return "COO";
    if (scores.HR === best) return "HR";
    return "CFO";
  }
  return { fastRoute, keywordFallback };
}

async function main() {
  const period = await load("src/lib/overviewPeriod.ts");
  const resolve = (q: string, s: string | null = DASH.start, e: string | null = DASH.end, now = NOW) => period.resolveOverviewPeriod(q, s, e, now);
  const span = (q: string, s?: string | null, e?: string | null) => { const p = resolve(q, s, e); return p.startDay + ".." + p.endDay; };

  console.log("# dates (dashboard " + DASH.start + ".." + DASH.end + ", today 2026-12-25)");
  const dateCases: Array<[string, string]> = [
    ["12.21 нд борлуулалт байна уу", "2026-12-21..2026-12-21"],
    ["12/21-нд", "2026-12-21..2026-12-21"],
    ["12-21", "2026-12-21..2026-12-21"],
    ["2026-12-21", "2026-12-21..2026-12-21"],
    ["2026.12.21", "2026-12-21..2026-12-21"],
    ["21-нд", "2026-12-21..2026-12-21"],
    ["21ний өдөр", "2026-12-21..2026-12-21"],
    ["12 сарын 21-нд", "2026-12-21..2026-12-21"],
    ["12 сарын 21", "2026-12-21..2026-12-21"],
    ["12.14-12.19", "2026-12-14..2026-12-19"],
    ["12/14–12/19", "2026-12-14..2026-12-19"],
    ["12 сарын 14-19", "2026-12-14..2026-12-19"],
    ["14-өөс 19", "2026-12-14..2026-12-19"],
    ["уржигдар", "2026-12-23..2026-12-23"],
    ["12.21nd borluulalt baina uu", "2026-12-21..2026-12-21"],
    ["21-nd", "2026-12-21..2026-12-21"],
    ["unuudur borluulalt", "2026-12-25..2026-12-25"],
    ["uchigdur borluulalt", "2026-12-24..2026-12-24"],
    ["12.28 борлуулалт", "2025-12-28..2025-12-28"],
    ["тэгвэл өчигдөр?", "2026-12-24..2026-12-24"],
  ];
  for (const [q, want] of dateCases) check(JSON.stringify(q) + " -> " + want, () => assert.equal(span(q), want));

  console.log("# traps and unchanged periods");
  const traps: Array<[string, string]> = [
    ["12.45", "2026-12-01..2026-12-31"],
    ["2/30 борлуулалт", "2026-12-01..2026-12-31"],
    ["0.5л сүү хэд байна", "2026-12-01..2026-12-31"],
    ["500g кофе", "2026-12-01..2026-12-31"],
    ["12 сар", "2026-12-01..2026-12-31"],
    ["7 хоног", "2026-12-01..2026-12-31"],
    ["үнэ 12.500₮", "2026-12-01..2026-12-31"],
    ["12.5% хөнгөлөлт", "2026-12-01..2026-12-31"],
    ["латте 2.5", "2026-12-01..2026-12-31"],
    ["өчигдөр ямар байсан", "2026-12-24..2026-12-24"],
    ["энэ долоо хоног", "2026-12-21..2026-12-25"],
    ["энэ сар", "2026-12-01..2026-12-31"],
    ["11 сар", "2026-11-01..2026-11-30"],
    ["2026.11", "2026-11-01..2026-11-30"],
    ["2026 он", "2026-01-01..2026-12-31"],
    ["Бизнес ямар байна?", "2026-12-01..2026-12-31"],
  ];
  for (const [q, want] of traps) check(JSON.stringify(q) + " -> " + want, () => assert.equal(span(q), want));
  check("«21-нд» uses the dashboard month (November)", () => assert.equal(span("21-нд", "2026-11-01", "2026-11-30"), "2026-11-21..2026-11-21"));
  check("«28-нд» without dashboard: most recent, not future", () => assert.equal(span("28-нд", null, null), "2026-11-28..2026-11-28"));
  check("hasNamedPeriod agrees on a single date", () => assert.equal(period.hasNamedPeriod("12.21 нд борлуулалт байна уу"), true));
  check("hasNamedPeriod stays false for «12 сар»", () => assert.equal(period.hasNamedPeriod("12 сар"), false));

  console.log("# routing");
  const routerMod = await load("src/ai/agents/router.agent.ts");
  const router = typeof routerMod.fastRoute === "function" ? routerMod : await baselineRouter(ROOT);
  const salary = "Ажилчдын цалин хэр байна?";
  console.log("info fastRoute(" + JSON.stringify(salary) + ") = " + String(router.fastRoute(salary)) + ", keywordFallback = " + router.keywordFallback(salary));

  // Sales stub: 1200 rows on 12-21 (forces paging), none on 12-22, sizes.
  const sales: any[] = [];
  let id = 1;
  for (let i = 0; i < 1100; i++) sales.push(salesRow(id++, "2026-12-21T04:00:00+08:00", "Americano", 1, 5000));
  sales.push(salesRow(id++, "2026-12-21T05:00:00+08:00", "Latte M", 3, 27000));
  sales.push(salesRow(id++, "2026-12-21T06:00:00+08:00", "Latte L", 2, 22000));
  sales.push(salesRow(id++, "2026-12-20T06:00:00+08:00", "Латте", 4, 32000));
  sales.push(salesRow(id++, "2026-12-21T23:30:00+08:00", "Croissant", 1, 6000));
  sales.push(salesRow(id++, "2026-12-22T00:30:00+08:00", "Americano", 9, 45000));
  sales.push(salesRow(id++, "2026-12-21T06:00:00+08:00", "Americano", 50, 1, "other-cafe"));
  const products = [{ client_id: CID, name: "Americano" }, { client_id: CID, name: "Latte M" }, { client_id: CID, name: "Latte L" }, { client_id: CID, name: "Латте" }, { client_id: CID, name: "Croissant" }];
  const learned = [{ client_id: CID, pos_name: "LATTE MED", official_product_name: "Latte M" }];

  const shifts = [
    { id: "s1", client_id: CID, character_role: "Сараа", start_time: "2026-12-20T01:00:00Z", end_time: "2026-12-20T12:00:00Z", is_active: false, pos_z_image_url: null, closing_checklist: [] },
    { id: "s2", client_id: CID, character_role: "Болд", start_time: "2026-12-21T00:30:00Z", end_time: null, is_active: false, pos_z_image_url: "stub-cafe/z/s2.jpg", closing_checklist: [{ counted_at: "2026-12-22T02:00:00Z" }] },
    { id: "s3", client_id: CID, character_role: "Дорж", start_time: "2026-12-23T01:00:00Z", end_time: null, is_active: true, pos_z_image_url: null, closing_checklist: [] },
  ];

  const salesLib = exists("src/lib/aiSalesLookup.ts") ? await load("src/lib/aiSalesLookup.ts") : null;
  const shiftLib = exists("src/lib/aiShiftLookup.ts") ? await load("src/lib/aiShiftLookup.ts") : null;

  console.log("# sales tool");
  if (!salesLib) console.log("skip action_get_sales (not in this code)");
  else {
    const db = stubDb({ sales_logs: sales, products, learned_menus: learned });
    const r = await salesLib.getSalesLookup(CID, { startDate: "2026-12-21", endDate: "2026-12-21" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, db);
    check("12-21 sales paged past 1000 rows, client scoped, UB day bounds", () => {
      assert.equal(r.ok, true);
      assert.equal(r.totals.rows, 1103);
      assert.equal(r.totals.quantity, 1106);
    });
    const none = await salesLib.getSalesLookup(CID, { startDate: "2026-12-22T00:00:00+08:00", endDate: "2026-12-22" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, stubDb({ sales_logs: sales.filter((s) => !String(s.date).startsWith("2026-12-22")), products, learned_menus: learned }));
    check("day with no sales names that date", () => { assert.equal(none.totals.rows, 0); assert.deepEqual(none.daysWithNoSales, ["2026-12-22"]); assert.match(none.message, /2026-12-22/); });
    const range = await salesLib.getSalesLookup(CID, { startDate: "2026-12-20", endDate: "2026-12-23", groupBy: "day" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, db);
    check("range lists days with no sales", () => assert.deepEqual(range.daysWithNoSales, ["2026-12-23"]));
    const sizeM = await salesLib.getSalesLookup(CID, { startDate: "2026-12-21", endDate: "2026-12-21", product: "latte m" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, db);
    check("«latte m» matches only Latte M (plus learned POS name)", () => { assert.equal(sizeM.totals.quantity, 3); assert.deepEqual(sizeM.matchedProducts, ["Latte M"]); });
    const learnedHit = await salesLib.getSalesLookup(CID, { startDate: "2026-12-21", product: "latte med" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, db);
    check("learned_menus «LATTE MED» -> Latte M", () => assert.deepEqual(learnedHit.matchedProducts, ["Latte M"]));
    const amb = await salesLib.getSalesLookup(CID, { startDate: "2026-12-21", product: "latte" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, db);
    check("«latte» with Latte M and Latte L is ambiguous or exact, never mixed silently", () => {
      // «Латте» is the same word in Cyrillic; sizes must not be merged into it.
      assert.ok(amb.match === "ambiguous" || (amb.matchedProducts && amb.matchedProducts.length === 1 && amb.matchedProducts[0] === "Латте"));
      if (amb.matchedProducts) assert.equal(amb.totals.quantity, 0);
    });
    const failed = await salesLib.getSalesLookup(CID, { startDate: "2026-12-21" }, { startDay: "2026-12-25", endDay: "2026-12-25" }, stubDb({ sales_logs: sales }, { failTables: ["sales_logs"] }));
    check("failed query returns an explicit error, not no data", () => { assert.equal(failed.ok, false); assert.match(failed.error, /татах чадсангүй|татах|чадсангүй/); });
  }

  console.log("# shift tool");
  if (!shiftLib) console.log("skip shift lookup (not in this code)");
  else {
    const db = stubDb({ shifts, sales_logs: sales });
    const cur = await shiftLib.getShiftLookup(CID, {}, { today: "2026-12-25" }, db);
    check("no date: every open shift plus latest closed", () => {
      assert.equal(cur.ok, true);
      assert.equal(cur.openShifts.length, 1);
      assert.equal(cur.openShifts[0].openedBy, "Дорж");
      assert.equal(cur.openShifts[0].openSinceEarlierDay, true);
      assert.ok(cur.shifts.some((s: any) => s.openedBy === "Болд" && s.status === "closed"));
    });
    const day = await shiftLib.getShiftLookup(CID, { startDate: "2026-12-21", endDate: "2026-12-21" }, { today: "2026-12-25" }, db);
    check("12-21 shifts: who opened, missing finish time, Z photo, sales saved", () => {
      const b = day.shifts.find((s: any) => s.openedBy === "Болд");
      assert.ok(b, "Болд shift missing");
      assert.equal(b.missingFinishTime, true);
      assert.equal(b.hasZPhoto, true);
      assert.equal(b.salesSaved, true);
      assert.match(b.start, /^2026-12-21 08:30$/);
    });
    const empty = await shiftLib.getShiftLookup(CID, { startDate: "2026-12-18", endDate: "2026-12-18" }, { today: "2026-12-25" }, db);
    check("day with no shifts names that date", () => { assert.equal(empty.shifts.length, 0); assert.match(empty.message, /2026-12-18/); });
    const bad = await shiftLib.getShiftLookup(CID, {}, { today: "2026-12-25" }, stubDb({ shifts }, { failTables: ["shifts"] }));
    check("failed shift query returns an explicit error", () => { assert.equal(bad.ok, false); assert.match(bad.error, /чадсангүй/); });
  }

  console.log("# tool reach and factsFirst (source check)");
  const net = readFileSync(path.join(ROOT, "src/ai/tools/skills.network.ts"), "utf8");
  const cfo = readFileSync(path.join(ROOT, "src/ai/agents/cfo.agent.ts"), "utf8");
  for (const agent of ["cfo", "coo", "hr"]) {
    const block = net.slice(net.indexOf("export const " + agent + "Skills"));
    const body = block.slice(0, block.indexOf(");"));
    const hasSales = body.includes("financeDefs") || body.includes("salesLookupDefs");
    const hasShift = body.includes("operationsDefs") || body.includes("shiftLookupDefs");
    check(agent.toUpperCase() + " can reach action_get_sales and the shift tool", () => { assert.ok(hasSales, "no sales tool"); assert.ok(hasShift, "no shift tool"); });
  }
  check("factsFirst does not switch tools off for a sales-on-a-date question", () => assert.match(cfo, /!dayLookup &&/));
  check("CFO keeps valid model dates", () => assert.doesNotMatch(cfo, /startDate: ubDayStartIso\(overviewPeriod\.startDay\)/));
  const kiosk = readFileSync(path.join(ROOT, "src/app/api/kiosk-ai/route.ts"), "utf8");
  check("kiosk barista path does not call the owner router", () => {
    const ownerGate = kiosk.indexOf("if (isOwner)");
    const route = kiosk.indexOf("routeAiRequest(agentContext");
    assert.ok(ownerGate >= 0 && route > ownerGate);
    assert.equal(kiosk.split("routeAiRequest(").length - 1, 1);
  });

  console.log("# owner questions (scripts/ai-owner-questions.json)");
  const set = JSON.parse(readFileSync(path.join(process.cwd(), "scripts/ai-owner-questions.json"), "utf8"));
  const opex = await load("src/lib/opexAnswer.ts");
  const fin = await load("src/lib/financeSummaryAnswer.ts");
  const skills = await load("src/ai/tools/skills.network.ts");
  const rows: string[] = [];
  for (const item of set.questions) {
    const text = item.previous ? item.question : item.question;
    const p = period.resolveOverviewPeriod(text, set.dashboard.start, set.dashboard.end, NOW);
    const dates = p.startDay + ".." + p.endDay;
    const wantDates = item.expectedDates ? item.expectedDates.join("..") : null;
    const dateOk = wantDates ? dates === wantDates : true;
    let route = "direct: none";
    if (opex.isOpexQuestion(text)) route = "direct: OPEX answer";
    else if (fin.isFinanceSummaryQuestion(text)) route = "direct: finance summary";
    else {
      const fast = router.fastRoute(text);
      route = fast ? fast : "classifier";
      if (route === "GENERAL" && exists("src/lib/aiQuestionKind.ts")) {
        const kind = await load("src/lib/aiQuestionKind.ts");
        if (kind.isSalesLookupQuestion(text) || kind.isShiftLookupQuestion(text)) route = kind.isShiftLookupQuestion(text) ? "HR" : "CFO";
      }
    }
    const agentTools: Record<string, string[]> = {
      CFO: skills.cfoSkills.map((t: any) => t.name),
      COO: skills.cooSkills.map((t: any) => t.name),
      HR: skills.hrSkills.map((t: any) => t.name),
    };
    let tool = "—";
    if (item.expectedTool) {
      if (route === "classifier") tool = "needs development";
      else if (agentTools[route]) tool = agentTools[route].includes(item.expectedTool) ? "reachable" : "missing";
      else tool = "n/a";
    }
    const dateCell = wantDates ? (dateOk ? "ok " + dates : "wrong " + dates) : (p.source === "named" ? "named " + dates : "no date");
    rows.push([item.id, item.question, route, dateCell, tool, "needs development"].join(" | "));
  }
  console.log("id | question | route (no model) | dates | expected tool | answer text");
  for (const r of rows) console.log(r);

  console.log(failures ? "\n" + failures + " check(s) failed" : "\nall checks passed");
  if (failures) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
