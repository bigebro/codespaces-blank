import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireKioskWorker } from "@/lib/kioskAuth";
import { zReaderGate } from "@/lib/subscription";
import { checkZReportImage, readZReportImage, zImageMime } from "@/lib/gemini";
import { ubDay } from "@/lib/ubDate";
import { Z_MSG, aliasMatchesOf, evaluateZReads, normalizeZRead, type ZLearned, type ZProduct } from "@/lib/zReport";
import { dayHasSales, insertSales, writeSidecar } from "@/lib/zReportServer";

// after() ажил энэ хугацааны дотор дуусах ёстой (Vercel).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

type Ctx = {
  clientId: string;
  day: string;
  shiftImage: string | null;
  usedImage: string | null;
  imageBase64: string;
  mimeType: string;
  workerName: string;
};

// Ээлж хаагдсаны дараа дэвсгэрт ажиллана: хоёр уншилт, шалгалт, хадгалалт, эцсийн JSON.
async function readInBackground(c: Ctx) {
  const base = { image_path: c.usedImage, business_date: c.day };
  try {
    // Давхар тоолохгүй: хадгалахаас өмнө дахин шалгана.
    if ((await dayHasSales(c.clientId, c.day)).length) {
      await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "duplicate" });
      return;
    }
    const [{ data: productRows, error: productErr }, { data: learnedRows, error: learnedErr }] = await Promise.all([
      supabaseAdmin.from("products").select("name, selling_price").eq("client_id", c.clientId),
      supabaseAdmin.from("learned_menus").select("pos_name, official_product_name").eq("client_id", c.clientId),
    ]);
    // Цэс уншиж чадаагүй бол хоосон цэсээр бүх мөрийг «олдсонгүй» болгохгүй.
    if (productErr) throw new Error("products query failed: " + productErr.message);
    if (learnedErr) console.warn("z-report learned_menus query failed:", learnedErr.message);
    const products = (productRows || []) as ZProduct[];
    const learned = (learnedRows || []) as ZLearned[];
    if (!products.length) {
      await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "retake", reason: "no_menu" });
      return;
    }

    // Хоёр бие даасан уншилт зэрэг: хоёул тохирвол л автоматаар хадгална.
    const [rawA, rawB] = await Promise.all([readZReportImage(c.imageBase64, c.mimeType), readZReportImage(c.imageBase64, c.mimeType)]);
    const decision = evaluateZReads(normalizeZRead(rawA), normalizeZRead(rawB), products, learned);

    if (decision.kind === "retake") {
      await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "retake", reason: decision.reason });
      return;
    }
    if (decision.kind === "no_lines") {
      await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "no_lines" });
      return;
    }
    if ((await dayHasSales(c.clientId, c.day)).length) {
      await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "duplicate" });
      return;
    }
    const savedIds = await insertSales(c.clientId, c.day, decision.confident);
    await writeSidecar(c.shiftImage, c.clientId, {
      ...base,
      status: decision.uncertain.length ? "partial" : "saved",
      report_total: decision.total,
      lines: decision.lines,
      saved: decision.confident,
      saved_ids: savedIds,
      uncertain: decision.uncertain,
      // Хадгалсан нэрээр автоматаар таарсан мөрүүд (эзэн дараа нь «Засах» боломжтой).
      aliasMatches: aliasMatchesOf(decision.confident),
      menu: products.map((p) => ({ name: p.name, price: Number(p.selling_price) || 0 })),
      saved_by: c.workerName,
    });
  } catch (e: any) {
    console.error("z-report background error:", e?.message || e);
    await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "retake", reason: "error" }).catch(() => undefined);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const worker = await requireKioskWorker(String(body.deviceToken || ""), String(body.workerToken || ""));
    if (!worker) return reply({ ok: false, message: "Таблет нэвтрэлт хүчингүй." }, 401);
    const clientId = worker.clientId;

    const gate = await zReaderGate(clientId);
    if (!gate.ok) return reply({ ok: true, status: gate.status, message: gate.message });

    const action = String(body.action || "read");
    const imageBase64 = String(body.imageBase64 || "");
    const mimeType = zImageMime(body.mimeType);

    // Ээлж хаахаас өмнөх хурдан шалгалт: зураг тод, бүтэн, нийт дүн харагдаж байна уу.
    if (action === "check") {
      if (!imageBase64) return reply({ ok: true, status: "retake", message: Z_MSG.retake });
      const c = (await checkZReportImage(imageBase64, mimeType)) as Record<string, unknown> | null;
      if (!c) return reply({ ok: true, status: "ok" });
      const bad = c.readable === false || c.cut_off === true || c.total_visible === false;
      return reply(bad ? { ok: true, status: "retake", message: Z_MSG.retake } : { ok: true, status: "ok" });
    }

    if (action !== "read") return reply({ ok: false, message: "Үйлдэл буруу." }, 400);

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
    const usedImage =
      typeof body.imagePath === "string" && body.imagePath.startsWith(clientId + "/pos_z_reports/")
        ? body.imagePath
        : shiftImage;

    // Давхар тоолохгүй: AI дуудахаас өмнө шалгана.
    if ((await dayHasSales(clientId, day)).length) {
      await writeSidecar(shiftImage, clientId, { status: "duplicate", image_path: usedImage, business_date: day });
      return reply({ ok: true, status: "duplicate", businessDate: day });
    }
    if (!imageBase64) {
      await writeSidecar(shiftImage, clientId, { status: "retake", reason: "no_image", image_path: usedImage, business_date: day });
      return reply({ ok: true, status: "retake", businessDate: day });
    }

    await writeSidecar(shiftImage, clientId, { status: "pending", image_path: usedImage, business_date: day });
    after(() => readInBackground({ clientId, day, shiftImage, usedImage, imageBase64, mimeType, workerName: worker.workerName }));
    return reply({ ok: true, status: "pending", businessDate: day });
  } catch (e: any) {
    console.error("z-report route error:", e?.message || e);
    return reply({ ok: false, message: "Z тайланг уншихад алдаа гарлаа." }, 500);
  }
}
