import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ubDay } from "@/lib/ubDate";
import { Z_MSG, isExactNameReviewLine, normalizeAliasKey, pickRevenue, zLineUnitPrice, type ZSaveLine, type ZUncertainLine } from "@/lib/zReport";
import { alreadyResolved, confirmPicks, dayHasSales, readSidecar, writeSidecar, Z_BUCKET } from "@/lib/zReportServer";
import { readInBackground } from "@/app/api/kiosk/z-report/route";
import { zReaderGate } from "@/lib/subscription";
import { addDaysStr, ubDayStartIso } from "@/lib/ubDate";
import { canRereadZ, missingZSales, Z_MISSING_WINDOW_DAYS, Z_READER_SINCE_DAY } from "@/lib/zSalesMissing";
import { sanitizeName } from "@/lib/autoReconcile";
import { aliasCrossesSizes } from "@/lib/drinkSize";
import { clearAnalyticsCache } from "@/lib/analyticsCache";
import { isOwnStoragePath } from "@/lib/storageFolder";

const MENU_CATEGORIES = ["HOT_BEVERAGE", "COLD_BEVERAGE", "FOOD_PREP", "BAKERY_DESSERT", "RETAIL_FMCG", "GENERAL"];

// Z мөрийг батлахаас өмнөх цэсний үйлдэл: үнийг Z-ийн үнээр шинэчлэх эсвэл шинэ цэс нэмэх. Зөвхөн эзний салбарт.
async function applyMenuAction(clientId: string, action: any): Promise<{ ok: true; product: { name: string; price: number } | null } | { ok: false; message: string }> {
  if (!action || typeof action !== "object") return { ok: true, product: null };
  const price = Math.round(Number(action.price));
  if (!Number.isFinite(price) || price <= 0) return { ok: false, message: "Үнэ буруу байна." };
  const name = String(action.productName || "").trim().slice(0, 120);
  if (!name) return { ok: false, message: "Цэсний нэр хоосон байна." };
  const { data: rows, error } = await supabaseAdmin.from("products").select("id, name, selling_price").eq("client_id", clientId);
  if (error) throw new Error(error.message);
  const existing = (rows || []).find((p: any) => sanitizeName(String(p.name || "")) === sanitizeName(name));

  if (action.type === "update_price") {
    if (!existing) return { ok: false, message: "Цэс олдсонгүй." };
    const { error: upErr } = await supabaseAdmin.from("products").update({ selling_price: price }).eq("id", existing.id).eq("client_id", clientId);
    if (upErr) throw new Error(upErr.message);
    clearAnalyticsCache(clientId);
    return { ok: true, product: { name: existing.name, price } };
  }
  if (action.type === "create") {
    // Ижил нэртэй цэс байвал шинээр үүсгэхгүй, байгаа цэстэй холбоно.
    if (existing) return { ok: true, product: { name: existing.name, price: Number(existing.selling_price) || 0 } };
    const category = MENU_CATEGORIES.includes(String(action.category)) ? String(action.category) : "GENERAL";
    const { error: insErr } = await supabaseAdmin.from("products").insert({ client_id: clientId, name, category, selling_price: price });
    if (insErr) throw new Error(insErr.message);
    clearAnalyticsCache(clientId);
    return { ok: true, product: { name, price } };
  }
  return { ok: false, message: "Үйлдэл буруу." };
}

type ProductRow = { id: string; name: string; selling_price: number | string | null };

async function loadProducts(clientId: string): Promise<ProductRow[]> {
  const { data, error } = await supabaseAdmin.from("products").select("id, name, selling_price").eq("client_id", clientId);
  if (error) throw new Error(error.message);
  return (data || []) as ProductRow[];
}

// Бөөнөөр батлах: зөвхөн Z нэр нь цэсний нэртэй яг ижил, шалтгаан нь зөвхөн «Цэсний үнээс өөр» мөрүүд.
// Сервер sidecar-аас өөрөө шалгана: хүсэлтэд ирсэн түлхүүр таамагласан эсвэл олдоогүй мөрийнх бол алгасна.
async function bulkApprove(clientId: string, shift: { start_time: string; pos_z_image_url: string | null }, sidecar: Record<string, any>, body: any) {
  const shiftImage = shift.pos_z_image_url || null;
  const keys = new Set((Array.isArray(body.keys) ? body.keys : []).map(String));
  const uncertain: ZUncertainLine[] = Array.isArray(sidecar.uncertain) ? sidecar.uncertain : [];
  const eligible = uncertain.filter((u) => keys.has(String(u?.key)) && isExactNameReviewLine(u));
  const none = () => NextResponse.json({ ok: false, message: "Бөөнөөр батлах яг ижил нэртэй мөр алга." }, { status: 400 });
  // Дахин ирсэн бөөн баталгаа: бүх мөр аль хэдийн шийдэгдсэн бол амжилт гэж хариулна (дахин нэмэхгүй).
  if (!eligible.length && alreadyResolved(sidecar, [...keys].map(String))) return NextResponse.json({ ok: true, status: "saved", count: 0, already: true });
  if (!eligible.length) return none();

  const updatePrices = body.updatePrices === true;
  const products = await loadProducts(clientId);
  const picks: ZSaveLine[] = [];
  const resolvedKeys: string[] = [];
  let pricesUpdated = 0;
  for (const u of eligible) {
    const product = products.find((p) => sanitizeName(String(p.name || "")) === sanitizeName(String(u.suggestion || "")));
    if (!product) continue;
    const unit = zLineUnitPrice(u);
    if (updatePrices) {
      if (unit === null || !(unit > 0)) continue;
      const { error } = await supabaseAdmin.from("products").update({ selling_price: Math.round(unit) }).eq("id", product.id).eq("client_id", clientId);
      if (error) throw new Error(error.message);
      pricesUpdated += 1;
    }
    const menuPrice = updatePrices && unit !== null ? Math.round(unit) : Number(product.selling_price) || 0;
    picks.push({ zName: u.zName, productName: product.name, qty: u.qty, revenue: pickRevenue(u.qty, u.amount, menuPrice) });
    resolvedKeys.push(String(u.key));
  }
  if (pricesUpdated) clearAnalyticsCache(clientId);
  if (!picks.length) return none();

  // Нэг хүсэлтэд нэг удаа бичнэ: .z.json давхар бичигдэхгүй.
  const res = await confirmPicks({
    clientId,
    day: ubDay(shift.start_time),
    shiftImage,
    savedIds: Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids.map(String) : [],
    rawPicks: picks,
    skipped: [],
    resolvedKeys,
    prev: sidecar,
  });
  if (res.status === "duplicate") return NextResponse.json({ ok: true, status: "duplicate", message: Z_MSG.duplicate });
  return NextResponse.json({ ok: true, status: "saved", count: res.picks.length, pricesUpdated });
}

// Энэ уншилтаар хадгалсан борлуулалтын мөрөөс тухайн Z мөрд харгалзахыг олно.
async function findSavedSale(clientId: string, sidecar: Record<string, any>, line: { matchedName: string; qty: number; revenue: number }) {
  const ids = Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids.map(String) : [];
  if (!ids.length) return null;
  const { data } = await supabaseAdmin
    .from("sales_logs")
    .select("id, product_name, quantity_sold, total_revenue")
    .eq("client_id", clientId)
    .in("id", ids);
  return ((data || []) as any[]).find(
    (r) =>
      sanitizeName(String(r.product_name || "")) === sanitizeName(line.matchedName) &&
      Math.round(Number(r.quantity_sold)) === Math.round(Number(line.qty)) &&
      Math.abs(Number(r.total_revenue) - Number(line.revenue)) < 0.01,
  ) || null;
}

// learned_menus-ийн тухайн ПОС нэртэй мөрүүд (том жижиг үсэг, зай ялгахгүй), зөвхөн энэ салбарынх.
async function aliasRows(clientId: string, posName: string) {
  const { data, error } = await supabaseAdmin.from("learned_menus").select("id, pos_name").eq("client_id", clientId);
  if (error) throw new Error(error.message);
  const rawNorm = String(posName || "").replace(/\s+/g, " ").trim().toLowerCase();
  const k = normalizeAliasKey(posName);
  return ((data || []) as { id: string; pos_name: string }[]).filter((r) => {
    const rRaw = String(r.pos_name || "").replace(/\s+/g, " ").trim().toLowerCase();
    return rRaw === rawNorm || (k.length > 0 && normalizeAliasKey(String(r.pos_name || "")) === k);
  });
}

// Хадгалсан нэрийн холбоосыг засах (өөр цэс сонгох) эсвэл устгах. Зөвхөн эзний салбарт.
async function editAlias(clientId: string, shift: { start_time: string; pos_z_image_url: string | null }, sidecar: Record<string, any>, body: any) {
  const shiftImage = shift.pos_z_image_url || null;
  const posName = String(body.posName || "").trim();
  const aliases: any[] = Array.isArray(sidecar.aliasMatches) ? sidecar.aliasMatches : [];
  const idx = aliases.findIndex((a) => String(a?.posName || "") === posName);
  if (!posName || idx < 0) return NextResponse.json({ ok: false, message: "Хадгалсан нэрийн холбоос олдсонгүй." }, { status: 404 });
  const alias = aliases[idx];
  const line = { matchedName: String(alias.matchedName || ""), qty: Number(alias.qty), revenue: Number(alias.revenue) };

  // Тухайн өдрийн борлуулалтыг дараа нь өөрчилсөн бол энэ мөрийг хөндөхгүй.
  const saved = new Set((Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids : []).map(String));
  const dayIds = await dayHasSales(clientId, ubDay(shift.start_time));
  if (!dayIds.length || dayIds.some((id) => !saved.has(id))) {
    return NextResponse.json({ ok: false, message: "Энэ өдрийн борлуулалт өөрчлөгдсөн тул холбоосыг эндээс засах боломжгүй." }, { status: 409 });
  }
  const sale = await findSavedSale(clientId, sidecar, line);
  if (!sale) return NextResponse.json({ ok: false, message: "Хадгалсан борлуулалтын мөр олдсонгүй." }, { status: 404 });

  const rows = await aliasRows(clientId, posName);
  const savedLines: any[] = Array.isArray(sidecar.saved) ? sidecar.saved : [];
  const lineIdx = savedLines.findIndex(
    (l) => String(l?.zName || "") === posName && sanitizeName(String(l?.productName || "")) === sanitizeName(line.matchedName),
  );
  const nextAliases = aliases.filter((_, i) => i !== idx);

  if (body.action === "alias_remove") {
    if (rows.length) {
      const { error } = await supabaseAdmin.from("learned_menus").delete().eq("client_id", clientId).in("id", rows.map((r) => r.id));
      if (error) throw new Error(error.message);
    }
    const { error: delErr } = await supabaseAdmin.from("sales_logs").delete().eq("id", sale.id).eq("client_id", clientId);
    if (delErr) throw new Error(delErr.message);
    // Мөрийг дахин хянуулахаар буцаана (борлуулалт нь эзэн батлах хүртэл орохгүй).
    const uncertain: any[] = Array.isArray(sidecar.uncertain) ? sidecar.uncertain : [];
    const review = {
      key: "r" + Date.now().toString(36),
      zName: posName,
      qty: line.qty,
      amount: Number.isFinite(line.revenue) ? line.revenue : null,
      unitPrice: null,
      suggestion: null,
      menuPrice: null,
      reasons: ["Хадгалсан нэрийн холбоос устсан"],
    };
    await writeSidecar(shiftImage, clientId, {
      status: "partial",
      saved: savedLines.filter((_, i) => i !== lineIdx),
      saved_ids: [...saved].filter((id) => id !== String(sale.id)),
      uncertain: [...uncertain, review],
      aliasMatches: nextAliases,
    });
    clearAnalyticsCache(clientId);
    return NextResponse.json({ ok: true, status: "removed" });
  }

  // alias_update: өөр цэс сонгосон.
  const target = String(body.productName || "").trim();
  const products = await loadProducts(clientId);
  const product = products.find((p) => sanitizeName(String(p.name || "")) === sanitizeName(target));
  if (!target || !product) return NextResponse.json({ ok: false, message: "Цэснээс бүтээгдэхүүн сонгоно уу." }, { status: 400 });

  if (rows.length) {
    const { error } = await supabaseAdmin.from("learned_menus").delete().eq("client_id", clientId).in("id", rows.map((r) => r.id));
    if (error) throw new Error(error.message);
  }
  const sameName = sanitizeName(posName) === sanitizeName(product.name);
  if (!sameName && !aliasCrossesSizes(posName, product.name)) {
    const { error } = await supabaseAdmin
      .from("learned_menus")
      .upsert([{ client_id: clientId, pos_name: posName, official_product_name: product.name }], { onConflict: "client_id,pos_name" });
    if (error) throw new Error(error.message);
  }
  const { error: upErr } = await supabaseAdmin.from("sales_logs").update({ product_name: product.name }).eq("id", sale.id).eq("client_id", clientId);
  if (upErr) throw new Error(upErr.message);
  await writeSidecar(shiftImage, clientId, {
    saved: savedLines.map((l, i) => (i === lineIdx ? { ...l, productName: product.name } : l)),
    aliasMatches: sameName ? nextAliases : aliases.map((a, i) => (i === idx ? { ...a, matchedName: product.name } : a)),
  });
  clearAnalyticsCache(clientId);
  return NextResponse.json({ ok: true, status: "updated", product: { name: product.name, price: Number(product.selling_price) || 0 } });
}

// Нэг хүсэлт хамгийн ихдээ 1000 мөр буцаадаг тул хуудаслан бүгдийг уншина. Дутуу уншвал борлуулалттай өдөр «ороогүй» гэж харагдана.
async function saleDatesSince(clientId: string, fromIso: string) {
  const rows: { date: string }[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabaseAdmin.from("sales_logs").select("date").eq("client_id", clientId).gte("date", fromIso)
      .order("date", { ascending: true }).order("id", { ascending: true }).range(start, start + 999);
    if (error) throw new Error("sales dates query failed: " + error.message);
    rows.push(...((data || []) as { date: string }[]));
    if (!data || data.length < 1000) return rows;
  }
}

// Эзний самбар: Z зурагтай хаагдсан ээлжүүдээс тухайн өдрийн борлуулалт нь ороогүйг олно (зөвхөн уншина).
async function missingList(clientId: string) {
  const today = ubDay(new Date());
  const windowFrom = addDaysStr(today, -Z_MISSING_WINDOW_DAYS);
  const from = windowFrom > Z_READER_SINCE_DAY ? windowFrom : Z_READER_SINCE_DAY;
  const [{ data: shiftRows }, saleRows] = await Promise.all([
    supabaseAdmin.from("shifts").select("id, start_time, end_time, is_active, pos_z_image_url, closing_checklist").eq("client_id", clientId).eq("is_active", false)
      .gte("start_time", ubDayStartIso(from)).order("start_time", { ascending: false }).limit(200),
    saleDatesSince(clientId, ubDayStartIso(addDaysStr(from, -1))),
  ]);
  const shifts = (shiftRows || []) as { id: string; start_time: string; pos_z_image_url: string | null; is_active: boolean; closing_checklist?: unknown }[];
  const salesRowsTyped = (saleRows || []) as { date: string }[];
  const sidecars: Record<string, Record<string, any> | null> = {};
  await Promise.all(shifts.map(async (s) => {
    if (s.pos_z_image_url) sidecars[s.id] = await readSidecar(s.pos_z_image_url, clientId);
  }));
  // Шалгалт хүлээсэн Z: тухайн өдөр борлуулалт орсон ч эзэн батлаагүй мөр үлдсэн ээлжүүд (зөвхөн уншина).
  const reviews: { shiftId: string; day: string; lines: number }[] = [];
  for (const s of shifts) {
    const side = sidecars[s.id] as Record<string, any> | null | undefined;
    const status = String(side?.status || "");
    const lines = Array.isArray(side?.uncertain) ? side!.uncertain.length : 0;
    if ((status === "partial" || status === "review") && lines > 0) {
      const day = typeof side?.business_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(side.business_date) ? side.business_date : ubDay(String(s.start_time));
      reviews.push({ shiftId: String(s.id), day, lines });
    }
  }
  return { items: missingZSales(shifts, salesRowsTyped, sidecars), reviews };
}

// Эзэн хадгалсан Z зургийг дахин уншуулна. Тухайн өдөр борлуулалт байвал уншихгүй (давхардахгүй).
async function reread(clientId: string, shift: { id: string; start_time: string; pos_z_image_url: string | null }) {
  const shiftImage = shift.pos_z_image_url || null;
  if (!isOwnStoragePath(clientId, shiftImage)) return NextResponse.json({ ok: false, message: "Z зураг олдсонгүй." }, { status: 404 });
  const gate = await zReaderGate(clientId);
  if (!gate.ok) return NextResponse.json({ ok: false, message: gate.message || "Энэ багцад Z тайлан автоматаар уншигдахгүй. Борлуулалтыг гараар оруулна уу." }, { status: 400 });
  const day = ubDay(shift.start_time);
  const side = await readSidecar(shiftImage, clientId);
  const allowed = canRereadZ(side, (await dayHasSales(clientId, day)).length > 0);
  if (!allowed.ok) return NextResponse.json({ ok: false, message: allowed.message }, { status: 409 });
  const imagePath = typeof side?.image_path === "string" && isOwnStoragePath(clientId, side.image_path) ? side.image_path : shiftImage;
  const { data: file } = await supabaseAdmin.storage.from(Z_BUCKET).download(imagePath);
  if (!file) return NextResponse.json({ ok: false, message: "Z зургийг авч чадсангүй. Борлуулалтыг гараар оруулна уу." }, { status: 404 });
  const imageBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  const mimeType = file.type || "image/jpeg";
  await writeSidecar(shiftImage, clientId, { status: "pending", image_path: imagePath, business_date: day });
  after(() => readInBackground({ clientId, day, shiftImage, usedImage: imagePath, imageBase64, mimeType, workerName: "Эзэн (дахин уншсан)", shiftId: String(shift.id) }));
  return NextResponse.json({ ok: true, status: "pending" });
}

// Дахин унших after() ажил энэ хугацааны дотор дуусах ёстой (Vercel).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function ownerClient(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data: auth } = await supabaseAdmin.auth.getUser(token);
  if (!auth.user) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("id, client_id, role")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!profile?.client_id || (profile.role !== "owner" && profile.role !== "manager")) return null;
  return profile;
}

// Эзэн Z тайлангийн эргэлзээтэй мөрийг цэснээс сонгож баталгаажуулна.
export async function POST(request: Request) {
  try {
    const actor = await ownerClient(request);
    if (!actor) return NextResponse.json({ ok: false, message: "Энэ үйлдлийг зөвхөн эзэн хийнэ." }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const clientId = actor.client_id as string;
    if (String(body.action || "") === "missing") {
      const missing = await missingList(clientId);
      return NextResponse.json({ ok: true, items: missing.items, reviews: missing.reviews });
    }
    const { data: shift } = await supabaseAdmin
      .from("shifts")
      .select("id, start_time, pos_z_image_url")
      .eq("id", String(body.shiftId || ""))
      .eq("client_id", clientId)
      .maybeSingle();
    if (!shift) return NextResponse.json({ ok: false, message: "Ээлж олдсонгүй." }, { status: 404 });
    if (String(body.action || "") === "reread") return await reread(clientId, shift as any);
    const shiftImage = (shift.pos_z_image_url as string | null) || null;
    const sidecar = await readSidecar(shiftImage, clientId);
    const action = String(body.action || "");
    if (action === "alias_update" || action === "alias_remove") {
      if (!sidecar) return NextResponse.json({ ok: false, message: "Z тайлангийн уншилт олдсонгүй." }, { status: 404 });
      return await editAlias(clientId, shift, sidecar, { ...body, action });
    }
    const askedKeys = Array.isArray(body.resolvedKeys) ? body.resolvedKeys.map(String) : [];
    // Дахин ирсэн хүсэлт (хариу нь алдагдсан, «Дахин оролдох», өөр төхөөрөмж): мөр нь аль хэдийн шийдэгдсэн бол
    // алдаа биш, ижил амжилт. Юу ч дахин нэмэхгүй, цэсийн үйлдлийг ч дахин хийхгүй.
    const bulkKeys = action === "bulk_approve" && Array.isArray(body.keys) ? body.keys.map(String) : [];
    if (action !== "alias_update" && action !== "alias_remove" && alreadyResolved(sidecar, action === "bulk_approve" ? bulkKeys : askedKeys)) {
      return NextResponse.json({ ok: true, status: "saved", count: 0, already: true, product: null });
    }
    if (!sidecar || (sidecar.status !== "partial" && sidecar.status !== "review")) {
      return NextResponse.json({ ok: false, message: "Баталгаажуулах мөр алга." }, { status: 400 });
    }
    if (action === "bulk_approve") return await bulkApprove(clientId, shift, sidecar, body);
    const menu = await applyMenuAction(clientId, body.menuAction);
    if (!menu.ok) return NextResponse.json({ ok: false, message: menu.message }, { status: 400 });
    // Шинэ эсвэл байгаа цэстэй холбосон бол сонголтын нэрийг цэсний бодит нэрээр солино.
    const rawPicks =
      menu.product && Array.isArray(body.picks)
        ? body.picks.map((p: any) => ({ ...p, productName: menu.product?.name }))
        : body.picks;
    // Аль хэдийн шийдсэн мөрийг дахин баталбал давхар хадгалахгүй.
    const stillOpen = new Set((Array.isArray(sidecar.uncertain) ? sidecar.uncertain : []).map((u: any) => String(u?.key)));
    if (askedKeys.length && !askedKeys.some((k: string) => stillOpen.has(k))) {
      return NextResponse.json({ ok: true, status: "saved", count: 0, already: true, product: menu.product });
    }
    const res = await confirmPicks({
      clientId,
      day: ubDay(shift.start_time),
      shiftImage,
      savedIds: Array.isArray(sidecar.saved_ids) ? sidecar.saved_ids.map(String) : [],
      rawPicks,
      skipped: body.skipped,
      resolvedKeys: Array.isArray(body.resolvedKeys) ? body.resolvedKeys.map(String) : [],
      prev: sidecar,
    });
    if (res.status === "duplicate") return NextResponse.json({ ok: true, status: "duplicate", message: Z_MSG.duplicate, product: menu.product });
    return NextResponse.json({ ok: true, status: "saved", count: res.picks.length, product: menu.product });
  } catch (e: any) {
    console.error("dashboard z-report error:", e?.message || e);
    return NextResponse.json({ ok: false, message: "Хадгалж чадсангүй." }, { status: 500 });
  }
}
