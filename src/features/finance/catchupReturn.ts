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
  // Шинэ ирэлт (эсвэл тайлан руу буцсан): өмнөх «гарсан» тэмдэг хүчингүй.
  leftFor = null;
  try {
    window.sessionStorage.removeItem(LEFT_KEY);
  } catch {
    // Үл тоомсорлоно.
  }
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

/**
 * Тооллогын дэлгэц «Тайлангаа гүйцээх»-ээс нээгдсэн эсэх.
 * Урсгал тооллого руу илгээсний дараа тооллогын табаас гарвал (жишээ нь цэсээр өөр таб руу) тэр удаагийн ирэлт дуусна.
 * Дараа нь цэсээр тооллого руу орвол энгийн дэлгэц: урсгалын төлөв үлдсэн ч эхлэлийн тэмдэглэгээ харагдана.
 */
const LEFT_KEY = "operlink_catchup_count_left";
let leftFor: CatchupReturn | null = (() => {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.sessionStorage.getItem(LEFT_KEY) || "null");
  } catch {
    return null;
  }
})();

function sameReturn(a: CatchupReturn | null, b: CatchupReturn | null) {
  return Boolean(a && b && a.tab === b.tab && a.prevStart === b.prevStart && a.prevEnd === b.prevEnd && a.prevMode === b.prevMode);
}

export function markCatchupCountLeft() {
  if (!current || current.tab !== "inventory" || sameReturn(leftFor, current)) return;
  leftFor = current;
  try {
    window.sessionStorage.setItem(LEFT_KEY, JSON.stringify(current));
  } catch {
    // Хадгалж чадахгүй бол зөвхөн энэ хуудсанд ажиллана.
  }
  listeners.forEach((l) => l());
}

function guideCountActive() {
  return Boolean(current && current.tab === "inventory" && !sameReturn(leftFor, current));
}

export function useCatchupCountGuide() {
  return useSyncExternalStore(subscribe, guideCountActive, () => false);
}
