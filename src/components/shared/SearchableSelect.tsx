// src/components/shared/SearchableSelect.tsx
"use client";

import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

// Бусад файлуудад хэрэг болж магадгүй тул Type-ийг нь бас export хийж өгнө
export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  allowCustom?: boolean;
  disabled?: boolean;
}

// Кирилл үсгийг жижиг болгож, зайг цэгцэлж харьцуулна
const norm = (s: string) => s.toLocaleLowerCase("mn-MN").trim();

export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "-- Сонгоно уу --",
  className = "",
  allowCustom = true,
  disabled = false,
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [rect, setRect] = useState<{
    left: number;
    width: number;
    top: number;
    bottom: number;
    openUp: boolean;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Цэс нь эцэг элементүүдийн overflow-д тайрагдахгүйн тулд body дээр fixed байрлана
  const updateRect = () => {
    const el = containerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const openUp = below < 320 && r.top > below;
    setRect({ left: r.left, width: r.width, top: r.top, bottom: r.bottom, openUp });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updateRect();
    const onMove = () => updateRect();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [isOpen]);

  const dropdownMounted = rect !== null;
  useEffect(() => {
    if (isOpen && dropdownMounted) inputRef.current?.focus();
  }, [isOpen, dropdownMounted]);

  // Гадуур дарахад цэсийг автоматаар хаах
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (containerRef.current?.contains(t)) return;
      if (dropdownRef.current?.contains(t)) return;
      setIsOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Хайлт өөрчлөгдөх бүрд курсорыг хамгийн эхний үр дүн дээр аваачна
  useEffect(() => {
    setActiveIndex(0);
  }, [search]);

  // АВТОМАТ SCROLL: Сумаар явахад гүйлгэгч нь сонгосон бараагаа дагаж доошилно!
  useEffect(() => {
    if (isOpen && listRef.current) {
      const activeEl = listRef.current.querySelector(
        '[data-active="true"]',
      ) as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
  }, [activeIndex, isOpen]);

  const close = () => {
    setIsOpen(false);
    setSearch("");
  };

  const pick = (val: string) => {
    onChange(val);
    close();
  };

  const selectedOption = options.find((o) => o.value === value);
  const q = norm(search);
  const filtered = q
    ? options.filter(
        (o) =>
          norm(o.label).includes(q) ||
          (o.sublabel ? norm(o.sublabel).includes(q) : false),
      )
    : options;

  const exactMatch = options.some((o) => norm(o.label) === q);
  const showCustom = allowCustom && search.trim() !== "" && !exactMatch;

  const dropdown =
    isOpen && rect && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 260) - 8)),
              width: Math.max(rect.width, 260),
              maxWidth: "calc(100vw - 16px)",
              ...(rect.openUp
                ? { bottom: window.innerHeight - rect.top + 4 }
                : { top: rect.bottom + 4 }),
              zIndex: 1000,
            }}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl p-2 space-y-2"
          >
            {/* Хайлтын Input */}
            <input
              ref={inputRef}
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActiveIndex((prev) =>
                    prev < filtered.length - 1 ? prev + 1 : 0,
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActiveIndex((prev) =>
                    prev > 0 ? prev - 1 : filtered.length - 1,
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (filtered.length > 0 && filtered[activeIndex]) {
                    pick(filtered[activeIndex].value);
                  } else if (showCustom) {
                    pick(search.trim());
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  close();
                } else if (e.key === "Tab") {
                  close();
                }
              }}
              placeholder="Хайх..."
              aria-label="Хайх..."
              className="w-full bg-zinc-950 border border-zinc-800/60 rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none font-bold placeholder:text-zinc-500"
            />

            <div
              ref={listRef}
              role="listbox"
              className="max-h-72 overflow-y-auto space-y-1 pr-1 overscroll-contain"
            >
              {/* Шинээр нэмэх товч (Байхгүй бараа бичсэн үед) */}
              {showCustom && (
                <button
                  type="button"
                  onClick={() => pick(search.trim())}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-black bg-zinc-800/60 text-zinc-300 border border-zinc-700 hover:bg-white/30 transition flex items-center justify-between cursor-pointer mb-1"
                >
                  <span>Шинээр үүсгэх: "{search.trim()}"</span>
                  <span className="text-[10px] bg-zinc-900 px-2 py-0.5 rounded font-mono">
                    Enter
                  </span>
                </button>
              )}

              {filtered.length === 0 ? (
                !showCustom && (
                  <p className="text-xs text-zinc-500 p-3 text-center">Олдсонгүй</p>
                )
              ) : (
                filtered.map((opt, idx) => {
                  const isHighlighted = idx === activeIndex;
                  const isSelected = opt.value === value;

                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-active={isHighlighted ? "true" : undefined}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => pick(opt.value)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm transition flex items-center justify-between cursor-pointer ${
                        isHighlighted
                          ? "bg-zinc-700 text-white font-black shadow-md"
                          : isSelected
                            ? "bg-zinc-900 text-zinc-300 font-bold border border-zinc-700"
                            : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span
                          className={`text-[11px] ml-2 font-mono shrink-0 ${isHighlighted ? "text-zinc-300" : "text-zinc-500"}`}
                        >
                          {opt.sublabel}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Сонгогдсон утгыг харуулах товчлуур */}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(!isOpen);
          setSearch("");
        }}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setIsOpen(true);
            setSearch("");
          }
        }}
        className="w-full bg-zinc-950 border border-zinc-700 hover:border-zinc-800 rounded-xl px-3 py-2 text-sm text-left text-white flex items-center justify-between gap-2 transition cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span className="truncate font-bold">
          {selectedOption ? (
            selectedOption.label
          ) : value ? (
            value
          ) : (
            <span className="text-zinc-500 font-normal">{placeholder}</span>
          )}
        </span>
        <span aria-hidden="true" className="text-xs text-zinc-500 shrink-0">▾</span>
      </button>
      {dropdown}
    </div>
  );
}
