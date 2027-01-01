"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import {
  FREQUENCY_LABEL,
  WEEKDAY_LABEL,
  rankByValue,
  suggestedFrequency,
  type CountFrequency,
  type CountingSettings,
} from "@/lib/countingSettings";

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  return { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") };
}

export async function countingGet(want = "settings") {
  const res = await fetch("/api/dashboard/counting?want=" + want, { headers: await authHeader(), cache: "no-store" });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.ok) throw new Error(out.message || "Уншиж чадсангүй.");
  return out;
}

export async function countingPost(body: Record<string, unknown>) {
  const res = await fetch("/api/dashboard/counting", { method: "POST", headers: await authHeader(), body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.ok) throw new Error(out.message || "Хадгалж чадсангүй.");
  return out;
}

type StartItem = { id: string; name: string; unit: string; unitPrice: number | null; stock: number | null };

const FREQS: CountFrequency[] = ["daily", "weekly", "month_end"];
const FREQ_HINT: Record<CountFrequency, string> = {
  daily: "Ажилтантай кафед. Ээлж хаах бүрд 3–5 бараа, кофе, сүү заавал. Сарын сүүлийн өдөр бүх бараа.",
  weekly: "Эзэн ганцаараа ажилладаг кафед. Сонгосон гарагт хамгийн үнэтэй 10–15 бараа. Сарын сүүлийн өдөр бүх бараа.",
  month_end: "Борлуулалтаа сард нэг оруулдаг кафед. Сарын дундуур тооллогогүй. Сарын сүүлийн өдөр бүх бараа.",
};

export default function CountingPanel({ activeClient, active }: { activeClient: string; active: boolean }) {
  const [settings, setSettings] = useState<CountingSettings | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [training, setTraining] = useState(false);
  const [reminder, setReminder] = useState<string | null>(null);
  const [staffAsk, setStaffAsk] = useState<boolean | null>(null);
  const [weekday, setWeekday] = useState(1);
  const [notice, setNotice] = useState("");
  const [gramItems, setGramItems] = useState<{ id: string; name: string; unit: string }[]>([]);
  const [gramDraft, setGramDraft] = useState<Record<string, { packG: string; emptyBagG: string }>>({});
  const [showGram, setShowGram] = useState(false);
  const [starting, setStarting] = useState<{ hasCounts: boolean; shiftOpen: boolean; items: StartItem[] } | null>(null);
  const [precheck, setPrecheck] = useState<{ missingDays: string[]; lastPurchaseDay: string | null } | null>(null);

  const load = useCallback(async () => {
    if (!activeClient) return;
    try {
      const out = await countingGet("count");
      setSettings(out.settings);
      setCanEdit(Boolean(out.canEdit));
      setTraining(out.trainingReference === true);
      setReminder(out.reminder || null);
      setWeekday(out.settings?.weekday || 1);
      setStaffAsk(typeof out.settings?.hasStaff === "boolean" ? out.settings.hasStaff : null);
      setStarting(out.starting || null);
      setPrecheck(out.precheck || null);
    } catch {
      setSettings(null);
    }
  }, [activeClient]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  async function saveFrequency(frequency: CountFrequency | null) {
    setNotice("");
    try {
      const out = await countingPost({ action: "frequency", frequency, weekday, hasStaff: staffAsk });
      setSettings(out.settings);
      setNotice("Хадгаллаа.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Хадгалж чадсангүй.");
    }
  }

  async function openGram() {
    setShowGram(true);
    try {
      const out = await countingGet("gram");
      setGramItems(out.gramItems || []);
      const draft: Record<string, { packG: string; emptyBagG: string }> = {};
      for (const it of out.gramItems || []) {
        const p = out.settings?.gramPacks?.[it.id];
        draft[it.id] = { packG: p ? String(p.packG) : "", emptyBagG: p ? String(p.emptyBagG) : "" };
      }
      setGramDraft(draft);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Уншиж чадсангүй.");
    }
  }

  async function saveGram(id: string) {
    const d = gramDraft[id];
    setNotice("");
    try {
      const pack = d && d.packG.trim() !== "" ? { packG: Number(d.packG.replace(",", ".")), emptyBagG: Number((d.emptyBagG || "0").replace(",", ".")) } : null;
      const out = await countingPost({ action: "gramPack", ingredientId: id, pack });
      setSettings(out.settings);
      window.dispatchEvent(new Event("operlink:counting-settings"));
      setNotice("Хадгаллаа.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Хадгалж чадсангүй.");
    }
  }

  const gramPages = usePagination(gramItems, 10, String(gramItems.length));
  const suggested = staffAsk == null ? null : suggestedFrequency(staffAsk);
  const current = settings?.frequency ?? null;
  const startOffer = Boolean(settings && !settings.startingDone && starting && !starting.hasCounts);

  return (
    <div className="bg-zinc-900/50 p-4 rounded-2xl border border-zinc-800 mb-4 space-y-3">
      {reminder ? <p className="text-sm font-bold text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{reminder}</p> : null}
      <div>
        <h3 className="text-base font-black text-white">Бараагаа хэдэн хоног тутам тоолох вэ?</h3>
        <p className="text-xs text-zinc-400 mt-0.5">
          Одоогийн сонголт: {current ? FREQUENCY_LABEL[current] : "сонгоогүй (өдөр бүр 3–5 бараа)"}
          {current === "weekly" ? ", " + WEEKDAY_LABEL[settings?.weekday || 1] + " гарагт" : ""}
        </p>
      </div>
      {canEdit ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
            <span>Ажилтантай юу?</span>
            {[true, false].map((v) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => setStaffAsk(v)}
                className={"px-3 py-1.5 rounded-lg text-xs font-bold " + (staffAsk === v ? "bg-white text-zinc-950" : "bg-zinc-800 text-zinc-200")}
              >
                {v ? "Тийм" : "Үгүй, ганцаараа"}
              </button>
            ))}
            {suggested ? <span className="text-xs text-zinc-400">Санал: {FREQUENCY_LABEL[suggested]}</span> : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {FREQS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => void saveFrequency(f)}
                className={"text-left p-3 rounded-xl border " + (current === f ? "border-white bg-zinc-800" : suggested === f ? "border-zinc-500 bg-zinc-950" : "border-zinc-800 bg-zinc-950")}
              >
                <span className="block text-sm font-black text-white">{FREQUENCY_LABEL[f]}</span>
                <span className="block text-xs text-zinc-400 mt-1">{FREQ_HINT[f]}</span>
              </button>
            ))}
          </div>
          {current === "weekly" ? (
          <label className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
            7 хоногийн тооллого хийх гараг
            <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-white">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>{WEEKDAY_LABEL[d]}</option>
              ))}
            </select>
            {current === "weekly" && weekday !== settings?.weekday ? (
              <button type="button" onClick={() => void saveFrequency("weekly")} className="px-3 py-1 rounded-lg bg-white text-zinc-950 font-bold">Хадгалах</button>
            ) : null}
          </label>
          ) : null}
        </>
      ) : null}
      {canEdit ? (
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={training}
            onChange={async (e) => {
              const enabled = e.target.checked;
              setTraining(enabled);
              try {
                await countingPost({ action: "training", enabled });
                setNotice(enabled ? "Сургалтын горим аслаа: таблетын тооллогод системийн үлдэгдэл харагдана." : "Сургалтын горим унтарлаа.");
              } catch (err) {
                setTraining(!enabled);
                setNotice(err instanceof Error ? err.message : "Хадгалж чадсангүй.");
              }
            }}
            className="h-4 w-4 accent-white"
          />
          Сургалтын горим: тооллого хийж байхад системийн үлдэгдлийг харуулах
        </label>
      ) : null}
      {notice ? <p className="text-xs text-zinc-300">{notice}</p> : null}

      {startOffer && starting ? <StartingCount shiftOpen={starting.shiftOpen} items={starting.items} onDone={() => void load()} /> : null}

      {precheck && (precheck.missingDays.length > 0) ? (
        <p className="text-xs text-zinc-400">
          Бүтэн тооллогын өмнө борлуулалтгүй өдрүүдээ шалгаарай: {precheck.missingDays.slice(0, 8).map((d) => d.slice(5)).join(", ")}
          {precheck.missingDays.length > 8 ? " ..." : ""}
        </p>
      ) : null}

      <div>
        <button type="button" onClick={() => (showGram ? setShowGram(false) : void openGram())} className="text-xs font-bold text-zinc-300 underline underline-offset-2">
          {showGram ? "Баглааны тооллогыг хаах" : "Грамм барааг баглаагаар тоолох тохиргоо"}
        </button>
        {showGram ? (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-zinc-400">Битүү баглааг тоогоор, онгорхойг жинлэж тоолно. Баглааны хэмжээг хоосон үлдээвэл энгийн тооллого.</p>
            {gramPages.pageItems.map((it) => (
              <div key={it.id} className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
                <span className="min-w-[8rem] flex-1">{it.name} ({it.unit})</span>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
                1 битүү баглааны жин (г)
                <input
                  inputMode="decimal"
                  placeholder="1000"
                  aria-label="1 битүү баглааны жин (г)"
                  title="1 битүү баглааны жин (г)"
                  disabled={!canEdit}
                  value={gramDraft[it.id]?.packG ?? ""}
                  onChange={(e) => setGramDraft({ ...gramDraft, [it.id]: { packG: e.target.value, emptyBagG: gramDraft[it.id]?.emptyBagG ?? "" } })}
                  className="w-32 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-right text-sm text-white"
                />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
                Хоосон сав/уутны жин (г)
                <input
                  inputMode="decimal"
                  placeholder="20"
                  aria-label="Хоосон сав/уутны жин (г)"
                  title="Хоосон сав/уутны жин (г)"
                  disabled={!canEdit}
                  value={gramDraft[it.id]?.emptyBagG ?? ""}
                  onChange={(e) => setGramDraft({ ...gramDraft, [it.id]: { packG: gramDraft[it.id]?.packG ?? "", emptyBagG: e.target.value } })}
                  className="w-32 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-right text-sm text-white"
                />
                </label>
                {canEdit ? (
                  <button type="button" onClick={() => void saveGram(it.id)} className="px-3 py-1 rounded-lg bg-zinc-800 text-zinc-100 text-xs font-bold">Хадгалах</button>
                ) : null}
              </div>
            ))}
            {gramItems.length === 0 ? <p className="text-xs text-zinc-500">Граммаар хэмждэг бараа алга.</p> : null}
            <p className="text-xs text-zinc-500">Битүү баглааны цэвэр жин болон хоосон савны жинг грамаар оруулна.</p>
            <Pagination page={gramPages.page} totalPages={gramPages.totalPages} total={gramPages.total} onPage={gramPages.setPage} unit="бараа" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StartingCount({ shiftOpen, items, onDone }: { shiftOpen: boolean; items: StartItem[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<"first" | "second" | "third" | "save">("first");
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [first, setFirst] = useState<Record<string, number>>({});
  const [finals, setFinals] = useState<Record<string, number>>({});
  const [top, setTop] = useState<StartItem[]>([]);
  const [thirdIds, setThirdIds] = useState<string[]>([]);
  const [second, setSecond] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) {
    return (
      <div className="bg-zinc-950 border border-zinc-700 rounded-xl p-3 space-y-2">
        <p className="text-sm font-black text-white">Эхний тооллого</p>
        <p className="text-xs text-zinc-400">Ээлж хаагдсаны дараа бүх барааг нэг удаа тоолно. Хамгийн үнэтэй 10 барааг дахин тоолж шалгана. Зөвхөн эхний удаа.</p>
        {shiftOpen ? (
          <p className="text-xs text-amber-200">Ээлж нээлттэй байна. Ээлж хаагдсаны дараа эхний тооллого хийнэ.</p>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-sm font-black">Эхний тооллого эхлүүлэх</button>
        )}
      </div>
    );
  }

  const list = phase === "first" ? items : phase === "second" ? top : top.filter((t) => thirdIds.includes(t.id));
  const item = list[index];

  function parseQty(text: string) {
    const n = Number(String(text).trim().replace(",", "."));
    return text.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  }

  function farApart(a: number, b: number) {
    return Math.abs(a - b) > Math.max(1, 0.05 * Math.max(a, b));
  }

  function next() {
    const qty = parseQty(value);
    if (qty == null) {
      setError("Тоо оруулна уу.");
      return;
    }
    setError("");
    setValue("");
    if (phase === "first") {
      const f = { ...first, [item.id]: qty };
      setFirst(f);
      if (index + 1 < list.length) return setIndex(index + 1);
      const ranked = rankByValue(items.filter((i) => f[i.id] != null).map((i) => ({ ...i, qty: f[i.id] })));
      setTop(ranked.slice(0, Math.min(10, ranked.length)));
      setFinals({ ...f });
      setPhase("second");
      setIndex(0);
      return;
    }
    if (phase === "second") {
      const s = { ...second, [item.id]: qty };
      setSecond(s);
      if (index + 1 < list.length) return setIndex(index + 1);
      const far = top.filter((t) => s[t.id] != null && farApart(first[t.id], s[t.id])).map((t) => t.id);
      const fin = { ...finals };
      for (const t of top) if (!far.includes(t.id) && s[t.id] != null) fin[t.id] = s[t.id];
      setFinals(fin);
      setThirdIds(far);
      setPhase(far.length ? "third" : "save");
      setIndex(0);
      return;
    }
    if (phase === "third") {
      setFinals({ ...finals, [item.id]: qty });
      if (index + 1 < list.length) return setIndex(index + 1);
      setPhase("save");
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      await countingPost({ action: "startingSave", counts: Object.entries(finals).map(([id, qty]) => ({ id, qty })) });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  }

  const title = phase === "first" ? "Эхний тооллого" : phase === "second" ? "Дахин тооллого: өмнөх тоо нуугдсан" : "Гурав дахь тооллого";

  return (
    <div className="bg-zinc-950 border border-zinc-700 rounded-xl p-3 space-y-2">
      <p className="text-sm font-black text-white">{title}</p>
      {phase === "second" && index === 0 ? <p className="text-xs text-zinc-400">Боломжтой бол өөр хүн өөрийн PIN-ээр дахин тоолно. Ганцаараа бол өөрөө тоолно.</p> : null}
      {phase !== "save" && item ? (
        <>
          <p className="text-xs text-zinc-400">{index + 1} / {list.length}</p>
          <p className="text-lg font-black text-white">{item.name} <span className="text-xs text-zinc-400">{item.unit}</span></p>
          <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="w-40 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-right text-white font-mono" />
          <div>
            <button type="button" onClick={next} className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-sm font-black">Дараах</button>
          </div>
        </>
      ) : null}
      {phase === "save" ? (
        <>
          <p className="text-sm text-zinc-200">{Object.keys(finals).length} барааны эхний тооллого хадгалахад бэлэн.</p>
          <button type="button" disabled={saving} onClick={() => void save()} className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-sm font-black disabled:opacity-40">
            {saving ? "Хадгалж байна..." : "Хадгалах"}
          </button>
        </>
      ) : null}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </div>
  );
}
