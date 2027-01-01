/**
 * Эзний «Эхлээд хийх 3 ажил»: сонгосон хугацаанд юу дутуу байгааг нэг цэвэр функцээр сонгоно.
 * Санхүүгийн тооцоог өөрчлөхгүй, зөвхөн аль алхмыг, ямар дарааллаар харуулахыг шийднэ.
 */
import { profitLockState } from "./profitLock";
import { topFixActions } from "./honestDashboard";
import { gradeGuide } from "./gradeGuide";
import { ubDay, addDaysStr } from "./ubDate";
import { zDayLabel, type ZMissingItem } from "./zSalesMissing";
import { guideStartDay } from "./guideStart";

export type OwnerStepTarget = "tasks" | "import" | "inventory" | "recipes" | "ingredients" | "price" | "duplicate" | "date";

export type OwnerStep = {
  key: string;
  kind: "open_shift" | "missing_z" | "pending_z" | "count" | "recipe" | "price" | "duplicate" | "date";
  title: string;
  detail: string;
  button: string;
  target: OwnerStepTarget;
  /** Тооллого, үнэ, давхардал, огнооны мөр: одоо байгаа товчны үйлдлийг хэвээр ашиглана. */
  row?: any;
};

export type LoadState = "loading" | "ready" | "failed";

export type OwnerStepsInput = {
  analytics: any;
  analyticsState: LoadState;
  shifts: { start_time: string; end_time?: string | null; is_active?: boolean | null; character_role?: string | null }[] | null;
  shiftsState: LoadState;
  zItems: ZMissingItem[] | null;
  zReviews: { shiftId: string; day: string; lines: number }[] | null;
  zState: LoadState;
  startDay: string;
  endDay: string;
  today?: string;
  /**
   * «Тайлангаа гүйцээх»: шийдээгүй хоосон өдөр, борлуулалтгүй ажилласан өдөр.
   * Өгөөгүй бол хуучин зан төлөв. Ачаалж чадаагүй бол «дууссан» гэж харуулахгүй.
   */
  catchup?: { state: LoadState; salesBlocking: boolean; show: boolean; yesterdayOnly?: boolean };
  clientId?: string | null;
};

export type OwnerStepsResult = {
  status: "loading" | "failed" | "steps" | "complete";
  steps: OwnerStep[];
  /** Нийт олдсон алхам (3-аас олон байж болно). */
  total: number;
  salesText: string;
  profitText: string;
  /** Борлуулалт эсвэл өртөг дутуу: ашиг «—», бүтэн тайлан хураалттай. Зөвхөн тоолох, шалгах ажил үлдсэн бол false. */
  blocking: boolean;
  /** Өчигдөр л дутуу, ашиг харагдаж байна: ашгийн хажууд «Өчигдрийн мэдээлэл дутуу байна». */
  yesterdayLine: boolean;
};

/** Эдгээр алхам үлдсэн үед борлуулалт эсвэл өртөг дутуу тул ашгийг харуулахгүй. */
const BLOCKING_KINDS = new Set<OwnerStep["kind"]>(["open_shift", "missing_z", "pending_z", "recipe"]);

export const OWNER_STEPS_CAP = 3;
export const STEPS_FAILED_TEXT = "Дараагийн алхмуудыг шалгаж чадсангүй. Юу үлдсэнийг одоогоор мэдэхгүй.";
export const STEPS_LOADING_TEXT = "Шалгаж байна...";

const inRange = (day: string, a: string, b: string) => Boolean(day) && day >= a && day <= b;

function money(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n).toLocaleString() + " ₮" : "—";
}

/** Тооллогын алхам: одоо тоолж болох зүйл л. Өнгөрсөн, алдсан тооллогыг хэзээ ч асуухгүй. */
export function countStillPossible(row: any, endDay: string, today: string): boolean {
  if (!row || row.action !== "count" || row.fixable === false) return false;
  if (endDay && endDay < today) return false;
  const stretches: any[] = Array.isArray(row.stretches) ? row.stretches : [];
  // Нэгтгэсэн тоолоогүй өдрүүд (day/later) дараагийн тооллогоор аль хэдийн хаагдсан: дахин тоолохыг асуухгүй.
  const joinedClosed = stretches.some((s) => s?.kind === "day" || s?.kind === "later");
  const openTail = stretches.some((s) => s?.kind === "open");
  if ((row.stretch_only || joinedClosed) && !openTail) return false;
  if (row.has_end && !openTail) return false;
  return gradeGuide(row).countTask !== false;
}

export const NEXT_MONTH_START_TEXT = "Энэ хугацаанд өмнө нь тооллого алга. Өнөөдөр тоолсон ганц тоо энэ сарыг дуусгахгүй, дараагийн сарын эхлэх тоо болно.";

/** Хугацааны сүүлийн өдөр өнөөдөр бөгөөд бараанд өмнө нь тооллого байхгүй: ганц тооллого дараагийн сарын эхлэл. */
export function nextMonthStartCount(row: any, endDay: string, today: string): boolean {
  return Boolean(row && endDay && endDay === today && row.prior_counts === 0);
}

export function ownerNextSteps(input: OwnerStepsInput): OwnerStepsResult {
  const today = input.today || ubDay(new Date());
  const guideStart = guideStartDay(input.clientId);
  const yesterday = addDaysStr(today, -1);
  // Эхлэх өдрөөс өмнөх, эсвэл өчигдрийн дутуу зүйл ашгийг нуухгүй. Өмнөх өдрийнх нь харагдана.
  const dayBlocks = (day: string) => day >= guideStart && day < yesterday;
  let yesterdayIssue = false;
  let oldDayBlocks = false;
  const fin = input.analytics?.financial_ladder;
  const salesText = input.analyticsState === "ready" && fin ? money(fin.revenue) : "—";
  const all: OwnerStep[] = [];

  // 1. Өмнөх өдрөөс хаагдаагүй үлдсэн ээлж. Өнөөдөр эхэлсэн ээлж ажиллаж байгаа тул хаахыг шаардахгүй.
  const rangeHasToday = inRange(today, input.startDay, input.endDay);
  for (const s of input.shifts || []) {
    if (!s || !s.is_active || s.end_time || !s.start_time) continue;
    const day = ubDay(s.start_time);
    if (day >= today) continue;
    if (!inRange(day, input.startDay, input.endDay) && !rangeHasToday) continue;
    if (dayBlocks(day)) oldDayBlocks = true;
    if (day === yesterday && day >= guideStart) yesterdayIssue = true;
    const who = String(s.character_role || "").trim() || "—";
    if (all.some((st) => st.kind === "open_shift")) continue;
    all.push({
      key: "open_shift",
      kind: "open_shift",
      title: "Нээлттэй ээлжийг хаах",
      detail: `${who} ээлжээ хаагаагүй байна. Ээлж хаагдаж, Z борлуулалт орсны дараа энэ хугацааны борлуулалт бүрэн болно.`,
      button: "Ээлж харах",
      target: "tasks",
    });
  }

  // 2. Хаагдсан ээлжийн ороогүй Z борлуулалт. 3. Шалгалт хүлээсэн Z мөр.
  const zInRange = (input.zItems || []).filter((it) => inRange(it.day, input.startDay, input.endDay));
  for (const it of zInRange.filter((it) => it.state !== "review")) {
    if (dayBlocks(it.day)) oldDayBlocks = true;
    if (it.day === yesterday && it.day >= guideStart) yesterdayIssue = true;
    all.push({
      key: "missing_z:" + it.shiftId,
      kind: "missing_z",
      title: `${zDayLabel(it.day)}-ний Z борлуулалт оруулах`,
      detail: "Ээлж хаагдсан ч энэ өдрийн борлуулалт ороогүй байна.",
      button: "Борлуулалт оруулах",
      target: "import",
    });
  }
  const pending = new Map<string, { shiftId: string; day: string; lines: number }>();
  for (const it of zInRange.filter((it) => it.state === "review")) pending.set(it.shiftId, { shiftId: it.shiftId, day: it.day, lines: 0 });
  for (const r of input.zReviews || []) if (inRange(r.day, input.startDay, input.endDay)) pending.set(r.shiftId, r);
  for (const r of [...pending.values()].sort((a, b) => (a.day < b.day ? 1 : -1))) {
    if (dayBlocks(r.day)) oldDayBlocks = true;
    if (r.day === yesterday && r.day >= guideStart) yesterdayIssue = true;
    all.push({
      key: "pending_z:" + r.shiftId,
      kind: "pending_z",
      title: `${zDayLabel(r.day)}-ний Z мөрийг батлах`,
      detail: r.lines > 0 ? `${r.lines} мөр эзний шалгалт хүлээж байна.` : "Z тайлан эзний шалгалт хүлээж байна.",
      button: "Z шалгах",
      target: "tasks",
    });
  }

  // 4. Тоолох, 5. жор, үнэ (одоо байгаа «Эхлээд хийх 3 ажил»-ын мөрүүд).
  const a = input.analytics;
  const confirmed = (Array.isArray(a?.grades) ? a.grades : []).filter((row: any) => row?.owner_confirmed);
  const rows = [...(a?.fix_list || []), ...confirmed].filter((row: any) => row.fixable !== false || row.owner_confirmed);
  // Хэзээ ч хэрэглэгдээгүй барааг тоолохыг шаардахгүй.
  const fixes = topFixActions(rows, 50).filter((row: any) => !row.owner_confirmed && !row.unused);
  for (const row of fixes.filter((r: any) => r.action === "count")) {
    if (!countStillPossible(row, input.endDay, today)) continue;
    all.push({
      key: "count:" + row.ingredient_id,
      kind: "count",
      title: `${row.name} тоолох`,
      detail: nextMonthStartCount(row, input.endDay, today) ? NEXT_MONTH_START_TEXT : gradeGuide(row).steps[0] || "",
      button: "Тоолох хэсэг рүү",
      target: "inventory",
      row,
    });
  }
  const lock = profitLockState(fin || {});
  if (fin?.has_unmapped_recipes) {
    const names: string[] = lock.missingNames.slice(0, 3);
    all.push({
      key: "recipe",
      kind: "recipe",
      title: "Жоргүй цэсийн жор оруулах",
      detail: names.length ? `Жоргүй: ${names.join(", ")}${lock.missingCount > names.length ? ` болон бусад ${lock.missingCount - names.length}` : ""}.` : "Борлуулсан зарим цэс жоргүй байна.",
      button: "Жор оруулах",
      target: "recipes",
    });
  }
  for (const row of fixes.filter((r: any) => r.action && r.action !== "count")) {
    const action = row.action as "price" | "duplicate" | "date";
    all.push({
      key: action + ":" + row.ingredient_id,
      kind: action,
      title: action === "price" ? `${row.name}: үнэ оруулах` : action === "duplicate" ? `${row.name}: давхардсан орлого шалгах` : `${row.name}: огноо засах`,
      detail: (row.reasons || []).join(". "),
      button: action === "price" ? "Үнэ оруулах" : action === "duplicate" ? "Шалгах" : "Огноо засах",
      target: action,
      row,
    });
  }

  const cu = input.catchup;
  const failed = input.analyticsState === "failed" || input.shiftsState === "failed" || input.zState === "failed" || cu?.state === "failed";
  const loading = !failed && (input.analyticsState === "loading" || input.shiftsState === "loading" || input.zState === "loading" || cu?.state === "loading");
  const steps = all.slice(0, OWNER_STEPS_CAP);
  // Ашиг: ачаалагдаагүй эсвэл борлуулалт, өртөг дутуу бол «—». Бусад үед одоо байгаа ашгийн түгжээгээр.
  const blocking = lock.costMissing || all.some((step) => step.kind === "recipe") || oldDayBlocks || Boolean(cu?.salesBlocking);
  const incomplete = failed || loading || blocking || !fin;
  const profitText = incomplete ? "—" : money(fin.net_profit);
  // Хоосон өдөр урсгалд харагдана: жагсаалт хоосон ч «дууссан» биш.
  const anyLeft = all.length > 0 || Boolean(cu?.show);
  const status: OwnerStepsResult["status"] = failed ? "failed" : loading ? "loading" : anyLeft ? "steps" : "complete";
  const yesterdayLine = !incomplete && (yesterdayIssue || Boolean(cu?.yesterdayOnly));
  return { status, steps: status === "steps" ? steps : [], total: all.length, salesText, profitText, blocking, yesterdayLine };
}
