// AI-ийн «action_get_sales»: sales_logs-оос огнооны хүрээгээр, сонголтоор бараагаар шүүж уншина.
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { addDaysStr, ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { aliasCrossesSizes, sameDrinkSize } from "@/lib/drinkSize";
import { sanitizeName, transliterate } from "@/lib/autoReconcile";

type Db = { from: (table: string) => any };

export const SALES_LOOKUP_FAILED = "Борлуулалтын мэдээллийг татаж чадсангүй. Энэ нь борлуулалт байхгүй гэсэн үг биш.";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Моделийн өгсөн огноо: YYYY-MM-DD эсвэл ISO. Буруу бол null. */
export function toUbDay(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  if (DAY.test(v)) {
    const [y, m, d] = v.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? v : null;
  }
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  const day = ubDay(new Date(t));
  return DAY.test(day) ? day : null;
}

async function readAll(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>) {
  const rows: any[] = [];
  for (let page = 0; page < 50; page += 1) {
    const { data, error } = await build(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < 1000) return rows;
  }
  throw new Error("too many rows");
}

function daysBetween(start: string, end: string) {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 400; d = addDaysStr(d, 1)) out.push(d);
  return out;
}

const tokens = (s: string) => sanitizeName(transliterate(s)).split(" ").filter(Boolean);

export type ProductMatch =
  | { status: "matched"; names: string[]; via: string }
  | { status: "ambiguous"; candidates: string[] }
  | { status: "not_found"; candidates: string[] };

/** Барааны нэр: яг ижил (том жижиг үсэг, цэг таслал ялгахгүй), learned_menus, дараа нь хэмжээ ялгадаг тааралт. 0.80 fuzzy оноо хэрэглэхгүй. */
export function matchProductNames(
  query: string,
  soldNames: string[],
  menuNames: string[],
  learned: { pos_name: string; official_product_name: string }[],
): ProductMatch {
  const all = [...new Set([...soldNames, ...menuNames].map((n) => String(n || "").trim()).filter(Boolean))];
  const raw = String(query || "").trim().toLowerCase();
  const clean = sanitizeName(query);
  if (!clean) return { status: "not_found", candidates: [] };

  const exact = all.filter((n) => n.toLowerCase() === raw || sanitizeName(n) === clean);
  if (exact.length) return { status: "matched", names: exact, via: "exact" };

  const learnedHits = learned
    .filter((l) => sanitizeName(l.pos_name) === clean && !aliasCrossesSizes(query, String(l.official_product_name || "")))
    .map((l) => String(l.official_product_name || "").trim())
    .filter(Boolean);
  if (learnedHits.length) {
    const official = [...new Set(learnedHits)];
    const names = all.filter((n) => official.some((o) => sanitizeName(o) === sanitizeName(n)));
    const picked = names.length ? names : official;
    if (picked.length === 1) return { status: "matched", names: picked, via: "learned" };
    return { status: "ambiguous", candidates: picked };
  }

  const qTokens = tokens(query);
  const joined = qTokens.join(" ");
  const translitEqual = all.filter((n) => sanitizeName(transliterate(n)) === joined && sameDrinkSize(query, n));
  if (translitEqual.length === 1) {
    // «latte» = «Латте» боловч «Latte M», «Latte L» бас байвал аль нь болохыг асууна.
    const sized = all.filter((n) => !translitEqual.includes(n) && !sameDrinkSize(translitEqual[0], n) && qTokens.every((q) => new Set(tokens(n)).has(q)));
    if (sized.length) return { status: "ambiguous", candidates: [...translitEqual, ...sized].slice(0, 10) };
    return { status: "matched", names: translitEqual, via: "translit" };
  }
  if (translitEqual.length > 1) return { status: "ambiguous", candidates: translitEqual };

  // Хэмжээ нь таарсан, асуусан үгс бүгд нэрэнд байгаа бараанууд.
  const contains = all.filter((n) => {
    if (!sameDrinkSize(query, n)) return false;
    const nt = new Set(tokens(n));
    return qTokens.length > 0 && qTokens.every((q) => nt.has(q));
  });
  if (contains.length === 1) return { status: "matched", names: contains, via: "size_safe" };
  if (contains.length > 1) return { status: "ambiguous", candidates: contains };

  // Хэмжээ заагаагүй «Latte»: хэмжээтэй хувилбаруудыг санал болгоно, өөрөө сонгохгүй.
  const variants = all.filter((n) => {
    const nt = new Set(tokens(n));
    return qTokens.length > 0 && qTokens.every((q) => nt.has(q));
  });
  if (variants.length > 1) return { status: "ambiguous", candidates: variants.slice(0, 10) };
  if (variants.length === 1) return { status: "matched", names: variants, via: "size_safe" };
  return { status: "not_found", candidates: [] };
}

export async function getSalesLookup(
  clientId: string,
  args: { startDate?: unknown; endDate?: unknown; product?: unknown; groupBy?: unknown },
  fallback: { startDay: string; endDay: string },
  db: Db = supabaseAdmin,
) {
  const startDay = toUbDay(args.startDate) || fallback.startDay;
  let endDay = toUbDay(args.endDate) || (toUbDay(args.startDate) ? startDay : fallback.endDay);
  if (endDay < startDay) endDay = startDay;
  const cid = String(clientId || "").trim();
  const periodText = startDay === endDay ? startDay : startDay + " – " + endDay;
  try {
    const rows = await readAll((from, to) =>
      db
        .from("sales_logs")
        .select("date, product_name, quantity_sold, total_revenue")
        .eq("client_id", cid)
        .gte("date", ubDayStartIso(startDay))
        .lte("date", ubDayEndIso(endDay))
        .order("date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );

    const product = typeof args.product === "string" ? args.product.trim() : "";
    let match: ProductMatch | null = null;
    let used = rows;
    if (product) {
      const [menuRes, learnedRes] = await Promise.all([
        db.from("products").select("name").eq("client_id", cid),
        db.from("learned_menus").select("pos_name, official_product_name").eq("client_id", cid),
      ]);
      if (menuRes.error) throw new Error(menuRes.error.message);
      if (learnedRes.error) throw new Error(learnedRes.error.message);
      const learnedRows = learnedRes.data || [];
      const sold = [...new Set(rows.map((r) => String(r.product_name || "")))];
      match = matchProductNames(product, sold, (menuRes.data || []).map((p: any) => String(p.name || "")), learnedRows);
      if (match.status !== "matched") {
        return {
          ok: true,
          startDay,
          endDay,
          period: periodText,
          product,
          match: match.status,
          candidates: match.candidates,
          message:
            match.status === "ambiguous"
              ? "«" + product + "» нэртэй хэд хэдэн бараа байна: " + match.candidates.join(", ") + ". Алийг нь асууж байгааг тодруулна уу."
              : match.candidates.length
                ? "«" + product + "» нэртэй бараа олдсонгүй. Ойролцоо нэрс: " + match.candidates.join(", ") + "."
                : "«" + product + "» нэртэй бараа цэс болон борлуулалтад олдсонгүй.",
        };
      }
      const wanted = new Set(match.names.map((n) => sanitizeName(n)));
      const names = match.names;
      for (const l of learnedRows) {
        if (names.some((n) => sanitizeName(n) === sanitizeName(String(l.official_product_name || ""))) && !aliasCrossesSizes(String(l.pos_name || ""), String(l.official_product_name || ""))) {
          wanted.add(sanitizeName(String(l.pos_name || "")));
        }
      }
      used = rows.filter((r) => wanted.has(sanitizeName(String(r.product_name || ""))));
    }

    const byDay = new Map<string, { quantity: number; revenue: number }>();
    const byProduct = new Map<string, { quantity: number; revenue: number }>();
    let quantity = 0;
    let revenue = 0;
    for (const r of used) {
      const day = ubDay(String(r.date));
      const q = Number(r.quantity_sold) || 0;
      const rev = Number(r.total_revenue) || 0;
      quantity += q;
      revenue += rev;
      const d = byDay.get(day) || { quantity: 0, revenue: 0 };
      d.quantity += q;
      d.revenue += rev;
      byDay.set(day, d);
      const name = String(r.product_name || "").trim() || "—";
      const p = byProduct.get(name) || { quantity: 0, revenue: 0 };
      p.quantity += q;
      p.revenue += rev;
      byProduct.set(name, p);
    }
    const daysWithNoSales = daysBetween(startDay, endDay).filter((d) => !byDay.has(d));
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      ok: true,
      startDay,
      endDay,
      period: periodText,
      product: product || null,
      matchedProducts: match && match.status === "matched" ? match.names : null,
      groupBy: args.groupBy === "day" ? "day" : "product",
      totals: { quantity, revenue: round(revenue), rows: used.length },
      byDay: [...byDay.entries()].sort().map(([day, v]) => ({ day, quantity: v.quantity, revenue: round(v.revenue) })),
      byProduct: [...byProduct.entries()]
        .sort((a, b) => b[1].revenue - a[1].revenue)
        .slice(0, 40)
        .map(([name, v]) => ({ product: name, quantity: v.quantity, revenue: round(v.revenue) })),
      daysWithNoSales,
      message:
        used.length === 0
          ? periodText + ": " + (product ? "«" + product + "» " : "") + "борлуулалт бүртгэгдээгүй."
          : periodText + ": " + used.length + " мөр, " + quantity + " ш, " + round(revenue).toLocaleString("en-US") + " ₮." +
            (daysWithNoSales.length ? " Борлуулалтгүй өдрүүд: " + daysWithNoSales.join(", ") + "." : ""),
    };
  } catch (err) {
    console.error("[action_get_sales] lookup failed", err instanceof Error ? err.message : err);
    return { ok: false, error: SALES_LOOKUP_FAILED, startDay, endDay, period: periodText };
  }
}
