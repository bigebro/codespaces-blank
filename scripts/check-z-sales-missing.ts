// Run: JITI_ALIAS={"@":"$PWD/src"} jiti scripts/check-z-sales-missing.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canRereadZ, missingZSales, zDayLabel, zSalesDay } from "../src/lib/zSalesMissing";

const now = new Date("2026-12-25T06:00:00Z"); // 14:00 UB
const shift = (id: string, day: string, extra: Record<string, unknown> = {}) => ({
  id,
  start_time: day + "T01:00:00Z",
  end_time: day + "T12:00:00Z",
  is_active: false,
  pos_z_image_url: "c1/pos_z_reports/" + id + ".jpg",
  ...extra,
});
const ago = (min: number) => new Date(now.getTime() - min * 60000).toISOString();

// 1. Photo saved, read never started (no sidecar), no sales: shown.
let out = missingZSales([shift("a", "2026-12-24")], [], {}, now);
assert.equal(out.length, 1);
assert.equal(out[0].state, "not_read");
assert.equal(out[0].day, "2026-12-24");

// 2. Hand-entered sales for that day clear the notice.
out = missingZSales([shift("a", "2026-12-24")], [{ date: "2026-12-24T04:00:00.000Z" }], {}, now);
assert.equal(out.length, 0);
// Sales stored at UB noon (04:00Z) still count for that UB day.

// 3. Fresh pending is hidden; stuck pending is shown.
out = missingZSales([shift("a", "2026-12-24")], [], { a: { status: "pending", updated_at: ago(1) } }, now);
assert.equal(out.length, 0);
out = missingZSales([shift("a", "2026-12-24")], [], { a: { status: "pending", updated_at: ago(10) } }, now);
assert.equal(out[0]?.state, "reading_stuck");

// 4. Retake / no lines / error: shown as not saved. Partial or review with nothing saved: review.
out = missingZSales([shift("a", "2026-12-24")], [], { a: { status: "retake", updated_at: ago(30) } }, now);
assert.equal(out[0]?.state, "not_saved");
out = missingZSales([shift("a", "2026-12-24")], [], { a: { status: "partial", updated_at: ago(30) } }, now);
assert.equal(out[0]?.state, "review");

// 5. Saved reading with sales: hidden (covered by sales day).
out = missingZSales([shift("a", "2026-12-24")], [{ date: "2026-12-24T04:00:00.000Z" }], { a: { status: "saved" } }, now);
assert.equal(out.length, 0);

// 6. Old shifts before Z reading, outside 14 days, open shifts, no photo: hidden.
out = missingZSales([shift("old", "2026-12-12")], [], {}, now);
assert.equal(out.length, 0);
out = missingZSales([shift("open", "2026-12-24", { is_active: true })], [], {}, now);
assert.equal(out.length, 0);
out = missingZSales([shift("nophoto", "2026-12-24", { pos_z_image_url: null })], [], {}, now);
assert.equal(out.length, 0);

// 7. Two shifts one day: one line. Several days sorted newest first.
out = missingZSales(
  [shift("a", "2026-12-23"), shift("b", "2026-12-23", { start_time: "2026-12-23T08:00:00Z" }), shift("c", "2026-12-24")],
  [],
  {},
  now,
);
assert.deepEqual(out.map((x) => x.day), ["2026-12-24", "2026-12-23"]);
assert.equal(out[1].shiftId, "b");

// 8. Late close next morning: day is the shift start day.
out = missingZSales([shift("late", "2026-12-23", { end_time: "2026-12-24T02:00:00Z" })], [{ date: "2026-12-24T04:00:00.000Z" }], {}, now);
assert.equal(out[0]?.day, "2026-12-23");

assert.equal(zDayLabel("2026-12-24"), "12-р сарын 24");

// Retry guards: no double sales.
assert.equal(canRereadZ(null, false, now).ok, true);
assert.equal(canRereadZ({ status: "retake" }, false, now).ok, true);
assert.equal(canRereadZ({ status: "pending", updated_at: ago(10) }, false, now).ok, true);
assert.equal(canRereadZ({ status: "pending", updated_at: ago(1) }, false, now).ok, false);
assert.equal(canRereadZ({ status: "retake" }, true, now).ok, false); // hand-entered sales exist
assert.equal(canRereadZ({ status: "saved", saved_ids: ["x"] }, false, now).ok, false); // this reading saved lines before
assert.equal(canRereadZ({ status: "partial", saved: [{ zName: "a" }] }, false, now).ok, false);

// Source checks: worker note, owner notice, reread reuses the background reader.
const kiosk = readFileSync("src/app/kiosk/page.tsx", "utf8");
assert.ok(kiosk.includes("Энэ ээлжийн борлуулалт автоматаар ороогүй. Эзэнд хэлнэ үү."));
assert.ok(kiosk.includes("setZResultNote(readQueued ? null : Z_NOT_ADDED)"));
const dash = readFileSync("src/app/dashboard/page.tsx", "utf8");
assert.ok(dash.includes("<MissingZSalesNotice"));
const route = readFileSync("src/app/api/dashboard/z-report/route.ts", "utf8");
assert.ok(route.includes('=== "reread"') && route.includes("readInBackground("));
const notice = readFileSync("src/components/MissingZSalesNotice.tsx", "utf8");
assert.ok(!/overflow-y-auto|overflow-auto/.test(notice));
assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(notice + kiosk.slice(kiosk.indexOf("Z_NOT_ADDED"), kiosk.indexOf("Z_NOT_ADDED") + 200)));

// Live evidence (UB time). Sales dated 12:00 UB = 04:00Z.
const live1 = { id: "s1", start_time: "2026-12-21T11:26:00Z", end_time: "2026-12-21T11:26:00Z", is_active: false, pos_z_image_url: "c1/pos_z_reports/s1.jpg" };
const live2 = { id: "s2", start_time: "2026-12-21T11:30:00Z", end_time: "2026-12-22T10:59:00Z", is_active: false, pos_z_image_url: "c1/pos_z_reports/s2.jpg" };
const live3 = { id: "s3", start_time: "2026-12-23T07:11:00Z", end_time: "2026-12-23T23:26:00Z", is_active: false, pos_z_image_url: "c1/pos_z_reports/s3.jpg" };
const dec21Auto = Array.from({ length: 14 }, () => ({ date: "2026-12-21T04:00:00.000Z" }));
const at22 = new Date("2026-12-22T13:00:00Z");
// Dec 21 start day already had sales; the Dec 22 close belongs to Dec 22.
assert.equal(zSalesDay(live2, dec21Auto.map((r) => ({ day: "2026-12-21", at: Date.parse(r.date) }))), "2026-12-22");
out = missingZSales([live1, live2], dec21Auto, { s2: { status: "duplicate" } }, at22);
assert.deepEqual(out.map((x) => x.day), ["2026-12-22"]);
// Hand entry on Dec 22 at 20:37 UB (creation time as date) clears it.
out = missingZSales([live1, live2], [...dec21Auto, { date: "2026-12-22T12:37:00.000Z" }], { s2: { status: "duplicate" } }, at22);
assert.equal(out.length, 0);
// Next-morning close, start day Dec 23 without sales: shown for Dec 23.
const at25 = new Date("2026-12-25T06:00:00Z");
out = missingZSales([live3], dec21Auto, {}, at25);
assert.deepEqual(out.map((x) => x.day), ["2026-12-23"]);
// Next-morning close whose own reading saved to the start day (rows dated 12:00, before the start) is not moved to the close day.
const morning = { id: "m", start_time: "2026-12-23T07:11:00Z", end_time: "2026-12-23T23:26:00Z", is_active: false, pos_z_image_url: "c1/x.jpg" };
out = missingZSales([morning], [{ date: "2026-12-23T04:00:00.000Z" }], { m: { status: "saved" } }, at25);
assert.equal(out.length, 0);

console.log("check-z-sales-missing: ok");

// Closed after the Z photo upload failed: listed with the closer; hidden once sales exist. Old shifts without a photo stay hidden.
{
  const noPhoto = shift("np", "2026-12-24", { pos_z_image_url: null, closing_checklist: [{ marker: "z_photo_missing", counted_at: "2026-12-24T12:00:00Z", by: "Бат" }] });
  const got = missingZSales([noPhoto], [], {}, now);
  assert.equal(got.length, 1);
  assert.equal(got[0].state, "no_photo");
  assert.equal(got[0].closedBy, "Бат");
  assert.equal(missingZSales([noPhoto], [{ date: "2026-12-24T04:00:00.000Z" }], {}, now).length, 0);
  assert.equal(missingZSales([shift("old", "2026-12-24", { pos_z_image_url: null, closing_checklist: [] })], [], {}, now).length, 0);
}
