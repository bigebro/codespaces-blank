// Run: JITI_ALIAS={"@":"$PWD/src"} npx jiti scripts/check-tax-surfaces.ts
// Нэг ижил хугацааг (орлого 1,100,000, est_cogs 300,000, actual_cogs 200,000, OPEX 200,000) татварын бүх хадгалсан
// горимоор бодит функцүүдээр гаргаж шалгана: resolveCafeTax (Санхүү, «Товч тайлан»-гийн эх үүсвэр),
// formatFinanceSummaryAnswer (AI чат), exportAuditExcel (Excel).
// Санхүүгийн таб, «Товч тайлан», analytics.ts нь React/DB тул ажиллуулахгүй: тэдгээрийн уншдаг financial_ladder талбарыг
// analytics.ts-ийн томьёогоор (мөр 1383-1388) бүрдүүлж, гараар бодсон хүлээгдэж буй утгатай тулгана.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { resolveCafeTax, splitTaxMode, joinTaxMode, normalizeTaxMode, type CitKind } from "../src/lib/taxMode";
import { formatFinanceSummaryAnswer } from "../src/lib/financeSummaryAnswer";
import { exportAuditExcel } from "../src/lib/exportAudit";

const revenue = 1100000;
const estCogs = 300000;
const actualCogs = 200000;
const opex = 200000;

// Гараар бодсон: НӨАТ-гүй бол цэвэр орлого 1,100,000, бохир ашиг 800,000, EBIT 600,000.
// НӨАТ-тай бол цэвэр орлого round(1,100,000/1.1) = 1,000,000, НӨАТ 100,000, бохир ашиг 700,000, EBIT 500,000.
type Exp = { vat: boolean; net: number; vatAmt: number; gross: number; ebit: number; tax: number; netProfit: number; label: string; chatTax: string };
const expected: Record<string, Exp> = {
  profit_1:            { vat: false, net: 1100000, vatAmt: 0, gross: 800000, ebit: 600000, tax: 6000,  netProfit: 594000, label: "1% (ашгаас)", chatTax: "1% (ашгаас)" },
  simplified_1pct:     { vat: false, net: 1100000, vatAmt: 0, gross: 800000, ebit: 600000, tax: 11000, netProfit: 589000, label: "1% (орлогоос)", chatTax: "1% (орлогоос)" },
  profit_10:           { vat: false, net: 1100000, vatAmt: 0, gross: 800000, ebit: 600000, tax: 60000, netProfit: 540000, label: "10% (ашгаас)", chatTax: "10% (ашгаас)" },
  none:                { vat: false, net: 1100000, vatAmt: 0, gross: 800000, ebit: 600000, tax: 0,     netProfit: 600000, label: "Татваргүй (0%)", chatTax: "Татваргүй (0%)" },
  auto:                { vat: false, net: 1100000, vatAmt: 0, gross: 800000, ebit: 600000, tax: 6000,  netProfit: 594000, label: "1% (ашгаас)", chatTax: "1% (ашгаас)" },
  profit_1_vat:        { vat: true,  net: 1000000, vatAmt: 100000, gross: 700000, ebit: 500000, tax: 5000,  netProfit: 495000, label: "НӨАТ 10% + 1% (ашгаас)", chatTax: "НӨАТ 10% + 1% (ашгаас)" },
  standard_10pct:      { vat: true,  net: 1000000, vatAmt: 100000, gross: 700000, ebit: 500000, tax: 50000, netProfit: 450000, label: "НӨАТ 10% + 10% (ашгаас)", chatTax: "НӨАТ 10% + 10% (ашгаас)" },
  auto_vat:            { vat: true,  net: 1000000, vatAmt: 100000, gross: 700000, ebit: 500000, tax: 5000,  netProfit: 495000, label: "НӨАТ 10% + 1% (ашгаас)", chatTax: "НӨАТ 10% + 1% (ашгаас)" },
  simplified_1pct_vat: { vat: true,  net: 1000000, vatAmt: 100000, gross: 700000, ebit: 500000, tax: 10000, netProfit: 490000, label: "НӨАТ 10% + 1% (орлогоос)", chatTax: "НӨАТ 10% + 1% (орлогоос)" },
};

function period(mode: string | null, missing = false) {
  const t = resolveCafeTax({ mode, totalRevenue: revenue, annualizedRevenue: revenue * 12, costs: estCogs + opex, asOfDate: "2026-12-20" });
  // analytics.ts 1383-1388: estimatedCogs = verifiedActual + unverifiedTheo, gross = netRevenue - estimatedCogs.
  const gross = t.netRevenue - estCogs;
  const ebit = t.netRevenue - estCogs - opex;
  const netProfit = Math.round(ebit - t.activeTaxAmount);
  const fin = {
    revenue, net_revenue: t.netRevenue, actual_cogs: actualCogs, theo_cogs: actualCogs, unverified_theo: estCogs - actualCogs,
    est_cogs: estCogs, gross_profit: gross, gross_margin: ((gross / t.netRevenue) * 100).toFixed(2) + "%",
    opex, ebit, tax: t.activeTaxAmount, tax_pct: t.activeTaxPct, tax_mode: t.mode, tax_label: t.label,
    estimated_vat_10pct: t.estimatedVat10Pct, net_profit: netProfit, net_margin: ((netProfit / t.netRevenue) * 100).toFixed(2) + "%",
    has_unmapped_recipes: missing, unmatched_sales_names: missing ? ["Латте L"] : [], unmatched_sales_count: missing ? 1 : 0, unmapped_recipes_count: missing ? 1 : 0,
  };
  const tax = { tax_mode: t.label, simplified_1pct: t.simplifiedTax1Pct, standard_10pct: t.standardTax10Pct, active_tax_amount: t.activeTaxAmount, active_tax_pct: t.activeTaxPct, estimated_vat_10pct: t.estimatedVat10Pct };
  return { t, data: { financial_ladder: fin, tax_summary: tax, data_trust: { verified: 5, total: 5 } } };
}

let captured: any = null;
(XLSX as any).writeFile = (wb: any) => { captured = wb; };
function excelRows(data: any): any[][] {
  captured = null;
  exportAuditExcel(data, "test", "2026-12-01", "2026-12-20");
  return XLSX.utils.sheet_to_json(captured.Sheets["Орлого_Үр_Дүн"], { header: 1 });
}
const row = (rows: any[][], prefix: string) => {
  const r = rows.find((x) => String(x[0] ?? "").startsWith(prefix));
  assert.ok(r, "Excel row missing: " + prefix);
  return r!;
};
const mnt = (n: number) => n.toLocaleString("en-US") + " ₮";
const chatLine = (text: string, prefix: string) => {
  const l = text.split("\n").find((x) => x.startsWith(prefix));
  assert.ok(l, "chat line missing: " + prefix);
  return l!.slice(prefix.length).trim();
};

let checks = 0;
for (const [saved, e] of Object.entries(expected)) {
  const { t, data } = period(saved);
  const fin = data.financial_ladder;
  // Санхүү / «Товч тайлан» уншдаг талбарууд
  assert.equal(t.chargesVat, e.vat, saved + " vat");
  assert.equal(fin.net_revenue, e.net, saved + " net revenue");
  assert.equal(fin.estimated_vat_10pct, e.vatAmt, saved + " vat amount");
  assert.equal(fin.gross_profit, e.gross, saved + " gross");
  assert.equal(fin.ebit, e.ebit, saved + " ebit");
  assert.equal(fin.tax, e.tax, saved + " tax");
  assert.equal(fin.net_profit, e.netProfit, saved + " net profit");
  assert.equal(fin.tax_label, e.label, saved + " label");
  // «Товч тайлан»: Нийт ашиг = gross_profit, цэвэр ашгийн доорх тайлбар = tax_label (OwnerSummary.tsx 311, 318)
  assert.equal(fin.gross_profit, e.gross);
  assert.equal(fin.tax_label, e.label);

  // AI чат
  const chat = formatFinanceSummaryAnswer(data, "Хугацаа");
  assert.equal(chatLine(chat, "- Орлого:"), mnt(revenue), saved + " chat revenue");
  assert.equal(chatLine(chat, "- Бохир ашиг:"), mnt(e.gross), saved + " chat gross");
  assert.equal(chatLine(chat, "- Татварын өмнөх ашиг:"), mnt(e.ebit), saved + " chat ebit");
  const taxLine = chat.split("\n").find((x) => x.startsWith("- Татвар (") || x.startsWith("- Татвар:"))!;
  assert.equal(taxLine, "- Татвар (" + e.chatTax + "): " + mnt(e.tax), saved + " chat tax line");
  assert.equal(chatLine(chat, "- Цэвэр ашиг:"), mnt(e.netProfit), saved + " chat net");

  // Excel
  const rows = excelRows(data);
  assert.equal(row(rows, "1. Нийт борлуулалтын орлого")[1], revenue.toLocaleString() + " ₮", saved + " excel revenue");
  assert.equal(
    row(rows, "1. Нийт борлуулалтын орлого")[0],
    e.vat ? "1. Нийт борлуулалтын орлого (ПОС, НӨАТ-тай дүн)" : "1. Нийт борлуулалтын орлого (ПОС, НӨАТ-гүй дүн)",
    saved + " excel revenue label",
  );
  assert.equal(row(rows, "2. Тооцоолсон НӨАТ")[1], e.vatAmt.toLocaleString() + " ₮", saved + " excel vat");
  assert.equal(row(rows, "3. ")[0], "3. " + e.label, saved + " excel tax label");
  assert.equal(row(rows, "3. ")[1], e.tax.toLocaleString() + " ₮", saved + " excel tax");
  assert.equal(row(rows, "I. ")[1], e.net.toLocaleString() + " ₮", saved + " excel net revenue");
  assert.equal(row(rows, "II. ")[1], estCogs.toLocaleString() + " ₮", saved + " excel cogs = est_cogs");
  assert.equal(row(rows, "III. ")[1], e.gross.toLocaleString() + " ₮", saved + " excel gross = Finance gross");
  assert.equal(row(rows, "V. ")[1], e.ebit.toLocaleString() + " ₮", saved + " excel ebit");
  assert.equal(row(rows, "VI. ")[1], e.tax.toLocaleString() + " ₮", saved + " excel tax VI");
  assert.equal(row(rows, "VII. ")[1], e.netProfit.toLocaleString() + " ₮", saved + " excel net profit");
  // Мөрүүд хоорондоо нийцэх: цэвэр орлого − өртөг = бохир ашиг
  assert.equal(e.net - estCogs, e.gross);
  checks++;
}
// Хоёр 1% нь чатад өөр өөр уншигдана.
assert.notEqual(expected.profit_1.chatTax, expected.simplified_1pct.chatTax);

// Хоосон, танигдахгүй утга = auto
for (const m of [null, "", "garbage"]) {
  assert.equal(normalizeTaxMode(m), "auto");
  assert.equal(resolveCafeTax({ mode: m, totalRevenue: revenue, annualizedRevenue: revenue * 12, costs: estCogs + opex }).activeTaxAmount, 6000);
}

// Өртөг дутуу (жоргүй цэс): Excel нь чаттай ижил «—». Орлогоос бодсон 1% хэвээр.
for (const saved of Object.keys(expected)) {
  const { data } = period(saved, true);
  const profitBased = !["simplified_1pct", "simplified_1pct_vat", "none"].includes(saved);
  const chat = formatFinanceSummaryAnswer(data, "Хугацаа");
  const rows = excelRows(data);
  assert.equal(chatLine(chat, "- Бохир ашиг:"), "—", saved + " chat gross locked");
  assert.equal(chatLine(chat, "- Цэвэр ашиг:"), "—", saved + " chat net locked");
  assert.equal(row(rows, "III. ")[1], "—", saved + " excel gross locked");
  assert.equal(row(rows, "V. ")[1], "—", saved + " excel ebit locked");
  assert.equal(row(rows, "VII. ")[1], "—", saved + " excel net locked");
  const chatTax = chat.split("\n").find((x) => x.startsWith("- Татвар (") || x.startsWith("- Татвар:"))!.split(": ").pop();
  if (profitBased) {
    assert.equal(chatTax, "—", saved + " chat profit tax locked");
    assert.equal(row(rows, "VI. ")[1], "—", saved + " excel profit tax locked");
    assert.equal(row(rows, "3. ")[1], "—", saved + " excel profit tax line 3 locked");
  } else {
    assert.equal(chatTax, mnt(expected[saved].tax), saved + " chat revenue tax kept");
    assert.equal(row(rows, "VI. ")[1], expected[saved].tax.toLocaleString() + " ₮", saved + " excel revenue tax kept");
  }
  checks++;
}

// Шилжүүлэгчийн хослолууд: НӨАТ × орлогын татвар бүр хадгалах утгатай (Тийм + 0%-иас бусад), буцаагаад ижил хослол гарна.
const table: Record<string, Record<string, string>> = {
  false: { profit_1: "profit_1", rev_1: "simplified_1pct", profit_10: "profit_10", none: "none", auto: "auto" },
  true: { profit_1: "profit_1_vat", rev_1: "simplified_1pct_vat", profit_10: "standard_10pct", none: "none", auto: "auto_vat" },
};
for (const vat of [false, true]) {
  for (const cit of ["profit_1", "rev_1", "profit_10", "none", "auto"] as CitKind[]) {
    const joined = joinTaxMode(vat, cit);
    assert.equal(joined, table[String(vat)][cit], "join " + vat + " " + cit);
    const back = splitTaxMode(joined);
    if (cit === "none" && vat) {
      // Хадгалах утга байхгүй: UI энэ хослолыг идэвхгүй болгоно.
      assert.deepEqual(back, { vat: false, cit: "none" });
    } else {
      assert.deepEqual(back, { vat, cit }, "split " + joined);
    }
  }
}
assert.deepEqual(splitTaxMode("simplified_1pct_vat"), { vat: true, cit: "rev_1" });

// TaxModeSwitch.tsx нь JSX тул энд ажиллуулахгүй: сонголт солих дүрмийг эх кодоос шалгана.
const sw = readFileSync(new URL("../src/features/finance/TaxModeSwitch.tsx", import.meta.url), "utf8");
assert.ok(sw.includes("return saveMode(joinTaxMode(nextVat, cit));"), "VAT change keeps the income tax choice");
assert.ok(!/nextVat && cit === "rev_1"/.test(sw), "VAT change no longer turns 1% of revenue into 1% of profit");
assert.ok(!/cit === "none" \|\|/.test(sw), "VAT change no longer turns 0% into 1% of profit");
assert.ok(sw.includes('joinTaxMode(nextCit === "none" ? false : vat, nextCit)'), "income tax change keeps VAT");
assert.ok(sw.includes('const vatYesBlocked = cit === "none";'), "VAT Yes disabled while 0% is chosen");
assert.ok(sw.includes("const noneBlocked = vat;"), "0% disabled while VAT is Yes");
assert.ok(sw.includes("НӨАТ төлөгчөөр бүртгэлтэй бол «Тийм (10%)», бүртгэлгүй бол «Үгүй» сонгоно уу. Бүртгэлтэй кафе «Үгүй» сонговол НӨАТ ашигт орж, ашиг бодитоос их харагдана."), "VAT hint");

console.log("tax surfaces checks passed (" + checks + " mode cases)");
