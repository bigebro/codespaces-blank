"use client";

/** «Тайлангаа гүйцээх» урсгалаас өөр таб руу очоод буцаж ирэхэд хэрэглэх жижиг төлөв. */
import { useSyncExternalStore } from "react";
import type { RangeMode } from "@/lib/ubDate";

export type CatchupReturn = {
  tab: "import" | "tasks" | "inventory" | "settings";
  prevStart: string;
  prevEnd: string;
  prevMode: RangeMode;
};

const KEY = "operlink_catchup_return";

// Импортын үеэр хуудсаа шинэчилсэн ч сонгосон хугацаа нь алдагдахгүй.
function stored(): CatchupReturn | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.sessionStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}

let current: CatchupReturn | null = stored();
const listeners = new Set<() => void>();

export function setCatchupReturn(next: CatchupReturn | null) {
  current = next;
  try {
    if (next) window.sessionStorage.setItem(KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Хадгалж чадахгүй бол зөвхөн энэ хуудсанд ажиллана.
  }
  listeners.forEach((l) => l());
}

export function getCatchupReturn() {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** «Дараа хийх» дарсан алхмууд: зөвхөн энэ удаагийн нээлтэд, таб солиход алдагдахгүй. */
const postponedByScope = new Map<string, Set<string>>();
export function getPostponed(scope: string): Set<string> {
  return postponedByScope.get(scope) || new Set();
}
export function savePostponed(scope: string, keys: Set<string>) {
  postponedByScope.set(scope, keys);
}

export function useCatchupReturn() {
  return useSyncExternalStore(subscribe, getCatchupReturn, () => null);
}
