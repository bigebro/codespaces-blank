import assert from "node:assert/strict";
import {
  ROUGH_REASON,
  countMethodLabel,
  encodeRoughDraft,
  isRoughDraftFilled,
  itemRoughFullQty,
  lastPurchaseQtyByIngredient,
  parseRoughDraft,
  roughFullQty,
  roughQuantity,
  showRoughCount,
} from "../src/lib/roughCount";
import { resolveCountValue } from "../src/lib/bottleCount";
import { isDraftFilled } from "../src/lib/countDraft";

assert.equal(roughFullQty(100, 40), 100);
assert.equal(roughFullQty(0, 40), 40);
assert.equal(roughFullQty(0, 0), null);
assert.equal(itemRoughFullQty({ par_level: 80, last_purchase_qty: 10 }), 80);
assert.equal(roughQuantity(0.25, 100), 25);
assert.equal(roughQuantity(0.5, 33), 16.5);

const draft = encodeRoughDraft("half", 50);
assert.deepEqual(parseRoughDraft(draft), { kind: "rough", tap: "half", qty: 50 });
assert.equal(isRoughDraftFilled(draft), true);
assert.equal(isDraftFilled(draft), true);
assert.equal(isDraftFilled(""), false);

const resolved = resolveCountValue(draft, { allow_rough_count: true, par_level: 100 });
assert.equal(resolved.ok, true);
if (resolved.ok) {
  assert.equal(resolved.quantity, 50);
  assert.equal(resolved.method, "rough");
}

assert.equal(showRoughCount({ allow_rough_count: true, par_level: 10 }, false), true);
assert.equal(showRoughCount({ allow_rough_count: true, par_level: 10 }, true), false, "bottle mode wins");
assert.equal(showRoughCount({ allow_rough_count: false, par_level: 10 }, false), false);
assert.equal(showRoughCount({ allow_rough_count: true, par_level: 0, last_purchase_qty: 0 }, false), false);

const last = lastPurchaseQtyByIngredient([
  { ingredient_id: "a", quantity: 10, date: "2026-11-01T00:00:00+08:00" },
  { ingredient_id: "a", quantity: 25, date: "2026-11-20T00:00:00+08:00" },
  { ingredient_id: "b", quantity: 0, date: "2026-11-21T00:00:00+08:00" },
  { ingredient_id: "b", quantity: 7, date: "2026-11-02T00:00:00+08:00" },
]);
assert.equal(last.get("a"), 25);
assert.equal(last.get("b"), 7);

assert.equal(countMethodLabel("rough"), "Ойролцоогоор");
assert.equal(countMethodLabel("bottle"), "Лааз");
assert.equal(countMethodLabel("exact"), "Яг");
assert.equal(ROUGH_REASON, "Ойролцоогоор тоолсон");

console.log("rough count checks passed");
