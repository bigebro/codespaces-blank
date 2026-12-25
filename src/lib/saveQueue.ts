import { deleteQueuePhoto, withTimeout } from "./closeSnapshot";

// Хадгалах товчны дараалал (zApproveQueue.ts-ийн загвараар).
// Дэлгэц шууд хариулна, хадгалалт ард нь дарааллаараа явна.
// Нэг «lane» (ажилтан/ээлж) дотор дарааллаар нэг нэгээр, өөр lane зэрэг явна.
// Модулийн түвшинд хадгалагдана: цонх хаагдах, дэлгэц солигдох үед ч үргэлжилнэ.

export type SaveTokens = { deviceToken: string; workerToken: string };

export type SaveJob = {
  /** Давхар даралт, дахин оролдлогод ижил байх түлхүүр. */
  key: string;
  lane: string;
  /** Дэлгэцэд харуулах нэр. */
  label: string;
  /** Хүн бичсэн утгууд: амжилтгүй бол буцааж харуулна. */
  draft?: unknown;
  /** Товч дарах үед авсан ажилтан, ээлж. */
  workerToken?: string;
  shiftId?: string | null;
  /** Ээлж эхлэх үед баригдсан: releaseLane ирсэн id-г өгнө. */
  heldAtStart?: boolean;
  /** Сервер рүү илгээх. Алдаа гарвал throw хийнэ. */
  run: (ctx: { shiftId: string | null | undefined }) => Promise<void>;
  /** Амжилтгүй болсны дараа дэлгэцэд буцаах (маягтыг сэргээх). */
  onFail?: (message: string) => void;
  onDone?: () => void;
  /** Дахин ачаалахад сэргээх энгийн хүсэлт (logs.insert). */
  store?: StoredSave;
};

export type StoredSave = {
  key: string;
  lane: string;
  label: string;
  cafeId: string;
  workerName: string;
  ids: string[];
  logs: Record<string, unknown>[];
  aliases: Record<string, unknown>[];
  shiftId: string | null;
  heldAtStart: boolean;
  tokens: { deviceToken: string; workerToken: string };
  hasPhoto: boolean;
  photoFolder?: string;
  status: "pending" | "failed";
  message?: string;
};

export const SAVE_TIMEOUT_MS = 30000;
const STORE_KEY = "operlink_save_queue";

function readStore(): StoredSave[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function writeStore(list: StoredSave[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // Хадгалалт ажиллахгүй бол хуучин шигээ: зөвхөн санах ойд.
  }
}
function storePut(entry: StoredSave) {
  writeStore([...readStore().filter((e) => !(e.key === entry.key && e.lane === entry.lane)), entry]);
}
export function storeRemove(lane: string, key: string) {
  writeStore(readStore().filter((e) => !(e.key === key && e.lane === lane)));
  // Амжилттай хадгалагдсан эсвэл хаасан бичлэгийн зураг таблет дээр үлдэхгүй.
  void deleteQueuePhoto(key);
}
export function storedSavesForCafe(cafeId: string) {
  return readStore().filter((e) => e.cafeId === cafeId);
}
export function updateStoredShift(lane: string, key: string, shiftId: string | null) {
  const list = readStore();
  const e = list.find((x) => x.key === key && x.lane === lane);
  if (e) {
    e.shiftId = shiftId;
    e.heldAtStart = false;
    writeStore(list);
  }
}
/** Сэргээсэн бичлэгийг амжилтгүй гэж харуулна (дахин илгээх нь retrySave). */
export function restoreFailedSave(job: SaveJob, message: string) {
  const s = get(job.lane);
  if (s.failed.some((f) => f.key === job.key) || active.get(job.lane)?.has(job.key)) return;
  set(job.lane, { failed: [...s.failed, { key: job.key, label: job.label, message, draft: job.draft, job }] });
  syncWarn();
}

export type FailedSave = { key: string; label: string; message: string; draft?: unknown; job: SaveJob };

export type LaneState = {
  pending: number;
  failed: FailedSave[];
  /** Ээлж эхэлж байгаа: ээлжийн id иртэл хадгалалтыг барина. */
  holding: boolean;
  shiftId: string | null | undefined;
};

const EMPTY: LaneState = { pending: 0, failed: [], holding: false, shiftId: undefined };
const lanes = new Map<string, LaneState>();
const DONE = Promise.resolve();
const chains = new Map<string, Promise<void>>();
const held = new Map<string, SaveJob[]>();
const active = new Map<string, Set<string>>();
const insertWaits = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const l of listeners) l();
}
export function subscribeSaveQueue(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const saveQueueVersion = () => version;
const get = (lane: string): LaneState => lanes.get(lane) || EMPTY;
function set(lane: string, patch: Partial<LaneState>) {
  lanes.set(lane, { ...get(lane), ...patch });
  emit();
}
export const saveLane = (lane: string) => get(lane);

export function saveQueuePendingTotal() {
  let n = 0;
  for (const s of lanes.values()) n += s.pending;
  return n;
}
export function saveQueueFailedAll(): FailedSave[] {
  const out: FailedSave[] = [];
  for (const s of lanes.values()) for (const f of s.failed) out.push(f);
  return out;
}
export function saveQueueUnsavedTotal() {
  let n = saveQueuePendingTotal();
  for (const s of lanes.values()) n += s.failed.length;
  return n;
}

function warn(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = "";
}
function syncWarn() {
  if (typeof window === "undefined") return;
  if (saveQueueUnsavedTotal() > 0) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}

async function runJob(job: SaveJob) {
  const lane = job.lane;
  try {
    await withTimeout(job.run({ shiftId: job.shiftId }), SAVE_TIMEOUT_MS, "Хариу удаж байна. Хадгалагдсан эсэх нь тодорхойгүй.");
    if (job.store) storeRemove(job.lane, job.key);
    job.onDone?.();
  } catch (e: any) {
    const message = String(e?.message || "Хадгалж чадсангүй.");
    if (job.store) storePut({ ...job.store, shiftId: job.shiftId ?? null, heldAtStart: Boolean(job.heldAtStart && job.shiftId == null), status: "failed", message });
    const s = get(lane);
    set(lane, { failed: [...s.failed.filter((f) => f.key !== job.key), { key: job.key, label: job.label, message, draft: job.draft, job }] });
    try {
      job.onFail?.(message);
    } catch {}
  } finally {
    active.get(lane)?.delete(job.key);
    set(lane, { pending: Math.max(0, get(lane).pending - 1) });
    syncWarn();
  }
}

function schedule(job: SaveJob) {
  const prev = chains.get(job.lane) || Promise.resolve();
  const next = prev.then(() => runJob(job));
  chains.set(job.lane, next);
  return next;
}

/** Дараалалд нэмнэ. Аль хэдийн хүлээгдэж байгаа түлхүүрийг дахин нэмэхгүй. */
export function enqueueSave(job: SaveJob): Promise<void> {
  const keys = active.get(job.lane) || new Set<string>();
  if (keys.has(job.key)) return chains.get(job.lane) || Promise.resolve();
  keys.add(job.key);
  active.set(job.lane, keys);
  const s = get(job.lane);
  set(job.lane, { pending: s.pending + 1, failed: s.failed.filter((f) => f.key !== job.key) });
  syncWarn();
  if (job.store) storePut({ ...job.store, status: "pending" });
  if (s.holding) {
    job.heldAtStart = true;
    if (job.store) storePut({ ...job.store, heldAtStart: true, status: "pending" });
    held.set(job.lane, [...(held.get(job.lane) || []), job]);
    return Promise.resolve();
  }
  return schedule(job);
}

export function retrySave(lane: string, key: string) {
  const f = get(lane).failed.find((x) => x.key === key);
  if (!f) return Promise.resolve();
  return enqueueSave(f.job);
}

/** Амжилтгүй болсон бичлэгийг жагсаалтаас хасна (хүн өөрөө болих үед). */
export function dismissFailedSave(lane: string, key: string) {
  set(lane, { failed: get(lane).failed.filter((f) => f.key !== key) });
  storeRemove(lane, key);
  syncWarn();
}

/** Ээлж эхлэх хүсэлт явлаа: энэ lane-ийн хадгалалтыг id иртэл барина. */
export function holdLane(lane: string) {
  set(lane, { holding: true, shiftId: undefined });
}

/** Ээлж нээгдлээ: барьсан хадгалалтууд энэ ээлжийн id-тай дарааллаараа явна. */
export function releaseLane(lane: string, shiftId: string | null) {
  set(lane, { holding: false, shiftId });
  const list = held.get(lane) || [];
  held.delete(lane);
  for (const job of list) {
    if (job.heldAtStart) {
      job.shiftId = shiftId;
      job.heldAtStart = false;
      if (job.store) updateStoredShift(job.lane, job.key, shiftId);
    }
    schedule(job);
  }
  wakeHold(lane);
}

/** Ээлж эхэлсэнгүй: барьсан хадгалалтууд хадгалагдахгүй, шалтгаантайгаа буцаж гарна. */
export function failLane(lane: string, message: string) {
  const list = held.get(lane) || [];
  held.delete(lane);
  set(lane, { holding: false });
  for (const job of list) {
    const s = get(lane);
    set(lane, { failed: [...s.failed.filter((f) => f.key !== job.key), { key: job.key, label: job.label, message, draft: job.draft, job }], pending: Math.max(0, s.pending - 1) });
    active.get(lane)?.delete(job.key);
    try {
      job.onFail?.(message);
    } catch {}
  }
  wakeHold(lane);
  syncWarn();
}

/** Энэ lane-ийн бүх хадгалалт дуустал хүлээнэ (ээлж хаах, ажилтан солих, PIN). */
const holdWaiters = new Map<string, (() => void)[]>();
function wakeHold(lane: string) {
  const list = holdWaiters.get(lane) || [];
  holdWaiters.delete(lane);
  for (const w of list) w();
}

/** Энэ lane-ийн бүх хадгалалт дуустал хүлээнэ (ээлж хаах, ажилтан солих, PIN). */
export async function waitForLane(lane: string) {
  for (;;) {
    if (get(lane).holding) {
      await new Promise<void>((resolve) => holdWaiters.set(lane, [...(holdWaiters.get(lane) || []), resolve]));
      continue;
    }
    const chain = chains.get(lane) || DONE;
    await chain;
    if ((chains.get(lane) || DONE) === chain && !get(lane).holding) return;
  }
}

/** Гарах/ажилтан солихын өмнө: хүлээгдэж буй хадгалалт дуустал хүлээнэ, амжилтгүй үлдсэн бол тоог буцаана. */
export async function settleLaneBeforeLeave(lane: string) {
  await waitForLane(lane);
  return get(lane).failed.length;
}

/** Insert дуусахыг бүртгэнэ: буцаах (undo) нь эхлээд үүнийг хүлээнэ. */
export function trackInsert(ids: string[], p: Promise<unknown>) {
  const safe = p.catch(() => undefined);
  for (const id of ids) insertWaits.set(id, safe);
  void safe.then(() => {
    for (const id of ids) if (insertWaits.get(id) === safe) insertWaits.delete(id);
  });
}
export async function waitForInsert(id: string) {
  const p = insertWaits.get(id);
  if (p) await p;
}

export function newRowId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}
