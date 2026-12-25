// Ээлж хаалтын хуулбар: таблет дээр IndexedDB-д хадгална. Сервер баталгаажуулсны дараа л устгана.
// Хадгалалт ажиллахгүй бол null/false буцаана, хаалт хуучин шигээ үргэлжилнэ.

export type CloseSnapshot = {
  cafeId: string;
  shiftId: string;
  workerName: string;
  workerId: string;
  lane: string;
  tokens: { deviceToken: string; workerToken: string };
  cash: string;
  counted: any;
  postponed: boolean;
  endTimeAnswer: string;
  hoursAsk: boolean;
  skipRead: boolean;
  withoutPhoto: boolean;
  endTime: string;
  photo: Blob | null;
  photoName: string;
  photoUrl: string | null;
  stage: "closing" | "retake" | "upload_failed" | "error" | "pin" | "gone";
  message: string;
};

const DB = "operlink_kiosk";
const STORE = "close_snapshot";
const PHOTO = "save_photos";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains(PHOTO)) db.createObjectStore(PHOTO);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(store: string, key: string, value: unknown): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbGet(store: string, key: string): Promise<any> {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(store, "readonly").objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbDelete(store: string, key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export const saveCloseSnapshot = (snap: CloseSnapshot) => idbPut(STORE, snap.cafeId || "cafe", snap);
export async function loadCloseSnapshot(cafeId: string): Promise<CloseSnapshot | null> {
  const snap = await idbGet(STORE, cafeId || "cafe");
  return snap && snap.cafeId === cafeId ? (snap as CloseSnapshot) : null;
}
export const deleteCloseSnapshot = (cafeId: string) => idbDelete(STORE, cafeId || "cafe");

export const saveQueuePhoto = (key: string, blob: Blob) => idbPut(PHOTO, key, blob);
export const loadQueuePhoto = (key: string) => idbGet(PHOTO, key) as Promise<Blob | undefined>;
export const deleteQueuePhoto = (key: string) => idbDelete(PHOTO, key);

/** Хугацаатай хүлээлт: хугацаа дуусвал алдаа. */
export function withTimeout<T>(p: Promise<T>, ms: number, message = "Хариу удаж байна. Дахин оролдоно уу."): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer)) as Promise<T>;
}
