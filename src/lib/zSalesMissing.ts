// Хаагдсан ээлжийн Z зураг байгаа ч тухайн өдрийн борлуулалт ороогүйг өгөгдлөөс тодорхойлно (шинэ баганагүй).
import { ubDay } from "@/lib/ubDate";
import { zPhotoMissingBy } from "@/lib/lateShiftClose";

/** Z тайлан уншигч 2026-12-14-нд нэвтэрсэн. Үүнээс өмнөх ээлжийг харуулахгүй. */
export const Z_READER_SINCE_DAY = "2026-12-14";
/** Зөвхөн сүүлийн 14 хоногийн ээлж. */
export const Z_MISSING_WINDOW_DAYS = 14;
/** Уншилт «pending» хэвээр энэ хугацаанаас удаан бол гацсан гэж үзнэ (сервер 60 секундэд дуусдаг). */
export const Z_PENDING_STUCK_MS = 3 * 60 * 1000;

export type ZMissingShift = {
  id: string;
  start_time: string | null;
  end_time?: string | null;
  is_active?: boolean | null;
  pos_z_image_url?: string | null;
  closing_checklist?: unknown;
};
export type ZMissingSidecar = { status?: string; updated_at?: string } | null | undefined;
export type ZMissingItem = { shiftId: string; day: string; image: string; state: "not_read" | "reading_stuck" | "not_saved" | "review" | "no_photo"; closedBy?: string };

/**
 * Ээлжийн Z борлуулалт аль өдрийнх вэ.
 * Ихэвчлэн эхэлсэн өдөр. Гэхдээ эхэлсэн өдөрт нь энэ ээлж эхлэхээс өмнө аль хэдийн борлуулалт орсон бол
 * (тухайн өдөр өөр ээлж хаагдсан) энэ ээлж дараагийн өдрийн борлуулалттай: хаагдсан өдрөөр нь үзнэ.
 */
export function zSalesDay(s: ZMissingShift, sales: { day: string; at: number }[], side?: ZMissingSidecar): string {
  const startDay = ubDay(String(s.start_time));
  const status = String(side?.status || "");
  // Энэ ээлжийн уншилт өөрөө эхэлсэн өдөртөө хадгалсан бол өдрийг солихгүй.
  if (status === "saved" || status === "partial") return startDay;
  const startAt = Date.parse(String(s.start_time));
  const earlier = sales.some((x) => x.day === startDay && x.at < startAt - 60000);
  if (earlier && s.end_time) {
    const endDay = ubDay(s.end_time);
    if (endDay > startDay) return endDay;
  }
  return startDay;
}

export function missingZSales(
  shifts: ZMissingShift[],
  salesRows: { date: string }[],
  sidecars: Record<string, ZMissingSidecar>,
  now: Date = new Date(),
): ZMissingItem[] {
  const sales = (salesRows || []).map((r) => ({ day: ubDay(r.date), at: Date.parse(r.date) }));
  const sold = new Set(sales.map((x) => x.day));
  const today = ubDay(now);
  const from = new Date(Date.parse(today + "T00:00:00Z") - Z_MISSING_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const byDay = new Map<string, ZMissingItem>();
  for (const s of shifts || []) {
    if (!s || s.is_active || !s.start_time) continue;
    // Зураггүй ээлжээс зөвхөн «зураг хадгалагдаагүй» тэмдэгтэйг нь харуулна (хуучин зураггүй ээлж гарахгүй).
    const noPhotoBy = s.pos_z_image_url ? null : zPhotoMissingBy(s.closing_checklist);
    if (!s.pos_z_image_url && !noPhotoBy) continue;
    const startDay = ubDay(s.start_time);
    if (startDay < Z_READER_SINCE_DAY || startDay < from) continue;
    const day = zSalesDay(s, sales, sidecars[s.id]);
    if (day > today) continue;
    // Тухайн өдөр борлуулалт байвал (гараар оруулсан ч) харуулахгүй.
    if (sold.has(day)) continue;
    const side = sidecars[s.id];
    const status = String(side?.status || "");
    let state: ZMissingItem["state"] = "not_read";
    if (noPhotoBy) state = "no_photo";
    else if (status === "pending") {
      const at = Date.parse(String(side?.updated_at || ""));
      // Дөнгөж эхэлсэн уншилт: дуусахыг хүлээнэ.
      if (!Number.isFinite(at) || now.getTime() - at < Z_PENDING_STUCK_MS) continue;
      state = "reading_stuck";
    } else if (status === "partial" || status === "review") state = "review";
    else if (status) state = "not_saved";
    const prev = byDay.get(day);
    // Нэг өдөрт хэд хэдэн ээлж байвал зурагтай сүүлийн ээлжийг харуулна.
    if (!prev || String(s.start_time) >= String(shifts.find((x) => x.id === prev.shiftId)?.start_time || "")) {
      byDay.set(day, { shiftId: String(s.id), day, image: String(s.pos_z_image_url || ""), state, ...(noPhotoBy ? { closedBy: noPhotoBy } : {}) });
    }
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** «12-р сарын 24» */
export function zDayLabel(day: string): string {
  return Number(day.slice(5, 7)) + "-р сарын " + Number(day.slice(8, 10));
}

/**
 * Эзэн хадгалсан зургийг дахин уншуулж болох уу. Давхар борлуулалтаас сэргийлнэ:
 * тухайн өдөр борлуулалт байвал, энэ уншилт өөрөө мөр хадгалсан бол, дөнгөж эхэлсэн уншилт бол болохгүй.
 */
export function canRereadZ(side: Record<string, any> | null | undefined, dayHasSales: boolean, now: Date = new Date()): { ok: boolean; message: string } {
  if (dayHasSales) return { ok: false, message: "Энэ өдрийн борлуулалт орсон байна." };
  const savedCount = (Array.isArray(side?.saved_ids) ? side!.saved_ids.length : 0) + (Array.isArray(side?.saved) ? side!.saved.length : 0) + (Array.isArray(side?.picked) ? side!.picked.length : 0);
  if (savedCount > 0) return { ok: false, message: "Энэ Z тайлангаас борлуулалт өмнө нь хадгалагдсан. «Борлуулалт оруулах»-ыг ашиглана уу." };
  if (side?.status === "pending") {
    const at = Date.parse(String(side?.updated_at || ""));
    if (!Number.isFinite(at) || now.getTime() - at < Z_PENDING_STUCK_MS) return { ok: false, message: "Z тайланг уншиж байна. Түр хүлээнэ үү." };
  }
  return { ok: true, message: "" };
}
