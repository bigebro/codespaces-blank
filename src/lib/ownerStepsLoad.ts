/** Эзний алхмуудад хэрэгтэй уншилтууд. Зөвхөн уншина, юу ч бичихгүй. Алдааг хоосон жагсаалт болгохгүй. */
import { supabase } from "@/lib/supabase";
import type { ZMissingItem } from "@/lib/zSalesMissing";

export type OwnerShiftRow = { start_time: string; end_time?: string | null; is_active?: boolean | null; character_role?: string | null };
export type ZReviewRow = { shiftId: string; day: string; lines: number };

/** Сүүлийн 16 хоногийн ээлжүүд: нээлттэй ээлжийг олоход. ShiftStatusCard-тай ижил уншилт. */
export async function readOwnerShifts(clientId: string): Promise<OwnerShiftRow[]> {
  const since = new Date(Date.now() - 16 * 86400000).toISOString();
  const { data, error } = await supabase
    .from("shifts")
    .select("character_role, start_time, end_time, is_active")
    .eq("client_id", clientId)
    .gte("start_time", since)
    .order("start_time", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message || "Ээлж ачаалагдсангүй.");
  return (data as OwnerShiftRow[]) || [];
}

/** Одоо байгаа «missing» хариу: ороогүй Z борлуулалт, нэмэлтээр шалгалт хүлээсэн Z. */
export async function readOwnerZ(clientId: string): Promise<{ items: ZMissingItem[]; reviews: ZReviewRow[] }> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch("/api/dashboard/z-report", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") },
    body: JSON.stringify({ action: "missing" }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(out.items)) throw new Error("Z мэдээлэл ачаалагдсангүй.");
  return { items: out.items, reviews: Array.isArray(out.reviews) ? out.reviews : [] };
}
