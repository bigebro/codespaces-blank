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
  postponedState,
  daysSinceCountLine,
  canPostponeCount,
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
  assert.deepEqual(hoursAsk({ ...base, prefill: null, askEmpty: true }), { ask: true, question: "Өчигдөр хэдэн цагт ажлаа дуусгасан бэ?", prefill: null });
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

// Тооллого хойшлуулах: жинхэнэ киоскийн route-ийг санах ойн баазаар ажиллуулна.
type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
let clock = 0;
let failInsert = "";
let seq = 0;
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args: any[]) {
    if (args.length === 0) super(clock);
    else super(...(args as [any]));
  }
  static now() { return clock; }
}
const at = (s: string) => { clock = new RealDate(s + "+08:00").getTime(); };

function fakeFrom(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" = "select";
  let payload: any = null;
  let sort: { col: string; asc: boolean } | null = null;
  let max = Infinity;
  let one = false;
  const run = () => {
    const rows = (db[table] ||= []);
    if (op === "insert") {
      if (failInsert === table) { failInsert = ""; return { data: null, error: { message: "network down" } }; }
      const next = (payload as Row[]).map((r) => ({ id: "row-" + ++seq, created_at: new RealDate(clock).toISOString(), ...(table === "shifts" ? { start_time: new RealDate(clock).toISOString() } : {}), ...r }));
      const ids = [...rows, ...next].map((r) => r.id);
      if (new Set(ids).size !== ids.length) return { data: null, error: { code: "23505", message: "duplicate key" } };
      rows.push(...next);
      return { data: one ? next[0] : next, error: null };
    }
    let found = rows.filter((r) => filters.every((f) => f(r)));
    if (op === "update") { found.forEach((r) => Object.assign(r, structuredClone(payload))); return { data: found, error: null }; }
    if (sort) { const { col, asc } = sort; found = [...found].sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (asc ? 1 : -1)); }
    found = structuredClone(found.slice(0, max));
    return { data: one ? found[0] ?? null : found, error: null };
  };
  const q: any = {
    select: () => q,
    insert: (v: any) => { op = "insert"; payload = Array.isArray(v) ? v : [v]; return q; },
    update: (v: any) => { op = "update"; payload = v; return q; },
    eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return q; },
    in: (c: string, v: any[]) => { filters.push((r) => v.includes(r[c])); return q; },
    not: (c: string) => { filters.push((r) => r[c] != null); return q; },
    gt: (c: string, v: string) => { filters.push((r) => new RealDate(r[c]).getTime() > new RealDate(v).getTime()); return q; },
    order: (col: string, o?: { ascending?: boolean }) => { sort = { col, asc: o?.ascending !== false }; return q; },
    limit: (n: number) => { max = n; return q; },
    maybeSingle: () => { one = true; return q; },
    single: () => { one = true; return q; },
    then: (ok: any, bad: any) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}

async function routeChecks() {
  process.env.KIOSK_TOKEN_SECRET = "test-secret";
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  const { signWorkerToken } = await import("../src/lib/kioskAuth");
  const { POST } = await import("../src/app/api/kiosk/ops/route");
  globalThis.Date = FakeDate as DateConstructor;

  const call = async (who: string, action: string, body: Row = {}) => {
    const workerToken = signWorkerToken({ wid: who, did: "dev", cid: "cafe" } as any);
    const res = await POST(new Request("http://t", { method: "POST", body: JSON.stringify({ deviceToken: "tablet", workerToken, action, ...body }) }));
    return { status: res.status, ...(await res.json()) };
  };
  const reset = () => {
    for (const k of Object.keys(db)) delete db[k];
    db.kiosk_devices = [{ id: "dev", client_id: "cafe", device_token: "tablet", is_active: true }];
    db.profiles = [["own", "Owner"], ["bar", "Бариста"], ["mgr", "Manager"], ["cook", "Тогооч"], ["staff", "Ажилтан"]].map(([id, role]) => ({ id, role, full_name: id, client_id: "cafe", salary_type: "hourly" }));
    db.ingredients = [{ id: "milk", client_id: "cafe" }, { id: "beans", client_id: "cafe" }, { id: "other", client_id: "else" }];
    db.shifts = [];
    db.inventory_logs = [];
    db.sales_logs = [];
  };
  const openShift = (id: string, start: string) => db.shifts.push({ id, client_id: "cafe", is_active: true, start_time: ub(start), character_role: "owner (own)", closing_checklist: [] });
  const shift = (id: string) => db.shifts.find((r) => r.id === id)!;
  const sale = (day: string) => db.sales_logs.push({ id: "s" + day, client_id: "cafe", date: ub(day + "T12:00:00") });
  const count = (qty: number) => ({ counts: [{ ingredient_id: "milk", name: "Сүү", quantity: qty }] });
  const counts = () => db.inventory_logs.filter((r) => r.type === "count" && r.ingredient_id);
  const later = (id: string, extra: Row = {}) => call("own", "shift.close", { id, postpone_count: true, cash: 50000, pos_z_image_url: "cafe/z.jpg", closing_checklist: [], ...extra });
  const test = async (name: string, fn: () => Promise<void>) => {
    reset();
    await fn();
    passed += 1;
    console.log("ok  " + name);
  };

  await test("only the profile role owner may postpone; role is read on the server", async () => {
    for (const who of ["bar", "mgr", "cook", "staff"]) {
      for (const now of ["2026-12-20T21:00:00", "2026-12-21T09:00:00"]) {
        db.shifts = [];
        openShift("a", "2026-12-20T08:00:00");
        at(now);
        const res = await call(who, "shift.close", { id: "a", postpone_count: true, role: "owner", cash: 1 });
        assert.equal(res.status, 403);
        assert.equal(res.message, "Тооллогогүй ээлж хаах эрх зөвхөн эзэнд бий. Тоолоод хаана уу.");
        assert.equal(shift("a").is_active, true);
      }
      assert.equal((await call(who, "count.postponed", { role: "owner" })).status, 403);
      assert.equal((await call(who, "count.beforeOpen", { role: "owner", ...count(1) })).status, 403);
    }
    assert.equal(db.inventory_logs.length, 0);
    assert.equal(canPostponeCount(" OWNER "), true);
    assert.equal(canPostponeCount("co-owner"), false);
  });

  await test("owner same-day postponed close: cash and Z photo kept, no count or gap rows", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    const res = await later("a", { unexplained: [{ ingredientId: "milk", qty: -5 }] });
    assert.equal(res.ok, true);
    assert.equal(db.inventory_logs.length, 1);
    assert.equal(db.inventory_logs[0].ingredient_id, null);
    assert.equal(db.inventory_logs[0].total_cost, 50000);
    assert.equal(shift("a").pos_z_image_url, "cafe/z.jpg");
    assert.equal(shift("a").end_time, ub("2026-12-20T21:00:00"));
    assert.deepEqual(shift("a").closing_checklist, [{ marker: "count_postponed", counted_at: ub("2026-12-20T21:00:00") }]);
  });

  await test("owner next-morning postponed close: rows stay on the shift's day, finish time unknown, cash is not a count", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-21T09:00:00");
    assert.equal((await later("a", { end_time_answer: "21:00" })).ok, true);
    assert.equal(shift("a").end_time, null);
    assert.equal(db.inventory_logs[0].date, new RealDate(ub("2026-12-20T23:59:59.999")).toISOString());
    assert.equal((await call("own", "count.pendingInfo")).ask, true);
  });

  await test("empty close without the flag, and flag with counts, are refused", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    assert.equal((await call("own", "shift.close", { id: "a", counts: [] })).message, "Эхлээд тооллогоо дуусгана уу.");
    assert.equal((await later("a", count(5))).status, 400);
    assert.equal(shift("a").is_active, true);
    assert.equal(db.inventory_logs.length, 0);
  });

  await test("same evening count is dated after that day's sales", async () => {
    openShift("a", "2026-12-20T08:00:00");
    sale("2026-12-20");
    at("2026-12-20T21:00:00");
    await later("a");
    at("2026-12-20T21:30:00");
    assert.equal((await call("own", "count.pendingInfo")).ask, true);
    assert.equal((await call("own", "count.beforeOpen", count(7000))).ok, true);
    assert.equal(counts()[0].date, ub("2026-12-20T21:30:00"));
    assert.ok(counts()[0].date > db.sales_logs[0].date);
    assert.equal(counts()[0].shift_id, null);
    assert.equal((await call("own", "count.pendingInfo")).ask, false);
  });

  const stretch = (to: { date: string; quantity: number }, sold: number) =>
    computeBetweenCounts({
      ingredients: [{ id: "milk", name: "Сүү", unit: "мл", unitPrice: 5 }],
      counts: [{ ingredient_id: "milk", qty: 10000, date: ub("2026-12-19T22:00:00") }, { ingredient_id: "milk", qty: to.quantity, date: to.date }],
      purchases: [],
      usage: [{ ingredient_id: "milk", qty: sold, date: ub("2026-12-20T12:00:00") }],
      wasteLogs: [],
    } as any).rows[0] as any;

  await test("skip one day, count next morning: dated before today's sales, one stretch", async () => {
    openShift("a", "2026-12-20T08:00:00");
    sale("2026-12-20");
    at("2026-12-20T21:00:00");
    await later("a");
    at("2026-12-21T08:30:00");
    assert.equal((await call("own", "count.beforeOpen", count(7000))).ok, true);
    sale("2026-12-21");
    const row = counts()[0];
    assert.equal(row.date, new RealDate(ub("2026-12-20T23:59:59.999")).toISOString());
    assert.ok(row.date > db.sales_logs[0].date && row.date < db.sales_logs[1].date);
    const span = stretch(row as any, 2800);
    assert.equal(span.actualUsage, 3000);
    assert.equal(span.unexplainedGap, 200);
  });

  await test("postponed twice and two days skipped: later_at only, then count before the first sale", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    await later("a");
    at("2026-12-20T21:05:00");
    assert.equal((await call("own", "count.postponed")).ok, true);
    assert.equal((await call("own", "count.postponed")).skipped, true);
    assert.deepEqual(shift("a").closing_checklist, [{ marker: "count_postponed", counted_at: ub("2026-12-20T21:00:00"), later_at: ub("2026-12-20T21:05:00") }]);
    assert.equal(db.inventory_logs.length, 1);
    openShift("b", "2026-12-21T08:00:00");
    at("2026-12-21T21:00:00");
    await later("b");
    at("2026-12-22T08:00:00");
    assert.equal((await call("own", "count.postponed")).ok, true);
    assert.equal((await call("own", "count.pendingInfo")).ask, true);
    assert.equal((await call("own", "count.beforeOpen", count(4000))).ok, true);
    assert.equal(counts().length, 1);
    assert.equal(counts()[0].date, new RealDate(ub("2026-12-21T23:59:59.999")).toISOString());
    assert.equal(stretch(counts()[0] as any, 5500).actualUsage, 6000);
  });

  await test("retry and double tap write once; a failed save is reported", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    await later("a");
    at("2026-12-20T21:10:00");
    const body = { ...count(7000), waste: [{ ingredientId: "milk", qty: 100, type: "spoilage" }] };
    failInsert = "inventory_logs";
    const failed = await call("own", "count.beforeOpen", body);
    assert.equal(failed.ok, false);
    assert.equal(failed.message, "network down");
    assert.equal(counts().length, 0);
    const both = await Promise.all([call("own", "count.beforeOpen", body), call("own", "count.beforeOpen", body)]);
    assert.deepEqual(both.map((r) => r.ok), [true, true]);
    assert.equal((await call("own", "count.beforeOpen", body)).skipped, true);
    assert.equal(db.inventory_logs.length, 3); // касс, тооллого, хаягдал
  });

  await test("foreign ingredient or waste id is refused and nothing is written", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    await later("a");
    const bad = [
      { counts: [{ ingredient_id: "other", quantity: 1 }] },
      { ...count(1), waste: [{ ingredientId: "other", qty: 1, type: "spoilage" }] },
    ];
    for (const body of bad) assert.equal((await call("own", "count.beforeOpen", body)).status, 403);
    assert.equal(db.inventory_logs.length, 1);
  });

  await test("barista opening with a pending owner count is not blocked; their closing count clears it", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    await later("a");
    at("2026-12-21T08:00:00");
    assert.equal((await call("bar", "count.pendingInfo")).ask, false);
    const started = await call("bar", "shift.start", {});
    assert.equal(started.ok, true);
    assert.equal((await call("own", "count.pendingInfo")).ask, false);
    assert.equal((await call("own", "count.beforeOpen", count(1))).status, 409);
    at("2026-12-21T21:00:00");
    assert.equal((await call("bar", "shift.close", { id: started.shift.id, ...count(6000) })).ok, true);
    assert.equal(counts()[0].date, ub("2026-12-21T21:00:00"));
    assert.equal((await call("own", "count.pendingInfo")).ask, false);
  });

  await test("normal same-day and morning close are unchanged", async () => {
    openShift("a", "2026-12-20T08:00:00");
    at("2026-12-20T21:00:00");
    assert.equal((await call("bar", "shift.close", { id: "a", ...count(9), pos_z_image_url: "cafe/z.jpg", closing_checklist: [{ ingredient_id: "milk" }] })).ok, true);
    assert.equal(counts()[0].date, ub("2026-12-20T21:00:00"));
    assert.equal(shift("a").end_time, ub("2026-12-20T21:00:00"));
    assert.deepEqual(shift("a").closing_checklist, [{ ingredient_id: "milk" }]);
    openShift("b", "2026-12-21T08:00:00");
    at("2026-12-22T09:00:00");
    assert.equal((await call("own", "shift.close", { id: "b", ...count(8) })).ok, true);
    assert.equal(counts()[1].date, new RealDate(ub("2026-12-21T23:59:59.999")).toISOString());
    // Closed without a Z photo: the shift records who and when.
    const noPhoto = shift("b").closing_checklist.filter((r: Row) => r.marker === "z_photo_missing");
    assert.equal(noPhoto.length, 1);
    assert.equal(noPhoto[0].counted_at, ub("2026-12-22T09:00:00"));
    assert.ok(noPhoto[0].by);
    assert.equal(shift("b").end_time, null);
    assert.equal((await call("own", "count.pendingInfo")).ask, false);
  });
  globalThis.Date = RealDate;
}

check("owner line: days since the last count, never-counted shows nothing", () => {
  const now = ub("2026-12-25T10:00:00");
  assert.equal(daysSinceCountLine([ub("2026-12-22T23:59:00"), null], now), "Сүүлийн тооллогоос хойш 3 хоног өнгөрсөн.");
  assert.equal(daysSinceCountLine(["2000-01-01T00:00:00+00:00"], now), null);
  assert.equal(daysSinceCountLine([], now), null);
  assert.equal(postponedState([], null).pending, false);
});

routeChecks().then(
  () => console.log(`late shift close checks passed (${passed})`),
  (error) => { console.error(error); process.exit(1); },
);
