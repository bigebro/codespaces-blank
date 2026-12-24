// src/lib/zReportServer.ts
// Z тайлангийн сервер талын нийтлэг үйлдлүүд (kiosk уншилт болон эзний баталгаажуулалт хоёуланд).
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { sanitizeName } from "@/lib/autoReconcile";
import { aliasCrossesSizes } from "@/lib/drinkSize";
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
  if (!imagePath || !imagePath.startsWith(clientId + "/")) return null;
  try {
    const { data } = await supabaseAdmin.storage.from(Z_BUCKET).download(zSidecarPath(imagePath));
    return data ? JSON.parse(await data.text()) : null;
  } catch {
    return null;
  }
}

// Уншилтын үр дүнг Z зургийн хажууд JSON файл болгон хадгална (шинэ хүснэгт, багана үүсгэхгүй).
export async function writeSidecar(imagePath: string | null, clientId: string, patch: Record<string, unknown>) {
  if (!imagePath || !imagePath.startsWith(clientId + "/")) return;
  const prev = (await readSidecar(imagePath, clientId)) || {};
  const next = { ...prev, ...patch, updated_at: new Date().toISOString() };
  await supabaseAdmin.storage
    .from(Z_BUCKET)
    .upload(zSidecarPath(imagePath), Buffer.from(JSON.stringify(next)), { contentType: "application/json", upsert: true, cacheControl: "0" });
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
  if (!ownerReview && existing.some((id) => !saved.has(id))) return { status: "duplicate" };

  const { data: productRows } = await supabaseAdmin.from("products").select("name, selling_price").eq("client_id", clientId);
  const byKey = new Map(((productRows || []) as ZProduct[]).map((p) => [sanitizeName(p.name), p]));
  const picks: ZSaveLine[] = [];
  const learnedBatch: { client_id: string; pos_name: string; official_product_name: string }[] = [];
  for (const raw of Array.isArray(input.rawPicks) ? input.rawPicks : []) {
    const product = byKey.get(sanitizeName(String(raw?.productName || "")));
    const qty = Math.round(Number(raw?.qty));
    const revenue = Number(raw?.revenue);
    const zName = String(raw?.zName || "").replace(/\s+/g, " ").trim();
    if (!product || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(revenue) || revenue < 0) continue;
    picks.push({ zName, productName: product.name, qty, revenue });
    if (zName && sanitizeName(zName) !== sanitizeName(product.name) && !aliasCrossesSizes(zName, product.name)) {
      learnedBatch.push({ client_id: clientId, pos_name: zName, official_product_name: product.name });
    }
  }
  const ids = await insertSales(clientId, day, picks);
  // Сонголтыг ПОС импортын нэрийн холбоос (learned_menus) руу санана: дараагийн удаа шууд таарна.
  if (learnedBatch.length) {
    await supabaseAdmin.from("learned_menus").upsert(learnedBatch, { onConflict: "client_id,pos_name" });
  }
  const skipped = Array.isArray(input.skipped) ? input.skipped.map(String).slice(0, 50) : [];
  const resolved = new Set(input.resolvedKeys);
  const remaining = (Array.isArray(input.prev.uncertain) ? input.prev.uncertain : []).filter((u: any) => !resolved.has(String(u?.key)));
  await writeSidecar(input.shiftImage, clientId, {
    status: remaining.length ? "partial" : "saved",
    picked: [...(Array.isArray(input.prev.picked) ? input.prev.picked : []), ...picks],
    skipped: [...(Array.isArray(input.prev.skipped) ? input.prev.skipped : []), ...skipped],
    saved_ids: [...input.savedIds, ...ids],
    uncertain: remaining,
  });
  return { status: "saved", ids, picks };
}
