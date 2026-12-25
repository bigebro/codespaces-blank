// src/lib/zReportServer.ts
// Z тайлангийн сервер талын нийтлэг үйлдлүүд (kiosk уншилт болон эзний баталгаажуулалт хоёуланд).
import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { sanitizeName } from "@/lib/autoReconcile";
import { aliasCrossesSizes } from "@/lib/drinkSize";
import { isOwnStoragePath } from "@/lib/storageFolder";
import { businessDateIso, zSidecarPath, type ZProduct, type ZSaveLine } from "@/lib/zReport";

export const Z_BUCKET = "receipts_evidence";

export async function dayHasSales(clientId: string, day: string) {
  const { data } = await supabaseAdmin
    .from("sales_logs")
    .select("id")
    .eq("client_id", clientId)
    .gte("date", ubDayStartIso(day))
    .lte("date", ubDayEndIso(day))
    .limit(1000);
  return (data || []).map((r: { id: string }) => r.id);
}

// Гараар борлуулалт оруулахтай ижил мөр: client_id, product_name, quantity_sold, total_revenue, date.
// Гар оруулга нөөцөөс шууд хасдаггүй (зарцуулалтыг жороор тооцдог) тул энд ч хасахгүй.
export async function insertSales(clientId: string, day: string, lines: ZSaveLine[]) {
  if (!lines.length) return [] as string[];
  const date = businessDateIso(day);
  const rows = lines.map((l) => ({
    client_id: clientId,
    product_name: l.productName,
    quantity_sold: Math.round(l.qty),
    total_revenue: Math.round(l.revenue * 100) / 100,
    date,
  }));
  const { data, error } = await supabaseAdmin.from("sales_logs").insert(rows).select("id");
  if (error) throw new Error(error.message);
  clearAnalyticsCache(clientId);
  return (data || []).map((r: { id: string }) => r.id);
}

export async function readSidecar(imagePath: string | null, clientId: string): Promise<Record<string, any> | null> {
  if (!isOwnStoragePath(clientId, imagePath)) return null;
  try {
    const { data } = await supabaseAdmin.storage.from(Z_BUCKET).download(zSidecarPath(imagePath));
    return data ? JSON.parse(await data.text()) : null;
  } catch {
    return null;
  }
}

// Уншилтын үр дүнг Z зургийн хажууд JSON файл болгон хадгална (шинэ хүснэгт, багана үүсгэхгүй).
export async function writeSidecar(imagePath: string | null, clientId: string, patch: Record<string, unknown>) {
  if (!isOwnStoragePath(clientId, imagePath)) return;
  const prev = (await readSidecar(imagePath, clientId)) || {};
  const next = { ...prev, ...patch, updated_at: new Date().toISOString() };
  // Автомат уншилтын бичилт хуучин хэвээр (алдааг үл тоомсорлоно). Эзний баталгаажуулалт mergeResolved-д алдааг шалгана.
  await supabaseAdmin.storage
    .from(Z_BUCKET)
    .upload(zSidecarPath(imagePath), Buffer.from(JSON.stringify(next)), { contentType: "application/json", upsert: true, cacheControl: "0" });
}

// ===== Эзний баталгаажуулалтын давхардалгүй хадгалалт =====
// Борлуулалтын мөрийн id нь client + Z зураг + мөрийн key (+ нэг key-ээс хэд хэдэн мөр гарвал индекс)-ээс
// тогтмол үүснэ (UUID v5 хэлбэр). Дахин, зэрэг эсвэл өөр төхөөрөмжөөс ирсэн ижил баталгаа ижил id-тай тул
// sales_logs-ийн primary key дээр давхардвал алгасна: борлуулалт хоёр удаа нэмэгдэхгүй.
const Z_SALE_NAMESPACE = "5b0f6c1e-8d2a-4f57-9c3b-2e7a1d4f6a90";

export function zSaleId(clientId: string, imagePath: string | null, lineKey: string, index = 0): string {
  const ns = Buffer.from(Z_SALE_NAMESPACE.replace(/-/g, ""), "hex");
  const name = JSON.stringify([clientId, imagePath || "", lineKey, index]);
  const b = createHash("sha1").update(ns).update(name, "utf8").digest().subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Энэ хүсэлтийн мөрүүд sidecar-т аль хэдийн шийдэгдсэн (дахин ирсэн хүсэлт) эсэх. */
export function alreadyResolved(sidecar: Record<string, any> | null, keys: string[]): boolean {
  if (!sidecar || !keys.length) return false;
  if (!["partial", "review", "saved"].includes(String(sidecar.status))) return false;
  const open = new Set((Array.isArray(sidecar.uncertain) ? sidecar.uncertain : []).map((u: any) => String(u?.key)));
  return !keys.some((k) => open.has(k));
}

/**
 * Эзний шийдвэрийг sidecar-д бичнэ. Бичихийн өмнө дахин уншиж, энэ хооронд өөр хүсэлт/төхөөрөмжийн
 * шийдсэн мөрийг буцааж нээхгүй, тэдгээрийн нэмсэн мөр, id-г дарж бичихгүй. Бичсэний дараа дахин уншиж
 * өөрийн шийдвэр алга болсон бол (өөр бичилт дарсан) нэг удаа нийлүүлж дахин бичнэ.
 */
async function mergeResolved(
  clientId: string,
  imagePath: string | null,
  prev: Record<string, any>,
  resolvedKeys: string[],
  add: { picked: ZSaveLine[]; skipped: string[]; ids: string[] },
) {
  if (!imagePath || !isOwnStoragePath(clientId, imagePath)) return;
  const resolved = new Set(resolvedKeys);
  const write = async () => {
    const cur = (await readSidecar(imagePath, clientId)) || prev;
    const curResolved = strs(cur.resolved_keys);
    // Энэ хүсэлтийн бүх мөр аль хэдийн бичигдсэн (зэрэг ирсэн ижил хүсэлт түрүүлсэн) бол дахин нэмэхгүй.
    // Дахин уншсаны дараа хуучин resolved_keys үлдэж болно: одоо нээлттэй байгаа мөр шинэ шийдвэр.
    const openNow = new Set((Array.isArray(cur.uncertain) ? cur.uncertain : []).map((u: any) => String(u?.key)));
    const fresh = !resolvedKeys.length || resolvedKeys.some((k) => !curResolved.includes(k) || openNow.has(k));
    const uncertain = (Array.isArray(cur.uncertain) ? cur.uncertain : []).filter((u: any) => !resolved.has(String(u?.key)));
    const union = (a: string[], b: string[]) => [...a, ...b.filter((x) => !a.includes(x))];
    const next = {
      ...cur,
      status: uncertain.length ? "partial" : "saved",
      picked: fresh ? [...(Array.isArray(cur.picked) ? cur.picked : []), ...add.picked] : cur.picked || [],
      skipped: fresh ? [...(Array.isArray(cur.skipped) ? cur.skipped : []), ...add.skipped] : cur.skipped || [],
      saved_ids: union(strs(cur.saved_ids), add.ids),
      uncertain,
      resolved_keys: union(curResolved, resolvedKeys),
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabaseAdmin.storage
      .from(Z_BUCKET)
      .upload(zSidecarPath(imagePath), Buffer.from(JSON.stringify(next)), { contentType: "application/json", upsert: true, cacheControl: "0" });
    if (error) throw new Error("z sidecar write failed: " + error.message);
  };
  await write();
  const back = await readSidecar(imagePath, clientId);
  if (back && resolvedKeys.length) {
    const kept = new Set(strs(back.resolved_keys));
    if (!resolvedKeys.every((k) => kept.has(k))) await write();
  }
}

/** Эзний сонгосон мөрүүдийг хадгална. Энэ уншилтаар хадгалсан мөрөөс өөр борлуулалт тухайн өдөр байвал давхар тоолохгүй. */
export async function confirmPicks(input: {
  clientId: string;
  day: string;
  shiftImage: string | null;
  savedIds: string[];
  rawPicks: unknown;
  skipped: unknown;
  /** Эзний шийдсэн (сонгосон эсвэл алгассан) мөрийн key-үүд. Бусад нь sidecar-д үлдэнэ. */
  resolvedKeys: string[];
  prev: Record<string, any>;
}): Promise<{ status: "duplicate" } | { status: "saved"; ids: string[]; picks: ZSaveLine[] }> {
  const { clientId, day } = input;
  const saved = new Set(input.savedIds);
  const existing = await dayHasSales(clientId, day);
  // Хоёр дахь Z тайлангийн эзний шалгалт: эзэн өөрөө сонгосон мөрийг л нэмнэ.
  // review_reason нь эхний баталгаажуулалтын дараа төлөв «partial» болсон ч үлдэнэ.
  const ownerReview = input.prev?.status === "review" || Boolean(input.prev?.review_reason);
  // Энэ Z тайлангийн өөр мөрийг эзэн баталж нэмсэн борлуулалт (өөр төхөөрөмж, эсвэл sidecar бичигдээгүй
  // өмнөх оролдлого) нь «өөр борлуулалт» биш. Тэдгээрийн id тогтмол тул key-ээс нь дахин тооцоолж таньна.
  const knownKeys = new Set([
    ...(Array.isArray(input.prev.uncertain) ? input.prev.uncertain : []).map((u: any) => String(u?.key)),
    ...strs(input.prev.resolved_keys),
    ...input.resolvedKeys,
  ]);
  const ownIds = new Set<string>();
  for (const k of knownKeys) for (let i = 0; i < 3; i++) ownIds.add(zSaleId(clientId, input.shiftImage, k, i));
  if (!ownerReview && existing.some((id) => !saved.has(id) && !ownIds.has(id))) return { status: "duplicate" };

  const { data: productRows } = await supabaseAdmin.from("products").select("name, selling_price").eq("client_id", clientId);
  const byKey = new Map(((productRows || []) as ZProduct[]).map((p) => [sanitizeName(p.name), p]));
  const picks: ZSaveLine[] = [];
  const pickKeys: string[] = [];
  const rawList: any[] = Array.isArray(input.rawPicks) ? input.rawPicks : [];
  const learnedBatch: { client_id: string; pos_name: string; official_product_name: string }[] = [];
  for (let ri = 0; ri < rawList.length; ri++) {
    const raw = rawList[ri];
    const product = byKey.get(sanitizeName(String(raw?.productName || "")));
    const qty = Math.round(Number(raw?.qty));
    const revenue = Number(raw?.revenue);
    const zName = String(raw?.zName || "").replace(/\s+/g, " ").trim();
    if (!product || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(revenue) || revenue < 0) continue;
    picks.push({ zName, productName: product.name, qty, revenue });
    // Нэг мөр = нэг key. Key-үүд picks-тэй ижил дараалалтай ирнэ; таарахгүй бол Z нэрээр ялгана.
    pickKeys.push(input.resolvedKeys.length === rawList.length ? input.resolvedKeys[ri] : input.resolvedKeys.length === 1 ? input.resolvedKeys[0] : "z:" + zName);
    if (zName && sanitizeName(zName) !== sanitizeName(product.name) && !aliasCrossesSizes(zName, product.name)) {
      learnedBatch.push({ client_id: clientId, pos_name: zName, official_product_name: product.name });
    }
  }
  const ids = await insertSalesOnce(clientId, day, picks, pickKeys, input.shiftImage);
  // Сонголтыг ПОС импортын нэрийн холбоос (learned_menus) руу санана: дараагийн удаа шууд таарна.
  if (learnedBatch.length) {
    await supabaseAdmin.from("learned_menus").upsert(learnedBatch, { onConflict: "client_id,pos_name" });
  }
  const skipped = Array.isArray(input.skipped) ? input.skipped.map(String).slice(0, 50) : [];
  await mergeResolved(clientId, input.shiftImage, input.prev, input.resolvedKeys, { picked: picks, skipped, ids });
  return { status: "saved", ids, picks };
}

// Гараар оруулахтай ижил мөр, гэхдээ тогтмол id-тай: id нь аль хэдийн байвал (дахин ирсэн баталгаа) алгасна.
async function insertSalesOnce(clientId: string, day: string, lines: ZSaveLine[], lineKeys: string[], imagePath: string | null) {
  if (!lines.length) return [] as string[];
  const date = businessDateIso(day);
  const used = new Map<string, number>();
  const rows = lines.map((l, i) => {
    const k = lineKeys[i] ?? "i" + i;
    const n = used.get(k) || 0;
    used.set(k, n + 1);
    return {
      id: zSaleId(clientId, imagePath, k, n),
      client_id: clientId,
      product_name: l.productName,
      quantity_sold: Math.round(l.qty),
      total_revenue: Math.round(l.revenue * 100) / 100,
      date,
    };
  });
  const { error } = await supabaseAdmin.from("sales_logs").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  clearAnalyticsCache(clientId);
  return rows.map((r) => r.id);
}
