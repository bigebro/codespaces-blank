// Хадгалалтын хавтас: client_id (кафейн нэр) нь хадгалалтын түлхүүрт зөвшөөрөгдсөн тэмдэгттэй бол өнөөдрийнхөөрөө,
// үгүй бол (кирилл г.м.) серверийн нууц түлхүүрээр хийсэн HMAC хавтас. Зөвхөн сервер талд импортолно.
import { createHmac } from "crypto";

// Supabase Storage-ийн зөвшөөрдөг түлхүүрийн тэмдэгтүүд.
const SAFE_KEY = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)+$/;
// Шинэ хавтасны хэлбэр. Ийм нэртэй кафе өөрийн нэрээ хавтас болгон авахгүй (өөр кафейн хавтсыг эзэмшихээс сэргийлнэ).
const HASHED_FOLDER = /^olh_[0-9a-f]{40}$/;

export function storageFolder(clientId: string): string {
  const id = String(clientId || "");
  if (SAFE_KEY.test(id) && !HASHED_FOLDER.test(id)) return id;
  const secret = process.env.STORAGE_FOLDER_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!secret) throw new Error("Storage folder secret missing");
  return "olh_" + createHmac("sha256", secret).update(id, "utf8").digest("hex").slice(0, 40);
}

/** Зам нь энэ кафейн хавтсанд (subfolder өгвөл түүний дотор) байгаа бөгөөд .. зэрэг тойрох оролдлогогүй эсэх. */
export function isOwnStoragePath(clientId: string, path: string | null | undefined, subfolder?: string): path is string {
  if (!clientId || !path) return false;
  const p = String(path);
  if (p.includes("..") || p.includes("\\") || p.includes("\0") || p.startsWith("/") || /%(2e|2f|5c)/i.test(p)) return false;
  let folder: string;
  try {
    folder = storageFolder(clientId);
  } catch {
    return false;
  }
  const prefix = subfolder ? `${folder}/${subfolder}/` : `${folder}/`;
  return p.startsWith(prefix) && p.length > prefix.length;
}
