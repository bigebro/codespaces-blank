import assert from "node:assert/strict";
import {
  BOTTLE_SETUP_FALLBACK,
  DEFAULT_SYRUP_DENSITY,
  OPEN_BOTTLE_GUIDE,
  calibrateDensity,
  computeBottleTotal,
  emptyBottleDraft,
  encodeBottleDraft,
  openBottleMl,
  parseBottleDraft,
  parseLocaleNumber,
  showBottleCount,
} from "../src/lib/bottleCount";
import { isMissingSchemaError, withoutCountMethodFields } from "../src/lib/countSchema";

assert.equal(OPEN_BOTTLE_GUIDE, "Онгорхой савыг жинлээд грамм оруулна уу");
assert.equal(DEFAULT_SYRUP_DENSITY, 1.3);
assert.equal(parseLocaleNumber("1,5"), 1.5);
assert.equal(calibrateDensity(1050, 400, 500), 1.3);

const size = { id: "s1", label: "Monin 700 мл", fullMl: 700, emptyWeightG: 400 };
assert.equal(showBottleCount({ bottle_count_enabled: true }, [size]), true);
assert.equal(showBottleCount({ bottle_count_enabled: true }, []), false);

const sealedOnly = emptyBottleDraft([size]);
sealedOnly.sizes[0].sealed = "4";
const sealed = computeBottleTotal(sealedOnly, [size], 1.3);
assert.equal(sealed.ok, true);
if (sealed.ok) assert.equal(sealed.ml, 2800);

const open = openBottleMl(400 + 1.3 * 300, 400, 1.3, 700);
assert.equal(open.ok, true);
if (open.ok) assert.equal(open.ml, 300);

assert.equal(openBottleMl(300, 400, 1.3, 700).ok, false);
assert.equal(openBottleMl(400 + 1.3 * 700 + 200, 400, 1.3, 700).ok, false);

const withOpen = emptyBottleDraft([size]);
withOpen.sizes[0].sealed = "4";
withOpen.sizes[0].openWeights = [String(400 + 1.3 * 300)];
const mixed = computeBottleTotal(withOpen, [size], null);
assert.equal(mixed.ok, true);
if (mixed.ok) assert.equal(mixed.ml, 3100);

const parsed = parseBottleDraft(encodeBottleDraft(withOpen));
assert.equal(parsed?.kind, "bottle");
assert.equal(parsed?.sizes[0].sealed, "4");

assert.equal(computeBottleTotal(emptyBottleDraft([]), [], 1.3).ok, false);
assert.match(String((computeBottleTotal(emptyBottleDraft([]), [], 1.3) as any).error), new RegExp(BOTTLE_SETUP_FALLBACK));

assert.equal(isMissingSchemaError({ code: "42703", message: 'column "count_method" does not exist' }), true);
assert.equal(isMissingSchemaError({ code: "42P01", message: "relation does not exist" }), true);
assert.equal(isMissingSchemaError({ message: "permission denied" }), false);
assert.deepEqual(withoutCountMethodFields([{ quantity: 1, count_method: "bottle", count_detail: {} }]), [{ quantity: 1 }]);

console.log("check-bottle-count: ok");
