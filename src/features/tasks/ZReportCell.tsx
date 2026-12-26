"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  enqueueZBulk,
  enqueueZResolve,
  registerZRefresh,
  retryZFailed,
  subscribeZQueue,
  zQueueVersion,
  zShiftQueue,
} from "./zApproveQueue";
import { SignedImg, signStored } from "@/components/shared/SignedImg";
import { supabase } from "@/lib/supabase";
import { TOTAL_TOLERANCE, isExactNameReviewLine, pickRevenue, zSidecarPath, type ZSaveLine, type ZUncertainLine } from "@/lib/zReport";
import { sanitizeName } from "@/lib/autoReconcile";
import { Pagination, usePagination } from "@/components/shared/ListSearch";

type ZRow = { zName: string; productName: string; qty: number; revenue: number };
type Sidecar = {
  status?: string;
  image_path?: string;
  business_date?: string;
  report_total?: number | null;
  saved?: ZRow[];
  picked?: ZRow[];
  skipped?: string[];
  uncertain?: ZUncertainLine[];
  menu?: { name: string; price: number }[];
  reason?: string;
  aliasMatches?: { posName: string; matchedName: string; qty: number; revenue: number }[];
};
type LinePick = { product: string; qty: string };
type MenuItem = { name: string; price: number };
type MenuAction = { type: "update_price" | "create"; productName: string; price: number; category?: string };

const CATEGORY_OPTIONS = [
  { id: "HOT_BEVERAGE", label: "Халуун ундаа" },
  { id: "COLD_BEVERAGE", label: "Хүйтэн ундаа" },
  { id: "FOOD_PREP", label: "Хоол & Зууш" },
  { id: "BAKERY_DESSERT", label: "Бэйкэри & Десерт" },
  { id: "RETAIL_FMCG", label: "Бэлэн бараа" },
  { id: "GENERAL", label: "Бусад" },
];

/** Z мөрийн нэгж үнэ: уншсан үнэ, эсвэл дүн ÷ тоо. */
const zUnitPrice = (u: ZUncertainLine): number | null =>
  u.unitPrice !== null && u.unitPrice !== undefined
    ? u.unitPrice
    : u.amount !== null && u.qty > 0
      ? Math.round(u.amount / u.qty)
      : null;

/** Урт цэсээс нэрээр хайж сонгох талбар. */
function MenuPicker({ value, menu, onChange }: { value: string; menu: MenuItem[]; onChange: (name: string) => void }) {
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const selected = menu.find((m) => m.name === value);
  const q = query.trim().toLowerCase();
  const matches = (q ? menu.filter((m) => m.name.toLowerCase().includes(q)) : menu).slice(0, 50);

  if (value) {
    return (
      <div className="flex-1 min-w-0 min-h-[40px] flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-200">
        <span className="flex-1 min-w-0 truncate">
          {value} · {fmt(selected ? selected.price : null)}
        </span>
        <button type="button" onClick={() => onChange("")} className="shrink-0 min-h-[36px] px-1.5 text-zinc-400 hover:text-zinc-100 cursor-pointer" title="Цэвэрлэх">
          Цэвэрлэх
        </button>
      </div>
    );
  }
  return (
    <div className="relative flex-1 min-w-0">
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setListOpen(true);
        }}
        onFocus={() => setListOpen(true)}
        onBlur={() => setListOpen(false)}
        placeholder="Цэснээс хайх..."
        className="w-full min-h-[40px] bg-zinc-900 border border-zinc-700 rounded px-2 py-2 text-zinc-200"
      />
      {listOpen && (
        <div className="absolute z-20 left-0 right-0 mt-0.5 max-h-40 overflow-y-auto bg-zinc-900 border border-zinc-700 rounded shadow-lg">
          {matches.length === 0 ? (
            <p className="px-1.5 py-1 text-zinc-500">Олдсонгүй</p>
          ) : (
            matches.map((m) => (
              <button
                key={m.name}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(m.name);
                  setQuery("");
                  setListOpen(false);
                }}
                className="w-full min-h-[40px] flex items-center justify-between gap-2 px-2 py-2 text-left text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                <span className="truncate">{m.name}</span>
                <span className="shrink-0 text-zinc-400">{fmt(m.price)}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "—" : Math.round(Number(n)).toLocaleString("mn-MN") + " ₮";

const STATUS: Record<string, string> = {
  pending: "Уншиж байна",
  saved: "Борлуулалт хадгалсан",
  partial: "Хянах мөр байна",
  retake: "Зураг уншигдаагүй",
  no_lines: "Бүтээгдэхүүний мөргүй тайлан",
  duplicate: "Тухайн өдөр борлуулалт орсон байсан",
  review: "Эзний шалгалт хүлээж байна",
};

const NOTE: Record<string, string> = {
  retake: "Z тайланг уншиж чадсангүй. Борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.",
  no_lines: "Z тайланд бүтээгдэхүүн тус бүрийн мөр алга. Борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.",
  duplicate: "Энэ өдрийн борлуулалт аль хэдийн орсон байсан тул Z тайлангаас хадгалаагүй.",
  review: "Энэ өдрийн борлуулалт өмнө нь орсон тул автоматаар хадгалаагүй. Доорх мөрийг шалгаад шийднэ үү.",
};

/** Эзний ээлжийн жагсаалт: Z зураг + уншсан мөрүүд. Төлөв үргэлж серверийн JSON-оос уншигдана (хуудас шинэчилсэн, өөр төхөөрөмжөөс ч хэвээр). */
export default function ZReportCell({
  shiftId,
  clientId,
  onReview,
  stored,
  title,
  onOpen,
  primaryReview,
}: {
  shiftId: string;
  clientId?: string;
  onReview?: (shiftId: string, needsReview: boolean) => void;
  stored: string;
  title: string;
  onOpen: (modal: { url: string; title: string; subtitle?: string }) => void;
  /** «Тайлангаа гүйцээх»: хянах мөр байвал нээх товчийг үндсэн том товч болгоно. */
  primaryReview?: boolean;
}) {
  const [data, setData] = useState<Sidecar | null>(null);
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<Record<string, LinePick>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [liveMenu, setLiveMenu] = useState<MenuItem[]>([]);
  const [recipeKeys, setRecipeKeys] = useState<Set<string>>(new Set());
  const [recipesLoaded, setRecipesLoaded] = useState(false);
  const [createFor, setCreateFor] = useState<string | null>(null);
  const [createDraft, setCreateDraft] = useState({ name: "", price: "", category: "GENERAL" });
  const [aliasEdit, setAliasEdit] = useState<string | null>(null);
  const [aliasPick, setAliasPick] = useState("");

  // Дараалал модулийн түвшинд: самбар хаагдсан ч хадгалалт үргэлжилж, дахин нээхэд төлөв нь харагдана.
  useSyncExternalStore(subscribeZQueue, zQueueVersion, zQueueVersion);
  const queue = zShiftQueue(shiftId);

  const load = useCallback(async () => {
    const path = stored.split("?")[0];
    if (/^https?:\/\//i.test(path)) return null;
    try {
      const url = await signStored(zSidecarPath(path));
      if (!url) return null;
      const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return null;
      const json = await res.json();
      return json && typeof json === "object" ? (json as Sidecar) : null;
    } catch {
      return null;
    }
  }, [stored]);

  useEffect(() => {
    let cancel = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const json = await load();
      if (cancel) return;
      if (json) setData(json);
      tries += 1;
      // Уншиж байх хооронд 6 секунд тутам шинэчилнэ (хамгийн ихдээ ~4 минут).
      if (json?.status === "pending" && tries < 40) timer = setTimeout(tick, 6000);
    };
    void tick();
    return () => {
      cancel = true;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  // Дараалал дуусахад нэг л удаа шинэчилнэ. Зөвхөн серверийн өгөгдлийг солино: эзний бусад мөрд хийж буй сонголт (picks) хэвээр.
  useEffect(() => {
    return registerZRefresh(shiftId, async () => {
      const fresh = await load();
      if (fresh) setData(fresh);
    });
  }, [shiftId, load]);

  const needsReview = (data?.status === "partial" || data?.status === "review") && (data.uncertain || []).length > 0;
  const aliasMatches = Array.isArray(data?.aliasMatches) ? data!.aliasMatches! : [];

  // Хянах мөр нээгдэхэд одоогийн цэс болон жортой бүтээгдэхүүнүүдийг шинээр татна (зөвхөн унших).
  useEffect(() => {
    if (!open || !(needsReview || aliasMatches.length > 0) || !clientId) return;
    let cancel = false;
    void (async () => {
      const [prodRes, recRes] = await Promise.all([
        supabase.from("products").select("name, selling_price").eq("client_id", clientId),
        supabase.from("recipes").select("product_name").eq("client_id", clientId),
      ]);
      if (cancel) return;
      if (prodRes.error) {
        setErr("Цэсийг ачаалж чадсангүй. Хуудсаа шинэчилнэ үү.");
        return;
      }
      setLiveMenu((prodRes.data || []).map((p: any) => ({ name: String(p.name || ""), price: Number(p.selling_price) || 0 })).filter((p) => p.name));
      if (!recRes.error) {
        setRecipeKeys(new Set((recRes.data || []).map((r: any) => sanitizeName(String(r.product_name || ""))).filter(Boolean)));
        setRecipesLoaded(true);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [open, needsReview, aliasMatches.length, clientId]);
  useEffect(() => {
    if (data) onReview?.(shiftId, needsReview);
  }, [data, needsReview, onReview, shiftId]);

  const image = data?.image_path || stored;
  const lines: ZRow[] = [...(data?.saved || []), ...(data?.picked || [])];
  const total = lines.reduce((s, l) => s + (Number(l.revenue) || 0), 0);
  // Дараалалд байгаа эсвэл хадгалагдсан мөрийг шууд нууна.
  const uncertain = (data?.uncertain || []).filter((u) => !queue.hidden.includes(u.key));
  // Бүх уншсан мөрийн нийлбэр (хадгалсан + хянаж байгаа) vs баримтын Нийт дүн.
  const uncertainSum = uncertain.reduce((s, u) => {
    if (u.amount !== null && u.amount !== undefined && Number.isFinite(Number(u.amount))) return s + Number(u.amount);
    const unit = zUnitPrice(u);
    return unit !== null ? s + unit * (Number(u.qty) || 0) : s;
  }, 0);
  const parsedLinesSum = total + uncertainSum;
  const hasReceiptTotal = data?.report_total !== null && data?.report_total !== undefined && Number.isFinite(Number(data.report_total));
  const hasParsedLines = lines.length > 0 || uncertain.length > 0;
  const totalDiff = hasReceiptTotal && hasParsedLines ? Math.round(parsedLinesSum - Number(data!.report_total)) : null;
  const totalMatched = totalDiff !== null && Math.abs(totalDiff) <= TOTAL_TOLERANCE;
  const reviewPager = usePagination(uncertain, 6);
  const knownMenu = [...queue.menu, ...liveMenu.filter((m) => !queue.menu.some((q) => q.name === m.name))];
  const menu = [...knownMenu, ...(data?.menu || []).filter((m) => !knownMenu.some((l) => l.name === m.name))];
  const label = data ? STATUS[data.status || ""] || "—" : "";
  const subtitle = data ? label + " · Z нийт " + fmt(data.report_total) + " · Хадгалсан " + fmt(total) : undefined;

  // Амжилтгүй болж буцаж гарсан мөр өмнөх сонголтоо харуулна.
  const pickOf = (u: ZUncertainLine): LinePick => picks[u.key] || queue.failed[u.key]?.job.choices[u.key] || { product: u.suggestion || "", qty: String(u.qty) };

  // Нэг мөрийг баталж эсвэл алгасана. Мөр шууд жагсаалтаас гарч, хадгалалт дарааллаар ард нь явна.
  const resolve = (u: ZUncertainLine, skip: boolean, menuAction?: MenuAction) => {
    const p = menuAction ? { ...pickOf(u), product: menuAction.productName } : pickOf(u);
    const qty = Math.round(Number(p.qty));
    if (!skip && (!p.product || !(qty > 0))) {
      setErr("Цэснээс бүтээгдэхүүн сонгож, тоог бөглөнө үү.");
      return;
    }
    setErr("");
    const chosen: ZSaveLine[] = [];
    if (!skip) {
      const menuPrice = menuAction ? menuAction.price : (menu.find((m) => m.name === p.product)?.price ?? null);
      chosen.push({ zName: u.zName, productName: p.product, qty, revenue: pickRevenue(qty, qty === u.qty ? u.amount : null, menuPrice) });
    }
    if (menuAction?.type === "create") setCreateFor(null);
    void enqueueZResolve({
      shiftId,
      clientId,
      keys: [u.key],
      body: { picks: chosen, skipped: skip ? [u.zName] : [], resolvedKeys: [u.key], menuAction: skip ? undefined : menuAction },
      choices: { [u.key]: { product: p.product, qty: p.qty } },
    });
  };

  const post = async (body: Record<string, unknown>) => {
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch("/api/dashboard/z-report", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.session?.access_token || "") },
      body: JSON.stringify({ shiftId, ...body }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || out.ok === false) throw new Error(out.message || "Хадгалж чадсангүй.");
    return out;
  };

  // Бөөнөөр батлах: зөвхөн Z нэр нь цэсний нэртэй яг ижил мөр, эзэн сонголтыг нь өөрчлөөгүй бол.
  const exactCards = uncertain.filter((u) => {
    if (!isExactNameReviewLine(u)) return false;
    const chosen = pickOf(u).product;
    return !!chosen && sanitizeName(chosen) === sanitizeName(u.zName);
  });
  const exactPriceCards = exactCards.filter((u) => {
    const unit = zUnitPrice(u);
    return unit !== null && unit > 0;
  });

  const bulkApprove = (updatePrices: boolean) => {
    const cards = updatePrices ? exactPriceCards : exactCards;
    if (!cards.length) return;
    setErr("");
    const choices: Record<string, LinePick> = {};
    for (const u of cards) choices[u.key] = pickOf(u);
    void enqueueZBulk({
      shiftId,
      clientId,
      keys: cards.map((u) => u.key),
      body: { action: "bulk_approve", keys: cards.map((u) => u.key), updatePrices },
      choices,
      bulkPrices: updatePrices,
    });
  };

  const editAlias = async (posName: string, remove: boolean) => {
    if (!remove && !aliasPick) {
      setErr("Цэснээс бүтээгдэхүүн сонгоно уу.");
      return;
    }
    setBusy("alias:" + posName);
    setErr("");
    try {
      await post(remove ? { action: "alias_remove", posName } : { action: "alias_update", posName, productName: aliasPick });
      setAliasEdit(null);
      setAliasPick("");
      const fresh = await load();
      if (fresh) setData(fresh);
    } catch (e: any) {
      setErr(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={"flex flex-col gap-1 " + (primaryReview ? "items-stretch" : "items-end")}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onOpen({ url: image, title, subtitle })}
          className="h-10 w-10 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950 cursor-pointer"
          title="Томруулах"
        >
          <SignedImg stored={image} alt="Z" className="h-full w-full object-cover" />
        </button>
        {data && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className={
              primaryReview && uncertain.length
                ? "w-full bg-white text-zinc-950 font-bold text-sm px-4 py-3 rounded-xl cursor-pointer"
                : "text-left text-xs underline underline-offset-2 cursor-pointer " + (uncertain.length ? "text-amber-300" : "text-zinc-300")
            }
          >
            {label}
            {uncertain.length ? " · " + uncertain.length + " мөр" : lines.length ? " · " + lines.length + " мөр, " + fmt(total) : ""}
          </button>
        )}
      </div>
      {(queue.pending > 0 || Object.keys(queue.failed).length > 0) && (
        <p className={"text-[11px] " + (queue.pending > 0 ? "text-zinc-400" : "text-rose-400")}>
          {queue.pending > 0 ? "Хадгалж байна" : "Зарим мөр хадгалагдсангүй. Нээж «Дахин оролдох» дарна уу."}
        </p>
      )}
      {open && data && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={() => setOpen(false)}>
        <div className="w-[calc(100vw-1rem)] max-w-5xl max-h-[92vh] overflow-y-auto bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 text-xs text-left space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black text-white">Z тайлан хянах</h3>
                {totalDiff !== null && totalMatched && (
                  <span className="inline-flex items-center rounded-full bg-emerald-950/80 border border-emerald-800/80 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                    Нийт дүн таарлаа
                  </span>
                )}
              </div>
              <p className="text-zinc-400">
                Өдөр: {data.business_date || "—"} · Нийт дүн: {fmt(data.report_total)}
                {hasParsedLines ? " · Мөрүүдийн нийлбэр: " + fmt(parsedLinesSum) : ""}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="shrink-0 min-h-[40px] px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold cursor-pointer hover:bg-zinc-800">
              Хаах
            </button>
          </div>
          {totalDiff !== null && !totalMatched && (
            <div className="rounded-xl bg-amber-950/40 border border-amber-800/70 px-3 py-2 space-y-0.5">
              <p className="font-bold text-amber-200">
                Нийт дүнгийн зөрүү: {(totalDiff > 0 ? "+" : "-") + Math.abs(totalDiff).toLocaleString("mn-MN")} ₮
              </p>
              <p className="text-[11px] text-amber-200/80">
                Нийт дүн: {fmt(data.report_total)} · Мөрүүдийн нийлбэр: {fmt(parsedLinesSum)} · Зөрүү: {(totalDiff > 0 ? "+" : "-") + Math.abs(totalDiff).toLocaleString("mn-MN")} ₮
              </p>
            </div>
          )}
          {data.status === "pending" && <p className="text-zinc-300">Z тайланг уншиж байна. Түр хүлээгээд дахин нээнэ үү.</p>}
          {data.status === "retake" && data.reason === "no_menu" ? (
            <p className="text-amber-300">Цэсэнд бүтээгдэхүүн алга байсан тул Z тайланг тулгаж чадсангүй. Эхлээд цэсээ оруулаад борлуулалтыг «Борлуулалт Импортлох» хэсгээр оруулна уу.</p>
          ) : (
            NOTE[data.status || ""] && <p className="text-amber-300">{NOTE[data.status || ""]}</p>
          )}
          {uncertain.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-amber-300">Доорх мөрүүдийг цэснээс сонгож «Батлах» эсвэл «Алгасах» дарна уу.</p>
                       {exactCards.length >= 2 && (
                <div className="border border-zinc-700 rounded-lg p-1.5 space-y-1">
                  <p className="text-zinc-400">Нэр нь цэстэй яг ижил {exactCards.length} мөр байна. Таамагласан болон олдоогүй мөр энд орохгүй.</p>
                  <div className="space-y-0.5 border-y border-zinc-800 py-1">
                    {exactCards.map((u) => {
                      const chosen = pickOf(u).product;
                      const menuItem = menu.find((m) => m.name === chosen);
                      const unit = zUnitPrice(u);
                      return (
                        <div key={u.key} className="flex items-center justify-between gap-2 text-[11px] text-zinc-200">
                          <span className="truncate font-medium">{chosen || u.zName}</span>
                          <span className="shrink-0 text-zinc-400">
                            {menuItem ? fmt(menuItem.price) : "—"} → {unit !== null ? fmt(unit) : "—"} ({u.qty} ш)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => bulkApprove(false)}
                    className="w-full sm:flex-1 min-h-[40px] bg-white text-zinc-950 font-bold py-2 px-3 rounded disabled:opacity-40 cursor-pointer"
                  >
                    {"Бүгдийг батлах (" + exactCards.length + ")"}
                  </button>
                  {exactPriceCards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => bulkApprove(true)}
                      className="w-full sm:flex-1 min-h-[40px] bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold py-2 px-3 rounded disabled:opacity-40 cursor-pointer"
                    >
                      Бүх үнийг шинэчлээд батлах ({exactPriceCards.length})
                    </button>
                  )}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {reviewPager.pageItems.map((u) => {
                const p = pickOf(u);
                const unit = zUnitPrice(u);
                const reasons = u.reasons || [];
                const matchedInMenu = !!p.product && menu.some((m) => sanitizeName(m.name) === sanitizeName(p.product));
                const missingRecipe = recipesLoaded && matchedInMenu && !recipeKeys.has(sanitizeName(p.product));
                const canUpdatePrice = reasons.includes("Цэсний үнээс өөр") && unit !== null && unit > 0 && menu.some((m) => m.name === p.product);
                const canCreate = reasons.includes("Цэснээс олдсонгүй");
                return (
                  <div key={u.key} className="border border-zinc-800 rounded-lg p-1.5 space-y-1">
                    <div className="flex justify-between gap-2 text-zinc-200">
                      <span className="truncate font-bold">Z: {u.zName}</span>
                      <span className="shrink-0">
                        {u.qty} ш · {fmt(u.amount)}
                      </span>
                    </div>
                    <p className="text-amber-300">{(u.reasons || []).join(". ")}</p>
                    {missingRecipe && (
                      <span className="inline-flex items-center rounded-full bg-amber-950/70 border border-amber-800/70 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                        Жоргүй — өртөг тооцогдохгүй
                      </span>
                    )}
                    <div className="flex gap-1">
                      <MenuPicker value={p.product} menu={menu} onChange={(name) => setPicks((prev) => ({ ...prev, [u.key]: { ...p, product: name } }))} />
                      <input
                        type="number"
                        min={1}
                        value={p.qty}
                        onChange={(e) => setPicks((prev) => ({ ...prev, [u.key]: { ...p, qty: e.target.value } }))}
                        className="w-14 shrink-0 min-h-[40px] bg-zinc-900 border border-zinc-700 rounded px-1 py-2 text-zinc-200 font-mono"
                      />
                    </div>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => resolve(u, false)} className="flex-1 bg-white text-zinc-950 font-bold min-h-[40px] py-2 rounded cursor-pointer">
                        Батлах
                      </button>
                      <button type="button" onClick={() => resolve(u, true)} className="flex-1 bg-zinc-900 border border-zinc-700 text-zinc-300 font-bold min-h-[40px] py-2 rounded cursor-pointer">
                        Алгасах
                      </button>
                    </div>
                    {canUpdatePrice && unit !== null && (
                      <button
                        type="button"
                        onClick={() => resolve(u, false, { type: "update_price", productName: p.product, price: unit })}
                        className="w-full bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold min-h-[40px] py-2 rounded disabled:opacity-40 cursor-pointer"
                      >
                        Цэсний үнийг шинэчлэх ({fmt(unit)}) ба батлах
                      </button>
                    )}
                    {canCreate && createFor !== u.key && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreateFor(u.key);
                          setCreateDraft({ name: u.zName, price: unit !== null ? String(unit) : "", category: "GENERAL" });
                        }}
                        className="w-full bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold min-h-[40px] py-2 rounded disabled:opacity-40 cursor-pointer"
                      >
                        Цэсэнд нэмэх
                      </button>
                    )}
                    {canCreate && createFor === u.key && (
                      <div className="border border-zinc-700 rounded p-1 space-y-1">
                        <input
                          type="text"
                          value={createDraft.name}
                          onChange={(e) => setCreateDraft((d) => ({ ...d, name: e.target.value }))}
                          placeholder="Цэсний нэр"
                          className="w-full min-h-[40px] bg-zinc-900 border border-zinc-700 rounded px-2 py-2 text-zinc-200"
                        />
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={1}
                            value={createDraft.price}
                            onChange={(e) => setCreateDraft((d) => ({ ...d, price: e.target.value }))}
                            placeholder="Үнэ"
                            className="w-20 shrink-0 min-h-[40px] bg-zinc-900 border border-zinc-700 rounded px-1 py-2 text-zinc-200 font-mono"
                          />
                          <select
                            value={createDraft.category}
                            onChange={(e) => setCreateDraft((d) => ({ ...d, category: e.target.value }))}
                            className="flex-1 min-w-0 min-h-[40px] bg-zinc-900 border border-zinc-700 rounded px-1 py-2 text-zinc-200"
                          >
                            {CATEGORY_OPTIONS.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const name = createDraft.name.trim();
                              const price = Math.round(Number(createDraft.price));
                              if (!name || !(price > 0)) {
                                setErr("Цэсний нэр ба үнийг бөглөнө үү.");
                                return;
                              }
                              resolve(u, false, { type: "create", productName: name, price, category: createDraft.category });
                            }}
                            className="flex-1 bg-white text-zinc-950 font-bold min-h-[40px] py-2 rounded disabled:opacity-40 cursor-pointer"
                          >
                            Нэмээд батлах
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreateFor(null)}
                            className="flex-1 bg-zinc-900 border border-zinc-700 text-zinc-300 font-bold min-h-[40px] py-2 rounded cursor-pointer"
                          >
                            Болих
                          </button>
                        </div>
                      </div>
                    )}
                    {queue.failed[u.key] && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-rose-400">{queue.failed[u.key].message}</p>
                        <button
                          type="button"
                          onClick={() => void retryZFailed(shiftId, u.key)}
                          className="shrink-0 min-h-[40px] px-2 rounded bg-zinc-900 border border-rose-700 text-rose-200 font-bold cursor-pointer"
                        >
                          Дахин оролдох
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
              <Pagination page={reviewPager.page} totalPages={reviewPager.totalPages} total={reviewPager.total} onPage={reviewPager.setPage} unit="мөр" />
              {err && <p className="text-rose-400">{err}</p>}
              {queue.notice && <p className="text-amber-300">{queue.notice}</p>}
            </div>
          )}
          {aliasMatches.length > 0 && (
            <div className="border border-zinc-800 rounded-lg p-2 space-y-2">
              <p className="text-zinc-300 font-bold">Хадгалсан нэрээр тааруулсан</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {aliasMatches.map((a) => (
                <div key={a.posName} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-zinc-200">
                    <span className="min-w-0 break-words">
                      {a.posName} — {a.matchedName}
                    </span>
                    {aliasEdit !== a.posName && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          setAliasEdit(a.posName);
                          setAliasPick("");
                          setErr("");
                        }}
                        className="shrink-0 min-h-[40px] px-2 text-zinc-300 underline underline-offset-2 disabled:opacity-40 cursor-pointer"
                      >
                        Засах
                      </button>
                    )}
                  </div>
                  {aliasEdit === a.posName && (
                    <div className="border border-zinc-700 rounded p-1 space-y-1">
                      <div className="flex gap-1">
                        <MenuPicker value={aliasPick} menu={menu} onChange={setAliasPick} />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          disabled={busy !== null || !aliasPick}
                          onClick={() => void editAlias(a.posName, false)}
                          className="flex-1 bg-white text-zinc-950 font-bold min-h-[40px] py-2 rounded disabled:opacity-40 cursor-pointer"
                        >
                          {busy === "alias:" + a.posName ? "Хадгалж байна..." : "Хадгалах"}
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void editAlias(a.posName, true)}
                          className="flex-1 bg-zinc-900 border border-zinc-700 text-amber-300 font-bold min-h-[40px] py-2 rounded disabled:opacity-40 cursor-pointer"
                        >
                          Холболт устгах
                        </button>
                        <button
                          type="button"
                          onClick={() => setAliasEdit(null)}
                          className="shrink-0 bg-zinc-900 border border-zinc-700 text-zinc-300 font-bold px-2 min-h-[40px] py-2 rounded cursor-pointer"
                        >
                          Болих
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              </div>
            </div>
          )}
          {err && uncertain.length === 0 && <p className="text-rose-400">{err}</p>}
          {lines.map((l, i) => (
            <div key={i} className="flex justify-between gap-2 text-zinc-200">
              <span className="truncate">
                {l.productName}
                {l.zName && l.zName !== l.productName ? " (Z: " + l.zName + ")" : ""}
              </span>
              <span className="shrink-0">
                {l.qty} ш · {fmt(l.revenue)}
              </span>
            </div>
          ))}
          {(data.skipped || []).length > 0 && <p className="text-amber-300">Алгассан: {(data.skipped || []).join(", ")}</p>}
          {!lines.length && !uncertain.length && data.status !== "pending" && <p className="text-zinc-500">Хадгалсан мөр алга.</p>}
        </div>
        </div>
      )}
    </div>
  );
}
