import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateMatchScore, evaluateSaleItem } from "../src/lib/autoReconcile";
import { aliasCrossesSizes, findRecipeNameMatch, sameDrinkSize } from "../src/lib/drinkSize";
import { recipeUsageEvents } from "../src/lib/betweenCounts";
import { matchProduct } from "../src/lib/zReport";

let passed = 0;
function check(label: string, fn: () => void) {
  fn();
  passed++;
  console.log("ok  " + label);
}
const MIN = 0.8;
const matches = (a: string, b: string) => calculateMatchScore(a, b) >= MIN;

// 1. Яг ижил нэр өмнө байгаа fuzzy нэрийг дийлнэ (жорын дарааллаас үл хамаарна).
check("exact name beats an earlier fuzzy name", () => {
  assert.equal(findRecipeNameMatch("Latte", ["Lattee", "Latte"], calculateMatchScore), "Latte");
  assert.equal(findRecipeNameMatch("Latte L", ["Latte L copy", "latte  l"], calculateMatchScore), "latte  l");
  assert.equal(findRecipeNameMatch("Latte L", ["Latte S", "Latte L"], calculateMatchScore), "Latte L");
  assert.equal(findRecipeNameMatch("Lattee", ["Latte S", "Latte"], calculateMatchScore), "Latte");
});

// 2. Өөр хэмжээ рүү fuzzy таарахгүй.
check("fuzzy never crosses S/M/L/XL", () => {
  for (const [a, b] of [["Latte L", "Latte S"], ["Latte (L)", "Latte (S)"], ["Latte-L", "Latte-S"], ["Iced Latte L", "Iced Latte S"],
    ["Latte L iced", "Latte S iced"], ["L Latte", "S Latte"], ["L Latte", "Latte S"], ["Latte XL", "Latte L"], ["Americano M", "Americano S"],
    ["Latte Large", "Latte Small"], ["Latte том", "Latte жижиг"], ["Латте Л", "Латте С"], ["Латте Л", "Латте М"], ["Мөстэй латте Л", "Мөстэй латте С"]]) {
    assert.equal(matches(a, b), false, a + " vs " + b);
  }
});
check("fuzzy never crosses ml/oz volumes", () => {
  for (const [a, b] of [["Cappuccino 350ml", "Cappuccino 250ml"], ["Cappuccino 350 ml", "Cappuccino 250 мл"], ["Latte 350", "Latte 250"],
    ["Beer 500", "Beer 330"], ["Cola 0.5L", "Cola 0.33L"], ["Latte 12oz", "Latte 16oz"], ["Latte L 350ml", "Latte L 450ml"], ["Latte L", "Latte 350ml"]]) {
    assert.equal(matches(a, b), false, a + " vs " + b);
  }
});
check("equal volumes in different units are the same size", () => {
  assert.equal(sameDrinkSize("Latte 350ml", "Latte 350 мл"), true);
  assert.equal(sameDrinkSize("Latte 0,35 л", "Latte 350ml"), true);
  assert.equal(sameDrinkSize("Latte 350", "Latte 350ml"), true);
  assert.equal(sameDrinkSize("Latte 12oz", "Latte 355ml"), true);
  assert.equal(matches("Latte 350ml", "Latte 350 мл"), true);
  assert.equal(matches("Latte L", "Latte Large"), true);
  assert.equal(sameDrinkSize("Latte том", "Latte L"), true); // оноо нь хуучнаараа 0.67 (үг өөр тул 0.8 хүрэхгүй)
  assert.equal(matches("Латте Л", "Latte L"), true);
  assert.equal(matches("L Latte", "Latte L"), true);
});
check("a size without its own recipe does not take the unsized recipe", () => {
  for (const [a, b] of [["Latte L", "Latte"], ["Latte", "Latte L"], ["Americano M", "Americano"], ["Latte XL", "Latte"],
    ["Latte Large", "Latte"], ["Latte том", "Latte"], ["Latte 350ml", "Latte"], ["Latte 350", "Latte"]]) {
    assert.equal(matches(a, b), false, a + " vs " + b);
  }
});

// 3. Хэмжээ биш үгс, хуучин ажилладаг fuzzy тааралт хэвээр.
check("ordinary words, apostrophes, pack counts and weights are not sizes", () => {
  for (const [a, b] of [["Chef's Salad", "Chef Salad"], ["S'mores Latte", "Smores Latte"], ["Кофе с молоком", "Кофе молоком"],
    ["Витамин С", "Витамин"], ["Vitamin C Latte", "Vitamin Latte"], ["Combo 2", "Combo 3"], ["Combo 2", "Combo"], ["Pizza 30", "Pizza 40"],
    ["Croissant 80g", "Croissant 90g"], ["Sandwich 2 pcs", "Sandwich 3 pcs"], ["M&M", "M&M"], ["Big Mac", "Big Mac burger"]]) {
    assert.equal(sameDrinkSize(a, b), true, a + " vs " + b);
  }
  for (const [a, b] of [["Chef's Salad", "Chef Salad"], ["S'mores Latte", "Smores Latte"], ["Кофе с молоком", "Кофе молоком"],
    ["Витамин С", "Витамин"], ["Croissant 80g", "Croissant 90g"], ["Sandwich 2 pcs", "Sandwich 3 pcs"]]) {
    assert.equal(matches(a, b), true, a + " vs " + b);
  }
});
check("unsized spelling variants and iced handling match as before", () => {
  for (const [a, b] of [["Lattee", "Latte"], ["Iced Latte", "Latte iced"], ["Salami sandwich", "Salyami sendvich"],
    ["Cheese cake", "Cheesecake"], ["Flat White", "Flat white coffee"], ["Латте", "Latte"]]) {
    assert.equal(matches(a, b), true, a + " vs " + b);
  }
});

// 4. betweenCounts: хэмжээний жор байхгүй бол зарцуулалт 0, өөрийн жортой бол өөр жороос орц зээлэхгүй.
const recipes = [
  { product_name: "Latte S", ingredient_id: "coffee", amount: 18 },
  { product_name: "Latte S", ingredient_id: "milk", amount: 200 },
  { product_name: "Latte L", ingredient_id: "coffee", amount: 24 },
  { product_name: "Cappuccino 250ml", ingredient_id: "coffee", amount: 18 },
  { product_name: "Latte", ingredient_id: "syrup", amount: 10 },
  { product_name: "Lattee", ingredient_id: "milk", amount: 150 },
];
const usage = (name: string, rows = recipes) =>
  Object.fromEntries(recipeUsageEvents([{ product_name: name, quantity_sold: 2, date: "2026-12-01" }], rows).map((e) => [e.ingredient_id, e.qty]));
check("betweenCounts: Latte L uses only its own recipe even when Latte S comes first", () => {
  assert.deepEqual(usage("Latte L"), { coffee: 48 });
});
check("betweenCounts: a size with no recipe of its own has no usage", () => {
  assert.deepEqual(usage("Cappuccino 350ml"), {});
  assert.deepEqual(usage("Latte M"), {});
  assert.deepEqual(usage("Latte 350"), {});
});
check("betweenCounts: unsized spelling variant still finds its recipe", () => {
  assert.deepEqual(usage("Latte", [{ product_name: "Lattee", ingredient_id: "milk", amount: 150 }]), { milk: 300 });
});
check("betweenCounts: refund (negative qty) follows the same size rule", () => {
  const ev = recipeUsageEvents([{ product_name: "Latte L", quantity_sold: -1, date: "2026-12-01" }], recipes);
  assert.deepEqual(Object.fromEntries(ev.map((e) => [e.ingredient_id, e.qty])), { coffee: -24 });
});

// 5. cyclePlan-ийн хэрэглээ DB уншдаг тул эх кодын хамгаалалтыг шалгана.
check("cyclePlan: own recipe blocks borrowing, fuzzy score is size-aware", () => {
  const src = readFileSync(new URL("../src/lib/cyclePlan.ts", import.meta.url), "utf8");
  assert.ok(src.includes("if (recipes.some((recipe) => clean(recipe.product_name) === clean(sale.product_name))) return sum;"));
  assert.ok(src.includes("calculateMatchScore(String(sale.product_name"));
});

// 6. analytics: жоргүй жагсаалт, санхүүгийн түгжээ, бүтээгдэхүүн хайлт яг ижил нэрийг эхэлж авна.
check("analytics: missing-recipe lists and product lookup use exact-first matching", () => {
  const src = readFileSync(new URL("../src/lib/analytics.ts", import.meta.url), "utf8");
  assert.equal((src.match(/calculateMatchScore\([^)]*\) >= 0\.80/g) || []).length, 0);
  assert.ok((src.match(/findRecipeNameMatch\(/g) || []).length >= 6);
});

// 7. Хадгалсан холбоос (learned_menus).
const menu = [{ name: "Latte S", selling_price: 9000 }, { name: "Latte L", selling_price: 11000 }, { name: "Latte", selling_price: 8000 }];
check("Z-report: cross-size saved alias is ignored on read", () => {
  const m = matchProduct("Latte L", menu, [{ pos_name: "Latte L", official_product_name: "Latte S" }]);
  assert.equal(m.confident && m.product?.name === "Latte S", false);
});
check("Z-report: exact alias the Z-report depends on still works", () => {
  const m = matchProduct("capucino", [{ name: "Cappuccino", selling_price: 9000 }], [{ pos_name: "capucino", official_product_name: "Cappuccino" }]);
  assert.equal(m.confident, true);
  assert.equal(m.product?.name, "Cappuccino");
  const same = matchProduct("Latte L", menu, [{ pos_name: "Latte L", official_product_name: "Latte L" }]);
  assert.equal(same.product?.name, "Latte L");
});
check("Z-report: owner may link a sized POS name to an unsized menu item", () => {
  const m = matchProduct("Latte L", [{ name: "Latte", selling_price: 8000 }], [{ pos_name: "Latte L", official_product_name: "Latte" }]);
  assert.equal(m.confident, true);
  assert.equal(m.product?.name, "Latte");
  assert.equal(aliasCrossesSizes("Latte L", "Latte"), false);
});
check("Z-report: suggestion does not point at another size", () => {
  const m = matchProduct("Latte L", [{ name: "Latte S", selling_price: 9000 }], []);
  assert.notEqual(m.suggestion, "Latte S");
});
check("alias size rule: different sizes blocked, same size or unsized allowed", () => {
  assert.equal(aliasCrossesSizes("Latte L", "Latte S"), true);
  assert.equal(aliasCrossesSizes("Cappuccino 350ml", "Cappuccino 250ml"), true);
  assert.equal(aliasCrossesSizes("Latte L", "Latte том"), false);
  assert.equal(aliasCrossesSizes("Latte", "Latte S"), false);
  assert.equal(aliasCrossesSizes("Latte L", "Latte"), false);
});
check("POS import: learned alias does not auto-link across sizes", () => {
  const learned = [{ pos_name: "Latte L", official_product_name: "Latte S" }];
  const r = evaluateSaleItem("Latte L", 11000, [{ name: "Latte S", selling_price: 9000 }], {}, learned);
  assert.notEqual(r.reason?.startsWith("Систем сурсан"), true);
  const ok = evaluateSaleItem("capucino", 9000, [{ name: "Cappuccino", selling_price: 9000 }], {}, [{ pos_name: "capucino", official_product_name: "Cappuccino" }]);
  assert.equal(ok.targetProduct?.name, "Cappuccino");
});
check("cross-size alias is not saved (source guards in every writer)", () => {
  for (const f of ["src/lib/zReportServer.ts", "src/app/api/dashboard/z-report/route.ts", "src/features/imports/ImportTab.tsx", "src/features/products/ProductsPanel.tsx"]) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.ok(src.includes("aliasCrossesSizes("), f);
  }
  const panel = readFileSync(new URL("../src/features/products/ProductsPanel.tsx", import.meta.url), "utf8");
  const guard = panel.indexOf("нэгтгэсэнгүй");
  const firstWrite = panel.indexOf('.from("recipes")', panel.indexOf("const posName = item.name.trim();"));
  assert.ok(guard > 0 && guard < firstWrite, "merge guard runs before recipe copy");
});

console.log("\n" + passed + " checks passed");
