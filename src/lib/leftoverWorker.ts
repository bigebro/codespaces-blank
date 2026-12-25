/** Төхөөрөмж дээр үлдсэн ажилтны токен эзнийх биш үү. Уншигдахгүй бол эзнийх биш гэж үзнэ. */
export function isLeftoverWorker(token: string | null | undefined, ownerId: string): boolean {
  if (!token) return false;
  try {
    const body = String(token).split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(body)).wid !== ownerId;
  } catch {
    return true;
  }
}
