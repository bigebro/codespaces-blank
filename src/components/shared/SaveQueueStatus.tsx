"use client";
import React, { useSyncExternalStore } from "react";
import {
  dismissFailedSave,
  retrySave,
  saveLane,
  saveQueueFailedAll,
  saveQueuePendingTotal,
  saveQueueVersion,
  subscribeSaveQueue,
} from "@/lib/saveQueue";

/** «Хадгалж байна» ба амжилтгүй болсон бичлэгүүд («Дахин оролдох»). lane өгвөл зөвхөн тэр ажилтных. */
export default function SaveQueueStatus({ lane, dark = true }: { lane?: string; dark?: boolean }) {
  useSyncExternalStore(subscribeSaveQueue, saveQueueVersion, saveQueueVersion);
  const pending = lane ? saveLane(lane).pending : saveQueuePendingTotal();
  const failed = lane ? saveLane(lane).failed : saveQueueFailedAll();
  const holding = lane ? saveLane(lane).holding : false;
  if (!pending && !failed.length) return null;
  return (
    <div className="shrink-0 space-y-1.5 mb-2">
      {pending > 0 && (
        <p className={`text-xs font-bold ${dark ? "text-zinc-400" : "text-zinc-500"}`}>
          {holding ? "Ээлж эхэлж байна. " : ""}Хадгалж байна ({pending})
        </p>
      )}
      {failed.map((f) => (
        <div key={f.job.lane + f.key} className="bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-rose-300 min-w-0 break-words">
            {f.label}: хадгалагдсангүй. {f.message}
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void retrySave(f.job.lane, f.key)}
              className="bg-white text-zinc-950 font-black px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
            >
              Дахин оролдох
            </button>
            <button
              type="button"
              onClick={() => dismissFailedSave(f.job.lane, f.key)}
              className="text-rose-300 font-bold px-1.5 py-1.5 text-xs cursor-pointer"
            >
              Хаах
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
