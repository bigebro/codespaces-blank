// Run: SUPABASE_SERVICE_ROLE_KEY=placeholder JITI_ALIAS={"@":"$PWD/src"} jiti scripts/check-storage-folder.ts
import assert from "node:assert/strict";
import { storageFolder, isOwnStoragePath } from "../src/lib/storageFolder";
import { prefillEndClock, answeredEndIso, hoursAsk } from "../src/lib/lateShiftClose";

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log("ok", name); };

// 1. Хавтас
ok("latin names keep today's folder", () => {
  for (const n of ["Cafe'N", "SF Coffee", "test-cafe_1", "A&B (2)", "a.b"]) assert.equal(storageFolder(n), n);
});
const cyr = "TEST Кафе Grok";
const folder = storageFolder(cyr);
ok("cyrillic name gets safe hashed folder", () => {
  assert.match(folder, /^olh_[0-9a-f]{40}$/);
  assert.equal(storageFolder(cyr), folder);
  assert.notEqual(storageFolder("Өөр кафе"), folder);
});
ok("café named like a safe folder does not get that folder", () => {
  assert.notEqual(storageFolder(folder), folder);
  assert.match(storageFolder(folder), /^olh_[0-9a-f]{40}$/);
});
ok("folder depends on the secret", () => {
  const before = process.env.STORAGE_FOLDER_SECRET;
  process.env.STORAGE_FOLDER_SECRET = "another-secret";
  assert.notEqual(storageFolder(cyr), folder);
  assert.equal(storageFolder("Cafe'N"), "Cafe'N");
  if (before === undefined) delete process.env.STORAGE_FOLDER_SECRET; else process.env.STORAGE_FOLDER_SECRET = before;
});

// 2. Замын шалгалт
ok("own file", () => {
  assert.equal(isOwnStoragePath(cyr, `${folder}/pos_z_reports/1.jpg`), true);
  assert.equal(isOwnStoragePath(cyr, `${folder}/pos_z_reports/1.jpg`, "pos_z_reports"), true);
  assert.equal(isOwnStoragePath("Cafe'N", "Cafe'N/pos_z_reports/1.jpg", "pos_z_reports"), true);
  assert.equal(isOwnStoragePath("SF Coffee", "SF Coffee/logos/1.png"), true);
});
ok("other café's file", () => {
  assert.equal(isOwnStoragePath(cyr, "Cafe'N/pos_z_reports/1.jpg"), false);
  assert.equal(isOwnStoragePath("Cafe'N", `${folder}/pos_z_reports/1.jpg`), false);
  assert.equal(isOwnStoragePath("Cafe", "Cafe'N/pos_z_reports/1.jpg"), false);
  assert.equal(isOwnStoragePath("Cafe'N", "Cafe'N2/x.jpg"), false);
  assert.equal(isOwnStoragePath(cyr, `${folder}/logos/1.png`, "pos_z_reports"), false);
  assert.equal(isOwnStoragePath(cyr, `${folder}/`), false);
});
ok("café named like a safe folder cannot read it", () => {
  assert.equal(isOwnStoragePath(folder, `${folder}/pos_z_reports/1.jpg`), false);
  assert.equal(isOwnStoragePath(folder, `${storageFolder(folder)}/pos_z_reports/1.jpg`), true);
});
ok("traversal", () => {
  assert.equal(isOwnStoragePath("Cafe'N", "Cafe'N/../Other/x.jpg"), false);
  assert.equal(isOwnStoragePath(cyr, `${folder}/../Cafe'N/x.jpg`), false);
  assert.equal(isOwnStoragePath("Cafe'N", "Cafe'N/%2e%2e/Other/x.jpg"), false);
  assert.equal(isOwnStoragePath("Cafe'N", "Cafe'N/a\\..\\x.jpg"), false);
  assert.equal(isOwnStoragePath("Cafe'N", "/Cafe'N/x.jpg"), false);
  assert.equal(isOwnStoragePath("Cafe'N", null), false);
});

// 3. Дуусах цагийн урьдчилсан бөглөлт
const ub = (s: string) => new Date(s + "+08:00").toISOString();
const past = [
  { character_role: "Болд", start_time: ub("2026-12-05T09:00:00"), end_time: ub("2026-12-05T18:41:00"), is_active: false },
];
ok("prefill before this shift's start is left empty", () => {
  const start = ub("2026-12-06T18:56:51");
  assert.equal(prefillEndClock(past, "Болд"), "18:41");
  assert.equal(answeredEndIso(start, "18:41"), null);
  assert.equal(prefillEndClock(past, "Болд", start), null);
});
ok("prefill after this shift's start is kept", () => {
  const start = ub("2026-12-06T09:10:00");
  assert.equal(prefillEndClock(past, "Болд", start), "18:41");
  assert.ok(answeredEndIso(start, "18:41"));
});
ok("prefill equal to start minute but before start seconds is left empty", () => {
  const start = ub("2026-12-06T18:41:30");
  assert.equal(prefillEndClock(past, "Болд", start), null);
});
ok("no prefill: question not asked, close allowed with unknown finish time", () => {
  const ask = hoursAsk({ startTime: ub("2026-12-06T18:56:51"), nowIso: ub("2026-12-07T10:00:00"), salaryType: "hourly", role: "staff", staffCount: 1, prefill: null, samePerson: true });
  assert.equal(ask.ask, false);
});

console.log(`passed ${passed}`);
