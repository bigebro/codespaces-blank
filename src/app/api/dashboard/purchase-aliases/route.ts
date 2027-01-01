import { NextResponse } from "next/server";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { loadCountingSettings, saveCountingFeatures } from "@/lib/countingSettingsLoad";
import { normalizeImportName } from "@/lib/importNameMatch";

export const dynamic = "force-dynamic";

function aliasMap(features: unknown): Record<string, string> {
  const raw = (features as any)?.purchaseAliases;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

/** Татан авалтын нэр -> орц. client_settings.features.purchaseAliases. Зөвхөн уншина. */
export async function GET(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  const loaded = await loadCountingSettings(session.clientId);
  return NextResponse.json({ ok: true, aliases: aliasMap(loaded.features), storageOk: loaded.ok });
}

/** Сонгосон тохирлыг санах. Бусад түлхүүр, баганыг хөндөхгүй. */
export async function POST(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const pairs = Array.isArray(body.aliases) ? body.aliases : [];
  const loaded = await loadCountingSettings(session.clientId);
  if (!loaded.ok) return NextResponse.json({ ok: false, message: "Санах боломжгүй байна." }, { status: 500 });
  const features = loaded.features && typeof loaded.features === "object" && !Array.isArray(loaded.features) ? { ...(loaded.features as Record<string, unknown>) } : {};
  const next = { ...aliasMap(features) };
  for (const pair of pairs.slice(0, 500)) {
    const key = normalizeImportName(pair?.name);
    const id = String(pair?.ingredientId || "");
    if (key && id) next[key] = id;
  }
  features.purchaseAliases = next;
  const err = await saveCountingFeatures(session.clientId, features);
  if (err) return NextResponse.json({ ok: false, message: err }, { status: 500 });
  return NextResponse.json({ ok: true, aliases: next });
}
