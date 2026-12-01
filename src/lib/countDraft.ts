// Тооллогын ноорог: утсанд дуудлага ирэх, хуудас дахин ачаалагдахад оруулсан тоо алга болохгүй.
// Зөвхөн энэ төхөөрөмжийн localStorage-д хадгална. Эцсийн хадгалалт амжилттай болох,
// эсвэл хэрэглэгч ноорог устгах үед л цэвэрлэнэ.

export type CountDraftValues = Record<string, string>;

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
      if (typeof val === "string" && val.trim() !== "") clean[id] = val;
    }
    return Object.keys(clean).length ? clean : null;
  } catch {
    return null;
  }
}

export function saveCountDraft(key: string, values: CountDraftValues) {
  if (typeof window === "undefined") return;
  try {
    const filled = Object.entries(values).filter(([, val]) => typeof val === "string" && val.trim() !== "");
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
  const counted = items.filter((item) => String(values[item.id] ?? "").trim() !== "");
  const uncounted = items.filter((item) => String(values[item.id] ?? "").trim() === "");
  return { counted: counted.length, total: items.length, uncounted };
}
