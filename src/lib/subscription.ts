import { supabaseAdmin } from "@/lib/supabaseAdmin";

export type TenantBilling = {
  status: string;
  plan: string | null;
  subscriptionEnd: string | null;
  daysLeft: number | null;
  pastDue: boolean;
  expiringSoon: boolean;
};

export async function getTenantBilling(clientId: string): Promise<TenantBilling | null> {
  const { data } = await supabaseAdmin
    .from("tenants")
    .select("status, plan, subscription_end_date")
    .eq("client_id", clientId)
    .maybeSingle();
  if (!data) return null;

  const end = data.subscription_end_date ? new Date(data.subscription_end_date) : null;
  const daysLeft = end ? Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : null;
  const ended = daysLeft !== null && daysLeft < 0;
  const pastDue = data.status === "past_due" || ended;

  return {
    status: pastDue ? "past_due" : data.status || "active",
    plan: data.plan,
    subscriptionEnd: data.subscription_end_date,
    daysLeft,
    pastDue,
    expiringSoon: daysLeft !== null && daysLeft >= 0 && daysLeft <= 3,
  };
}

export async function subscriptionBlockMessage(clientId: string): Promise<string | null> {
  const billing = await getTenantBilling(clientId);
  if (!billing?.pastDue) return null;
  return "Таны багцын хугацаа дууссан байна. AI болон автомат ажиллагааг үргэлжлүүлэхийн тулд эрхээ сунгана уу.";
}

/** Paid Starter only. Trial and every other plan stay open. Null billing is not a guess. */
export function starterPlanBlock(
  billing: { status?: string | null; plan?: string | null } | null,
  feature: string,
): string | null {
  if (!billing) return null;
  const status = String(billing.status || "").toLowerCase();
  const plan = String(billing.plan || "").toLowerCase();
  if (status === "trial" || plan === "trial") return null;
  if (plan !== "starter") return null;
  return `${feature} Эхлэл багцад хаалттай. Professional багц руу ахиулна уу.`;
}

export async function starterUpgradeBlock(clientId: string, feature: string): Promise<string | null> {
  return starterPlanBlock(await getTenantBilling(clientId), feature);
}

/** Nightly: flip active tenants whose end date has passed. */
export async function markPastDueTenants(): Promise<number> {
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("tenants")
    .update({ status: "past_due" })
    .lt("subscription_end_date", now)
    .neq("status", "past_due")
    .select("client_id");
  if (error) throw error;
  return data?.length || 0;
}


/** Z уншигч: зөвхөн Professional багц ба туршилт. Starter зөвхөн зураг. Хугацаа дууссан бол AI дуудахгүй. */
export async function zReaderGate(clientId: string): Promise<{ ok: true } | { ok: false; status: string; message: string }> {
  const billing = await getTenantBilling(clientId);
  if (!billing) return { ok: false, status: "photo_only", message: "" };
  if (billing.pastDue) {
    return {
      ok: false,
      status: "blocked",
      message: "Таны багцын хугацаа дууссан байна. Z тайлан автоматаар уншихгүй, зураг хадгалагдсан.",
    };
  }
  const plan = String(billing.plan || "").toLowerCase();
  const status = String(billing.status || "").toLowerCase();
  if (status === "trial" || plan === "trial" || plan === "professional" || plan === "pro") return { ok: true };
  return { ok: false, status: "photo_only", message: "" };
}
