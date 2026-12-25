// AI-ийн ээлжийн хайлт: огнооны хүрээ, эсвэл огноогүй үед нээлттэй бүх ээлж + сүүлийн хаагдсан ээлж.
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { addDaysStr, ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { formatUbDateTime } from "@/lib/formatUbTime";
import { shiftClosedAt } from "@/lib/lateShiftClose";
import { zSalesDay } from "@/lib/zSalesMissing";
import { toUbDay } from "@/lib/aiSalesLookup";
import { zSidecarPath } from "@/lib/zReport";
import { isOwnStoragePath } from "@/lib/storageFolder";

type Db = {
  from: (table: string) => any;
  storage?: { from: (bucket: string) => { download: (path: string) => Promise<{ data: any }> } };
};

export const SHIFT_LOOKUP_FAILED = "Ээлжийн мэдээллийг татаж чадсангүй. Энэ нь ээлж байхгүй гэсэн үг биш.";

async function readAll(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>) {
  const rows: any[] = [];
  for (let page = 0; page < 20; page += 1) {
    const { data, error } = await build(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < 1000) return rows;
  }
  throw new Error("too many rows");
}

/** Z зургийн хажуугийн JSON (уншилтын төлөв). Уншиж чадахгүй бол null. */
async function sidecar(db: Db, imagePath: string | null, clientId: string): Promise<Record<string, any> | null> {
  if (!imagePath || !isOwnStoragePath(clientId, imagePath) || !db.storage) return null;
  try {
    const { data } = await db.storage.from("receipts_evidence").download(zSidecarPath(imagePath));
    return data ? JSON.parse(await data.text()) : null;
  } catch {
    return null;
  }
}

export async function getShiftLookup(
  clientId: string,
  args: { startDate?: unknown; endDate?: unknown; limit?: unknown },
  opts: { today: string; namedRange?: { startDay: string; endDay: string } | null },
  db: Db = supabaseAdmin,
) {
  const cid = String(clientId || "").trim();
  const today = opts.today;
  const argStart = toUbDay(args.startDate);
  const argEnd = toUbDay(args.endDate);
  const range = argStart
    ? { startDay: argStart, endDay: argEnd && argEnd >= argStart ? argEnd : argStart }
    : opts.namedRange || null;
  const cols = "id, character_role, start_time, end_time, is_active, pos_z_image_url, closing_checklist";
  try {
    let shifts: any[] = [];
    if (range) {
      // Хүрээнд эхэлсэн, эсвэл хүрээнээс өмнө эхлээд хүрээнд үргэлжилсэн (нээлттэй эсвэл дараа хаагдсан) ээлж.
      const before = await readAll((from, to) =>
        db.from("shifts").select(cols).eq("client_id", cid).lte("start_time", ubDayEndIso(range.endDay)).order("start_time", { ascending: true }).range(from, to),
      );
      shifts = before.filter((s) => {
        const startDay = ubDay(String(s.start_time));
        if (startDay >= range.startDay) return true;
        if (s.is_active) return true;
        const endIso = s.end_time || shiftClosedAt(s.closing_checklist);
        const endDay = endIso ? ubDay(String(endIso)) : startDay;
        return endDay >= range.startDay;
      });
    } else {
      const open = await readAll((from, to) =>
        db.from("shifts").select(cols).eq("client_id", cid).eq("is_active", true).order("start_time", { ascending: true }).range(from, to),
      );
      const closed = await db
        .from("shifts")
        .select(cols)
        .eq("client_id", cid)
        .eq("is_active", false)
        .order("start_time", { ascending: false })
        .limit(1);
      if (closed.error) throw new Error(closed.error.message);
      const latestClosed = (closed.data || [])[0] || null;
      shifts = [...open, ...(latestClosed ? [latestClosed] : [])];
    }

    // Борлуулалт: ээлжийн өдрүүд болон өмнөх өдөр (zSalesDay өмнөх борлуулалтыг хардаг).
    const days = shifts.flatMap((s) => [ubDay(String(s.start_time)), s.end_time ? ubDay(String(s.end_time)) : today]);
    let salesRows: { date: string }[] = [];
    if (days.length) {
      const minDay = addDaysStr(days.reduce((a, b) => (a < b ? a : b)), -1);
      const maxDay = days.reduce((a, b) => (a > b ? a : b));
      salesRows = await readAll((from, to) =>
        db
          .from("sales_logs")
          .select("date")
          .eq("client_id", cid)
          .gte("date", ubDayStartIso(minDay))
          .lte("date", ubDayEndIso(maxDay))
          .order("date", { ascending: true })
          .range(from, to),
      );
    }
    const sales = salesRows.map((r) => ({ day: ubDay(r.date), at: Date.parse(r.date) }));
    const soldDays = new Set(sales.map((x) => x.day));

    const out = [];
    for (const s of shifts) {
      const startDay = ubDay(String(s.start_time));
      const isOpen = s.is_active === true;
      const side = s.pos_z_image_url ? await sidecar(db, String(s.pos_z_image_url), cid) : null;
      const salesDay = zSalesDay(
        { id: String(s.id), start_time: s.start_time, end_time: s.end_time, is_active: s.is_active, pos_z_image_url: s.pos_z_image_url },
        sales,
        side,
      );
      const closedAt = isOpen ? null : shiftClosedAt(s.closing_checklist);
      out.push({
        shiftId: String(s.id),
        openedBy: String(s.character_role || "").trim() || "—",
        startDay,
        start: formatUbDateTime(s.start_time),
        end: isOpen ? null : s.end_time ? formatUbDateTime(s.end_time) : "—",
        closedAt: !isOpen && !s.end_time && closedAt ? formatUbDateTime(closedAt) : null,
        endDay: isOpen ? null : ubDay(String(s.end_time || closedAt || s.start_time)),
        status: isOpen ? "open" : "closed",
        openSinceEarlierDay: isOpen && startDay < today,
        missingFinishTime: !isOpen && !s.end_time,
        hasZPhoto: Boolean(s.pos_z_image_url),
        salesDay,
        salesSaved: soldDays.has(salesDay),
        zReadStatus: side?.status ? String(side.status) : null,
      });
    }

    const daysWithNoShifts = range
      ? (() => {
          const list: string[] = [];
          for (let d = range.startDay; d <= range.endDay && list.length < 400; d = addDaysStr(d, 1)) {
            const hit = out.some((s) => s.startDay === d || (s.startDay < d && (s.status === "open" || (s.endDay && s.endDay >= d))));
            if (!hit) list.push(d);
          }
          return list;
        })()
      : [];

    const openNow = out.filter((s) => s.status === "open");
    const period = range ? (range.startDay === range.endDay ? range.startDay : range.startDay + " – " + range.endDay) : "одоо (" + today + ")";
    let message: string;
    if (range) {
      message = out.length
        ? period + ": " + out.length + " ээлж."
        : period + ": ээлж бүртгэгдээгүй.";
      if (daysWithNoShifts.length && out.length) message += " Ээлжгүй өдрүүд: " + daysWithNoShifts.join(", ") + ".";
    } else {
      message = openNow.length
        ? "Одоо нээлттэй ээлж: " + openNow.map((s) => s.openedBy + " (" + s.start + "-нд эхэлсэн" + (s.openSinceEarlierDay ? ", өмнөх өдөр эхэлсэн, хаагдаагүй хэвээр" : "") + ")").join("; ") + "."
        : "Одоо нээлттэй ээлж алга.";
      const last = out.find((s) => s.status === "closed");
      if (last) message += " Сүүлийн хаагдсан ээлж: " + last.openedBy + ", " + last.start + " – " + (last.end === "—" ? "дуусах цаг ороогүй" : last.end) + ".";
    }

    return {
      ok: true,
      mode: range ? "range" : "current",
      startDay: range?.startDay || null,
      endDay: range?.endDay || null,
      today,
      period,
      shifts: out,
      openShifts: openNow,
      daysWithNoShifts,
      message,
    };
  } catch (err) {
    console.error("[shift lookup] failed", err instanceof Error ? err.message : err);
    return { ok: false, error: SHIFT_LOOKUP_FAILED };
  }
}
