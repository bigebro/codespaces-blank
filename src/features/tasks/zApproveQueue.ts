// Z тайлангийн «Батлах» / «Алгасах» / бөөн батлах хадгалалтын дараалал.
// Модулийн түвшинд хадгалагдана: самбар хаагдах, хуудас солигдох (unmount) үед ч үргэлжилнэ.
// Нэг ээлжийн хадгалалтууд дарааллаараа нэг нэгээр, өөр ээлжүүд зэрэг явна.
import { supabase } from "@/lib/supabase";

export type ZMenuItem = { name: string; price: number };
export type ZJobBody = Record<string, unknown>;
export type ZJobResult = { product?: ZMenuItem | null; duplicate?: string | null; pricesUpdated?: boolean };

type Job = {
  shiftId: string;
  clientId?: string;
  keys: string[];
  body: ZJobBody;
  choices: Record<string, { product: string; qty: string }>;
  bulkPrices: boolean;
};

export type ZShiftQueue = {
  /** Хадгалагдаж байгаа эсвэл хадгалагдсан (дараагийн шинэчлэлт хүртэл нуух) мөрүүд. */
  hidden: string[];
  /** Амжилтгүй болсон мөр: мессеж, дахин илгээх хүсэлт. */
  failed: Record<string, { message: string; job: Job }>;
  pending: number;
  /** Хадгалалтын дараа бусад мөрд харуулах шинэчилсэн/нэмсэн цэс. */
  menu: ZMenuItem[];
  notice: string;
  /** Дараалал дуусахад шинэчлэлт хийгдээгүй (самбар unmount байсан) бол дараагийн mount уншина. */
  stale: boolean;
};

const EMPTY: ZShiftQueue = { hidden: [], failed: {}, pending: 0, menu: [], notice: "", stale: false };
const shifts = new Map<string, ZShiftQueue>();
const chains = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const refreshers = new Map<string, () => Promise<void>>();
let version = 0;
let sender: ((shiftId: string, body: ZJobBody) => Promise<any>) | null = null;

function emit() {
  version += 1;
  for (const l of listeners) l();
}
function get(shiftId: string): ZShiftQueue {
  return shifts.get(shiftId) || EMPTY;
}
function set(shiftId: string, patch: Partial<ZShiftQueue>) {
  shifts.set(shiftId, { ...get(shiftId), ...patch });
  emit();
}

export function subscribeZQueue(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const zQueueVersion = () => version;
export const zShiftQueue = (shiftId: string) => get(shiftId);
export function zQueuePendingTotal() {
  let n = 0;
  for (const s of shifts.values()) n += s.pending;
  return n;
}

export function registerZRefresh(shiftId: string, fn: () => Promise<void>) {
  refreshers.set(shiftId, fn);
  if (get(shiftId).stale && get(shiftId).pending === 0) {
    set(shiftId, { stale: false });
    void fn();
  }
  return () => {
    if (refreshers.get(shiftId) === fn) refreshers.delete(shiftId);
  };
}

/** Зөвхөн шалгах скриптэд: сервер рүү илгээхийг орлуулна. */
export function setZSender(fn: typeof sender) {
  sender = fn;
}

async function post(shiftId: string, body: ZJobBody) {
  if (sender) return sender(shiftId, body);
  const { data: session } = await supabase.auth.getSession();
  const res = await fetch("/api/dashboard/z-report", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.session?.access_token || "") },
    body: JSON.stringify({ shiftId, ...body }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw new Error(out.message || "Хадгалж чадсангүй.");
  return out;
}

function warn(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = "";
}
function syncWarn() {
  if (typeof window === "undefined") return;
  if (zQueuePendingTotal() > 0) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}

async function run(job: Job) {
  const { shiftId } = job;
  try {
    const out = await post(shiftId, job.body);
    const s = get(shiftId);
    const patch: Partial<ZShiftQueue> = {};
    const changed = out?.product && typeof out.product.name === "string" ? (out.product as ZMenuItem) : null;
    if (changed) patch.menu = [changed, ...s.menu.filter((m) => m.name !== changed.name)];
    if (job.bulkPrices && job.clientId && !sender) {
      // Шинэчилсэн үнийг бусад мөрийн сонголтод шууд харуулна.
      const { data: rows } = await supabase.from("products").select("name, selling_price").eq("client_id", job.clientId);
      if (rows) patch.menu = rows.map((p: any) => ({ name: String(p.name || ""), price: Number(p.selling_price) || 0 })).filter((p) => p.name);
    }
    if (out?.status === "duplicate") patch.notice = out.message || "Давхар тоолохгүй.";
    set(shiftId, patch);
  } catch (e: any) {
    const s = get(shiftId);
    const message = (e?.message || "Хадгалж чадсангүй.") + " Дахин оролдоно уу.";
    const failed = { ...s.failed };
    for (const k of job.keys) failed[k] = { message, job };
    // Амжилтгүй мөр буцаж гарна, сонголт нь хадгалагдсан хэвээр. Дараагийн мөрүүд үргэлжилнэ.
    set(shiftId, { failed, hidden: s.hidden.filter((k) => !job.keys.includes(k)) });
  } finally {
    const s = get(shiftId);
    const pending = Math.max(0, s.pending - 1);
    set(shiftId, { pending });
    if (pending === 0) {
      const refresh = refreshers.get(shiftId);
      if (refresh) {
        try {
          await refresh();
        } finally {
          // Шинэчлэлтийн дараа сервер дээр шийдэгдсэн мөрүүд жагсаалтаас гарсан байна.
          // Шинэчлэлт хийж байх зуур шинэ мөр дараалалд орсон бол түүнийг нуусан хэвээр үлдээнэ.
          if (get(shiftId).pending === 0) set(shiftId, { hidden: [], stale: false });
        }
      } else {
        set(shiftId, { stale: true });
      }
    }
    syncWarn();
  }
}

function enqueue(job: Job) {
  const s = get(job.shiftId);
  const failed = { ...s.failed };
  for (const k of job.keys) delete failed[k];
  set(job.shiftId, {
    failed,
    hidden: [...s.hidden.filter((k) => !job.keys.includes(k)), ...job.keys],
    pending: s.pending + 1,
    notice: "",
  });
  syncWarn();
  const prev = chains.get(job.shiftId) || Promise.resolve();
  const next = prev.then(() => run(job));
  chains.set(job.shiftId, next);
  return next;
}

/** Мөрийг батлах/алгасах. Аль хэдийн дараалалд байгаа мөрийг дахин нэмэхгүй (давхар даралт). */
export function enqueueZResolve(job: Omit<Job, "bulkPrices">) {
  const hidden = new Set(get(job.shiftId).hidden);
  if (job.keys.every((k) => hidden.has(k))) return Promise.resolve();
  return enqueue({ ...job, bulkPrices: false });
}

export function enqueueZBulk(job: Omit<Job, "bulkPrices"> & { bulkPrices: boolean }) {
  const hidden = new Set(get(job.shiftId).hidden);
  const keys = job.keys.filter((k) => !hidden.has(k));
  if (!keys.length) return Promise.resolve();
  return enqueue({ ...job, keys, body: { ...job.body, keys } });
}

export function retryZFailed(shiftId: string, key: string) {
  const f = get(shiftId).failed[key];
  if (!f) return Promise.resolve();
  return enqueue({ ...f.job });
}

