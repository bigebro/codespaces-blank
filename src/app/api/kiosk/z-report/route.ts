import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireKioskWorker } from "@/lib/kioskAuth";
import { zReaderGate } from "@/lib/subscription";
import { readZReportImage } from "@/lib/gemini";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { sanitizeName } from "@/lib/autoReconcile";
import {
  Z_MSG,
  businessDateIso,
  evaluateZReads,
  normalizeZRead,
  zSidecarPath,
  type ZLearned,
  type ZProduct,
  type ZSaveLine,
} from "@/lib/zReport";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BUCKET = "receipts_evidence";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

async function dayHasSales(clientId: string, day: string) {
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
async function insertSales(clientId: string, day: string, lines: ZSaveLine[]) {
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

// Уншилтын үр дүнг Z зургийн хажууд JSON файл болгон хадгална (шинэ хүснэгт, багана үүсгэхгүй).
async function writeSidecar(imagePath: string | null, clientId: string, patch: Record<string, unknown>) {
  if (!imagePath || !imagePath.startsWith(clientId + "/")) return;
  const path = zSidecarPath(imagePath);
  let prev: Record<string, unknown> = {};
  try {
    const { data } = await supabaseAdmin.storage.from(BUCKET).download(path);
    if (data) prev = JSON.parse(await data.text());
  } catch {
    prev = {};
  }
  const next = { ...prev, ...patch, updated_at: new Date().toISOString() };
  await supabaseAdmin.storage
    .from(BUCKET)
    .upload(path, Buffer.from(JSON.stringify(next)), { contentType: "application/json", upsert: true });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const worker = await requireKioskWorker(String(body.deviceToken || ""), String(body.workerToken || ""));
    if (!worker) return reply({ ok: false, message: "Таблет нэвтрэлт хүчингүй." }, 401);
    const clientId = worker.clientId;

    const gate = await zReaderGate(clientId);
    if (!gate.ok) return reply({ ok: true, status: gate.status, message: gate.message });

    const shiftId = String(body.shiftId || "");
    if (!shiftId) return reply({ ok: false, message: "Ээлж олдсонгүй." }, 400);
    const { data: shift } = await supabaseAdmin
      .from("shifts")
      .select("id, client_id, start_time, pos_z_image_url")
      .eq("id", shiftId)
      .eq("client_id", clientId)
      .maybeSingle();
    if (!shift) return reply({ ok: false, message: "Ээлж олдсонгүй." }, 404);
    const day = ubDay(shift.start_time);
    const shiftImage = (shift.pos_z_image_url as string | null) || null;

    const [{ data: productRows }, { data: learnedRows }] = await Promise.all([
      supabaseAdmin.from("products").select("name, selling_price").eq("client_id", clientId),
      supabaseAdmin.from("learned_menus").select("pos_name, official_product_name").eq("client_id", clientId),
    ]);
    const products = (productRows || []) as ZProduct[];
    const learned = (learnedRows || []) as ZLearned[];

    const action = String(body.action || "read");

    if (action === "read") {
      // Давхар тоолохгүй: AI дуудах, автоматаар хадгалахаас өмнө шалгана.
      const existing = await dayHasSales(clientId, day);
      if (existing.length) return reply({ ok: true, status: "duplicate", message: Z_MSG.duplicate, businessDate: day });

      const imageBase64 = String(body.imageBase64 || "");
      if (!imageBase64) return reply({ ok: true, status: "retake", message: Z_MSG.retake, businessDate: day });
      const usedImage =
        typeof body.imagePath === "string" && body.imagePath.startsWith(clientId + "/pos_z_reports/")
          ? body.imagePath
          : shiftImage;

      // Хоёр бие даасан уншилт зэрэг: хоёул тохирвол л автоматаар хадгална.
      const started = Date.now();
      const [rawA, rawB] = await Promise.all([readZReportImage(imageBase64), readZReportImage(imageBase64)]);
      const readMs = Date.now() - started;
      const decision = evaluateZReads(normalizeZRead(rawA), normalizeZRead(rawB), products, learned);

      if (decision.kind === "retake") {
        await writeSidecar(shiftImage, clientId, { status: "retake", reason: decision.reason, image_path: usedImage, business_date: day });
        return reply({ ok: true, status: "retake", message: Z_MSG.retake, reason: decision.reason, businessDate: day, readMs });
      }
      if (decision.kind === "no_lines") {
        await writeSidecar(shiftImage, clientId, { status: "no_lines", image_path: usedImage, business_date: day });
        return reply({ ok: true, status: "no_lines", message: Z_MSG.noLines, businessDate: day, readMs });
      }

      const savedIds = await insertSales(clientId, day, decision.confident);
      const savedTotal = decision.confident.reduce((s, l) => s + l.revenue, 0);
      await writeSidecar(shiftImage, clientId, {
        status: decision.uncertain.length ? "partial" : "saved",
        image_path: usedImage,
        business_date: day,
        report_total: decision.total,
        lines: decision.lines,
        saved: decision.confident,
        uncertain: decision.uncertain.map((u) => ({ zName: u.zName, qty: u.qty, amount: u.amount, reasons: u.reasons })),
        saved_by: worker.workerName,
      });
      return reply({
        ok: true,
        status: decision.uncertain.length ? "ask" : "saved",
        businessDate: day,
        reportTotal: decision.total,
        saved: { ids: savedIds, count: decision.confident.length, total: savedTotal, lines: decision.confident },
        uncertain: decision.uncertain,
        menu: products.map((p) => ({ name: p.name, price: Number(p.selling_price) || 0 })),
        readMs,
      });
    }

    if (action === "confirm") {
      // Энэ уншилтаар автоматаар хадгалсан мөрөөс өөр борлуулалт тухайн өдөр байвал давхар тоолохгүй.
      const savedIds = new Set<string>(Array.isArray(body.savedIds) ? body.savedIds.map(String) : []);
      const existing = await dayHasSales(clientId, day);
      if (existing.some((id) => !savedIds.has(id))) {
        return reply({ ok: true, status: "duplicate", message: Z_MSG.duplicate, businessDate: day });
      }
      const byKey = new Map(products.map((p) => [sanitizeName(p.name), p]));
      const picks: ZSaveLine[] = [];
      const learnedBatch: { client_id: string; pos_name: string; official_product_name: string }[] = [];
      for (const raw of Array.isArray(body.picks) ? body.picks : []) {
        const product = byKey.get(sanitizeName(String(raw?.productName || "")));
        const qty = Math.round(Number(raw?.qty));
        const revenue = Number(raw?.revenue);
        const zName = String(raw?.zName || "").trim();
        if (!product || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(revenue) || revenue < 0) continue;
        picks.push({ zName, productName: product.name, qty, revenue });
        if (zName && sanitizeName(zName) !== sanitizeName(product.name)) {
          learnedBatch.push({ client_id: clientId, pos_name: zName, official_product_name: product.name });
        }
      }
      const ids = await insertSales(clientId, day, picks);
      // Сонголтыг ПОС импортын нэрийн холбоос (learned_menus) руу санана: дараагийн удаа шууд таарна.
      if (learnedBatch.length) {
        await supabaseAdmin.from("learned_menus").upsert(learnedBatch, { onConflict: "client_id,pos_name" });
      }
      const skipped = Array.isArray(body.skipped) ? body.skipped.map(String).slice(0, 50) : [];
      await writeSidecar(shiftImage, clientId, { status: "saved", picked: picks, skipped });
      return reply({
        ok: true,
        status: "saved",
        businessDate: day,
        saved: { ids, count: picks.length, total: picks.reduce((s, l) => s + l.revenue, 0), lines: picks },
      });
    }

    return reply({ ok: false, message: "Үйлдэл буруу." }, 400);
  } catch (e: any) {
    console.error("z-report route error:", e?.message || e);
    return reply({ ok: false, message: "Z тайланг уншихад алдаа гарлаа. Борлуулалтыг гараар оруулна уу." }, 500);
  }
}
