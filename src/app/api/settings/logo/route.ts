import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { storageFolder } from "@/lib/storageFolder";

export const dynamic = "force-dynamic";

const LOGO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const LOGO_MAX_BYTES = 5 * 1024 * 1024;

// Таблетын лого: сервер кафейн хавтсанд хадгална (кафейн нэр кирилл байсан ч ажиллана). client_settings-ийг хөтөч өөрөө шинэчилнэ.
export async function POST(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session?.clientId) return NextResponse.json({ error: "Нэвтэрч орно уу." }, { status: 401 });
  if (session.role !== "owner" && session.role !== "manager") {
    return NextResponse.json({ error: "Лого солих эрх зөвхөн эзэн, менежерт бий." }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Зураг сонгоно уу." }, { status: 400 });
  const ext = LOGO_TYPES[file.type];
  if (!ext) return NextResponse.json({ error: "Зөвхөн JPG, PNG, WEBP, GIF зураг оруулна." }, { status: 400 });
  if (file.size > LOGO_MAX_BYTES) return NextResponse.json({ error: "Зураг 5 MB-аас их байна." }, { status: 400 });

  const path = `${storageFolder(session.clientId)}/logos/${Date.now()}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const { error } = await supabaseAdmin.storage.from("brand_assets").upload(path, bytes, { contentType: file.type, upsert: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ path });
}
