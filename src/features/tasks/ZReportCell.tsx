"use client";

import { useEffect, useState } from "react";
import { SignedImg, signStored } from "@/components/shared/SignedImg";
import { zSidecarPath } from "@/lib/zReport";

type ZRow = { zName: string; productName: string; qty: number; revenue: number };
type Sidecar = {
  status?: string;
  image_path?: string;
  business_date?: string;
  report_total?: number | null;
  saved?: ZRow[];
  picked?: ZRow[];
  skipped?: string[];
};

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "—" : Math.round(Number(n)).toLocaleString("mn-MN") + " ₮";

const STATUS: Record<string, string> = {
  saved: "Борлуулалт хадгалсан",
  partial: "Хэсэгчлэн хадгалсан",
  retake: "Зураг уншигдаагүй",
  no_lines: "Мөргүй тайлан, гараар оруулна",
};

/** Эзний ээлжийн жагсаалт: Z зургийн жижиг зураг + уншсан мөрүүд (зургийн хажуудах JSON-оос). */
export default function ZReportCell({
  stored,
  title,
  onOpen,
}: {
  stored: string;
  title: string;
  onOpen: (modal: { url: string; title: string; subtitle?: string }) => void;
}) {
  const [data, setData] = useState<Sidecar | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancel = false;
    const path = stored.split("?")[0];
    if (/^https?:\/\//i.test(path)) return;
    signStored(zSidecarPath(path))
      .then((url: string) => (url ? fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)) : null))
      .then((json: unknown) => {
        if (!cancel && json && typeof json === "object") setData(json as Sidecar);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [stored]);

  const image = data?.image_path || stored;
  const lines: ZRow[] = [...(data?.saved || []), ...(data?.picked || [])];
  const total = lines.reduce((s, l) => s + (Number(l.revenue) || 0), 0);
  const label = data ? STATUS[data.status || ""] || "—" : "";
  const subtitle = data ? label + " · Z нийт " + fmt(data.report_total) + " · Хадгалсан " + fmt(total) : undefined;

  return (
    <div className="flex flex-col items-end gap-1">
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
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-left text-xs text-zinc-300 underline underline-offset-2 cursor-pointer">
            {label}
            {lines.length ? " · " + lines.length + " мөр, " + fmt(total) : ""}
          </button>
        )}
      </div>
      {open && data && (
        <div className="w-64 bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-xs text-left space-y-0.5">
          <p className="text-zinc-400">
            Өдөр: {data.business_date || "—"} · Z нийт: {fmt(data.report_total)}
          </p>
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
          {!lines.length && <p className="text-zinc-500">Хадгалсан мөр алга.</p>}
        </div>
      )}
    </div>
  );
}
