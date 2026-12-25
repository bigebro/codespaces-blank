/**
 * «Тайлангаа гүйцээх» болон эзний алхмууд энэ өдрөөс өмнөх өдрүүдийн талаар асуухгүй, ашгийг нуухгүй.
 * Шууд нэвтрүүлэх өдөр (Улаанбаатар). Нэвтрүүлэлт хойшилбол энэ огноог шинэчилнэ.
 */
export const GUIDE_START_DAY = "2026-12-25";

/** Зөвхөн туршилтын кафе (live дээр байхгүй). */
const GUIDE_START_BY_CLIENT: Record<string, string> = {
  "Тест 3 өдөр": "2026-12-01",
  "TEST Кафе Grok": "2026-12-01",
};

export function guideStartDay(clientId: string | null | undefined): string {
  return (clientId && GUIDE_START_BY_CLIENT[clientId]) || GUIDE_START_DAY;
}
