// Run: JITI_ALIAS={"@":"$PWD/src"} jiti scripts/check-late-shift-close.ts
import assert from "node:assert/strict";
import {
  answeredEndIso,
  closeLogDate,
  closedSameNight,
  endTimeQuestion,
  hoursAsk,
  isLateClose,
  lateClosePrompt,
  prefillEndClock,
  lateCloseRowDate,
  stockByTriggerRule,
  ownerCanFillEnd,
  ownerEndIso,
  shiftClosedAt,
  missingHoursNote,
} from "../src/lib/lateShiftClose";
import { selectCountBounds } from "../src/lib/analytics";
import { computeBetweenCounts, lastTwoCounts } from "../src/lib/betweenCounts";
import { ubDay } from "../src/lib/ubDate";
import { compareAgainstDayReadings, compareSecondZ } from "../src/lib/zReport";
import { calculateStaffPayroll } from "../src/core/synapses/workforce.synapse";
import { readFileSync } from "node:fs";

const ub = (s: string) => new Date(s + "+08:00").toISOString();
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log("ok  " + name);
}

// 1. Хэвийн: тухайн өдөртөө хаах
check("same-day close keeps the closing moment", () => {
  const start = ub("2026-12-20T08:00:00");
  const close = ub("2026-12-20T21:30:00");
  assert.equal(isLateClose(start, close), false);
  assert.equal(closeLogDate(start, close), close);
  assert.equal(lateClosePrompt(start, close), null);
});

// 2. Маргааш өглөө хаах
check("next-morning close dates rows at end of the shift's business day", () => {
  const start = ub("2026-12-20T08:00:00");
  const close = ub("2026-12-21T09:10:00");
  assert.equal(isLateClose(start, close), true);
  const d = closeLogDate(start, close);
  assert.equal(d, "2026-12-20T15:59:59.999Z"); // УБ 12-20 23:59:59.999
  assert.equal(ubDay(d), "2026-12-20");
  assert.equal(lateClosePrompt(start, close), "Өчигдрийн ээлжээ тоолоод хаах уу?");
});

check("one-day reports: day 1 ends at the morning count, day 2 starts from it", () => {
  // 12-19 оройн хаалт, 12-20 ээлж маргааш 12-21 09:10-д хаагдсан, 12-21 ээлж 12-21 21:00-д хаагдсан.
  const history = [
    { date: ub("2026-12-19T22:00:00"), qty: 100 },
    { date: closeLogDate(ub("2026-12-20T08:00:00"), ub("2026-12-21T09:10:00")), qty: 80 },
    { date: ub("2026-12-21T21:00:00"), qty: 60 },
  ];
  const limit = ub("2026-12-31T23:59:59");
  const d1 = selectCountBounds(history, "2026-12-20", "2026-12-20", limit);
  assert.equal(d1.start?.qty, 100);
  assert.equal(d1.end?.qty, 80);
  const d2 = selectCountBounds(history, "2026-12-21", "2026-12-21", limit);
  assert.equal(d2.start?.qty, 80);
  assert.equal(d2.end?.qty, 60);
});

// Хуучин зан төлөв: маргааш өглөөний хаалт өглөөний цагаараа бичигдвэл 12-21-ийн тайлан өглөөний тооллогоор дуусна.
check("old behaviour (closing moment) ends day 2 at the morning count", () => {
  const history = [
    { date: ub("2026-12-19T22:00:00"), qty: 100 },
    { date: ub("2026-12-21T09:10:00"), qty: 80 },
    { date: ub("2026-12-21T21:00:00"), qty: 60 },
  ];
  const d2 = selectCountBounds(history, "2026-12-21", "2026-12-21", ub("2026-12-31T23:59:59"));
  assert.equal(d2.end?.qty, 80);
});

// 3. Нэг өглөөний тооллого өчигдрийг хааж, өнөөдрийг эхлүүлнэ, хэд хоног дараалан
check("one morning count closes yesterday and starts today, three days in a row", () => {
  // Өдөр бүрийн ээлж маргааш өглөө 09:00-д хаагдана. Тоолсон үлдэгдэл: 90, 75, 50.
  const c0 = { date: ub("2026-12-19T22:30:00"), qty: 100 };
  const m1 = { date: closeLogDate(ub("2026-12-20T08:00:00"), ub("2026-12-21T09:00:00")), qty: 90 };
  const m2 = { date: closeLogDate(ub("2026-12-21T08:00:00"), ub("2026-12-22T09:00:00")), qty: 75 };
  const m3 = { date: closeLogDate(ub("2026-12-22T08:00:00"), ub("2026-12-23T09:00:00")), qty: 50 };
  const history = [c0, m1, m2, m3];
  const limit = ub("2026-12-31T23:59:59");
  const expect: [string, number, number][] = [
    ["2026-12-20", 100, 90],
    ["2026-12-21", 90, 75],
    ["2026-12-22", 75, 50],
  ];
  for (const [day, s, e] of expect) {
    const r = selectCountBounds(history, day, day, limit);
    assert.equal(r.start?.qty, s, day + " start");
    assert.equal(r.end?.qty, e, day + " end");
  }
  // Тооллого хоорондын: сүүлийн хоёр тооллого 12-21 23:59:59.999 -> 12-22 23:59:59.999, зарцуулалт 75 - 50 = 25.
  const pair = lastTwoCounts(history.map((h, i) => ({ ingredient_id: "milk", qty: h.qty, date: h.date, created_at: String(i) })));
  assert.equal(pair.start?.qty, 75);
  assert.equal(pair.end?.qty, 50);
  const bc = computeBetweenCounts({
    ingredients: [{ id: "milk", name: "Сүү", unit: "мл", unitPrice: 10 }],
    counts: history.map((h) => ({ ingredient_id: "milk", qty: h.qty, date: h.date })),
    purchases: [],
    usage: [],
    wasteLogs: [],
  });
  assert.equal(bc.rows[0].actualUsage, 25);
  // Гурван өдрийн зарцуулалт нийлээд 100 - 50 = 50: давхардал, завсар алга.
  assert.equal((100 - 90) + (90 - 75) + (75 - 50), 50);
});

// 7. Нэг хоногоос удаан нээлттэй ээлж
check("shift open more than one day", () => {
  const start = ub("2026-12-20T08:00:00");
  const close = ub("2026-12-22T10:00:00");
  assert.equal(closeLogDate(start, close), "2026-12-20T15:59:59.999Z");
  assert.equal(lateClosePrompt(start, close), "12-р сарын 20-ны ээлжээ тоолоод хаах уу?");
  assert.equal(endTimeQuestion(start, close), "12-р сарын 20-нд хэдэн цагт ажлаа дуусгасан бэ?");
  assert.equal(endTimeQuestion(start, ub("2026-12-21T10:00:00")), "Өчигдөр хэдэн цагт ажлаа дуусгасан бэ?");
});

// 8. Цагийн болон цагийн бус ажилтан
check("hourly staff: asked only when single person and a prefill exists", () => {
  const start = ub("2026-12-20T08:00:00");
  const now = ub("2026-12-21T09:00:00");
  const base = { startTime: start, nowIso: now, salaryType: "hourly", role: "barista", staffCount: 1, prefill: "21:30", samePerson: true };
  assert.deepEqual(hoursAsk(base), { ask: true, question: "Өчигдөр хэдэн цагт ажлаа дуусгасан бэ?", prefill: "21:30" });
  assert.equal(hoursAsk({ ...base, salaryType: "fixed" }).ask, false);
  assert.equal(hoursAsk({ ...base, role: "owner" }).ask, false);
  assert.equal(hoursAsk({ ...base, staffCount: 2 }).ask, false);
  assert.equal(hoursAsk({ ...base, prefill: null }).ask, false);
  assert.equal(hoursAsk({ ...base, nowIso: ub("2026-12-20T22:00:00") }).ask, false);
});

check("prefill uses last normal close or last entered end, never a next-morning close", () => {
  const shifts = [
    { character_role: "barista (A)", start_time: ub("2026-12-18T08:00:00"), end_time: ub("2026-12-18T21:30:00"), is_active: false },
    { character_role: "barista (A)", start_time: ub("2026-12-19T08:00:00"), end_time: ub("2026-12-20T09:00:00"), is_active: false },
    { character_role: "barista (B)", start_time: ub("2026-12-19T08:00:00"), end_time: ub("2026-12-19T23:00:00"), is_active: false },
  ];
  assert.equal(prefillEndClock(shifts, "barista (A)"), "21:30");
  assert.equal(prefillEndClock(shifts, "barista (C)"), null);
});

check("answered end time must be on the business day after the start", () => {
  const start = ub("2026-12-20T08:00:00");
  assert.equal(answeredEndIso(start, "21:30"), ub("2026-12-20T21:30:00"));
  assert.equal(answeredEndIso(start, "07:00"), null);
  assert.equal(answeredEndIso(start, "25:00"), null);
  assert.equal(answeredEndIso(start, "abc"), null);
});

check("a different person closing the shift is not asked the end time", () => {
  const base = { startTime: ub("2026-12-20T08:00:00"), nowIso: ub("2026-12-21T09:00:00"), salaryType: "hourly", role: "barista", staffCount: 1, prefill: "21:30", samePerson: true };
  assert.equal(hoursAsk(base).ask, true);
  assert.equal(hoursAsk({ ...base, samePerson: false }).ask, false);
});

// 4-6. Нэг өдрийн хоёр дахь Z тайлан
const first = {
  lines: [
    { name: "Латте", qty: 10, amount: 80000 },
    { name: "Американо", qty: 5, amount: 30000 },
  ],
  total: 110000,
};
const save = (name: string, qty: number, revenue: number) => ({ zName: name, productName: name, qty, revenue });

check("same receipt twice is a duplicate", () => {
  const second = { lines: [{ name: "латте", qty: 10, amount: 80000 }, { name: "Американо", qty: 5, amount: 30000 }], total: 110005 };
  assert.deepEqual(compareSecondZ(first, second, [save("латте", 10, 80000), save("Американо", 5, 30000)]), { kind: "duplicate" });
});

check("cumulative second receipt suggests only the difference, saved nowhere automatically", () => {
  // Өдрийн нийлбэр: Латте 14, Американо 5, шинэ Круассан 2. Зөрүү: Латте 4 (32000), Круассан 2 (12000).
  const second = {
    lines: [
      { name: "Латте", qty: 14, amount: 112000 },
      { name: "Американо", qty: 5, amount: 30000 },
      { name: "Круассан", qty: 2, amount: 12000 },
    ],
    total: 154000,
  };
  const r = compareSecondZ(first, second, [save("Латте", 14, 112000), save("Американо", 5, 30000), save("Круассан", 2, 12000)]);
  assert.equal(r.kind, "review");
  if (r.kind !== "review") return;
  assert.equal(r.reason, "cumulative");
  assert.deepEqual(r.suggested, [save("Латте", 4, 32000), save("Круассан", 2, 12000)]);
});

check("two shifts in one day with a different receipt on the second goes to review", () => {
  const second = { lines: [{ name: "Латте", qty: 3, amount: 24000 }, { name: "Американо", qty: 1, amount: 6000 }], total: 30000 };
  const r = compareSecondZ(first, second, [save("Латте", 3, 24000)]);
  assert.equal(r.kind, "review");
  if (r.kind === "review") {
    assert.equal(r.reason, "different");
    assert.deepEqual(r.suggested, []);
  }
});

check("same total but different lines is unclear, review", () => {
  const second = { lines: [{ name: "Латте", qty: 9, amount: 72000 }, { name: "Американо", qty: 6, amount: 38000 }], total: 110000 };
  const r = compareSecondZ(first, second, []);
  assert.equal(r.kind, "review");
  if (r.kind === "review") assert.equal(r.reason, "unclear");
});

check("day sales from import or manual entry (no saved reading) goes to review", () => {
  const r = compareSecondZ(null, first, []);
  assert.deepEqual(r, { kind: "review", reason: "no_saved_reading", suggested: [] });
});

// Нөөц: өглөөний орлого тооллогын өмнө
check("morning delivery before the late count is counted once in stock", () => {
  const start = ub("2026-12-20T08:00:00");
  const close = ub("2026-12-21T09:10:00");
  const logDate = closeLogDate(start, close);
  // 12-19 хаалт 10000. 12-21 08:00 орлого +5000. 09:10 тоолсон үлдэгдэл 12000 (орлогыг аль хэдийн багтаасан).
  const prev = { type: "count", quantity: 10000, date: ub("2026-12-19T22:00:00") };
  const delivery = { type: "purchase", quantity: 5000, date: ub("2026-12-21T08:00:00") };
  const moved = new Set(["milk"]);
  const dated = lateCloseRowDate(true, "milk", moved, logDate, close);
  assert.equal(dated, close);
  assert.equal(stockByTriggerRule([prev, delivery, { type: "count", quantity: 12000, date: dated, created_at: close }]), 12000);
  // Хуучин алдаа: logDate-ээр бичвэл орлого дахин нэмэгдэнэ.
  assert.equal(stockByTriggerRule([prev, delivery, { type: "count", quantity: 12000, date: logDate, created_at: close }]), 17000);
  // Маргаашийн хэрэглээ: өглөөний тооллого тухайн өглөөний цагтай тул 08:00 орлого түүнээс хойш биш.
});

check("ingredient without a morning movement keeps the end of the business day", () => {
  const logDate = closeLogDate(ub("2026-12-20T08:00:00"), ub("2026-12-21T09:10:00"));
  const dated = lateCloseRowDate(true, "beans", new Set(["milk"]), logDate, ub("2026-12-21T09:10:00"));
  assert.equal(dated, logDate);
  // Өмнөх өдрийн орлого logDate-ээс өмнө тул тооллогод багтсан, дахин нэмэгдэхгүй.
  assert.equal(stockByTriggerRule([
    { type: "purchase", quantity: 3000, date: ub("2026-12-20T10:00:00") },
    { type: "count", quantity: 4000, date: dated },
  ]), 4000);
  assert.equal(lateCloseRowDate(false, "milk", new Set(["milk"]), logDate, ub("2026-12-20T21:00:00")), ub("2026-12-20T21:00:00"));
});

check("payroll: unknown hours add 0; fixed salary unchanged; hourly gets no overnight hours", () => {
  const profiles = [
    { id: "1", full_name: "Болд", salary_type: "fixed", base_rate: 1200000 },
    { id: "2", full_name: "Сараа", salary_type: "hourly", base_rate: 6500 },
  ];
  const known = [
    { id: "a", character_role: "manager (Болд)", start_time: ub("2026-12-20T08:00:00"), end_time: ub("2026-12-20T18:00:00"), is_active: false },
    { id: "b", character_role: "barista (Сараа)", start_time: ub("2026-12-20T08:00:00"), end_time: ub("2026-12-20T16:00:00"), is_active: false },
  ];
  const before = calculateStaffPayroll(known, profiles);
  // Болд өмнө нь 1200000, Сараа 8 цаг × 6500 = 52000.
  assert.equal(before.find((r) => r.worker_name === "manager (Болд)")?.base_salary, 1200000);
  assert.equal(before.find((r) => r.worker_name === "barista (Сараа)")?.base_salary, 52000);

  // Шинэ: хожуу хаалт end_time null. Болдын бүх ээлж тодорхойгүй ч жагсаалтаас алга болохгүй, цалин 1200000 хэвээр.
  const fixedUnknown = [{ id: "c", character_role: "manager (Болд)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: false }];
  const fixedRows = calculateStaffPayroll(fixedUnknown, profiles);
  assert.equal(fixedRows.length, 1);
  assert.equal(fixedRows[0].base_salary, 1200000);
  assert.equal(fixedRows[0].total_hours, 0);

  // Сараа: 8 цагийн хэвийн ээлж + 25 цагийн хожуу хаалт (хуучин бол 25 цаг нэмэгдэх байсан). Одоо 8 цаг л.
  const hourly = [
    known[1],
    { id: "d", character_role: "barista (Сараа)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: false },
  ];
  const hourlyRows = calculateStaffPayroll(hourly, profiles);
  assert.equal(hourlyRows[0].total_hours, 8);
  assert.equal(hourlyRows[0].base_salary, 52000);
  const overnight = calculateStaffPayroll([known[1], { id: "d", character_role: "barista (Сараа)", start_time: ub("2026-12-21T08:00:00"), end_time: ub("2026-12-22T09:00:00"), is_active: false }], profiles);
  assert.equal(overnight[0].total_hours, 33);

  // Нээлттэй ээлж (идэвхтэй, end_time null) урьдын адил тооцогдохгүй.
  assert.equal(calculateStaffPayroll([{ id: "e", character_role: "barista (Сараа)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: true }], profiles).length, 0);
});

check("review lines can be approved over two rounds (marker kept), and a resolved line is not open again", () => {
  // confirmPicks-ийн шийдвэрийг эх кодоос шалгана: review_reason тэмдэглэгээг ашигладаг.
  const server = readFileSync("src/lib/zReportServer.ts", "utf8");
  assert.ok(server.includes('input.prev?.status === "review" || Boolean(input.prev?.review_reason)'));
  const route = readFileSync("src/app/api/dashboard/z-report/route.ts", "utf8");
  assert.ok(route.includes("askedKeys.some((k: string) => stillOpen.has(k))"));
  // Эхний тойргийн дараа: status partial, review_reason үлдсэн -> ownerReview хэвээр.
  const afterRound1 = { status: "partial", review_reason: "cumulative", uncertain: [{ key: "r1" }] };
  const ownerReview = afterRound1.status === "review" || Boolean(afterRound1.review_reason);
  assert.equal(ownerReview, true);
  const stillOpen = new Set(afterRound1.uncertain.map((u) => u.key));
  assert.equal(["r0"].some((k) => stillOpen.has(k)), false); // r0 аль хэдийн батлагдсан
  assert.equal(["r1"].some((k) => stillOpen.has(k)), true);
});

check("same receipt a third time is a duplicate even if the second is still in review", () => {
  const same = { lines: [{ name: "Латте", qty: 3, amount: 24000 }, { name: "Американо", qty: 1, amount: 6000 }], total: 30000 };
  const r = compareAgainstDayReadings(
    [
      { read: first, hasSavedLines: true },
      { read: same, hasSavedLines: false }, // хоёр дахь нь шалгалтад үлдсэн
    ],
    { lines: [{ name: "Латте", qty: 3, amount: 24000 }, { name: "Американо", qty: 1, amount: 6000 }], total: 30000 },
    [],
  );
  assert.deepEqual(r, { kind: "duplicate" });
});

check("third cumulative receipt: more than one saved reading, review as unclear with no difference", () => {
  const secondSaved = { lines: [{ name: "Латте", qty: 3, amount: 24000 }], total: 24000 };
  const third = {
    lines: [{ name: "Латте", qty: 16, amount: 128000 }, { name: "Американо", qty: 6, amount: 36000 }],
    total: 164000,
  };
  const r = compareAgainstDayReadings(
    [{ read: first, hasSavedLines: true }, { read: secondSaved, hasSavedLines: true }],
    third,
    [save("Латте", 16, 128000), save("Американо", 6, 36000)],
  );
  assert.deepEqual(r, { kind: "review", reason: "unclear", suggested: [] });
  // Нэг л хадгалсан уншилттай бол зөрүү санал болгосон хэвээр.
  const one = compareAgainstDayReadings([{ read: first, hasSavedLines: true }], {
    lines: [{ name: "Латте", qty: 14, amount: 112000 }, { name: "Американо", qty: 5, amount: 30000 }, { name: "Круассан", qty: 2, amount: 12000 }],
    total: 154000,
  }, [save("Латте", 14, 112000), save("Американо", 5, 30000), save("Круассан", 2, 12000)]);
  assert.equal(one.kind, "review");
  if (one.kind === "review") assert.equal(one.reason, "cumulative");
});

// Эзэн дуусах цаг оруулах
const payProfiles = [
  { id: "1", full_name: "Болд", role: "manager", salary_type: "fixed", base_rate: 1200000 },
  { id: "2", full_name: "Сараа", role: "barista", salary_type: "hourly", base_rate: 6500 },
  { id: "3", full_name: "Эзэн", role: "owner", salary_type: "hourly", base_rate: 0 },
];
const known0 = { id: "b", character_role: "barista (Сараа)", start_time: ub("2026-12-20T08:00:00"), end_time: ub("2026-12-20T16:00:00"), is_active: false };
const unknownSaraa = { id: "u1", character_role: "barista (Сараа)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: false };

check("no answer: hourly shift adds 0 minutes and the notice names the count", () => {
  const rows = calculateStaffPayroll([known0, unknownSaraa, { ...unknownSaraa, id: "u2", start_time: ub("2026-12-22T08:00:00") }], payProfiles);
  const saraa = rows.find((r) => r.worker_name === "barista (Сараа)")!;
  assert.equal(saraa.total_hours, 8);
  assert.equal(saraa.base_salary, 52000);
  assert.equal(saraa.missing_end_count, 2);
  assert.equal(saraa.hours_note, "Дуусах цаг нь ороогүй 2 ээлжийн цаг цалинд ороогүй байна.");
  assert.equal(missingHoursNote(1), "Дуусах цаг нь ороогүй 1 ээлжийн цаг цалинд ороогүй байна.");
  assert.equal(missingHoursNote(0), null);
});

check("owner enters a time: pay equals the existing formula's result", () => {
  const end = ownerEndIso(unknownSaraa.start_time, "17:00", ub("2026-12-22T09:00:00"));
  assert.equal(end, ub("2026-12-21T17:00:00"));
  const filled = { ...unknownSaraa, end_time: end };
  const rows = calculateStaffPayroll([known0, filled], payProfiles);
  const expected = calculateStaffPayroll([known0, { ...unknownSaraa, end_time: ub("2026-12-21T17:00:00") }], payProfiles);
  assert.deepEqual(rows, expected);
  const saraa = rows.find((r) => r.worker_name === "barista (Сараа)")!;
  assert.equal(saraa.total_hours, 17);
  assert.equal(saraa.base_salary, Math.round(17 * 6500));
  assert.equal(saraa.hours_note, null);
  assert.equal(ownerCanFillEnd(filled, payProfiles), false);
});

check("fixed salary and the owner get neither input nor notice", () => {
  const fixed = { id: "f", character_role: "manager (Болд)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: false };
  const owner = { id: "o", character_role: "owner (Эзэн)", start_time: ub("2026-12-21T08:00:00"), end_time: null, is_active: false };
  assert.equal(ownerCanFillEnd(fixed, payProfiles), false);
  assert.equal(ownerCanFillEnd(owner, payProfiles), false);
  assert.equal(ownerCanFillEnd(unknownSaraa, payProfiles), true);
  // Профайл олдохгүй бол цалинтай адил цагийн хөлс гэж үзнэ.
  assert.equal(ownerCanFillEnd({ ...unknownSaraa, character_role: "barista (Хэн ч биш)" }, payProfiles), true);
  assert.equal(ownerCanFillEnd({ ...unknownSaraa, is_active: true }, payProfiles), false);
  const rows = calculateStaffPayroll([fixed, owner], payProfiles);
  for (const r of rows) assert.equal(r.hours_note, null);
});

check("an existing end time is never overwritten", () => {
  const filled = { ...unknownSaraa, end_time: ub("2026-12-21T17:00:00") };
  assert.equal(ownerCanFillEnd(filled, payProfiles), false);
  // UPDATE өөрөө зөвхөн хоосон end_time, хаагдсан ээлжид үйлчилнэ.
  const route = readFileSync("src/app/api/dashboard/shift-end/route.ts", "utf8");
  assert.ok(route.includes('.eq("is_active", false)') && route.includes('.is("end_time", null)'));
  assert.ok(route.includes('.eq("client_id", clientId)'));
});

check("a time before the start is rejected", () => {
  assert.equal(ownerEndIso(unknownSaraa.start_time, "07:00", ub("2026-12-22T09:00:00")), null);
  assert.equal(ownerEndIso(unknownSaraa.start_time, "08:00", null), null);
  assert.equal(ownerEndIso(unknownSaraa.start_time, "abc", null), null);
  // Жинхэнэ хаасан агшнаас хойшхи цаг хүлээж авахгүй.
  assert.equal(ownerEndIso(unknownSaraa.start_time, "10:00", ub("2026-12-21T09:30:00")), null);
  assert.equal(shiftClosedAt([{ counted_at: ub("2026-12-22T09:00:00") }, { counted_at: ub("2026-12-22T09:05:00") }]), ub("2026-12-22T09:05:00"));
  assert.equal(shiftClosedAt([]), null);
});

check("after midnight: cannot be entered, because it would move the shift to the next day in phase4", () => {
  const evening = ub("2026-12-21T18:00:00");
  assert.equal(ownerEndIso(evening, "01:00", ub("2026-12-22T09:00:00")), null);
  assert.equal(ownerEndIso(evening, "23:30", ub("2026-12-22T09:00:00")), ub("2026-12-21T23:30:00"));
});

check("closed just after midnight keeps the real end time; a morning close does not", () => {
  const start = ub("2026-12-21T16:00:00");
  assert.equal(closedSameNight(start, ub("2026-12-22T00:30:00")), true);
  assert.equal(closedSameNight(start, ub("2026-12-22T04:59:00")), true);
  assert.equal(closedSameNight(start, ub("2026-12-22T05:00:00")), false);
  assert.equal(closedSameNight(start, ub("2026-12-21T23:50:00")), false);
  assert.equal(closedSameNight(start, ub("2026-12-23T00:30:00")), false);
  assert.equal(closeLogDate(start, ub("2026-12-22T00:30:00")), "2026-12-21T15:59:59.999Z");
  const asked = { startTime: start, salaryType: "hourly", role: "staff", staffCount: 1, prefill: "23:00", samePerson: true };
  assert.equal(hoursAsk({ ...asked, nowIso: ub("2026-12-22T00:30:00") }).ask, false);
  assert.equal(hoursAsk({ ...asked, nowIso: ub("2026-12-22T09:00:00") }).ask, true);
  const route = readFileSync("src/app/api/kiosk/ops/route.ts", "utf8");
  assert.ok(route.includes("late && !closedSameNight(openShift.start_time, nowIso) ? null : nowIso"));
});

console.log(`late shift close checks passed (${passed})`);
