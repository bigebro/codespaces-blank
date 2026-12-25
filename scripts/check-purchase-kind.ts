import assert from "node:assert/strict";
import fs from "node:fs";
import { guessPurchaseKind, purchaseKindFields, savedPurchaseKind } from "../src/lib/purchaseKind";

const ingredients = [
  { id: "milk", name: "Сүү" },
  { id: "cup", name: "Цаасан аяга" },
  { id: "soap", name: "саван" },
  { id: "napkin", name: "salfetka" },
  { id: "lid", name: "Таг" },
  { id: "sugar", name: "Сахар таг" },
];
const recipes = ["milk"];

// Таамаг
assert.equal(guessPurchaseKind("Сүү", ingredients, recipes).kind, "ingredient");
assert.equal(guessPurchaseKind("Цаасан аяга", ingredients, recipes).kind, "ingredient", "packaging in catalog stays Орц");
assert.equal(guessPurchaseKind("Таг", ingredients, recipes).kind, "ingredient");
assert.equal(guessPurchaseKind("саван", ingredients, recipes).kind, "expense");
assert.equal(guessPurchaseKind("Аяга угаагч", ingredients, recipes).kind, "expense", "dish soap is not packaging");
assert.equal(guessPurchaseKind("salfetka", ingredients, recipes).kind, "expense");
assert.equal(guessPurchaseKind("саван", ingredients, ["soap"]).kind, "ingredient", "recipe-used consumable stays Орц");
assert.equal(guessPurchaseKind("Салфетка цагаан", ingredients, recipes).kind, "expense", "known non-food name");
assert.equal(guessPurchaseKind("Шинэ сироп", ingredients, recipes).kind, null, "unknown name is not pre-chosen");
assert.equal(guessPurchaseKind("Сахар таг", ingredients, recipes).kind, "ingredient", "«таг» inside another word");

// Сонголтыг хоёр тийш өөрчлөх: яг нэг талбар бөглөгдөнө
const asExpense = purchaseKindFields("expense", "milk", "Сүү");
assert.deepEqual(asExpense, { ingredient_id: null, non_food_item: "Сүү" });
const asIngredient = purchaseKindFields("ingredient", "milk", "Сүү");
assert.deepEqual(asIngredient, { ingredient_id: "milk", non_food_item: null });
for (const row of [asExpense, asIngredient]) {
  const inCogs = Boolean(row.ingredient_id);
  const inOpex = !row.ingredient_id;
  assert.equal(Number(inCogs) + Number(inOpex), 1, "exactly one of COGS/OPEX");
}
assert.equal(savedPurchaseKind({ ingredient_id: "milk" }), "ingredient");
assert.equal(savedPurchaseKind({ ingredient_id: null }), "expense");

// Чимээгүй орц үүсгэхгүй
const imp = fs.readFileSync("src/features/imports/ImportTab.tsx", "utf8");
const previewAt = imp.indexOf("setPurchasePreview(parsedRows)");
const createAt = imp.indexOf("const newIngsToCreate = new Map");
assert.ok(previewAt > 0 && createAt > previewAt, "ingredients are created only in the confirm step");
assert.ok(imp.includes('r.kind === "ingredient" && !ingMap.has(r.cleanKey)'), "only rows chosen as Орц create an ingredient");
assert.ok(!imp.includes("nonFoodKeywords"), "import uses the shared guess");
assert.ok(imp.includes("guessPurchaseKind("), "import uses the shared guess");

const kiosk = fs.readFileSync("src/app/kiosk/page.tsx", "utf8");
assert.ok(kiosk.includes("withGuessedKind(data.purchases)"));
assert.ok(kiosk.includes("create_ingredient: isFood && !matchedIng"));
assert.ok(!kiosk.includes("Орц биш — алгасах"));
const ops = fs.readFileSync("src/app/api/kiosk/ops/route.ts", "utf8");
assert.ok(ops.includes("row.create_ingredient === true"));

// Дараа нь солих, хоёр тийш
const edit = fs.readFileSync("src/app/api/inventory/edit/route.ts", "utf8");
assert.ok(edit.includes('profile.role !== "owner"'), "owner only");
assert.ok(edit.includes('.eq("client_id", actor.clientId)'), "cafe check");
assert.ok(edit.includes('log.type !== "purchase"'), "non-purchase refused");
assert.ok(edit.includes('(update as Record<string, unknown>).ingredient_id = null;'));
assert.ok(edit.includes('(update as Record<string, unknown>).non_food_item = null;'));
assert.ok(edit.includes('code: "needs_create"'), "creating an ingredient needs confirmation");
assert.ok(edit.includes('field: "purchase_kind"'), "change recorded in edit history");

// Үлдэгдэл: триггер хуучин ба шинэ орцын аль алиныг дахин тооцно
const trig = fs.readFileSync("supabase/migrations/20261116001000_recalc_stock_from_newest_count.sql", "utf8");
assert.ok(trig.includes("IF NEW.ingredient_id IS DISTINCT FROM OLD.ingredient_id THEN"));

console.log("purchase kind checks passed");
