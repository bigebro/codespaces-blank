export function kioskTokens() {
  if (typeof window === "undefined") return { deviceToken: "", workerToken: "" };
  return {
    deviceToken: localStorage.getItem("kiosk_device_token") || "",
    workerToken: localStorage.getItem("kiosk_worker_token") || "",
  };
}

export type KioskTokens = { deviceToken: string; workerToken: string };

/** tokens: товч дарах үед авсан ажилтны токен (дараа ажилтан солигдсон ч тэр хэвээр). */
export async function kioskOps(action: string, payload: Record<string, unknown> = {}, tokens?: KioskTokens) {
  const res = await fetch("/api/kiosk/ops", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(tokens || kioskTokens()), action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.ok !== false && (action === "logs.insert" || action === "logs.delete") && typeof window !== "undefined") {
    window.dispatchEvent(new Event("kiosk-logs-changed"));
  }
  if (!res.ok || data.ok === false) {
    const error = new Error(data.message || "Хадгалж чадсангүй.") as Error & { status?: number; data?: unknown };
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data as Record<string, any>;
}

let confirmDuplicate: (message: string) => Promise<boolean> = async () => false;

export function setKioskConfirm(fn: (message: string) => Promise<boolean>) {
  confirmDuplicate = fn;
}

export async function kioskConfirm(message: string) {
  return confirmDuplicate(message);
}

export async function kioskCheckDuplicatePurchase(opts: {
  ingredient_id: string;
  quantity: number;
  total_cost: number;
  input_unit?: string | null;
}) {
  const data = await kioskOps("logs.checkDuplicate", opts);
  return Boolean(data.duplicate);
}

export async function kioskSaveLogs(
  logs: Record<string, unknown>[],
  aliases: Record<string, unknown>[] = [],
  alreadyConfirmed = false,
) {
  try {
    return await kioskOps("logs.insert", { logs, aliases, confirmDuplicate: alreadyConfirmed || undefined });
  } catch (error) {
    const err = error as Error & { status?: number; data?: { code?: string } };
    if (err.status === 409 && err.data?.code === "duplicate" && await confirmDuplicate(`${err.message}\n\nДавхардаж хадгалах уу?`)) {
      return kioskOps("logs.insert", { logs, aliases, confirmDuplicate: true });
    }
    throw error;
  }
}

export async function kioskBootstrap() {
  const res = await fetch("/api/kiosk/bootstrap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(kioskTokens()),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.message || "Таблетын өгөгдөл татаж чадсангүй.");
  }
  return data as Record<string, any>;
}

// Зөвхөн өнөөдрийн бүртгэлийг хурдан татна (бүтэн bootstrap биш).
export async function kioskTodayLogs() {
  const res = await fetch("/api/kiosk/bootstrap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...kioskTokens(), only: "logs" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.message || "Бүртгэл татаж чадсангүй.");
  }
  return (data.todayLogs || []) as any[];
}

export async function kioskTrust() {
  const res = await fetch("/api/kiosk/trust", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceToken: kioskTokens().deviceToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.message || "Итгэлийн тоо татаж чадсангүй.");
  }
  return data as { ok: true; purchase_pct: number; missing: number; check: number };
}
