import { aiRateLimit, AI_LIMIT_MESSAGE } from "@/lib/rateLimit";
import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireKioskWorker } from "@/lib/kioskAuth";
import { zReaderGate } from "@/lib/subscription";
import { checkZReportImage, readZReportImage, zImageMime } from "@/lib/gemini";
import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { Z_MSG, Z_SECOND_MSG, aliasMatchesOf, compareAgainstDayReadings, evaluateZReads, normalizeZRead, type ZCompareRead, type ZLearned, type ZProduct } from "@/lib/zReport";
import { dayHasSales, insertSales, readSidecar, writeSidecar } from "@/lib/zReportServer";
import { isOwnStoragePath } from "@/lib/storageFolder";

// after() ажил энэ хугацааны дотор дуусах ёстой (Vercel).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

export type Ctx = {
  clientId: string;
  day: string;
  shiftImage: string | null;
  usedImage: string | null;
  imageBase64: string;
  mimeType: string;
  workerName: string;
  shiftId: string;
};


// Тухайн бизнесийн өдрийн бусад Z тайлангийн уншилтууд (энэ ээлжийнхээс бусад).
async function dayReadings(clientId: string, day: string, shiftId: string): Promise<{ read: ZCompareRead; hasSavedLines: boolean }[]> {
  const { data } = await supabaseAdmin
    .from("shifts")
    .select("id, pos_z_image_url")
    .eq("client_id", clientId)
    .gte("start_time", ubDayStartIso(day))
    .lte("start_time", ubDayEndIso(day))
    .neq("id", shiftId)
    .not("pos_z_image_url", "is", null)
    .order("start_time", { ascending: true })
    .limit(20);
  const out: { read: ZCompareRead; hasSavedLines: boolean }[] = [];
  for (const row of (data || []) as { pos_z_image_url: string | null }[]) {
    const side = await readSidecar(row.pos_z_image_url, clientId);
    if (!side || !Array.isArray(side.lines) || !side.lines.length) continue;
    if (!["saved", "partial", "review", "duplicate"].includes(String(side.status))) continue;
    const savedLines = (Array.isArray(side.saved) ? side.saved.length : 0) + (Array.isArray(side.picked) ? side.picked.length : 0);
    out.push({ read: { lines: side.lines, total: side.report_total ?? null }, hasSavedLines: savedLines > 0 && side.status !== "review" });
  }
  return out;
}

function secondMessage(reason: string): string {
  if (reason === "cumulative") return Z_SECOND_MSG.cumulative;
  if (reason === "no_saved_reading") return Z_SECOND_MSG.noSaved;
  return Z_SECOND_MSG.review;
}

// Ээлж хаагдсаны дараа дэвсгэрт ажиллана: хоёр уншилт, шалгалт, хадгалалт, эцсийн JSON.
export async function readInBackground(c: Ctx) {
  const base = { image_path: c.usedImage, business_date: c.day };
  try {
    // Өдөрт борлуулалт аль хэдийн байвал уншаад эхний уншилттай тулгана (доор).
    const dayHadSales = (await dayHasSales(c.clientId, c.day)).length > 0;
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
    if (dayHadSales || (await dayHasSales(c.clientId, c.day)).length) {
      const others = await dayReadings(c.clientId, c.day, c.shiftId);
      let verdict = compareAgainstDayReadings(others, { lines: decision.lines, total: decision.total }, [...decision.confident]);
      // Хоёр дахь уншилтад эргэлзээтэй мөр байвал зөрүүг найдвартай гаргахгүй: эзэн шалгана.
      if (verdict.kind === "review" && decision.uncertain.length && verdict.reason !== "no_saved_reading") {
        verdict = { kind: "review", reason: "unclear", suggested: [] };
      }
      if (verdict.kind === "duplicate") {
        await writeSidecar(c.shiftImage, c.clientId, { ...base, status: "duplicate", report_total: decision.total, lines: decision.lines });
        return;
      }
      // Эзний шалгалт: юу ч автоматаар хадгалахгүй. Мөрүүдийг эзэн өөрөө шийднэ.
      const reviewLines = verdict.reason === "cumulative" ? verdict.suggested : [...decision.confident, ...decision.uncertain.map((u) => ({
        zName: u.zName,
        productName: u.suggestion || u.zName,
        qty: u.qty,
        revenue: u.amount ?? 0,
      }))];
      await writeSidecar(c.shiftImage, c.clientId, {
        ...base,
        status: "review",
        review_reason: verdict.reason,
        message: secondMessage(verdict.reason),
        report_total: decision.total,
        lines: decision.lines,
        saved: [],
        saved_ids: [],
        uncertain: reviewLines.map((l, i) => ({
          key: "r" + i,
          zName: l.zName,
          qty: l.qty,
          amount: l.revenue,
          unitPrice: null,
          suggestion: l.productName,
          menuPrice: null,
          reasons: [verdict.reason === "cumulative" ? "Өдрийн нийлбэрээс эхний Z тайлангийн зөрүү" : "Хоёр дахь Z тайлан, эзэн шалгана"],
        })),
      });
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
    // Төлөв шалгах давталт хязгаарт орохгүй: зөвхөн зураг унших хүсэлтийг тоолно.
    if (action !== "status" && aiRateLimit(`z-report:${worker.clientId}`).limited) return reply({ ok: false, message: AI_LIMIT_MESSAGE }, 429);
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

    // Таблет хаасны дараа үр дүнг асууна.
    if (action === "status") {
      const sid = String(body.shiftId || "");
      const { data: st } = await supabaseAdmin.from("shifts").select("id, pos_z_image_url").eq("id", sid).eq("client_id", clientId).maybeSingle();
      if (!st) return reply({ ok: false, message: "Ээлж олдсонгүй." }, 404);
      const side = await readSidecar((st.pos_z_image_url as string | null) || null, clientId);
      return reply({ ok: true, status: side?.status || "none", message: side?.message || null });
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
      typeof body.imagePath === "string" && isOwnStoragePath(clientId, body.imagePath, "pos_z_reports")
        ? body.imagePath
        : shiftImage;

    // Өдөрт борлуулалт байсан ч уншина: дэвсгэрт эхний уншилттай тулгана.
    if (!imageBase64) {
      await writeSidecar(shiftImage, clientId, { status: "retake", reason: "no_image", image_path: usedImage, business_date: day });
      return reply({ ok: true, status: "retake", businessDate: day });
    }

    await writeSidecar(shiftImage, clientId, { status: "pending", image_path: usedImage, business_date: day });
    after(() => readInBackground({ clientId, day, shiftImage, usedImage, imageBase64, mimeType, workerName: worker.workerName, shiftId }));
    return reply({ ok: true, status: "pending", businessDate: day });
  } catch (e: any) {
    console.error("z-report route error:", e?.message || e);
    return reply({ ok: false, message: "Z тайланг уншихад алдаа гарлаа." }, 500);
  }
}
