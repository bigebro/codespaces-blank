// Run: JITI_ALIAS={"@":"$PWD/src"} jiti scripts/check-profit-lock.ts
import assert from "node:assert/strict";
import { formatFinanceSummaryAnswer } from "../src/lib/financeSummaryAnswer";
import { profitFactLine } from "../src/lib/dashboardFactsBlock";
import { buildInstantReport } from "../src/lib/profitLock";

const label = "Энэ сар (2026-12-01 – 2026-12-24)";

function data(fin: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    financial_ladder: {
      revenue: 1000000,
      est_cogs: 300000,
      actual_cogs: 300000,
      theo_cogs: 290000,
      unverified_theo: 0,
      gross_profit: 700000,
      gross_margin: "70.00%",
      opex: 200000,
      ebit: 500000,
      tax: 10000,
      tax_pct: 1,
      net_profit: 490000,
      net_margin: "49.00%",
      has_unmapped_recipes: false,
      unmatched_sales_names: [],
      unmatched_sales_count: 0,
      unmapped_recipes_count: 0,
      ...fin,
    },
    tax_summary: { tax_mode: "Хялбаршуулсан 1%", active_tax_amount: 10000 },
    data_trust: { verified: 5, total: 5 },
    total_waste_loss: 0,
    efficiency: "90%",
    top_wasters: [],
    ...extra,
  };
}

const complete = data({});
const missingRecipe = data({
  est_cogs: 120000,
  gross_profit: 880000,
  gross_margin: "88.00%",
  ebit: 680000,
  net_profit: 670000,
  has_unmapped_recipes: true,
  unmatched_sales_names: ["Латте L", "Мокка", "Круассан", "Раф", "Матча"],
  unmatched_sales_count: 5,
  unmapped_recipes_count: 5,
});
const zeroCost = data({ est_cogs: 0, actual_cogs: 0, gross_profit: 1000000, ebit: 800000, net_profit: 790000 });
const zeroOpex = data({ opex: 0, ebit: 700000, net_profit: 690000 });
const noSales = data({ revenue: 0, est_cogs: 0, actual_cogs: 0, gross_profit: 0, opex: 0, ebit: 0, tax: 0, net_profit: 0, gross_margin: "0%", net_margin: "0%", theo_cogs: 0 }, { tax_summary: { tax_mode: "", active_tax_amount: 0 } });

const chat = (d: any) => formatFinanceSummaryAnswer(d, label);
const report = (d: any) => buildInstantReport(d, "cafe");
const facts = (d: any) => profitFactLine(d.financial_ladder);

// Бүрэн өгөгдөл: өнөөдрийнхтэй яг ижил.
assert.equal(
  chat(complete),
  [
    label,
    "",
    "Санхүүгийн товч (Санхүүгийн Самбартай ижил):",
    "- Орлого: 1,000,000 ₮",
    "- Борлуулсан бүтээгдэхүүний өртөг: 300,000 ₮",
    "- Бохир ашиг: 700,000 ₮",
    "- Үйл ажиллагааны зардал (OPEX): 200,000 ₮",
    "- Татварын өмнөх ашиг: 500,000 ₮",
    "- Татвар (Хялбаршуулсан 1%): 10,000 ₮",
    "- Цэвэр ашиг: 490,000 ₮",
  ].join("\n"),
);
assert.equal(
  report(complete),
  `**САНХҮҮГИЙН ТАЙЛАН (cafe):**\n\n` +
    `• **Нийт орлого:** 1,000,000 ₮\n` +
    `• **Бодит COGS:** 300,000 ₮ *(Онол: 290,000 ₮)*\n` +
    `• **Бохир ашиг:** 70.00%\n` +
    `• **OPEX зардал:** 200,000 ₮\n` +
    `• **EBIT (Татварын өмнөх):** 500,000 ₮\n` +
    `• **Татвар (1%):** 10,000 ₮\n` +
    `• **ЦЭВЭР АШИГ:** 490,000 ₮ *(49.00%)*\n\n` +
    `**Бодит алдагдал (Waste):** 0 ₮\n` +
    `**Бүтээмж:** 90%\n\n` +
    `**ТОП ХАЯГДАЛ:**\n` +
    `• Бүртгэгдсэн хаягдал байхгүй.` +
    `\n\n*Та санхүү, хаягдал, үнийн бодлогын талаар ямар ч асуултаа шууд асууж болно.*`,
);
assert.equal(
  facts(complete),
  "Бохир ашиг: 700,000 ₮; OPEX: 200,000 ₮; Татварын өмнөх ашиг: 500,000 ₮; Татвар (1%): 10,000 ₮; Цэвэр ашиг (татварын дараа, санхүүгийн табтай ижил): 490,000 ₮",
);

// Жоргүй зарагдсан цэс: Санхүүгийн табын түгжээ.
for (const [name, text] of [["chat", chat(missingRecipe)], ["report", report(missingRecipe)], ["facts", facts(missingRecipe)]] as const) {
  assert.doesNotMatch(text, /670,000/, `${name}: locked net profit must not show`);
  assert.doesNotMatch(text, /880,000|88\.00%/, `${name}: locked gross profit must not show`);
  assert.match(text, /Латте L, Мокка, Круассан болон бусад 2/, `${name}: names missing recipes`);
  if (name !== "facts") assert.match(text, /Орлого|Нийт орлого/, `${name}: revenue still shows`);
}
assert.match(chat(missingRecipe), /- Цэвэр ашиг: —/);
assert.match(chat(missingRecipe), /- Бохир ашиг: —/);
assert.match(chat(missingRecipe), /- Орлого: 1,000,000 ₮/);
assert.match(report(missingRecipe), /\*\*ЦЭВЭР АШИГ:\*\* —/);
assert.match(report(missingRecipe), /\*\*Бохир ашиг:\*\* —/);
assert.match(report(missingRecipe), /\*\*Нийт орлого:\*\* 1,000,000 ₮/);
assert.match(facts(missingRecipe), /Цэвэр ашиг \(татварын дараа, санхүүгийн табтай ижил\): —/);

// Борлуулалттай ч орцын өртөг 0.
for (const [name, text] of [["chat", chat(zeroCost)], ["report", report(zeroCost)], ["facts", facts(zeroCost)]] as const) {
  assert.doesNotMatch(text, /790,000/, `${name}: zero-cost net profit must not show`);
  assert.match(text, /орцын өртөг 0 ₮/, `${name}: says cost is 0`);
}
assert.match(chat(zeroCost), /- Цэвэр ашиг: —/);
assert.match(chat(zeroCost), /- Бохир ашиг: —/);

// Урсгал зардал 0: эцсийн цэвэр ашиг гэж харуулахгүй.
for (const [name, text] of [["chat", chat(zeroOpex)], ["report", report(zeroOpex)], ["facts", facts(zeroOpex)]] as const) {
  assert.match(text, /Урсгал зардал ороогүй — цэвэр ашиг бүрэн бус/, `${name}: opex missing note`);
  assert.match(text, /~690,000 ₮/, `${name}: net profit marked approximate`);
}
assert.match(chat(zeroOpex), /- Бохир ашиг: 700,000 ₮/);

// Борлуулалтгүй: өнөөдрийнхтэй ижил.
assert.match(chat(noSales), /- Цэвэр ашиг: 0 ₮$/);
assert.doesNotMatch(chat(noSales), /ороогүй|жоргүй|өртөг 0/);
assert.match(report(noSales), /\*\*ЦЭВЭР АШИГ:\*\* 0 ₮ \*\(0%\)\*\n\n/);
assert.doesNotMatch(report(noSales), /ороогүй|жоргүй/);

console.log("profit lock checks passed");

async function moreChecks() {
  const { applyProfitLockToToolPnl } = await import("../src/lib/profitLock");
  const { evaluateMenuItemEconomics } = await import("../src/core/synapses/menu.synapse");

  // 1. Profit-based tax: hidden when cost is missing, marked ~ when only OPEX is missing.
  const profitTax = { tax_pct: 10, tax_mode: "standard_10pct", tax_label: "x (ashgaas)", tax: 68000 };
  const lockedProfitTax = data({ ...missingRecipe.financial_ladder, ...profitTax });
  const zeroCostProfitTax = data({ ...zeroCost.financial_ladder, ...profitTax });
  const opexProfitTax = data({ ...zeroOpex.financial_ladder, ...profitTax, tax: 70000 });
  for (const d of [lockedProfitTax, zeroCostProfitTax]) {
    assert.match(chat(d), /- Татвар[^\n]*: —/);
    assert.match(report(d), /\*\*Татвар \(10%\):\*\* —/);
    assert.match(facts(d), /Татвар \(10%\): —/);
    assert.doesNotMatch(chat(d) + report(d) + facts(d), /68,000/);
  }
  assert.match(chat(opexProfitTax), /- Татварын өмнөх ашиг: ~/);
  assert.match(chat(opexProfitTax), /- Татвар[^\n]*: ~/);
  assert.match(report(opexProfitTax), /\*\*EBIT \(Татварын өмнөх\):\*\* ~/);
  assert.match(report(opexProfitTax), /\*\*Татвар \(10%\):\*\* ~/);
  assert.match(facts(opexProfitTax), /Татварын өмнөх ашиг: ~/);
  assert.match(facts(opexProfitTax), /Татвар \(10%\): ~/);

  // Revenue-based 1% tax is known, so it stays.
  for (const d of [missingRecipe, zeroCost, zeroOpex]) {
    assert.match(chat(d), /- Татвар[^\n]*: 10,000 ₮/);
    assert.match(report(d), /\*\*Татвар \(1%\):\*\* 10,000 ₮/);
    assert.match(facts(d), /Татвар \(1%\): 10,000 ₮/);
  }
  assert.match(chat(zeroOpex), /- Татварын өмнөх ашиг: ~/);

  // 2. AI tool: only hidden/marked fields change.
  const toolPnl = {
    revenue: 1000000,
    grossProfit: 700000,
    grossMarginPct: 70,
    opex: 0,
    ebit: 700000,
    netProfit: 690000,
    netMarginPct: 69,
    taxSummary: { taxMode: "x", simplifiedTax1Pct: 10000, standardTax10Pct: 70000, activeTaxAmount: 70000, estimatedVat10Pct: 0 },
  };
  const opexTool = applyProfitLockToToolPnl(toolPnl, zeroOpex.financial_ladder);
  assert.equal(typeof opexTool.grossMarginPct, "number");
  assert.equal(opexTool.grossMarginPct, 70);
  assert.equal(typeof opexTool.ebit, "number");
  assert.equal(opexTool.grossProfit, 700000);
  assert.equal(opexTool.netProfit, null);
  assert.equal(opexTool.netProfitDisplay, "~690,000 ₮");
  assert.equal(opexTool.ebitDisplay, "~700,000 ₮");
  assert.equal(opexTool.taxDisplay, undefined);
  assert.equal(opexTool.profit_locked, true);
  const opexProfitTaxTool = applyProfitLockToToolPnl(toolPnl, opexProfitTax.financial_ladder);
  assert.equal(opexProfitTaxTool.taxDisplay, "~70,000 ₮");
  assert.equal(opexProfitTaxTool.taxSummary.activeTaxAmount, 70000);

  const lockedTool = applyProfitLockToToolPnl({ ...toolPnl, grossProfit: 880000 }, lockedProfitTax.financial_ladder);
  assert.equal(lockedTool.netProfit, null);
  assert.equal(lockedTool.grossProfit, null);
  assert.equal(lockedTool.ebit, null);
  assert.equal(lockedTool.taxSummary.activeTaxAmount, null);
  assert.equal(lockedTool.taxSummary.standardTax10Pct, null);
  assert.match(String(lockedTool.profit_note), /Латте L, Мокка, Круассан болон бусад 2/);
  const lockedRevenueTaxTool = applyProfitLockToToolPnl(toolPnl, missingRecipe.financial_ladder);
  assert.equal(lockedRevenueTaxTool.taxSummary.activeTaxAmount, 70000);
  assert.equal(lockedRevenueTaxTool.taxSummary.standardTax10Pct, null);
  assert.equal(applyProfitLockToToolPnl(toolPnl, complete.financial_ladder), toolPnl);

  // 3. Dashboard read failed.
  const fallback = applyProfitLockToToolPnl(toolPnl, null);
  assert.equal(fallback.netProfit, null);
  assert.equal(fallback.grossProfit, null);
  assert.equal(fallback.ebit, null);
  assert.equal(fallback.taxSummary.activeTaxAmount, null);
  assert.equal(fallback.profit_locked, true);
  assert.match(String(fallback.profit_note), /татаж чадсангүй/);

  // 4. Menu item without recipe.
  const menu = evaluateMenuItemEconomics(
    [
      { id: "1", name: "Латте", category: "HOT_BEVERAGE", selling_price: 8000 },
      { id: "2", name: "Раф", category: "HOT_BEVERAGE", selling_price: 9000 },
    ],
    [{ product_name: "Латте", ingredient_id: "milk", amount: 200 }],
    [{ id: "milk", name: "Сүү", unit: "мл", unit_price: 5 }],
    { "латте": 10, "раф": 4 },
    {},
  );
  const latte = menu.menuPerformance.find((m) => m.name === "Латте")!;
  const raf = menu.menuPerformance.find((m) => m.name === "Раф")!;
  assert.equal(latte.hasRecipe, true);
  assert.equal(latte.grossProfit, 70000);
  assert.equal(raf.hasRecipe, false);
  assert.equal(raf.grossProfit, null);
  assert.equal(raf.grossMarginPct, null);
  assert.equal(raf.costPerCup, null);
  assert.equal(menu.marginAlerts.length, 0);
  // Tax basis on development and main labels.
  const { taxIsProfitBased } = await import("../src/lib/profitLock");
  assert.equal(taxIsProfitBased({ tax_mode: "simplified_1pct", tax_pct: 1, tax_label: "1% (орлогоос)" }), false);
  assert.equal(taxIsProfitBased({ tax_mode: "auto", tax_pct: 1, tax_label: "Хялбаршуулсан 1% + НӨАТ 10%" }), false);
  assert.equal(taxIsProfitBased({ tax_mode: "profit_1", tax_pct: 1, tax_label: "1% (ашгаас)" }), true);
  assert.equal(taxIsProfitBased({ tax_mode: "auto", tax_pct: 1, tax_label: "1% (ашгаас)" }), true);
  assert.equal(taxIsProfitBased({ tax_mode: "auto", tax_pct: 10, tax_label: "Энгийн 10% (ашгаас + НӨАТ)" }), true);
  const mainProfit1 = data({ ...missingRecipe.financial_ladder, tax_mode: "profit_1", tax_pct: 1, tax_label: "1% (ашгаас)", tax: 6800 });
  assert.match(chat(mainProfit1), /- Татвар[^\n]*: —/);
  console.log("profit lock review checks passed");
}

await moreChecks();
