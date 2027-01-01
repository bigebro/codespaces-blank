import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveTenantFromRequest } from "@/lib/tenant";
import { fetchAll, isMissingTable } from "@/lib/ingredientDuplicates";
import { UNDO_MS, UndoConflict, undoMerge } from "@/lib/ingredientMergeUndo";

export const dynamic = "force-dynamic";

async function owner(request: Request) {
  const session = await resolveTenantFromRequest(request);
  if (!session) return { error: NextResponse.json({ ok: false, message: "Нэвтэрнэ үү." }, { status: 401 }) };
  if (session.role !== "owner") return { error: NextResponse.json({ ok: false, message: "Зөвхөн эзэн нэгтгэлийг буцаах эрхтэй." }, { status: 403 }) };
  return { session };
}

function message(err: any, fallback: string) {
  return typeof err?.message === "string" ? err.message : fallback;
}

export async function GET(request: Request) {
  const auth = await owner(request);
  if (!auth.session) return auth.error;
  const clientId = auth.session.clientId;
  try {
    const since = new Date(Date.now() - UNDO_MS).toISOString();
    const rows = await fetchAll<any>((a, b) => supabaseAdmin.from("ingredient_merges")
      .select("id, source_id, target_id, created_at, status, sourceName:snapshot->>sourceName, targetName:snapshot->>targetName")
      .eq("client_id", clientId).is("undone_at", null)
      .in("status", ["completed", "restoring", "restore_failed"])
      .or("created_at.gte." + since + ",status.eq.restore_failed")
      .order("created_at", { ascending: false }).order("id").range(a, b));
    return NextResponse.json({ ok: true, available: true, merges: rows });
  } catch (err: any) {
    if (isMissingTable(err)) return NextResponse.json({ ok: true, available: false, merges: [] });
    return NextResponse.json({ ok: false, message: message(err, "Нэгтгэлүүдийг ачаалж чадсангүй.") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await owner(request);
  if (!auth.session) return auth.error;
  const body = await request.json().catch(() => ({}));
  const id = String(body?.id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ ok: false, message: "Буцаах нэгтгэлээ сонгоно уу." }, { status: 400 });
  }
  try {
    const result = await undoMerge(auth.session.clientId, id);
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    if (isMissingTable(err)) return NextResponse.json({ ok: false, message: "Буцаах боломж одоогоор идэвхгүй байна." }, { status: 409 });
    return NextResponse.json({ ok: false, message: message(err, "Буцааж чадсангүй.") }, { status: err instanceof UndoConflict ? 409 : 500 });
  }
}
