"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import ErrorActions from "../../components/ErrorActions";

export default function Phase4Settings({ activeClient }: { activeClient: string }) {
  const [limit, setLimit] = useState("");
  const [streak, setStreak] = useState("");
  const [reward, setReward] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!activeClient) return;
    let cancelled = false;
    supabase
      .from("client_settings")
      .select("team_goal")
      .eq("client_id", activeClient)
      .maybeSingle()
      .then((settingRes) => {
        if (cancelled) return;
        if (settingRes.error) {
          setError("Мэдээлэл дутуу");
          return;
        }
        const goal = settingRes.data?.team_goal || {};
        setLimit(goal.unexplained_limit == null ? "" : String(goal.unexplained_limit));
        setStreak(goal.streak_shifts == null ? "" : String(goal.streak_shifts));
        setReward(goal.reward_amount == null ? "" : String(goal.reward_amount));
      });
    return () => {
      cancelled = true;
    };
  }, [activeClient]);

  async function save() {
    setError("");
    setNotice("");
    const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
    const { error: saveError } = await supabase.from("client_settings").upsert(
      {
        client_id: activeClient,
        team_goal: {
          unexplained_limit: numberOrNull(limit),
          streak_shifts: numberOrNull(streak),
          reward_amount: numberOrNull(reward),
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "client_id" },
    );
    if (saveError) setError("Хадгалж чадсангүй.");
    else setNotice("Хадгаллаа.");
  }

  return (
    <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="space-y-2">
        <h3 className="text-base font-black text-white">Багийн зорилт</h3>
        <label className="block text-xs text-zinc-400">
          Тайлбаргүй зөрүүний дээд дүн
          <input value={limit} onChange={(event) => setLimit(event.target.value)} inputMode="decimal" className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white" />
        </label>
        <label className="block text-xs text-zinc-400">
          Тооллогын цуврал ээлж
          <input value={streak} onChange={(event) => setStreak(event.target.value)} inputMode="numeric" className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white" />
        </label>
        <label className="block text-xs text-zinc-400">
          Урамшууллын дүн
          <input value={reward} onChange={(event) => setReward(event.target.value)} inputMode="decimal" className="mt-1 w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white" />
        </label>
        <p className="text-xs text-zinc-500">Цалинд автоматаар орохгүй.</p>
      </div>
      <button type="button" onClick={save} className="bg-white text-zinc-950 font-black text-sm px-4 py-2 rounded-xl">
        Хадгалах
      </button>
      {notice ? <p className="text-sm text-zinc-200">{notice}</p> : null}
      {error ? <div className="text-rose-300"><p className="text-sm">{error}</p><ErrorActions text={error} /></div> : null}
    </section>
  );
}