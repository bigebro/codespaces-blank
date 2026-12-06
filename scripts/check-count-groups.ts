import assert from "node:assert/strict";
import { isBottledDrinkItem, partitionBottledDrinks } from "../src/lib/countGroups";

assert.equal(isBottledDrinkItem("bonaque 0.350", "item"), true);
assert.equal(isBottledDrinkItem("Bonaqua", "ш"), true);
assert.equal(isBottledDrinkItem("Fanta 300", "item"), true);
assert.equal(isBottledDrinkItem("Fanta 500", "pcs"), true);
assert.equal(isBottledDrinkItem("cola 300g", "item"), true);
assert.equal(isBottledDrinkItem("cola 500g", "item"), true);
assert.equal(isBottledDrinkItem("Laaztai cola", "item"), true);
assert.equal(isBottledDrinkItem("Calpis Water", "item"), true);
assert.equal(isBottledDrinkItem("Sprite 300g", "item"), true);
assert.equal(isBottledDrinkItem("Water", "item"), true);
assert.equal(isBottledDrinkItem("ус 0.5", "ш"), true);
assert.equal(isBottledDrinkItem("Soft drink", "item"), true);
assert.equal(isBottledDrinkItem("tonic water", "item"), true);

assert.equal(isBottledDrinkItem("Soda water", "ml"), false);
assert.equal(isBottledDrinkItem("Bun", "pc"), false);
assert.equal(isBottledDrinkItem("Sliced bread", "pc"), false);
assert.equal(isBottledDrinkItem("Eggs", "pc"), false);
assert.equal(isBottledDrinkItem("Paper cup", "ширхэг"), false);
assert.equal(isBottledDrinkItem("Green tea", "pc"), false);
assert.equal(isBottledDrinkItem("Ginger piece", "piece"), false);
assert.equal(isBottledDrinkItem("Chocolate sauce", "ml"), false);
assert.equal(isBottledDrinkItem("cola syrup", "мл"), false);

const { drinks, others } = partitionBottledDrinks([
  { name: "Bun", unit: "pc" },
  { name: "cola 500g", unit: "item" },
  { name: "Fanta 300", unit: "item" },
  { name: "Eggs", unit: "pc" },
  { name: "bonaque 0.5", unit: "item" },
]);
assert.deepEqual(drinks.map((i) => i.name), ["bonaque 0.5", "cola 500g", "Fanta 300"]);
assert.deepEqual(others.map((i) => i.name), ["Bun", "Eggs"]);
console.log("count group checks passed");
