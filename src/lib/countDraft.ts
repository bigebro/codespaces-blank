// Тооллогын ноорог: утсанд дуудлага ирэх, хуудас дахин ачаалагдахад оруулсан тоо алга болохгүй.
// Зөвхөн энэ төхөөрөмжийн localStorage-д хадгална. Эцсийн хадгалалт амжилттай болох,
// эсвэл хэрэглэгч ноорог устгах үед л цэвэрлэнэ.

import { bottleDraftHasEntry, parseBottleDraft } from "@/lib/bottleCount";
import { isRoughDraftFilled, parseRoughDraft } from "@/lib/roughCount";

export type CountDraftValues = Record<string, string>;

export function isDraftFilled(value: string | undefined | null) {
  const text = String(value ?? "").trim();
  if (!text) return false;
  const bottle = parseBottleDraft(text);
  if (bottle) return bottleDraftHasEntry(bottle);
  if (parseRoughDraft(text) || isRoughDraftFilled(text)) return true;
  return true;
}


const PREFIX = "operlink_count_draft";

export function countDraftKey(clientId: string, kind: string, branch = "main") {
  return `${PREFIX}:${clientId}:${branch}:${kind}`;
}

export function loadCountDraft(key: string): CountDraftValues | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const values = parsed?.values;
    if (!values || typeof values !== "object") return null;
    const clean: CountDraftValues = {};
    for (const [id, val] of Object.entries(values)) {
      if (typeof val === "string" && isDraftFilled(val)) clean[id] = val;
    }
    return Object.keys(clean).length ? clean : null;
  } catch {
    return null;
  }
}

export function saveCountDraft(key: string, values: CountDraftValues) {
  if (typeof window === "undefined") return;
  try {
    const filled = Object.entries(values).filter(([, val]) => typeof val === "string" && isDraftFilled(val));
    window.localStorage.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), values: Object.fromEntries(filled) }));
  } catch {
    // localStorage дүүрсэн эсвэл хаалттай үед тооллого үргэлжилнэ.
  }
}

export function clearCountDraft(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function countSummary(items: { id: string; name: string }[], values: CountDraftValues) {
  const counted = items.filter((item) => isDraftFilled(values[item.id]));
  const uncounted = items.filter((item) => !isDraftFilled(values[item.id]));
  return { counted: counted.length, total: items.length, uncounted };
}
