/**
 * «Тайлангаа гүйцээх»: эзэн хэдэн өдөр бүртгэлгүй байсны дараа буцаж ирэхэд тайланг алхам алхмаар гүйцээнэ.
 * Цэвэр функцууд: санхүүгийн тооцоог өөрчлөхгүй, зөвхөн аль өдөр, аль алхам дутууг, ямар дарааллаар харуулахыг шийднэ.
 * Явц нь хадгалсан өгөгдлөөс гарна: гарч буцаж ирсэн ч, өөр төхөөрөмжөөс ч ижил алхам гарна.
 */
import { addDaysStr, ubDay } from "./ubDate";
import { zDayLabel } from "./zSalesMissing";
import { guideStartDay } from "./guideStart";

export type LoadState = "loading" | "ready" | "failed";
/** no_sales: ээлж нээсэн ч борлуулалт хийгээгүй өдөр. */
export type DayAnswer = "worked" | "closed" | "no_sales";

/** agent_alerts дотор хадгалах төрлүүд. Мэдэгдлийн жагсаалт эдгээрийг харуулахгүй. */
export const CATCHUP_DAY_KIND = "report_catchup_day";
export const CATCHUP_BUY_KIND = "report_catchup_purchase";
export const CATCHUP_STATUS = "catchup";
export const CATCHUP_KINDS = [CATCHUP_DAY_KIND, CATCHUP_BUY_KIND];

export type CatchupShift = {
  id: string;
  start_time: string;
  end_time?: string | null;
  is_active?: boolean | null;
  character_role?: string | null;
  pos_z_image_url?: string | null;
};

export type CatchupAnswers = {
  /** өдөр -> эзний хариулт */
  days: Record<string, DayAnswer>;
  /** «Аваагүй» гэсэн хугацаанууд */
  noPurchase: { from: string; to: string }[];
};

export type CatchupData = {
  firstDay: string | null;
  shiftDays: string[];
  salesDays: string[];
  shifts: CatchupShift[];
  /** Худалдан авалт (орлого) бүртгэгдсэн өдрүүд */
  purchaseDays: string[];
  /** Өдөр бүр хэдэн өөр бараа тоолсон */
  countedItems: Record<string, number>;
  /** Нийт барааны тоо */
  ingredientCount: number;
  answers: CatchupAnswers;
};

export type ZLite = { shiftId: string; day: string; state: string };

export type CatchupStep =
  | { kind: "empty_day"; key: string; day: string }
  | {
      kind: "sales";
      key: string;
      day: string;
      /** Өмнөх өдрөөс нээлттэй үлдсэн ээлж */
      openShifts: CatchupShift[];
      /** Хаагдсан ч дуусах цаггүй ээлж (эзэн цагийг оруулна) */
      noEndShifts: CatchupShift[];
      /** Z зурагтай ээлжүүд */
      zShifts: CatchupShift[];
      pendingReview: boolean;
      /** Энэ өдөрт борлуулалт аль хэдийн бий: дахин импортлуулахгүй */
      hasSales: boolean;
      /** «Борлуулалт байгаагүй» гэж хариулж болох өдөр (Z зураг, нээлттэй ээлжгүй) */
      canSayNoSales: boolean;
    }
  | { kind: "purchases"; key: string; from: string; to: string }
  | { kind: "recipes"; key: string }
  | { kind: "price"; key: string; left: number }
  | { kind: "count"; key: string; stillSelling: boolean }
  | { kind: "result"; key: string };

export type CatchupInput = {
  data: CatchupData | null;
  dataState: LoadState;
  zItems: ZLite[] | null;
  zReviews: { shiftId: string; day: string }[] | null;
  zState: LoadState;
  startDay: string;
  endDay: string;
  today: string;
  /** Зарагдсан цэсийн жор дутуу (одоо байгаа ашгийн түгжээ) */
  recipeMissing?: boolean;
  /** Үнэ дутуу барааны тоо (одоо байгаа fix_list) */
  priceMissing?: number;
  /** Кафе: эхлэх өдрийн кафе тус бүрийн тохиргоонд */
  clientId?: string | null;
};

export type CatchupPlan = {
  status: LoadState | "none" | "flow";
  steps: CatchupStep[];
  /** Одоо хийх алхам (хойшлуулаагүй эхнийх) */
  current: CatchupStep | null;
  /** «2 / 4» */
  position: number;
  total: number;
  /** Шийдээгүй хоосон өдөр эсвэл борлуулалтгүй ажилласан өдөр: ашиг «—» */
  salesBlocking: boolean;
  /** Алгассан зардал: худалдан авалт, барааны дутуу үнэ */
  costBlocking: boolean;
  emptyDays: string[];
  salesDays: string[];
  stillSelling: boolean;
  /** Худалдан авалт, тооллогыг яагаад асуугаагүй вэ (нэг мөр). Хоосон бол хэлэх зүйлгүй. */
  note: string;
  /** Өчигдөр (эхлэх өдрөөс хойш) дутуу, түүнээс өмнөх өдөр дутуугүй: ашиг харагдана, хажууд нь мөр. */
  yesterdayOnly: boolean;
};

export const YESTERDAY_MISSING_TEXT = "Өчигдрийн мэдээлэл дутуу байна";

/** Сүүлийн худалдан авалт, тооллогоос хойш хэдэн ажилласан өдөр болбол асуух вэ. */
export const CATCHUP_OPEN_DAYS = 3;

export const CATCHUP_FAILED_TEXT = "Тайланд юу дутууг шалгаж чадсангүй. Дутуу зүйл алга гэсэн үг биш.";
export const CATCHUP_TITLE = "Тайлангаа гүйцээх";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function emptyDayQuestion(day: string): string {
  return zDayLabel(day) + "-нд кафе ажилласан уу?";
}

/** Хугацааны өнгөрсөн өдрүүд: өнөөдөр, ирээдүй, анхны бүртгэлээс өмнөх өдөр орохгүй. */
export function pastDaysInRange(startDay: string, endDay: string, today: string, firstDay: string | null): string[] {
  if (!DAY.test(startDay) || !DAY.test(endDay) || !firstDay || !DAY.test(firstDay)) return [];
  const from = startDay > firstDay ? startDay : firstDay;
  const yesterday = addDaysStr(today, -1);
  const to = endDay < yesterday ? endDay : yesterday;
  const out: string[] = [];
  for (let d = from, guard = 0; d <= to && guard < 800; d = addDaysStr(d, 1), guard += 1) out.push(d);
  return out;
}

export function classifyDays(input: {
  startDay: string;
  endDay: string;
  today: string;
  firstDay: string | null;
  shiftDays: Iterable<string>;
  salesDays: Iterable<string>;
  answers: Record<string, DayAnswer>;
}): { empty: string[]; workedNoSales: string[]; closed: string[] } {
  const shifts = new Set(input.shiftDays);
  const sales = new Set(input.salesDays);
  const empty: string[] = [];
  const workedNoSales: string[] = [];
  const closed: string[] = [];
  for (const day of pastDaysInRange(input.startDay, input.endDay, input.today, input.firstDay)) {
    // Бодит өгөгдөл үргэлж давуу: борлуулалт байвал өдөр гүйцсэн.
    if (sales.has(day)) continue;
    const answer = input.answers[day];
    if (answer === "no_sales") continue;
    if (shifts.has(day)) {
      workedNoSales.push(day);
      continue;
    }
    if (answer === "closed") closed.push(day);
    else if (answer === "worked") workedNoSales.push(day);
    else empty.push(day);
  }
  return { empty, workedNoSales, closed };
}

function dayOf(iso: string | null | undefined): string {
  return iso ? ubDay(iso) : "";
}

export function planCatchup(input: CatchupInput, postponed: ReadonlySet<string> = new Set()): CatchupPlan {
  const none: CatchupPlan = {
    status: "none", steps: [], current: null, position: 0, total: 0,
    salesBlocking: false, costBlocking: false, emptyDays: [], salesDays: [], stillSelling: false, note: "", yesterdayOnly: false,
  };
  if (input.dataState === "failed" || input.zState === "failed") return { ...none, status: "failed" };
  if (input.dataState === "loading" || input.zState === "loading" || !input.data) return { ...none, status: "loading" };
  const d = input.data;
  const today = input.today;
  const guideStart = guideStartDay(input.clientId);
  const yesterday = addDaysStr(today, -1);
  const sinceStart = (day: string) => Boolean(day) && day >= guideStart;
  const clsAll = classifyDays({
    startDay: input.startDay,
    endDay: input.endDay,
    today,
    firstDay: d.firstDay,
    shiftDays: d.shiftDays,
    salesDays: d.salesDays,
    answers: d.answers.days || {},
  });
  // Эхлэх өдрөөс өмнөх өдрийн талаар асуухгүй.
  const cls = {
    empty: clsAll.empty.filter(sinceStart),
    workedNoSales: clsAll.workedNoSales.filter(sinceStart),
    closed: clsAll.closed.filter(sinceStart),
  };
  const rangeHasToday = input.startDay <= today && today <= input.endDay;
  const inRange = (day: string) => Boolean(day) && day >= input.startDay && day <= input.endDay;
  const salesSet = new Set(d.salesDays);

  // Өмнөх өдрөөс нээлттэй үлдсэн ээлж, дуусах цаггүй хаагдсан ээлж.
  const leftover = d.shifts.filter((s) => {
    const day = dayOf(s.start_time);
    if (!day || day >= today) return false;
    if (!sinceStart(day)) return false;
    if (!inRange(day) && !rangeHasToday) return false;
    return true;
  });
  const openShifts = leftover.filter((s) => s.is_active && !s.end_time);
  const noEndShifts = leftover.filter((s) => s.is_active === false && !s.end_time);

  const salesDays = new Set(cls.workedNoSales);
  // Z: ороогүй борлуулалт, шалгалт хүлээсэн мөр. Борлуулалт нь аль хэдийн орсон өдрийг дахин асуухгүй.
  const pendingDays = new Set<string>();
  for (const it of input.zItems || []) {
    if (it.day >= today || !sinceStart(it.day)) continue;
    if (!inRange(it.day) && !rangeHasToday) continue;
    if (salesSet.has(it.day) && it.state !== "review") continue;
    salesDays.add(it.day);
  }
  for (const r of input.zReviews || []) {
    if (r.day >= today || !sinceStart(r.day)) continue;
    if (!inRange(r.day) && !rangeHasToday) continue;
    salesDays.add(r.day);
    pendingDays.add(r.day);
  }
  for (const it of input.zItems || []) if (it.state === "review") pendingDays.add(it.day);
  for (const s of openShifts) {
    const day = dayOf(s.start_time);
    if (!salesSet.has(day)) salesDays.add(day);
  }

  const steps: CatchupStep[] = [];
  for (const day of cls.empty) steps.push({ kind: "empty_day", key: "empty:" + day, day });
  for (const day of [...salesDays].sort()) {
    const dayShifts = d.shifts.filter((s) => dayOf(s.start_time) === day);
    steps.push({
      kind: "sales",
      key: "sales:" + day,
      day,
      openShifts: openShifts.filter((s) => dayOf(s.start_time) === day),
      noEndShifts: noEndShifts.filter((s) => dayOf(s.start_time) === day),
      zShifts: dayShifts.filter((s) => Boolean(s.pos_z_image_url)),
      pendingReview: pendingDays.has(day),
      hasSales: salesSet.has(day),
      canSayNoSales:
        !salesSet.has(day) &&
        !pendingDays.has(day) &&
        !(input.zItems || []).some((it) => it.day === day) &&
        !dayShifts.some((s) => Boolean(s.pos_z_image_url) || (s.is_active && !s.end_time)),
    });
  }
  // Нээлттэй ээлж нь борлуулалттай өдөрт байсан ч хаах хэрэгтэй.
  for (const s of openShifts) {
    const day = dayOf(s.start_time);
    if (steps.some((st) => st.kind === "sales" && st.day === day)) continue;
    steps.push({
      kind: "sales",
      key: "sales:" + day,
      day,
      openShifts: openShifts.filter((x) => dayOf(x.start_time) === day),
      noEndShifts: noEndShifts.filter((x) => dayOf(x.start_time) === day),
      zShifts: [],
      pendingReview: false,
      hasSales: true,
      canSayNoSales: false,
    });
  }

  const salesStepsOpen = steps.some((s) => s.kind === "sales");
  // Дутуу өдрүүд: хоосон, борлуулалтгүй ажилласан, нээлттэй ээлж, Z ороогүй/шалгалт.
  const unfinishedDays = new Set<string>([...cls.empty, ...steps.filter((st) => st.kind === "sales").map((st) => (st as { day: string }).day)]);
  const olderUnfinished = [...unfinishedDays].some((day) => day < yesterday);
  const yesterdayUnfinished = unfinishedDays.has(yesterday);
  // Зөвхөн өчигдөр дутуу бол ашиг харагдана.
  const salesBlocking = olderUnfinished;

  // Гүйцээх завсар: шийдээгүй хоосон өдөр, борлуулалтгүй ажилласан өдөр, өмнөх өдрийн ээлж/Z.
  // Борлуулалт орсны дараа «Ажилласан» гэсэн хадгалсан хариултаар худалдан авалт, жор, тооллого руу үргэлжилнэ.
  const answered = Object.entries(d.answers.days || {}).filter(
    ([day]) => inRange(day) && day < today && (!d.firstDay || day >= d.firstDay) && sinceStart(day),
  );
  // Эзэн өөрөө нөхсөн, кафе ажилласан өдрүүд («Борлуулалт байгаагүй» өдөр ч ажилласан өдөр).
  const filledDays = answered.filter(([, a]) => a === "worked" || a === "no_sales").map(([day]) => day).sort();
  // Бүх барааны тооллого: нийт барааны талаас илүүг нэг өдөр тоолсон. Цөөн бараа тоолох өдөр тутмын ажлыг үүнд оруулахгүй.
  const fullCountDays = Object.entries(d.countedItems || {})
    .filter(([, n]) => d.ingredientCount > 0 && n * 2 >= d.ingredientCount)
    .map(([day]) => day);
  const fullCountAfter = (day: string) => fullCountDays.some((c) => c > day);
  const filledUncounted = filledDays.some((day) => !fullCountAfter(day));

  // Ээлж эсвэл борлуулалттай өнгөрсөн өдрүүд.
  const openSet = new Set([...d.shiftDays, ...d.salesDays]);
  const openDays = pastDaysInRange(input.startDay, input.endDay, today, d.firstDay).filter((day) => openSet.has(day) && sinceStart(day));
  const lastDay = (days: string[]) => days.filter((day) => day <= today).sort().pop() || "";
  const saidNone = (day: string) => (d.answers.noPurchase || []).some((r) => r.from <= day && day <= r.to);

  // Худалдан авалт: нөхсөн өдрүүдээс өнөөдрийг хүртэл орлогогүй, эсвэл сүүлийн орлогоос хойш 3+ өдөр ажилласан.
  const lastPurchase = lastDay(d.purchaseDays);
  const filledBuy = filledDays.filter((day) => !saidNone(day));
  const filledNeedsBuy = filledBuy.length > 0 && lastPurchase < filledBuy[0];
  const quietBuy = openDays.filter((day) => day > lastPurchase && !saidNone(day));
  const buyDays = [...(filledNeedsBuy ? filledBuy : []), ...(quietBuy.length >= CATCHUP_OPEN_DAYS ? quietBuy : [])].sort();
  const purchasesNeeded = buyDays.length > 0;

  // Нэг «Бүх бараа» тооллого: нөхсөн өдрөөс хойш бүх барааг тоолоогүй, эсвэл сүүлийн тооллогоос хойш 3+ өдөр ажилласан.
  const rangeEndsInPast = Boolean(input.endDay) && input.endDay < today;
  const lastCount = lastDay(Object.entries(d.countedItems || {}).filter(([, n]) => n > 0).map(([day]) => day));
  const countWanted = filledUncounted || openDays.filter((day) => day > lastCount).length >= CATCHUP_OPEN_DAYS;
  const countNeeded = countWanted && !rangeEndsInPast && d.ingredientCount > 0;

  const note = catchupNote({
    undecided: cls.empty.length > 0,
    onlyClosed: filledDays.length === 0 && answered.some(([, a]) => a === "closed"),
    answered: answered.length > 0,
    purchasesNeeded,
    purchaseSaidNone: filledDays.some(saidNone) || openDays.some(saidNone),
    purchaseRecorded: Boolean(lastPurchase),
    countNeeded,
    countWanted,
    rangeEndsInPast,
    noItems: d.ingredientCount <= 0,
    counted: Boolean(lastCount),
  });

  const stillSelling = d.shifts.some((s) => s.is_active && !s.end_time && dayOf(s.start_time) === today);
  const inCatchup = cls.empty.length > 0 || salesStepsOpen || purchasesNeeded || countNeeded || filledUncounted;
  if (!inCatchup) return { ...none, stillSelling, note };

  if (purchasesNeeded) steps.push({ kind: "purchases", key: "purchases", from: buyDays[0], to: buyDays[buyDays.length - 1] });
  if (input.recipeMissing) steps.push({ kind: "recipes", key: "recipes" });

  if (input.priceMissing) steps.push({ kind: "price", key: "price", left: input.priceMissing });

  if (countNeeded) steps.push({ kind: "count", key: "count", stillSelling });

  // Бүх алхам дууссан бол урсгал алга болж, энгийн тайлан харагдана.
  if (!steps.some((s) => s.kind !== "result")) return { ...none, stillSelling, note };
  steps.push({ kind: "result", key: "result" });

  const current = steps.find((s) => s.kind === "result" || !postponed.has(s.key)) || steps[steps.length - 1];
  // Явц: хадгалсан хариулт, орсон борлуулалтаас тооцсон дууссан алхмууд. Бүх барааг тоолсноос өмнөх завсрыг тооцохгүй.
  const shiftSet = new Set(d.shiftDays);
  let done = 0;
  for (const [day, a] of answered) {
    if (fullCountAfter(day)) continue;
    if (!(a === "no_sales" && shiftSet.has(day))) done += 1;
    if (a === "no_sales" || (a === "worked" && salesSet.has(day) && !salesDays.has(day))) done += 1;
  }
  if (!purchasesNeeded && (filledUncounted || (countNeeded && openDays.some(saidNone)))) done += 1;
  // Худалдан авалт, үнийн түгжээ: өчигдрөөс өмнөх нөхсөн өдөр оролцсон үед л.
  const buyBlocks = filledNeedsBuy && filledBuy.some((day) => day < yesterday);
  const olderUncounted = filledDays.some((day) => day < yesterday && !fullCountAfter(day));
  const costBlocking = buyBlocks || ((salesBlocking || olderUncounted) && Boolean(input.priceMissing));
  const yesterdayOnly = yesterdayUnfinished && !olderUnfinished;
  const position = done + steps.indexOf(current) + 1;
  return {
    status: "flow",
    steps,
    current,
    position,
    total: done + steps.length,
    salesBlocking,
    // Өдөр бүр бүртгэдэг кафед асуулт гарсан төдийд ашгийг нь нуухгүй: зөвхөн нөхөж байгаа үед.
    costBlocking,
    emptyDays: cls.empty,
    salesDays: [...salesDays].sort(),
    stillSelling,
    note,
    yesterdayOnly,
  };
}

function catchupNote(x: {
  undecided: boolean;
  onlyClosed: boolean;
  answered: boolean;
  purchasesNeeded: boolean;
  purchaseSaidNone: boolean;
  purchaseRecorded: boolean;
  countNeeded: boolean;
  countWanted: boolean;
  rangeEndsInPast: boolean;
  noItems: boolean;
  counted: boolean;
}): string {
  // Өдрүүд нь шийдэгдээгүй бол шалтгааныг эрт хэлэхгүй. Эзэн юу ч нөхөөгүй бол энгийн тайланд мөр нэмэхгүй.
  if (x.undecided || !x.answered) return "";
  if (x.onlyClosed && !x.purchasesNeeded && !x.countWanted) {
    return "Нөхсөн өдрүүдэд кафе хаалттай байсан тул бараа авсан эсэх, тооллогыг асуугаагүй.";
  }
  const buy =
    x.purchasesNeeded || x.purchaseSaidNone
      ? ""
      : x.purchaseRecorded
        ? "Бараа авалт бүртгэгдсэн тул дахин асуугаагүй."
        : "Ажилласан өдөр цөөн тул бараа авсан эсэхийг асуугаагүй.";
  const count = x.countNeeded
    ? ""
    : x.noItems
      ? "Бараа бүртгээгүй тул тооллого асуугаагүй."
      : x.countWanted && x.rangeEndsInPast
        ? "Сонгосон хугацаа өнөөдрийг хамраагүй тул тооллого асуугаагүй."
        : x.counted
          ? "Барааг аль хэдийн тоолсон тул дахин асуугаагүй."
          : "Ажилласан өдөр цөөн тул тооллого асуугаагүй.";
  return [buy, count].filter(Boolean).join(" ");
}
