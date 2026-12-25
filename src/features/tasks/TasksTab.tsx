// src/features/tasks/TasksTab.tsx
"use client";
import React, { useEffect, useState } from "react";
import { CheckSquare, Activity, Camera } from "lucide-react";
import { supabase } from "@/lib/supabase";
import StaffPinReset from "./StaffPinReset";
import ZReportCell from "./ZReportCell";
import ListSearch, { Pagination, usePagination } from "@/components/shared/ListSearch";
import { daysSinceCountLine, missingHoursNote, ownerCanFillEnd, postponedState } from "@/lib/lateShiftClose";

// Эзэн: дуусах цаг нь тодорхойгүй хаагдсан ээлжид цагийн ажилтны дууссан цагийг оруулна.
function ShiftEndEntry({ shiftId, onSaved }: { shiftId: string; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const { data: session } = await supabase.auth.getSession();
      const res = await fetch("/api/dashboard/shift-end", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.session?.access_token || "") },
        body: JSON.stringify({ shiftId, end: value }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.message || "Хадгалж чадсангүй.");
      setOpen(false);
      await onSaved();
    } catch (e: any) {
      setErr(e?.message || "Хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs font-bold text-amber-300 underline">
        Дууссан цаг оруулах
      </button>
    );
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <input type="time" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Дууссан цаг" className="bg-zinc-800 text-zinc-200 rounded-lg px-2 py-1 text-sm border border-zinc-700" />
      <button type="button" disabled={busy || !value} onClick={save} className="bg-zinc-200 text-zinc-900 rounded-lg px-2 py-1 text-xs font-bold disabled:opacity-50">
        Хадгалах
      </button>
      <button type="button" onClick={() => { setOpen(false); setErr(""); }} className="text-xs text-zinc-400">
        Болих
      </button>
      {err && <span className="text-xs text-red-300">{err}</span>}
    </div>
  );
}

// Тооллого хойшилсон үед л харагдах мөр. Огнооны хүрээнээс үл хамааран өөрөө татна.
function CountPendingLine({ clientId, refresh }: { clientId: string; refresh: unknown }) {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      supabase.from("shifts").select("id, start_time, is_active, closing_checklist").eq("client_id", clientId).eq("is_active", false).order("start_time", { ascending: false }).limit(60),
      supabase.from("inventory_logs").select("created_at").eq("client_id", clientId).eq("type", "count").not("ingredient_id", "is", null).order("created_at", { ascending: false }).limit(1),
      supabase.from("ingredients").select("last_counted_at").eq("client_id", clientId).not("last_counted_at", "is", null).order("last_counted_at", { ascending: false }).limit(1),
    ]).then(([closed, entered, counted]) => {
      if (cancelled) return;
      const failed = closed.error || entered.error || counted.error;
      const pending = !failed && postponedState(closed.data || [], entered.data?.[0]?.created_at || null).pending;
      setLine(pending ? daysSinceCountLine((counted.data || []).map((r) => r.last_counted_at), new Date().toISOString()) : null);
    });
    return () => { cancelled = true; };
  }, [clientId, refresh]);
  return line ? <p className="mb-3 text-sm text-zinc-300">{line}</p> : null;
}

const SHIFT_STEP = 10;
const LIST_PAGE = 10;

interface TasksTabProps {
  activeClient: string;
  workersList: any[];
  payProfiles: any[];
  companyRoles: any[];
  tasks: any[];
  shifts: any[];
  loading: boolean;
  setLoading: (l: boolean) => void;
  fetchDatabaseData: (client?: string) => Promise<void>;
  setSelectedImageModal: (
    modal: { url: string; title: string; subtitle?: string } | null,
  ) => void;
}

export default function TasksTab({
  activeClient,
  workersList,
  payProfiles,
  companyRoles,
  tasks,
  shifts,
  loading,
  setLoading,
  fetchDatabaseData,
  setSelectedImageModal,
}: TasksTabProps) {
  const [zReview, setZReview] = React.useState<Record<string, boolean>>({});
  const zReviewCount = Object.values(zReview).filter(Boolean).length;
  const [shiftQuery, setShiftQuery] = useState("");
  const [workerQuery, setWorkerQuery] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [shiftPageState, setShiftPageState] = useState<{ page: number; key: string }>({ page: 1, key: "" });
  const workerQ = workerQuery.trim().toLowerCase();
  const filteredWorkers = (workersList || []).filter(
    (w) => !workerQ || String(w.full_name || w.email || "").toLowerCase().includes(workerQ),
  );
  const workerPager = usePagination(filteredWorkers, LIST_PAGE, workerQ);
  const taskQ = taskQuery.trim().toLowerCase();
  const clientTasks = (tasks || []).filter((t) => t.client_id === activeClient);
  const filteredTasks = clientTasks.filter(
    (t) => !taskQ || [t.role, t.task_name].some((v) => String(v || "").toLowerCase().includes(taskQ)),
  );
  const taskPager = usePagination(filteredTasks, LIST_PAGE, taskQ);

  // Хаагдсан ээлжүүд: шалгаагүй Z тайлантай ээлжүүд үргэлж эхэнд (бүлэг дотроо хамгийн сүүлийнх нь эхэнд).
  const closedShifts = (shifts || []).filter((s) => s.client_id === activeClient && !s.is_active);
  const shiftQ = shiftQuery.trim().toLowerCase();
  const shiftMatches = (s: any) => {
    if (!shiftQ) return true;
    const dates = [s.start_time, s.end_time]
      .filter(Boolean)
      .flatMap((d: string) => [new Date(d).toLocaleString("mn-MN"), new Date(d).toLocaleDateString("mn-MN"), String(d).slice(0, 10)]);
    return [String(s.character_role || "Ерөнхий ажилтан"), ...dates].some((t) => t.toLowerCase().includes(shiftQ));
  };
  const orderedShifts = closedShifts
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (zReview[a.s.id] ? 0 : 1) - (zReview[b.s.id] ? 0 : 1) || a.i - b.i)
    .map((x) => x.s);
  const pinnedShiftCount = orderedShifts.filter((s) => zReview[s.id]).length;
  // Хуудаслалт: шалгаагүй Z тайлантай ээлжүүд 1-р хуудсын эхэнд, хэзээ ч нуугдахгүй.
  const matchedShifts = orderedShifts.filter(shiftMatches);
  const shiftMatchedCount = matchedShifts.length;
  const pinnedMatched = matchedShifts.filter((s) => zReview[s.id]);
  const restMatched = matchedShifts.filter((s) => !zReview[s.id]);
  const firstRestCount = Math.max(0, SHIFT_STEP - pinnedMatched.length);
  const shiftTotalPages = restMatched.length <= firstRestCount ? 1 : 1 + Math.ceil((restMatched.length - firstRestCount) / SHIFT_STEP);
  let shiftPage = shiftPageState.key === shiftQ ? shiftPageState.page : 1;
  if (shiftPage > shiftTotalPages) shiftPage = shiftTotalPages;
  if (shiftPage < 1) shiftPage = 1;
  const shiftVisibleIds = new Set<string>(
    (shiftPage === 1
      ? [...pinnedMatched, ...restMatched.slice(0, firstRestCount)]
      : restMatched.slice(firstRestCount + (shiftPage - 2) * SHIFT_STEP, firstRestCount + (shiftPage - 1) * SHIFT_STEP)
    ).map((s) => String(s.id)),
  );
  const setShiftPage = (next: number) => setShiftPageState({ page: next, key: shiftQ });

  return (
    <>
      <div className="space-y-8">
        {" "}
        {/* ЭЗЭН ШИНЭ АЖИЛТАН ШУУД НЭМЭХ ХЭСЭГ (Нэр зөрөхөөс сэргийлнэ) */}
        {/* АЖИЛТАН БҮРТГЭХ & УРИХ ШИНЭ КАРТ */}
        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 mb-8 space-y-6">
          {/* ЭЗЭН ШИНЭ АЖИЛТАН ШУУД НЭМЭХ ХЭСЭГ (ДИНАМИК ҮҮРГҮҮДТЭЙ) */}
          <div className="mb-6">
            <h3 className="text-base font-bold mb-3 text-zinc-200">
              Салбартаа шинэ ажилтан нэмэх (Таблет дээр шууд гарна)
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.target as any;
                const workerName = form.workerName.value.trim();
                const workerPin = form.workerPin.value.trim();
                const workerRole = form.workerRole.value;

                if (!workerName || workerPin.length !== 4) {
                  alert(
                    "Ажилтны нэр болон 4 оронтой PIN кодыг заавал оруулна уу!",
                  );
                  return;
                }
                if (!workerRole) {
                  alert("Ажилтны үүргийг сонгоно уу!");
                  return;
                }

                setLoading(true);
                // ДИНАМИК ҮҮРЭГТЭЙ АЖИЛТНЫГ ШУУД БААЗАД ХАДГАЛАХ
                const workerId = crypto.randomUUID();
                const { error } = await supabase.from("profiles").insert([
                  {
                    id: workerId,
                    client_id: activeClient,
                    full_name: workerName,
                    role: workerRole,
                    email: null, 
                  },
                ]);

                if (error) {
                  alert(`Алдаа: ${error.message}`);
                } else {
                  const { data: { session } } = await supabase.auth.getSession();
                  const pinRes = await fetch("/api/staff/pin", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${session?.access_token || ""}`,
                    },
                    body: JSON.stringify({ workerId, pin: workerPin }),
                  });
                  const pinData = await pinRes.json().catch(() => ({}));
                  if (!pinRes.ok) {
                    alert(`Ажилтан үүссэн ч PIN хадгалж чадсангүй: ${pinData.message || pinRes.status}`);
                  } else {
                    alert(
                      `[${workerName}] ажилтныг [${workerRole}] үүрэгтэйгээр амжилттай бүртгэлээ! Таблет дээр шууд гарна.`,
                    );
                  }
                  form.reset();
                  fetchDatabaseData(activeClient);
                }
                setLoading(false);
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3"
            >
              <input
                name="workerName"
                required
                placeholder="Ажилтны нэр (жнь: Болд)"
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-white font-bold outline-none focus:border-zinc-700"
              />
              <input
                name="workerPin"
                required
                maxLength={4}
                placeholder="4 оронтой PIN"
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-white font-bold outline-none focus:border-zinc-700 text-center"
              />

              {/* ДИНАМИК ҮҮРГҮҮДИЙН СОНГОЛТ (Эзний үүсгэсэн бүх үүрэг энд гарч ирнэ): */}
              <select
                name="workerRole"
                required
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-zinc-200 font-bold outline-none cursor-pointer"
              >
                <option value="">-- Үүрэг сонгох --</option>
                <option value="Ажилтан">Ерөнхий ажилтан</option>
                {/* ТАНЫ COMPANY_ROLES ДАХЬ БҮХ ҮҮРЭГ АВТОМАТААР ГАРНА: */}
                {companyRoles.map((r) => (
                  <option key={r.id} value={r.role_name}>
                    {r.role_name}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={loading}
                className="bg-white hover:bg-zinc-200 text-zinc-950 font-black py-2.5 rounded-xl text-sm transition"
              >
                + Ажилтан Бүртгэх
              </button>
            </form>
          </div>
        </div>
        {/* SECTION 1: CREATE ROLES & ASSIGN ROLES TO WORKERS */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Role Creator */}
          <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
            <h3 className="text-base font-bold mb-4 text-zinc-200">
              Албан тушаал / Үүрэг үүсгэх
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const roleInput = (
                  form.elements.namedItem("roleName") as HTMLInputElement
                ).value.trim();
                if (!roleInput) return;

                setLoading(true);
                const { error } = await supabase
                  .from("company_roles")
                  .insert([{ client_id: activeClient, role_name: roleInput }]);
                if (error) alert(`Алдаа: ${error.message}`);
                form.reset();
                await fetchDatabaseData(activeClient);
              }}
              className="space-y-3"
            >
              <input
                name="roleName"
                type="text"
                required
                placeholder="Жнь: Бармен, Талхчин, Зөөгч"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold outline-none focus:border-zinc-700"
              />
              <button
                type="submit"
                className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-2.5 rounded-xl text-xs"
              >
                + Үүрэг Нэмэх
              </button>
            </form>
            {/* Бүртгэлтэй үүргүүдийн жагсаалт ба Устгах товч */}
            <div className="flex flex-wrap gap-2 mt-3">
              {companyRoles.map((r) => (
                <div
                  key={r.id}
                  className="bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl flex items-center gap-2 text-sm font-bold text-zinc-200"
                >
                  <span>{r.role_name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm(`"${r.role_name}" үүргийг устгах уу?`))
                        return;
                      await supabase
                        .from("company_roles")
                        .delete()
                        .eq("id", r.id);
                      fetchDatabaseData(activeClient);
                    }}
                    className="text-rose-400 hover:text-rose-300 ml-1 font-black text-sm"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Assign Roles to Registered Workers */}
          <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 md:col-span-2">
            <h3 className="text-base font-bold mb-4 text-zinc-300">
              {" "}
              Ажилтнуудад үүрэг оноох
            </h3>
            {workersList.length > LIST_PAGE && (
              <div className="mb-3">
                <ListSearch value={workerQuery} onChange={setWorkerQuery} placeholder="Ажилтан хайх..." />
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-zinc-400 text-sm border-b border-zinc-800">
                    <th className="pb-2">Ажилтны Нэр</th>
                    <th className="pb-2">Үүрэг</th>
                    <th className="pb-2">Цалингийн Төрөл</th>
                    <th className="pb-2">Үнэлгээ (₮)</th>
                    <th className="pb-2 text-right">Үйлдэл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {filteredWorkers.length === 0 && workersList.length > 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-zinc-500 italic">Хайлтад тохирох ажилтан олдсонгүй.</td></tr>
                  )}
                  {workerPager.pageItems.map((w) => (
                    <tr key={w.id}>
                      <td className="py-2.5 font-bold text-zinc-200">
                        {w.full_name || w.email.split("@")[0]}
                      </td>
                      <td className="py-2.5">
                        <select
                          value={w.role || "Ажилтан"}
                          onChange={async (e) => {
                            const updatedRole = e.target.value;
                            await supabase
                              .from("profiles")
                              .update({ role: updatedRole })
                              .eq("id", w.id);
                            fetchDatabaseData(activeClient);
                          }}
                          className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-sm text-zinc-200 font-bold"
                        >
                          <option value="Ажилтан">Ажилтан</option>
                          {companyRoles.map((r) => (
                            <option key={r.id} value={r.role_name}>
                              {r.role_name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5">
                        <select
                          value={w.salary_type || "hourly"}
                          onChange={async (e) => {
                            const newType = e.target.value;
                            const defaultRate =
                              newType === "fixed" ? 1200000 : 6500;
                            await supabase
                              .from("profiles")
                              .update({
                                salary_type: newType,
                                base_rate: defaultRate,
                              })
                              .eq("id", w.id);
                            fetchDatabaseData(activeClient);
                          }}
                          className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-sm text-zinc-300 font-bold"
                        >
                          <option value="hourly"> Цагийн хөлс</option>
                          <option value="fixed"> Сар бүр тогтмол</option>
                        </select>
                      </td>
                      <td className="py-2.5">
                        <input
                          type="number"
                          defaultValue={w.base_rate || 6500}
                          onBlur={async (e) => {
                            const val = parseFloat(e.target.value) || 0;
                            await supabase
                              .from("profiles")
                              .update({ base_rate: val })
                              .eq("id", w.id);
                            fetchDatabaseData(activeClient);
                          }}
                          className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-sm text-white font-bold w-24 text-right"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            if (
                              !confirm(`"${w.full_name}" ажилтныг устгах уу?`)
                            )
                              return;
                            const { error } = await supabase
                              .from("profiles")
                              .delete()
                              .eq("id", w.id);
                            if (error) alert(error.message);
                            else fetchDatabaseData(activeClient);
                          }}
                          className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 px-2.5 py-1 rounded-lg text-sm font-bold transition"
                        >
                          Устгах
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3">
              <Pagination page={workerPager.page} totalPages={workerPager.totalPages} total={workerPager.total} onPage={workerPager.setPage} unit="ажилтан" />
            </div>
          </div>
        </div>
        {/* SECTION 2: CREATE & VIEW TASKS */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Task Form */}
          <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 md:col-span-1 h-fit">
            <h3 className="text-base font-bold mb-4 text-zinc-200">
              3. Шинэ даалгавар үүсгэх
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const taskNameVal = (
                  form.elements.namedItem("taskName") as HTMLInputElement
                ).value.trim();
                const taskWeightVal = (
                  form.elements.namedItem("taskWeight") as HTMLInputElement
                ).value.trim();
                const taskRoleVal = (
                  form.elements.namedItem("taskRole") as HTMLSelectElement
                ).value;

                if (!taskNameVal) return;
                setLoading(true);

                const { error } = await supabase.from("tasks").insert([
                  {
                    client_id: activeClient,
                    role: taskRoleVal,
                    task_name: taskNameVal,
                    weight: parseInt(taskWeightVal) || 10,
                  },
                ]);

                if (error) alert(`Алдаа: ${error.message}`);
                else {
                  form.reset();
                  await fetchDatabaseData(activeClient);
                }
                setLoading(false);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-2">
                  Хэнд оноох вэ?
                </label>
                <select
                  name="taskRole"
                  defaultValue="Бүх ажилтан"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold"
                >
                  <option value="Бүх ажилтан">Бүх ажилтан (Бүгд хийх)</option>
                  <optgroup label="Үүргээр оноох">
                    {companyRoles.map((r) => (
                      <option key={r.id} value={r.role_name}>
                       {r.role_name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Нэр зааж оноох">
                    {workersList.map((w) => (
                      <option
                        key={w.id}
                        value={w.full_name || w.email.split("@")[0]}
                      >
                        {w.full_name || w.email.split("@")[0]}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-2">
                  Даалгаврын нэр
                </label>
                <input
                  name="taskName"
                  type="text"
                  required
                  placeholder="Жнь: Кофены машин угаах"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold outline-none focus:border-zinc-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-2">
                  Ачааллын жин (Оноо 1-100)
                </label>
                <input
                  name="taskWeight"
                  type="number"
                  required
                  defaultValue={15}
                  placeholder="Жнь: 15"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold outline-none focus:border-zinc-700"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-3 rounded-xl transition text-sm cursor-pointer"
              >
                Даалгавар Нэмэх
              </button>
            </form>
          </div>

          {/* Tasks List */}
          <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 md:col-span-2">
            <h3 className="text-base font-bold mb-4">Бүртгэлтэй Даалгаврууд</h3>
            {clientTasks.length > LIST_PAGE && (
              <div className="mb-3">
                <ListSearch value={taskQuery} onChange={setTaskQuery} placeholder="Даалгавар хайх..." />
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-zinc-400 text-sm border-b border-zinc-800 uppercase">
                    <th className="pb-3 px-2">Оноосон Хаяг</th>
                    <th className="pb-3 px-2">Даалгаврын нэр</th>
                    <th className="pb-3 px-2">Ачаалал</th>
                    <th className="pb-3 px-2">Үүсгэсэн Огноо (Цаг, Минут)</th>
                    <th className="pb-3 px-2 text-right">Үйлдэл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {clientTasks.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-6 text-center text-zinc-500 italic"
                      >
                        Даалгавар байхгүй байна.
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.length === 0 ? (
                      <tr><td colSpan={5} className="py-6 text-center text-zinc-500 italic">Хайлтад тохирох даалгавар олдсонгүй.</td></tr>
                    ) : (
                    taskPager.pageItems.map((t) => (
                        <tr key={t.id} className="hover:bg-zinc-900/30">
                          <td className="py-3 px-2 text-zinc-200 font-bold">
                            {t.role}
                          </td>
                          <td className="py-3 px-2 font-semibold text-zinc-200">
                            {t.task_name}
                          </td>
                          <td className="py-3 px-2 text-zinc-300 font-bold">
                            {t.weight} pts
                          </td>

                          {/* EXACT TIMESTAMPS: Year, Month, Day, Hour, Minute, Second */}
                          <td className="py-3 px-2 text-zinc-400 text-sm font-mono">
                            {t.created_at
                              ? new Date(t.created_at).toLocaleString("mn-MN", {
                                  year: "numeric",
                                  month: "2-digit",
                                  day: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  second: "2-digit",
                                })
                              : "-"}
                          </td>

                          <td className="py-3 px-2 text-right">
                            <button
                              onClick={async () => {
                                await supabase
                                  .from("tasks")
                                  .delete()
                                  .eq("id", t.id);
                                fetchDatabaseData(activeClient);
                              }}
                              className="bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 px-2.5 py-1 rounded-lg text-sm font-bold transition"
                            >
                              Устгах
                            </button>
                          </td>
                        </tr>
                      ))
                    )
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-3">
              <Pagination page={taskPager.page} totalPages={taskPager.totalPages} total={taskPager.total} onPage={taskPager.setPage} unit="даалгавар" />
            </div>
          </div>

          {/* Closed Shifts Report Table */}
          <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 md:col-span-3 mt-8">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-zinc-300">
              <Activity className="h-5 w-5" /> Хаагдсан ээлжүүдийн түүх (Shift
              History)
            </h3>
            <CountPendingLine clientId={activeClient} refresh={shifts} />
            {zReviewCount > 0 && (
              <p className="mb-3 text-sm font-bold text-amber-300">Шалгах Z: {zReviewCount} ээлж</p>
            )}
            {closedShifts.length > SHIFT_STEP && (
              <div className="mb-3">
                <ListSearch value={shiftQuery} onChange={setShiftQuery} placeholder="Бариста эсвэл огноо хайх..." />
              </div>
            )}
            {closedShifts.length > 0 && shiftMatchedCount === 0 && (
              <p className="mb-3 text-sm text-zinc-400">Хайлтад тохирох ээлж олдсонгүй.</p>
            )}
            <div className="w-full min-w-0">
              <div className="hidden md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-2 py-3 px-2 text-zinc-400 text-sm border-b border-zinc-800 uppercase tracking-wider font-bold">
                <div>Ажилтан (Үүрэг)</div>
                <div>Эхэлсэн огноо</div>
                <div>Хаагдсан огноо</div>
                <div>Даалгаврын гүйцэтгэл</div>
                <div className="text-right">Ээлжийн Статус</div>
              </div>
              <div className="text-sm divide-y divide-slate-800/50">
                  {shifts.filter(
                    (s) => s.client_id === activeClient && !s.is_active,
                  ).length === 0 ? (
                    <div className="py-8 text-center text-zinc-500 italic">
                      Хаагдсан ээлж одоогоор байхгүй байна.
                    </div>
                  ) : (
                    orderedShifts
                      .map((s) => {
                        // Calculate task completion percentage
                        let tasksList = s.daily_tasks_checklist || [];
                        if (typeof tasksList === "string")
                          tasksList = JSON.parse(tasksList);
                        let completed = tasksList.filter(
                          (t: any) => t.done,
                        ).length;
                        let total = tasksList.length;
                        let percentage =
                          total > 0
                            ? Math.round((completed / total) * 100)
                            : 100;

                        return (
                          // Нуусан мөрийг DOM-д үлдээнэ: ZReportCell уншигдсаар байж шалгаагүй Z-г эхэнд гаргана.
                          // Нуусан мөрийг DOM-д үлдээнэ: ZReportCell нэг л удаа mount хийгдэж, шалгаагүй Z-г эхэнд гаргана.
                          <div key={s.id} className={shiftVisibleIds.has(String(s.id)) ? "grid grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-1.5 md:gap-2 md:items-center py-3 px-2 hover:bg-zinc-900/30" : "hidden"}>
                            <div className="font-bold text-zinc-200 break-words">
                              {s.character_role || "Ерөнхий ажилтан"}
                            </div>
                            <div className="flex justify-between gap-2 md:block text-zinc-400">
                              <span className="md:hidden text-xs text-zinc-500 font-bold">Эхэлсэн</span>
                              <span>{new Date(s.start_time).toLocaleString("mn-MN")}</span>
                            </div>
                            <div className="flex justify-between gap-2 md:block text-zinc-400">
                              <span className="md:hidden text-xs text-zinc-500 font-bold">Хаагдсан</span>
                              <span>
                              {s.end_time
                                ? new Date(s.end_time).toLocaleString("mn-MN")
                                : "—"}
                              </span>
                              {!s.end_time && payProfiles.length > 0 && ownerCanFillEnd(s, payProfiles) && (
                                <div>
                                  <p className="text-xs text-amber-300">{missingHoursNote(1)}</p>
                                  <ShiftEndEntry shiftId={String(s.id)} onSaved={() => fetchDatabaseData(activeClient)} />
                                </div>
                              )}
                            </div>
                            <div className="flex justify-between gap-2 md:block font-semibold">
                              <span className="md:hidden text-xs text-zinc-500 font-bold">Даалгаврын гүйцэтгэл</span>
                              {total > 0 ? (
                                <span
                                  className={
                                    percentage >= 80
                                      ? "text-zinc-200"
                                      : "text-zinc-300"
                                  }
                                >
                                  {percentage}% ({completed}/{total})
                                </span>
                              ) : (
                                <span className="text-zinc-500 italic">
                                  Даалгавар байхгүй
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center justify-start md:justify-end gap-2 pt-1 md:pt-0 min-w-0">
                              {s.start_evidence_image && (
                                <button
                                  onClick={() =>
                                    setSelectedImageModal({
                                      url: s.start_evidence_image,
                                      title: `Ээлж эхлэх үеийн зураг: ${s.character_role}`,
                                    })
                                  }
                                  className="bg-zinc-800/60 hover:bg-zinc-200/20 text-zinc-300 px-2 py-1 rounded-lg text-sm font-bold border border-zinc-700/20 flex items-center gap-1"
                                >
                                  <Camera className="h-3 w-3" /> Эхлэл
                                </button>
                              )}
                              {s.pos_z_image_url && (
                                <ZReportCell
                                  shiftId={s.id}
                                  clientId={activeClient}
                                  onReview={(id, needs) => setZReview((prev) => (prev[id] === needs ? prev : { ...prev, [id]: needs }))}
                                  stored={s.pos_z_image_url}
                                  title={`ПОС Z-Тайлан: ${s.character_role}`}
                                  onOpen={setSelectedImageModal}
                                />
                              )}
                              <span className="bg-zinc-800 text-zinc-400 px-2.5 py-1 rounded-lg text-sm font-bold uppercase">
                                Closed
                              </span>
                            </div>
                          </div>
                        );
                      })
                  )}
              </div>
            </div>
            {shiftTotalPages > 1 && (
              <div className="mt-3">
                <Pagination page={shiftPage} totalPages={shiftTotalPages} total={shiftMatchedCount} onPage={setShiftPage} unit="ээлж" />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="mt-8">
        <StaffPinReset workers={workersList} />
      </div>
    </>
  );
}
