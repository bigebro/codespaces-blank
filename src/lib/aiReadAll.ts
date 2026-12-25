// AI-ийн уншилт: Supabase нэг хүсэлтэд 1000 хүртэл мөр буцаадаг тул хуудаслаж бүгдийг уншина.
// Алдаа гарвал «өгөгдөл алга» гэж үзэхгүй, алдаа шиднэ.
export const AI_LOOKUP_FAILED = "Мэдээллийг татаж чадсангүй. Энэ нь өгөгдөл байхгүй гэсэн үг биш.";

const PAGE = 1000;

export async function readAllRows<T = any>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < 100; page += 1) {
    const { data, error } = await build(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(`${AI_LOOKUP_FAILED} (${error.message})`);
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < PAGE) return rows;
  }
  throw new Error(`${AI_LOOKUP_FAILED} (too many rows)`);
}

/** Нэг мөрийн уншилт (maybeSingle): алдааг шалгана. */
export function checkedRow<T>(result: { data: T | null; error: { message: string } | null }): T | null {
  if (result.error) throw new Error(`${AI_LOOKUP_FAILED} (${result.error.message})`);
  return result.data;
}
