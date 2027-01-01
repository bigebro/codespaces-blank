// src/features/imports/ImportTab.tsx
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pagination, usePagination } from "@/components/shared/ListSearch";
import {
  FileSpreadsheet,
  Check,
  UploadCloud,
  Trash2,
  Coffee,
  CupSoda,
  Utensils,
  Croissant,
  Package,
  Archive,
} from "lucide-react";
import * as XLSX from "xlsx";
import { supabase } from "@/lib/supabase";
import {
  INGREDIENT_TEMPLATE_ROWS,
  ingredientSaveError,
  nameKey,
  parseIngredientPaste,
  parseLooseNumber,
} from "@/lib/ingredientPaste";
import { matchIngredientName, parseRecipePaste } from "@/lib/recipePaste";
import { defaultAuditDate, importFallbackIso, ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { inventoryImportMessage, parseInventoryCountPaste } from "@/lib/inventoryPaste";
import {
  autoCategorizeProduct,
  evaluateSaleItem,
  mapMenuCategoryName,
  sanitizeName,
  transliterate,
} from "@/lib/autoReconcile";
import { aliasCrossesSizes } from "@/lib/drinkSize";
import { guessPurchaseKind, purchaseKindFields, type PurchaseKind } from "@/lib/purchaseKind";
import { bestIngredientMatch, normalizeImportName } from "@/lib/importNameMatch";
import { AutoPilotChange } from "@/types/dashboard";
function clipList(values: string[]) {
  const shown = values.slice(0, 6);
  const more = values.length - shown.length;
  return more > 0 ? `${shown.join(", ")} (+${more})` : shown.join(", ");
}

function ingredientCatalogNotes(
  parsed: ReturnType<typeof parseIngredientPaste>,
  ingredients: any[],
  activeClient: string,
  when: "before" | "after",
) {
  const mine = (ingredients || []).filter(
    (ing) => !ing?.client_id || ing.client_id === activeClient,
  );
  const updates: string[] = [];
  const caseDiff: string[] = [];
  for (const item of parsed.items) {
    const exact = mine.find((ing) => String(ing?.name || "") === item.name);
    if (exact) {
      updates.push(item.name);
      continue;
    }
    const folded = mine.find(
      (ing) => nameKey(String(ing?.name || "")) === nameKey(item.name),
    );
    if (folded) caseDiff.push(`${item.name} (бүртгэл: ${folded.name})`);
  }
  const lines: string[] = [];
  if (parsed.duplicateNames.length) {
    lines.push(
      `Файл дотор ижил нэр давхардсан, сүүлийн мөр ${when === "after" ? "үлдсэн" : "үлдэнэ"}: ${clipList(parsed.duplicateNames)}.`,
    );
  }
  if (parsed.unknownUnits.length) {
    lines.push(
      `Танигдаагүй нэгж бичсэнээр ${when === "after" ? "хадгалагдсан" : "хадгалагдана"}: ${clipList(
        parsed.unknownUnits.map((row) => `${row.lineNo}-р мөр ${row.unit}`),
      )}.`,
    );
  }
  if (updates.length) {
    lines.push(
      `Бүртгэлтэй нэр ${when === "after" ? "шинэчлэгдсэн" : "шинэчлэгдэнэ"}: ${clipList(updates)}.`,
    );
  }
  if (caseDiff.length) {
    lines.push(
      `Ижил нэр өөр үсгээр бүртгэлтэй тул шинэ мөр үүсэж магадгүй: ${clipList(caseDiff)}.`,
    );
  }
  return lines.join("\n");
}

interface ImportTabProps {
  activeClient: string;
  startDate: string;
  endDate: string;
  ingredients: any[];
  salesLogs: any[];
  inventoryLogs: any[];
  productsList: any[];
  setProductsList: React.Dispatch<React.SetStateAction<any[]>>;
  learnedMenus: any[];
  learnedCategories: any[];
  userRole: string;
  user: any;
  loading: boolean;
  setLoading: (l: boolean) => void;
  fetchDatabaseData: (client?: string) => Promise<void>;
  setAutoPilotActivity: React.Dispatch<React.SetStateAction<any>>;
  updatePendingReview: (val: any) => void;
  focusSection?: "ingredients" | null;
  onFocusConsumed?: () => void;
}

const IMPORT_DETAIL_PAGE = 10;

function salesImportDay(raw: string | undefined): string | null {
  const value = String(raw ?? "").replace(/[\u00a0\uFEFF]/g, " ").replace(/["']/g, "").trim();
  const iso = value.match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})(?:$|[T\s].*$)/);
  const other = value.match(/^(\d{1,2})([.\/-])(\d{1,2})\2(\d{4}|\d{2})(?:$|[T\s].*$)/);
  if (!iso && !other) return null;
  let year: number, month: number, day: number;
  if (iso) {
    [year, month, day] = iso.slice(1, 4).map(Number);
  } else {
    const first = Number(other![1]);
    const second = Number(other![3]);
    year = Number(other![4]) + (other![4].length === 2 ? 2000 : 0);
    const monthFirst = other![2] === "/" ? first <= 12 : first <= 12 && second > 12;
    month = monthFirst ? first : second;
    day = monthFirst ? second : first;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

function ImportDetailTable({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  const pager = usePagination(rows, IMPORT_DETAIL_PAGE);
  return (
    <div className="mt-2 space-y-2">
      <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950">
        <table className="w-full text-[11px] text-zinc-300">
          <thead className="bg-zinc-900 text-zinc-500">
            <tr>
              {headers.map((h) => (
                <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pager.pageItems.map((r, i) => (
              <tr key={i} className="border-t border-zinc-800/70">
                {r.map((c, j) => (
                  <td key={j} className="px-2 py-1.5 font-mono whitespace-nowrap">{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={pager.page} totalPages={pager.totalPages} total={pager.total} onPage={pager.setPage} />
    </div>
  );
}

export default function ImportTab({
  activeClient,
  startDate,
  endDate,
  ingredients,
  salesLogs,
  inventoryLogs,
  productsList,
  setProductsList,
  learnedMenus,
  learnedCategories,
  userRole,
  user,
  loading,
  setLoading,
  fetchDatabaseData,
  setAutoPilotActivity,
  updatePendingReview,
  focusSection = null,
  onFocusConsumed,
}: ImportTabProps) {
  const [salesPasteText, setSalesPasteText] = useState("");
  const [salesDatePrompt, setSalesDatePrompt] = useState<{ count: number; key: string; confirmed: boolean } | null>(null);
  const [salesFileNote, setSalesFileNote] = useState("");
  const [purchasePasteText, setPurchasePasteText] = useState("");
  const [inventoryPasteText, setInventoryPasteText] = useState("");
  const [kitchenPasteText, setKitchenPasteText] = useState("");
  const [ingredientsPasteText, setIngredientsPasteText] = useState("");
  const [recipesPasteText, setRecipesPasteText] = useState("");
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  // Дэлгэцийг хаадаг window.alert-ын оронд дэлгэц дээр үлдэх, хуулж болох мэдэгдэл.
  const alert = (text: string) => {
    const clean = String(text ?? "").trim();
    setNotice({
      text: clean,
      error: /алдаа|чадсангүй|хадгалаагүй|олдсонгүй|буруу/i.test(clean),
    });
  };
  const [productsPasteText, setProductsPasteText] = useState("");
  const [overwriteSales, setOverwriteSales] = useState(false);
  const [overwritePurchases, setOverwritePurchases] = useState(false);
  const [purchaseImportSuccess, setPurchaseImportSuccess] = useState(false);
  const [purchasePreview, setPurchasePreview] = useState<any[] | null>(null);
  const [purchaseSaveNote, setPurchaseSaveNote] = useState("");
  const purchasePreviewPager = usePagination(purchasePreview || [], 20);
  const [recipesImportSuccess, setRecipesImportSuccess] = useState(false);
  const [salesImportSuccess, setSalesImportSuccess] = useState(false);
  const [ingredientsImportSuccess, setIngredientsImportSuccess] =
    useState(false);
  const [productsImportSuccess, setProductsImportSuccess] = useState(false);
  const [inventoryImportSuccess, setInventoryImportSuccess] = useState(false);
  const [overwriteAudit, setOverwriteAudit] = useState(false);
  const [kitchenImportSuccess, setKitchenImportSuccess] = useState(false);
  const [overwriteKitchen, setOverwriteKitchen] = useState(false);
    const [auditDate, setAuditDate] = useState(() => {
      const today = defaultAuditDate();
      const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
      if (hour >= 12) return today;
      const d = new Date(`${today}T12:00:00+08:00`);
      d.setUTCDate(d.getUTCDate() - 1);
      return ubDay(d);
    });
  const [auditType, setAuditType] = useState<"start" | "end">("start");
  const [activeSampleModal, setActiveSampleModal] = useState<string | null>(
    null,
  );
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const openTemplate = (kind: string) => {
    setActiveSampleModal(kind);
    setTemplateNotice("Загварыг дэлгэцэн дээр харууллаа.");
    window.setTimeout(() => setTemplateNotice(null), 3500);
  };
  const downloadIngredientTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet(INGREDIENT_TEMPLATE_ROWS);
    ws["!cols"] = [{ wch: 22 }, { wch: 12 }, { wch: 16 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Түүхий_эд");
    XLSX.writeFile(wb, "Түүхий-эд-загвар.xlsx");
  };
  const onFocusConsumedRef = useRef(onFocusConsumed);
  onFocusConsumedRef.current = onFocusConsumed;
  useEffect(() => {
    if (focusSection !== "ingredients") return;
    document.getElementById("ingredient-bulk-import")?.scrollIntoView({ block: "start" });
    onFocusConsumedRef.current?.();
  }, [focusSection]);
  const ingredientPreview = useMemo(
    () => parseIngredientPaste(ingredientsPasteText),
    [ingredientsPasteText],
  );
  const ingredientPreviewNotes = useMemo(
    () => ingredientCatalogNotes(ingredientPreview, ingredients, activeClient, "before"),
    [ingredientPreview, ingredients, activeClient],
  );
  const [recipeIngDraft, setRecipeIngDraft] = useState<Record<string, { unit: string; price: string }>>({});
  const recipePreview = useMemo(
    () =>
      parseRecipePaste(recipesPasteText, {
        ingredientNames: (ingredients || []).map((item) => String(item?.name || "")),
        productNames: (productsList || []).map((item) => String(item?.name || "")),
      }),
    [recipesPasteText, ingredients, productsList],
  );
  const missingPager = usePagination(recipePreview.missingIngredients, 10);
  useEffect(() => {
    setRecipeIngDraft((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const name of recipePreview.missingIngredients) {
        if (!next[name]) {
          next[name] = { unit: "гр", price: "" };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [recipePreview.missingIngredients]);

  const existingKitchenLogs = inventoryLogs.filter((l) => {
    if (
      !l.date ||
      l.client_id !== activeClient ||
      !["spoilage", "staff_meal", "testing", "other"].includes(l.type)
    )
      return false;
    const d = ubDay(l.date);
    return d >= startDate && d <= endDate;
  });
  const existingKitchenCount = existingKitchenLogs.length;
  const [openDetail, setOpenDetail] = useState<"sales" | "purchases" | "waste" | null>(null);
  const toggleDetail = (k: "sales" | "purchases" | "waste") =>
    setOpenDetail((cur) => (cur === k ? null : k));
  const ingredientName = (id: string | null | undefined) =>
    (id && ingredients.find((i: any) => i.id === id)?.name) || null;
  const WASTE_TYPE_LABEL: Record<string, string> = {
    spoilage: "Хаягдал",
    staff_meal: "Ажилтны хоол",
    testing: "Туршилт",
    other: "Бусад",
  };
  const wasteSource = (l: any) => {
    const w = String(l.worker_name || "");
    if (/\(Хаягдал\)\s*$/.test(w)) return { source: "Бөөнөөр импорт", staff: "—" };
    if (w) return { source: "Киоск", staff: w };
    return { source: "—", staff: "—" };
  };
  const fmtNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : "—";
  };
  const renderDetailTable = (headers: string[], rows: (string | number)[][]) => (
    <ImportDetailTable headers={headers} rows={rows} />
  );
  const existingPurchases = inventoryLogs.filter((l) => {
    if (!l.date || l.client_id !== activeClient || l.type !== "purchase")
      return false;
    const d = ubDay(l.date);
    return d >= startDate && d <= endDate;
  });
  const existingPurchasesCost = existingPurchases.reduce(
    (sum, l) => sum + (parseFloat(l.total_cost) || 0),
    0,
  );
  const cleanNameForMatch = (str: string) => {
    return str
      .replace(/[\r\n\u00a0"'\.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  };
  // УНИВЕРСАЛ 6 АНГИЛАЛ (ЭМОЖИ БА ӨНГӨТЭЙ)
  const UNIVERSAL_CATEGORIES = [
    {
      id: "HOT_BEVERAGE",
      name: "Халуун ундаа",
      icon: <Coffee className="h-4 w-4" />,
      color: "text-zinc-100 bg-zinc-900 border-zinc-800",
    },
    {
      id: "COLD_BEVERAGE",
      name: "Хүйтэн ундаа",
      icon: <CupSoda className="h-4 w-4" />,
      color: "text-zinc-100 bg-zinc-900 border-zinc-800",
    },
    {
      id: "FOOD_PREP",
      name: "Хоол & Зууш",
      icon: <Utensils className="h-4 w-4" />,
      color: "text-zinc-100 bg-zinc-900 border-zinc-800",
    },
    {
      id: "BAKERY_DESSERT",
      name: "Бэйкэри & Десерт",
      icon: <Croissant className="h-4 w-4" />,
      color: "text-zinc-100 bg-zinc-900 border-zinc-800",
    },
    {
      id: "RETAIL_FMCG",
      name: "Бэлэн бараа",
      icon: <Package className="h-4 w-4" />,
      color: "text-zinc-100 bg-zinc-900 border-zinc-800",
    },
    {
      id: "GENERAL",
      name: "Бусад",
      icon: <Archive className="h-4 w-4" />,
      color: "text-zinc-400 bg-zinc-950 border-zinc-800",
    },
  ];

  // Сонгосон огноон дахь бодит төлөвүүдийг тоолох (Status Badges)
  const existingSales = salesLogs.filter((s) => {
    if (!s.date || s.client_id !== activeClient) return false;
    const d = ubDay(s.date);
    return d >= startDate && d <= endDate;
  });

  const existingSalesRevenue = existingSales.reduce(
    (sum, s) => sum + (parseFloat(s.total_revenue) || 0),
    0,
  );

  const aliasMap: Record<string, string> = {};
  // Монголын цагийн бүсээр YYYY-MM-DD огноог 100% зөв гаргах функц:
 function getLocalDateStr(d: Date = new Date()): string {
  return ubDay(d);
}

  function cleanString(str: string) {
    return String(str || "")
      .replace(/[\u00a0\s]+/g, " ")
      .trim();
  }
  // 1. Олон сул зай, tab-ийг автоматаар 1 зай болгож цэвэрлэх ("Caffe   Latte" -> "Кафе латте")
  const cleanCell = (str: string) =>
    (str || "").replace(/[\u00a0\s]+/g, " ").trim();
  // МОНГОЛЫН ЦАГИЙН БҮСЭЭР БОДИТ ЦАГ, МИНУТЫГ ЗАЛГАЖ ХАДГАЛАХ
  const parseSafeDate = (
    rawDate: string | undefined,
    fallbackIso?: string,
  ): string => {
    const now = new Date();

    // Одоогийн Улаанбаатарын цаг, минут, секундыг авах (HH:mm:ss)
    const timeParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ulaanbaatar",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
     hourCycle: "h23",
    }).format(now);

    let parsedDay: string | null = null;

    if (rawDate) {
      let cleaned = rawDate
        .replace(/[\r\n\u00a0"']/g, "")
        .trim()
        .replace(/[./]/g, "-");
      if (
        cleaned &&
        !cleaned.toLowerCase().includes("date") &&
        !cleaned.toLowerCase().includes("огноо")
      ) {
        const match = cleaned.match(/\d{4}-\d{2}-\d{2}/);
        if (match) parsedDay = match[0];
      }
    }
    if (!parsedDay) {
      if (fallbackIso) return fallbackIso;
      parsedDay = getLocalDateStr(now);
    }

    // Улаанбаатарын цагийн бүсээр (+08:00) ISO string үүсгэх
    return new Date(`${parsedDay}T${timeParts}+08:00`).toISOString();
  };
  const splitCsvLine = (line: string) => {
    const sep = line.includes(";") && !line.includes(",") ? ";" : ",";
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === sep && !quoted) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const cleanHeader = (str: string) =>
    (str || "")
      .toLowerCase()
      .replace(/[\r\n\s\-_.]/g, "")
      .trim();

  // 1. Стэйтийг sessionStorage-оос сэргээж эхлүүлэх
  const [pendingCategoryReview, setPendingCategoryReview] = useState<{
    salesToInsert: any[];
    productsToReview: Array<{
      name: string;
      category: string;
      method: string;
      price: number;
      isUnknown?: boolean;
    }>;
    productsToUpdateBatch: Array<{
      id: string;
      name: string;
      selling_price: number;
    }>;
    existingChanges: AutoPilotChange[];
    isProcessing: boolean;
  } | null>(() => {
    if (typeof window !== "undefined") {
      const saved = sessionStorage.getItem("operlink_pending_review");
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {}
      }
    }
    return null;
  });
  // ... бусад import paste state-үүд

  // =========================================================================
  // ЭЦСИЙН ХАДГАЛАЛТ ХИЙХ ЦӨМ ФУНКЦ (БҮХ НЭРСИЙГ ЖИГДЭЛСЭН)
  // =========================================================================
  const commitFinalSales = async (
    sales: any[],
    newProductsList: any[] = [],
    updates: any[] = [],
    existingChanges: AutoPilotChange[] = [],
  ) => {
    setLoading(true);
    try {
      if (overwriteSales) {
        await supabase
          .from("sales_logs")
          .delete()
          .eq("client_id", activeClient)
          .gte("date", ubDayStartIso(startDate))
          .lte("date", ubDayEndIso(endDate));
      }

      // Борлуулалт оруулах (хэрэв байгаа бол):
      if (sales && sales.length > 0) {
        const { error: salesErr } = await supabase
          .from("sales_logs")
          .insert(sales);
        if (salesErr) throw salesErr;
      }

      // Шинэ цэсүүдийг каталогт болон learned_categories-д хадгалах:
      let insertedNewProds: any[] = [];
      if (newProductsList && newProductsList.length > 0) {
        const prodBatch = newProductsList.map((p: any) => ({
          client_id: activeClient,
          name: p.name,
          category: p.category,
          selling_price: p.price || 0,
        }));

        const { data, error: prodErr } = await supabase
          .from("products")
          .upsert(prodBatch, { onConflict: "client_id,name" })
          .select();

        if (prodErr) throw prodErr;
        if (data) insertedNewProds = data;

        // Сурсан ангиллуудыг learned_categories рүү хадгалах:
        const learnedCatsToInsert = newProductsList.map((p: any) => ({
          client_id: activeClient,
          product_name: p.name,
          category: p.category,
        }));

        if (learnedCatsToInsert.length > 0) {
          await supabase
            .from("learned_categories")
            .upsert(learnedCatsToInsert, {
              onConflict: "client_id,product_name",
            });
        }
      }

      if (updates && updates.length > 0) {
        await Promise.all(
          updates.map(async (p: any) => {
            // 1. Зөвхөн зарах үнийг шууд шинэчлэх (Нэрний алдаа гарахгүй)
            const { error } = await supabase
              .from("products")
              .update({ selling_price: p.selling_price })
              .eq("id", p.id);
            if (error) console.error("Price update error:", error);
          }),
        );

        // 2. Дэлгэц дээрх цэсний үнийг refresh хийлгүй шууд 0ms-д шинэчлэх
        setProductsList((prev) =>
          prev.map((prod) => {
            const up = updates.find((u: any) => u.id === prod.id);
            return up ? { ...prod, selling_price: up.selling_price } : prod;
          }),
        );
      }

      // АВТО-ПИЛОТ: Үнэ өөрчлөгдсөн ч бай, Шинэ бараа нэмэгдсэн ч бай ЗААВАЛ МЭДЭГДЭХ!
      const newProductChanges: AutoPilotChange[] = insertedNewProds.map(
        (p: any) => ({
          id: `new-${p.id}-${Date.now()}`,
          productId: p.id,
          productName: p.name,
          type: "NEW_PRODUCT",
          oldName: "Байхгүй",
          newName: `${p.name} (${Number(p.selling_price).toLocaleString()} ₮) [${p.category}]`,
          oldPrice: 0,
          newPrice: Number(p.selling_price),
          oldCategory: p.category || "General",
          reverted: false,
        }),
      );

      const allAutoPilotChanges = [...existingChanges, ...newProductChanges];

      // Хэрэв үнэ өөрчлөгдсөн ЭСВЭЛ шинэ бараа нэмэгдсэн л бол Поп-ап цонхыг асаана!
      if (allAutoPilotChanges.length > 0) {
        setAutoPilotActivity({
          totalSales: sales.length,
          changes: allAutoPilotChanges,
        });
      }

      // SessionStorage болон Попап цонхыг бүрэн хаах:
      updatePendingReview(null);
      await fetchDatabaseData(activeClient);
    } catch (err: any) {
      alert(`Хадгалах үед алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
  // =========================================================================
  // БОРЛУУЛАЛТ ИМПОРТЛОХ ЦӨМ ФУНКЦ (Дараалал нь 100% зөв)
  // =========================================================================
  const handleBulkSalesPaste = async (e: React.FormEvent) => {
    // AI ЦЭС ТААГЧ: Танигдаагүй ПОС нэрсийг 20 жишээ харуулан таалгах

    e.preventDefault();
    if (!salesPasteText.trim()) return;

    setLoading(true);
    try {
      const rows = salesPasteText.replace(/\r/g, "").trim().split("\n");
      if (rows.length < 2) {
        alert("Толгой мөр болон өгөгдлөө хамтад нь хуулна уу.");
        setLoading(false);
        return;
      }

      const splitRow = (line: string) => {
        const trimmed = line.trim();
        // Keep empty cells at either end of tab-separated rows.
        if (rows[0].includes("\t") || trimmed.includes("\t"))
          return line.split("\t").map((c) => c.trim());
        if (/\s{2,}/.test(trimmed))
          return trimmed.split(/\s{2,}/).map((c) => c.trim());
        if (trimmed.includes(",") || trimmed.includes(";")) return splitCsvLine(trimmed);
        return [trimmed];
      };

      const headerCols = splitRow(rows[0]).map(cleanHeader);
      const nameIdx = headerCols.findIndex(
        (c) =>
          c.includes("бүтээгдэхүүн") ||
          c.includes("product") ||
          c.includes("item") ||
          c.includes("нэр"),
      );
      const qtyIdx = headerCols.findIndex(
        (c) =>
          c.includes("тоо") ||
          c.includes("хэмжээ") ||
          c.includes("qty") ||
          c.includes("count") ||
          c.includes("ширхэг"),
      );
      const revIdx = headerCols.findIndex(
        (c) =>
          c.includes("орлого") ||
          c.includes("revenue") ||
          c.includes("total") ||
          c.includes("дүн"),
      );
      const dateIdx = headerCols.findIndex(
        (c) => c.includes("огноо") || c.includes("date"),
      );

      if (nameIdx === -1 || qtyIdx === -1) {
        alert("Багануудыг таньж чадсангүй. Толгой мөрөө шалгана уу.");
        setLoading(false);
        return;
      }

      const todayUb = ubDay(new Date());
      const activeMonthFallback = importFallbackIso(startDate, endDate, todayUb);
      const salesToInsert: any[] = [];
      let missingDateCount = 0;

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i].trim();
        if (!row) continue;
        const cols = splitRow(rows[i]);
        if (cols.length < 2) {
          alert(
            `Алдаа: Багануудын хооронд заавал TAB эсвэл 2-оос дээш зай (Space) авна уу!\nБуруу мөр: "${row}"`,
          );
          setLoading(false);
          return;
        }
        const pName = cleanCell(cols[nameIdx] || "");
        const qty =
          parseInt((cols[qtyIdx] || "0").replace(/[^0-9.-]/g, "")) || 0;
        const revenue =
          parseFloat(
            (cols[revIdx >= 0 ? revIdx : 2] || "0").replace(/[^0-9.-]/g, ""),
          ) || 0;
        const salesDay = salesImportDay(dateIdx >= 0 ? cols[dateIdx] : undefined);
        const dateVal = parseSafeDate(salesDay ?? undefined, activeMonthFallback);

        if (pName && qty > 0) {
          if (!salesDay) missingDateCount++;
          salesToInsert.push({
            client_id: activeClient,
            product_name: pName,
            quantity_sold: qty,
            total_revenue: revenue,
            date: dateVal,
          });
        }
      }

      if (salesToInsert.length === 0) {
        alert("Оруулах борлуулалт олдсонгүй.");
        setLoading(false);
        return;
      }

      // Stop before any writes when a date needs confirmation.
      const salesDateKey = JSON.stringify([activeClient, salesPasteText, activeMonthFallback]);
      if (missingDateCount > 0 && (!salesDatePrompt?.confirmed || salesDatePrompt.key !== salesDateKey)) {
        setSalesDatePrompt({ count: missingDateCount, key: salesDateKey, confirmed: false });
        setLoading(false);
        return;
      }

      const dynamicAliasMap: Record<string, string> = { ...aliasMap };
      (learnedMenus || []).forEach((lm: any) => {
        if (lm.pos_name && lm.official_product_name) {
          dynamicAliasMap[sanitizeName(lm.pos_name)] = lm.official_product_name;
        }
      });

      const seenInBatch = new Set<string>();
      const productsToUpdateBatch: Array<{
        id: string;
        name: string;
        selling_price: number;
      }> = [];
      const existingAutoPilotChanges: AutoPilotChange[] = [];
      const rawNewProducts: Array<{ name: string; price: number }> = [];

      for (const s of salesToInsert) {
        const rawPosName = cleanString(s.product_name);
        const posPrice =
          s.quantity_sold > 0
            ? Math.round(s.total_revenue / s.quantity_sold)
            : 0;
        if (!rawPosName || seenInBatch.has(rawPosName.toLowerCase())) continue;
        seenInBatch.add(rawPosName.toLowerCase());

        const result = evaluateSaleItem(
          rawPosName,
          posPrice,
          productsList,
          dynamicAliasMap,
          learnedMenus,
        );

        if (result.decision === "AUTO_MERGE" && result.targetProduct) {
          const target = result.targetProduct;
          const oldPrice = Number(target.selling_price) || 0;
          const nameChanged =
            cleanString(rawPosName).toLowerCase() !==
            cleanString(target.name).toLowerCase();
          const priceChanged = posPrice > 0 && oldPrice !== posPrice;

          if (priceChanged) {
            productsToUpdateBatch.push({
              id: target.id,
              name: target.name, // Албан ёсны нэр хэвээрээ үлдэнэ
              selling_price: posPrice,
            });

            existingAutoPilotChanges.push({
              id: `price-${target.id}-${Date.now()}`,
              productId: target.id,
              productName: target.name,
              type: "PRICE_UPDATE", // Үргэлж ЦЭВЭР ҮНИЙН ӨӨРЧЛӨЛТ гэж бүртгэнэ
              oldName: target.name,
              newName:
                rawPosName !== target.name
                  ? `${target.name} (ПОС: ${rawPosName})`
                  : target.name,
              oldPrice: oldPrice,
              newPrice: posPrice,
              oldCategory: target.category || "General",
              reverted: false,
            });
          }
        } else {
          rawNewProducts.push({ name: rawPosName, price: posPrice });
        }
      }
      // =========================================================================
      // AI ЦЭС ТААГЧ: 20 жишээ харуулан таалгаж, Auto-Pilot Pop-up цонхонд бүртгэх
      // =========================================================================
      if (rawNewProducts.length > 0) {
        try {
          const aiResolveRes = await fetch("/api/kiosk-ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "resolve_pos_menu",
              unmatchedPosNames: rawNewProducts.map((p) => p.name),
              officialMenuNames: productsList.map((p) => p.name),
              clientId: activeClient,
            }),
          });
          const aiResolveData = await aiResolveRes.json();
          if (aiResolveData.success && aiResolveData.matches) {
            const resolvedMatches = aiResolveData.matches;
            const learnedBatch: any[] = [];

            // Бараа бүрийг араас нь урагш шалгах
            for (let i = rawNewProducts.length - 1; i >= 0; i--) {
              const posItem = rawNewProducts[i];
              const matchedOfficial = resolvedMatches[posItem.name];

              if (matchedOfficial) {
                const targetProd = productsList.find(
                  (p) =>
                    cleanString(p.name).toLowerCase() ===
                    cleanString(matchedOfficial).toLowerCase(),
                );
                if (targetProd) {
                  // 1. learned_menus-д цээжлэх жагсаалтад нэмэх
                  if (!aliasCrossesSizes(posItem.name, targetProd.name)) {
                    learnedBatch.push({
                      client_id: activeClient,
                      pos_name: posItem.name,
                      official_product_name: targetProd.name,
                    });
                  }

                  const oldPrice = Number(targetProd.selling_price) || 0;
                  const newPrice = posItem.price > 0 ? posItem.price : oldPrice;

                  // 2. Хэрэв үнэ нь өөрчлөгдсөн бол үнийг шинэчлэх жагсаалтад оруулах
                  if (posItem.price > 0 && oldPrice !== posItem.price) {
                    productsToUpdateBatch.push({
                      id: targetProd.id,
                      name: targetProd.name,
                      selling_price: posItem.price,
                    });
                  }

                  // 3. AUTO-PILOT POP-UP ЦОНХОНД ХАРУУЛАХ МЭДЭЭЛЭЛ НЭМЭХ (Буцаах товчтойгоо гарна)
                  existingAutoPilotChanges.push({
                    id: `ai-resolve-${targetProd.id}-${Date.now()}`,
                    productId: targetProd.id,
                    productName: posItem.name,
                    type: "NAME_MERGE",
                    oldName: posItem.name, // ПОС дээрх нэр: "americo"
                    newName: `${targetProd.name} (AI таасан )`, // Үндсэн цэс: "Американо"
                    oldPrice: oldPrice,
                    newPrice: newPrice,
                    oldCategory: targetProd.category || "General",
                    reverted: false,
                  });

                  // 4. Энэ нь шинэ цэс биш тул шинэ цэс үүсгэх жагсаалтаас хасах
                  rawNewProducts.splice(i, 1);
                }
              }
            }

            // 5. learned_menus хүснэгтэд баталгаажуулж хадгалах
            if (learnedBatch.length > 0) {
              await supabase
                .from("learned_menus")
                .upsert(learnedBatch, { onConflict: "client_id,pos_name" });
            }
          }
        } catch (err) {
          console.warn("AI menu resolve error:", err);
        }
      }
      // =========================================================================
      // 1. ЭХЛЭЭД productsToReview ХУВЬСАГЧАА ЗАРЛАЖ БЭЛТГЭНЭ
      // =========================================================================
      const productsToReview: Array<{
        name: string;
        category: string;
        method: string;
        price: number;
        isUnknown?: boolean;
      }> = [];
      const needsAiClassification: Array<{
        name: string;
        price: number;
        index: number;
      }> = [];

      rawNewProducts.forEach((item) => {
        const learned = (learnedCategories || []).find(
          (lc: any) =>
            sanitizeName(lc.product_name) === sanitizeName(item.name),
        );

        if (learned) {
          productsToReview.push({
            name: item.name,
            category: learned.category,
            method: "Систем сурсан",
            price: item.price,
            isUnknown: false,
          });
        } else {
          const localCat = autoCategorizeProduct(item.name);
          if (localCat) {
            productsToReview.push({
              name: item.name,
              category: localCat,
              method: "Толь бичиг",
              price: item.price,
              isUnknown: false,
            });
          } else {
            const curIdx = productsToReview.length;
            productsToReview.push({
              name: item.name,
              category: "GENERAL",
              method: "AI ангилж байна...",
              price: item.price,
              isUnknown: true,
            });
            needsAiClassification.push({
              name: item.name,
              price: item.price,
              index: curIdx,
            });
          }
        }
      });

      // AI Багцлалт
      if (needsAiClassification.length > 0) {
        try {
          const res = await fetch("/api/kiosk-ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "categorize",
              names: needsAiClassification.map((x) => x.name),
            }),
          });
          const aiData = await res.json();
          if (aiData.success && aiData.categories) {
            needsAiClassification.forEach((item) => {
              const detected = aiData.categories[item.name];
              if (
                detected &&
                UNIVERSAL_CATEGORIES.some((c) => c.id === detected)
              ) {
                productsToReview[item.index].category = detected;
                productsToReview[item.index].method = "AI таамагласан";
                productsToReview[item.index].isUnknown = false;
              } else {
                productsToReview[item.index].category = "GENERAL";
                productsToReview[item.index].method = "Шалгах шаардлагатай";
                productsToReview[item.index].isUnknown = true;
              }
            });
          } else {
            needsAiClassification.forEach((item) => {
              productsToReview[item.index].category = "GENERAL";
              productsToReview[item.index].method = "Шалгах шаардлагатай";
              productsToReview[item.index].isUnknown = true;
            });
          }
        } catch (err) {
          needsAiClassification.forEach((item) => {
            productsToReview[item.index].category = "GENERAL";
            productsToReview[item.index].method = "Шалгах шаардлагатай";
            productsToReview[item.index].isUnknown = true;
          });
        }
      }

      // =========================================================================
      // ДАРАА НЬ БОРЛУУЛАЛТАА ХАДГАЛЖ, САНАХ ОЙД ХАДГАЛНА
      // =========================================================================
      if (missingDateCount > 0 && (!salesDatePrompt?.confirmed || salesDatePrompt.key !== salesDateKey)) {
        setSalesDatePrompt({ count: missingDateCount, key: salesDateKey, confirmed: false });
        setLoading(false);
        return;
      }
      setSalesDatePrompt(null);

      await commitFinalSales(
        salesToInsert,
        [],
        productsToUpdateBatch,
        existingAutoPilotChanges,
      );

      setSalesImportSuccess(true);
      setSalesPasteText("");
      setOverwriteSales(false);
      setTimeout(() => setSalesImportSuccess(false), 4000);

      if (productsToReview.length > 0) {
        const reviewData = {
          salesToInsert: [],
          productsToReview,
          productsToUpdateBatch: [],
          existingChanges: [],
          isProcessing: false,
        };
        updatePendingReview(reviewData);
      }
    } catch (err: any) {
      alert(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // ТАТАН АВАЛТ ХУУЛАХ ЭЦСИЙН УХААЛАГ ФУНКЦ (HEADER-BASED)
  // =========================================================================

  const handleBulkPurchasePaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchasePasteText.trim()) return;

    setLoading(true);
    try {
      const rows = purchasePasteText.replace(/\r/g, "").trim().split("\n");
      if (rows.length < 2) {
        alert("Алдаа: Толгой мөр болон өгөгдлийг хамтад нь хуулна уу.");
        setLoading(false);
        return;
      }
      // Мөрийг Tab эсвэл 2+ зайгаар салгагч
      const splitRow = (line: string) => {
        const trimmed = line.trim();
        if (trimmed.includes("\t"))
          return trimmed.split("\t").map((c) => c.trim());
        if (/\s{2,}/.test(trimmed))
          return trimmed.split(/\s{2,}/).map((c) => c.trim());
        return [trimmed];
      };
      const headerCols = splitRow(rows[0]).map(cleanHeader);
      const nameIdx = headerCols.findIndex(
        (c) =>
          c.includes("бараа") ||
          c.includes("түүхий") ||
          c.includes("нэр") ||
          c.includes("item") ||
          c.includes("ingredient") ||
          c.includes("product"),
      );
      const qtyIdx = headerCols.findIndex(
        (c) =>
          c.includes("тоо") ||
          c.includes("хэмжээ") ||
          c.includes("qty") ||
          c.includes("count") ||
          c.includes("ширхэг"),
      );
      const costIdx = headerCols.findIndex(
        (c) =>
          c.includes("өртөг") ||
          c.includes("нийт") ||
          c.includes("дүн") ||
          c.includes("cost") ||
          c.includes("total") ||
          c.includes("үнэ") ||
          c.includes("price"),
      );
      const dateIdx = headerCols.findIndex(
        (c) => c.includes("огноо") || c.includes("date") || c.includes("өдөр"),
      );

      if (nameIdx === -1 || qtyIdx === -1) {
        alert(
          "Алдаа: 'Барааны нэр' болон 'Тоо хэмжээ' баганыг таньж чадсангүй.",
        );
        setLoading(false);
        return;
      }

      const ingMap = new Map();
      ingredients
        .filter((i) => i.client_id === activeClient)
        .forEach((i) => ingMap.set(cleanNameForMatch(i.name), i));

      const todayUb = ubDay(new Date());
      const activeMonthFallback = importFallbackIso(startDate, endDate, todayUb);

      const { data: recipeRows } = await supabase
        .from("recipes")
        .select("ingredient_id")
        .eq("client_id", activeClient);
      const recipeIds = new Set<string>((recipeRows || []).map((r: any) => r.ingredient_id).filter(Boolean));
      let savedAliases: Record<string, string> = {};
      try {
        const { data: sess } = await supabase.auth.getSession();
        const aliasRes = await fetch("/api/dashboard/purchase-aliases", {
          headers: { Authorization: "Bearer " + (sess.session?.access_token || "") },
          cache: "no-store",
        });
        const aliasJson = await aliasRes.json().catch(() => ({}));
        if (aliasRes.ok && aliasJson?.aliases && typeof aliasJson.aliases === "object") savedAliases = aliasJson.aliases;
      } catch {
        savedAliases = {};
      }
      const clientIngredients = ingredients.filter((i) => i.client_id === activeClient);
      const latestPriceUpdates = new Map<string, number>();
      const parsedRows: any[] = [];
      const skipped: string[] = [];

      // 1. БҮХ 100+ МӨРИЙГ САНАХ ОЙД 1 МИЛЛИСЕКУНДЭД ЯЛГАЖ АВАХ
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i].trim();
        if (!row) continue;
        const cols = splitRow(row);

        // Хэрэв 1 зай авсан бол (cols.length нь 1 байх тул) анхааруулга өгч зогсоно:
        if (cols.length < 2) {
          alert(
            `Алдаа: Багануудын хооронд заавал TAB эсвэл 2-оос дээш зай (Space) авна уу!\nБуруу мөр: "${row}"`,
          );
          setLoading(false);
          return;
        }

        const ingName = cleanCell(cols[nameIdx] || "");
        if (!ingName || !isNaN(Number(ingName)) || ingName.length < 2) continue;
        if (
          ingName.toLowerCase().includes("item") ||
          ingName.toLowerCase().includes("бараа")
        )
          continue;

        // ₮ болон таслалыг автоматаар цэвэрлэх:
     let qty =
  parseFloat((cols[qtyIdx] || "0").replace(/[^0-9.-]/g, "")) || 0;
let totalCost =
  parseFloat(
    (cols[costIdx >= 0 ? costIdx : 2] || "0").replace(/[^0-9.-]/g, ""),
  ) || 0;

// 2 баганатай мөр: [нэр] [нийт дүн] → 2 дахь нь өртөг
if (cols.length === 2 && costIdx > qtyIdx) {
  totalCost = qty;
  qty = 0;
}

    // Тоо хэмжээ хоосон/0 → каталогийн үнээр бодно
    let qtyWasCalculated = false;
    const near = bestIngredientMatch(ingName, clientIngredients, savedAliases);
    if (qty <= 0 && totalCost > 0) {
      const known = ingMap.get(cleanNameForMatch(ingName)) || (near ? clientIngredients.find((i) => i.id === near.id) : null);
      const price = Number(known?.unit_price) || 0;
      if (price <= 0) {
        // Тоо бодогдохгүй мөрийг алгасахгүй: шалгах хүснэгтэд засаж болно.
        skipped.push(ingName);
        parsedRows.push({
          ingName,
          cleanKey: cleanNameForMatch(ingName),
          qty: 0,
          totalCost,
          dateVal: parseSafeDate(dateIdx >= 0 && cols[dateIdx] ? cols[dateIdx].trim() : undefined, activeMonthFallback),
          guess: guessPurchaseKind(ingName, clientIngredients, recipeIds),
          kind: guessPurchaseKind(ingName, clientIngredients, recipeIds).kind,
          qtyWasCalculated: false,
          needsFix: true,
          matchId: near?.id || "",
          matchMode: near ? "existing" : "",
          matchName: near?.name || "",
          newUnit: "",
        });
        continue;
      }
      qty = Math.round((totalCost / price) * 100) / 100;
      qtyWasCalculated = true;
    }
    if (qty <= 0) {
      skipped.push(ingName);
      parsedRows.push({
        ingName,
        cleanKey: cleanNameForMatch(ingName),
        qty: 0,
        totalCost,
        dateVal: parseSafeDate(dateIdx >= 0 && cols[dateIdx] ? cols[dateIdx].trim() : undefined, activeMonthFallback),
        guess: guessPurchaseKind(ingName, clientIngredients, recipeIds),
        kind: guessPurchaseKind(ingName, clientIngredients, recipeIds).kind,
        qtyWasCalculated: false,
        needsFix: true,
        matchId: near?.id || "",
        matchMode: near ? "existing" : "",
        matchName: near?.name || "",
        newUnit: "",
      });
      continue;
    }

        const rawDate =
          dateIdx >= 0 && cols[dateIdx] ? cols[dateIdx].trim() : undefined;
        const dateVal = parseSafeDate(rawDate, activeMonthFallback);
        const cleanKey = cleanNameForMatch(ingName);
        const guess = guessPurchaseKind(ingName, clientIngredients, recipeIds);

        const exact = ingMap.get(cleanKey);
        parsedRows.push({
          ingName,
          cleanKey,
          qty,
          totalCost,
          dateVal,
          guess,
          kind: guess.kind,
          qtyWasCalculated,
          needsFix: false,
          matchId: exact?.id || near?.id || "",
          matchMode: exact || near ? "existing" : "",
          matchName: exact?.name || near?.name || "",
          matchExact: Boolean(exact) || Boolean(near?.exact),
          newUnit: "",
        });

        // Хамгийн сүүлийн үнийг хадгалах
        if (!qtyWasCalculated && qty > 0 && totalCost > 0) {
          latestPriceUpdates.set(cleanKey, Math.round(totalCost / qty));
        }
      }

      // Уншигдаагүй мөр доорх хүснэгтэд засагдана. alert ашиглахгүй.

      if (parsedRows.length === 0) {
        alert("Хадгалах татан авалтын мөр олдсонгүй.");
        return;
      }
      // 2. ШУУД ХАДГАЛАХГҮЙ: мөр бүрийн «Орц» / «Зардал» сонголтыг хүн шалгаад батална.
      setPurchasePreview(parsedRows);
    } catch (err: any) {
      alert(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
  const savePurchasePreview = async () => {
    const parsedRows = purchasePreview || [];
    if (parsedRows.length === 0) return;
    const undecided = parsedRows.filter((r) => r.kind !== "ingredient" && r.kind !== "expense");
    if (undecided.length > 0) {
      alert(`Мөр бүрийг «Орц» эсвэл «Зардал» гэж сонгоно уу: ${undecided.map((r) => r.ingName).join(", ")}`);
      return;
    }
    const unfixed = parsedRows.filter((r) => r.needsFix && !(Number(r.qty) > 0));
    if (unfixed.length > 0) {
      setPurchaseSaveNote(`Тоо нь уншигдаагүй мөрийн тоог оруулна уу: ${unfixed.map((r) => r.ingName).join(", ")}`);
      return;
    }
    const unmapped = parsedRows.filter(
      (r) => r.kind === "ingredient" && !(r.matchMode === "existing" && r.matchId) && !(r.matchMode === "new" && r.newUnit),
    );
    if (unmapped.length > 0) {
      setPurchaseSaveNote(`«Орц» мөр бүрийг байгаа орцтой холбох эсвэл «Шинэ орц» гэж сонгоод нэгжээ сонгоно уу: ${unmapped.map((r) => r.ingName).join(", ")}`);
      return;
    }
    setPurchaseSaveNote("");
    setLoading(true);
    try {
      const ingMap = new Map();
      ingredients
        .filter((i) => i.client_id === activeClient)
        .forEach((i) => ingMap.set(cleanNameForMatch(i.name), i));
      const latestPriceUpdates = new Map<string, number>();
      parsedRows.forEach((r) => {
        if (r.kind === "ingredient" && !r.qtyWasCalculated && r.qty > 0 && r.totalCost > 0) {
          latestPriceUpdates.set(r.cleanKey, Math.round(r.totalCost / r.qty));
        }
      });
      // 2. ХЭРЭВ ШИНЭ БАРААНУУД БАЙВАЛ БААЗ РУУ ГАНЦХАН ХҮСЭЛТЭЭР БӨӨНӨӨР НЬ ОРУУЛАХ
      // Шинэ орц зөвхөн «Орц» гэж сонгосон, каталогт байхгүй нэрэнд үүснэ.
      // Шинэ орц зөвхөн хүн «Шинэ орц» гэж сонгож, нэгжээ сонгосон үед үүснэ.
      const newIngsToCreate = new Map<string, { name: string; unit: string; unit_price: number }>();
      for (const r of parsedRows) {
        if (r.kind === "ingredient" && r.matchMode === "new" && r.newUnit && !newIngsToCreate.has(r.cleanKey)) {
          newIngsToCreate.set(r.cleanKey, {
            name: r.ingName,
            unit: r.newUnit,
            unit_price: r.qty > 0 ? Math.round(r.totalCost / r.qty) : 0,
          });
        }
      }
      if (newIngsToCreate.size > 0) {
        const toInsert = Array.from(newIngsToCreate.values()).map((item) => ({
          client_id: activeClient,
          name: item.name,
          unit: item.unit,
          unit_price: item.unit_price,
          current_stock: 0,
        }));
        const { data: createdData, error: createError } = await supabase
          .from("ingredients")
          .insert(toInsert)
          .select();
        if (createError) throw createError;
        if (createdData) {
          createdData.forEach((ing) =>
            ingMap.set(cleanNameForMatch(ing.name), ing),
          );
        }
      }
      const currentActor =
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Менежер";
      // 3. БҮХ ТАТАН АВАЛТЫН ЖАГСААЛТЫГ БЭЛТГЭХ
      const purchasesToInsert = parsedRows.map((r) => {
        const kind: PurchaseKind = r.kind === "expense" ? "expense" : "ingredient";
        const byId = r.matchMode === "existing" && r.matchId ? ingredients.find((i) => i.id === r.matchId && i.client_id === activeClient) : null;
        const matched = kind === "ingredient" ? byId || ingMap.get(r.cleanKey) : null;
        return {
          client_id: activeClient,
          ...purchaseKindFields(kind, matched ? matched.id : null, r.ingName),
          quantity: r.qty,
          type: "purchase",
          total_cost: r.totalCost,
          date: r.dateVal,
          payment_method: "bank",
          is_ebarimt: true,
          notes:
            kind === "ingredient"
              ? `Татан авалт (${r.totalCost.toLocaleString()}₮)`
              : "Хүнсний бус OPEX",
          worker_name: `${currentActor} (Татан авалт)`,
        };
      });

      // Хэрэв хуучныг цэвэрлэх чеклэгдсэн бол:
      if (overwritePurchases) {
        await supabase
          .from("inventory_logs")
          .delete()
          .eq("client_id", activeClient)
          .eq("type", "purchase")
          .gte("date", ubDayStartIso(startDate))
          .lte("date", ubDayEndIso(endDate));
      }

      // 4. 100+ МӨРИЙГ ГАНЦХАН СҮЛЖЭЭНИЙ ХҮСЭЛТЭЭР БААЗАД ОРУУЛАХ (0.1 секунд!)
      if (purchasesToInsert.length > 0) {
        const { error } = await supabase
          .from("inventory_logs")
          .insert(purchasesToInsert);
        if (error) throw error;
      }

      // 5. Каталог дахь сүүлийн үнийг зэрэг шинэчлэх (TypeScript-д 100% нийцсэн хувилбар)
      const expenseKeys = new Set(parsedRows.filter((r) => r.kind === "expense").map((r) => r.cleanKey));
      const updatePromises = Array.from(latestPriceUpdates.entries()).map(
        async ([key, newPrice]) => {
          const mapped = parsedRows.find((r) => r.cleanKey === key && r.kind === "ingredient" && r.matchMode === "existing" && r.matchId);
          const ing = expenseKeys.has(key)
            ? null
            : mapped
              ? ingredients.find((i) => i.id === mapped.matchId && i.client_id === activeClient)
              : ingMap.get(key);
          if (ing && ing.id) {
            await supabase
              .from("ingredients")
              .update({ unit_price: newPrice })
              .eq("id", ing.id);
          }
        },
      );
      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      // Холбосон нэрийг дараагийн удаад санах. Амжилтгүй бол импорт хэвээр.
      try {
        const remembered = parsedRows
          .filter((r) => r.kind === "ingredient" && r.matchMode === "existing" && r.matchId && normalizeImportName(r.ingName) !== normalizeImportName(r.matchName || ""))
          .map((r) => ({ name: r.ingName, ingredientId: r.matchId }));
        if (remembered.length) {
          const { data: sess } = await supabase.auth.getSession();
          await fetch("/api/dashboard/purchase-aliases", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + (sess.session?.access_token || "") },
            body: JSON.stringify({ aliases: remembered }),
          });
        }
      } catch {
        // Санахгүй байсан ч хадгалалт дууссан.
      }
      setPurchasePreview(null);
      setPurchaseImportSuccess(true);
      setPurchasePasteText("");
      setOverwritePurchases(false);
      await fetchDatabaseData(activeClient);
      alert(
        ` Амжилттай! Нийт ${purchasesToInsert.length} татан авалт хадгалагдлаа.`,
      );
      setTimeout(() => setPurchaseImportSuccess(false), 4000);
    } catch (err: any) {
      alert(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  //  ТҮҮХИЙ ЭД & ҮНЭ БӨӨНӨӨР ОРУУЛАХ (Огноо хэрэггүй - Каталог)
  // =========================================================================
  const handleBulkIngredientsPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingredientsPasteText.trim()) return;

    const parsed = parseIngredientPaste(ingredientsPasteText);
    if (parsed.errors.length > 0) {
      const hint = parsed.singleColumn
        ? " Excel-ээс нүд хуулбал TAB-аар салгагдана. Таслалаар тусгаарласан CSV танихгүй."
        : "";
      alert(`Хадгалаагүй. ${parsed.errors.length} мөр засах хэрэгтэй.${hint}`);
      return;
    }
    if (parsed.items.length === 0) {
      alert("Хадгалаагүй. Оруулах мөр алга.");
      return;
    }

    setLoading(true);
    try {
      const itemsToUpsert = parsed.items.map((item) => ({
        client_id: activeClient,
        name: item.name,
        unit: item.unit,
        unit_price: item.unitPrice,
        par_level: item.parLevel,
      }));
      const { error } = await supabase
        .from("ingredients")
        .upsert(itemsToUpsert, { onConflict: "client_id,name" });
      if (error) throw error;

      setIngredientsImportSuccess(true);
      setIngredientsPasteText("");
      await fetchDatabaseData(activeClient);
      const notes = ingredientCatalogNotes(parsed, ingredients, activeClient, "after");
      alert(
        `Нийт ${itemsToUpsert.length} түүхий эд хадгалагдлаа.${notes ? `\n${notes}` : ""}`,
      );
      setTimeout(() => setIngredientsImportSuccess(false), 4000);
    } catch (err: any) {
      alert(ingredientSaveError(err?.message));
    } finally {
      setLoading(false);
    }
  };

  // ТЕХНОЛОГИЙН КАРТ (ЖОР) БӨӨНӨӨР ОРУУЛАХ БҮРЭН АВТОМАТ УХААЛАГ ФУНКЦ
  // =========================================================================
  const handleBulkRecipesPaste = async (e?: React.FormEvent, createMissing = false) => {
    e?.preventDefault();
    if (!recipesPasteText.trim()) return;

    const catalogNames = (ingredients || []).map((item) => String(item?.name || ""));
    const parsed = parseRecipePaste(recipesPasteText, {
      ingredientNames: catalogNames,
      productNames: (productsList || []).map((item) => String(item?.name || "")),
    });
    if (parsed.errors.length > 0) {
      const hint = parsed.singleColumn
        ? " Excel-ээс нүд хуулбал TAB-аар салгагдана."
        : "";
      alert(`Хадгалаагүй. ${parsed.errors.length} мөр засах хэрэгтэй.${hint}`);
      return;
    }
    if (parsed.rows.length === 0) {
      alert("Хадгалаагүй. Оруулах мөр алга.");
      return;
    }
    if (parsed.missingIngredients.length > 0 && !createMissing) {
      alert("Хадгалаагүй. Дутуу түүхий эд байна. Нэрийг засах эсвэл дутуу түүхий эдийг үүсгэнэ үү.");
      return;
    }

    setLoading(true);
    try {
      const known = [...(ingredients || [])];
      if (createMissing && parsed.missingIngredients.length > 0) {
        const toInsert = parsed.missingIngredients.map((name) => {
          const draft = recipeIngDraft[name] || { unit: "гр", price: "" };
          const priceText = String(draft.price || "").trim();
          const unitPrice = priceText ? parseLooseNumber(priceText) : 0;
          return {
            client_id: activeClient,
            name,
            unit: draft.unit || "гр",
            unit_price: unitPrice,
            par_level: 0,
            current_stock: 0,
          };
        });
        const invalidPrice = toInsert.some((row) => !Number.isFinite(row.unit_price) || row.unit_price < 0);
        if (invalidPrice) {
          alert("Хадгалаагүй. Түүхий эдийн үнэ тоо байх ёстой. Хоосон бол 0.");
          return;
        }
        const { data: createdIngs, error: createError } = await supabase
          .from("ingredients")
          .insert(toInsert)
          .select("id, name");
        if (createError || !createdIngs?.length) {
          alert(ingredientSaveError(createError?.message || "Түүхий эд үүссэнгүй."));
          return;
        }
        known.push(...createdIngs);
      }

      const recipesToUpsert: any[] = [];
      for (const row of parsed.rows) {
        const matched = known.find((item) => {
          const name = String(item?.name || "");
          return matchIngredientName(row.ingredientName, [name]) === name;
        });
        if (!matched?.id) {
          alert("Хадгалаагүй. Зарим орц олдсонгүй.");
          return;
        }
        recipesToUpsert.push({
          client_id: activeClient,
          product_name: row.productName,
          ingredient_id: matched.id,
          amount: row.amount,
        });
      }
      const { error } = await supabase.from("recipes").upsert(recipesToUpsert, {
        onConflict: "client_id,product_name,ingredient_id",
      });
      if (error) throw error;

      setRecipesImportSuccess(true);
      setRecipesPasteText("");
      await fetchDatabaseData(activeClient);
      const menuNote = parsed.missingMenus.length
        ? `\nЦэсэнд байхгүй нэр жор дээр нэрээрээ үлдсэн: ${parsed.missingMenus.slice(0, 6).join(", ")}.`
        : "";
      alert(`Нийт ${recipesToUpsert.length} жор хадгалагдлаа.${menuNote}`);
      setTimeout(() => setRecipesImportSuccess(false), 4000);
    } catch (err: any) {
      alert(`Хадгалаагүй. ${err?.message || "Жор хадгалагдсангүй."}`);
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // 5. МЕНЮНИЙ ЗАРАХ ҮНЭ ИМПОРТЛОХ (СИСТЕМ ӨӨРӨӨ АВТОМАТААР АНГИЛНА)
  // =========================================================================

  const handleBulkProductsPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productsPasteText.trim()) return;

    setLoading(true);
    try {
      const rows = productsPasteText.replace(/\r/g, "").trim().split("\n");
      const productsToUpsert: any[] = [];
      // Мөрийг Tab эсвэл 2+ зайгаар салгагч
      const splitRow = (line: string) => {
        const trimmed = line.trim();
        if (trimmed.includes("\t"))
          return trimmed.split("\t").map((c) => c.trim());
        if (/\s{2,}/.test(trimmed))
          return trimmed.split(/\s{2,}/).map((c) => c.trim());
        return [trimmed];
      };
      rows.forEach((row) => {
        if (!row.trim()) return;
        const cols = splitRow(row);
        if (cols.length < 2) {
          alert(
            `Алдаа: Багануудын хооронд заавал TAB эсвэл 2-оос дээш зай (Space) авна уу!\nБуруу мөр: "${row}"`,
          );
          setLoading(false);
          return;
        }
        if (cols.length >= 2) {
          let name = "";
          let price = 0;
          let categoryText = "";
          const isPrice = (v: string) =>
            /\d/.test(v || "") && !isNaN(Number((v || "").replace(/[^0-9.-]/g, "")));

          // Хэрэглэгч 2 багана эсвэл 3 багана хуулсан аль ч тохиолдолд нэр ба үнийг зөв олно:
          // Ангилал заавал биш: 3 багана (Ангилал, Нэр, Үнэ) эсвэл 2 багана (Нэр, Үнэ)
          if (cols.length >= 3 && !isPrice(cols[1]) && isPrice(cols[2])) {
            categoryText = cols[0]?.trim() || "";
            name = cols[1]?.trim() || "";
            price = parseFloat(cols[2]?.replace(/[^0-9.-]/g, "")) || 0;
          } else {
            name = cols[0]?.trim() || "";
            price = parseFloat(cols[1]?.replace(/[^0-9.-]/g, "")) || 0;
          }

          if (
            name &&
            price > 0 &&
            !name.toLowerCase().includes("item") &&
            !name.toLowerCase().includes("нэр")
          ) {
            // СИСТЕМ ӨӨРӨӨ СУРСАН САНАХ ОЙ БА ТОЛЬ БИЧГЭЭРЭЭ 6 АНГИЛАЛД ОНООНО:
            const learned = (learnedCategories || []).find(
              (lc: any) => sanitizeName(lc.product_name) === sanitizeName(name),
            );
            const smartCategory =
              learned?.category ||
              (categoryText ? mapMenuCategoryName(categoryText) : null) ||
              autoCategorizeProduct(name) ||
              "GENERAL";

            productsToUpsert.push({
              client_id: activeClient,
              name: name,
              category: smartCategory, // 100% автомат ангилал!
              selling_price: price,
            });
          }
        }
      });

      // Толь бичиг таниагүй («Бусад» болсон) мөрүүдийг AI-аар дахин ангилна
      const needsAi = productsToUpsert.filter(
        (p) => !p.category || p.category === "GENERAL",
      );
      if (needsAi.length > 0) {
        try {
          const res = await fetch("/api/kiosk-ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "categorize",
              names: needsAi.map((p) => p.name),
            }),
          });
          const aiData = await res.json();
          if (aiData.success && aiData.categories) {
            needsAi.forEach((p) => {
              const detected = aiData.categories[p.name];
              p.category =
                detected && UNIVERSAL_CATEGORIES.some((c) => c.id === detected)
                  ? detected
                  : "GENERAL";
            });
          }
        } catch (err) {
          // AI ажиллахгүй бол «Бусад» хэвээр үлдэнэ
        }
      }

      if (productsToUpsert.length > 0) {
        const { error } = await supabase
          .from("products")
          .upsert(productsToUpsert, { onConflict: "client_id,name" });
        if (error) throw error;
      }

      setProductsImportSuccess(true);
      setProductsPasteText("");
      await fetchDatabaseData(activeClient);
      alert(
        ` Амжилттай! Нийт ${productsToUpsert.length} цэсийг систем автоматаар ухаалгаар ангилж хадгаллаа.`,
      );
      setTimeout(() => setProductsImportSuccess(false), 4000);
    } catch (err: any) {
      alert(`Меню оруулахад алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
  // =========================================================================
  // ГАЛ ТОГООНЫ ХАЯГДАЛ ХУУЛАХ (ОГНООГҮЙ Ч СОНГОСОН САРД ЗӨВ ОРНО)
  // =========================================================================
  const handleBulkKitchenLogsPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kitchenPasteText.trim()) return;

    setLoading(true);
    try {
      const rows = kitchenPasteText.replace(/\r/g, "").trim().split("\n");
      if (rows.length < 1) return;

      const logsToInsert: any[] = [];
      // Огноо байхгүй бол тухайн сонгосон сарын (9-р сарын) огноог авах:
         const todayUb = ubDay(new Date());
      const activeMonthFallback = importFallbackIso(startDate, endDate, todayUb);

      const ingMap = new Map();
      ingredients
        .filter((i) => i.client_id === activeClient)
        .forEach((i) => ingMap.set(cleanNameForMatch(i.name), i));

      // Хэрэв эхний мөр нь толгой мөр (Header) байвал шалгах:
      const firstRowLower = rows[0].toLowerCase();
      const hasHeader =
        firstRowLower.includes("төрөл") ||
        firstRowLower.includes("type") ||
        firstRowLower.includes("бараа") ||
        firstRowLower.includes("item");
      const startIndex = hasHeader ? 1 : 0;

      const splitRow = (line: string) => {
        const trimmed = line.trim();
        if (trimmed.includes("\t"))
          return trimmed.split("\t").map((c) => c.trim());
        if (/\s{2,}/.test(trimmed))
          return trimmed.split(/\s{2,}/).map((c) => c.trim());
        return [trimmed];
      };

      for (let i = startIndex; i < rows.length; i++) {
        const row = rows[i].trim();
        if (!row) continue;
        const cols = splitRow(row).map((c) => c.trim());

        // Хэрэв 1 зай авсан бол (cols.length нь 1 байх тул) анхааруулга өгч зогсоно:
        if (cols.length < 2) {
          alert(
            `Алдаа: Багануудын хооронд заавал TAB эсвэл 2-оос дээш зай (Space) авна уу!\nБуруу мөр: "${row}"`,
          );
          setLoading(false);
          return;
        }

        let dateVal = activeMonthFallback;
        let rawType = "spoilage";
        let ingName = "";
        let qty = 0;
        let note = "";

        // ОГНОО БАЙГАА ЭСЭХИЙГ УХААЛГААР ТАНИХ:
        if (cols[0] && /\d{4}[./-]\d{2}/.test(cols[0])) {
          // 1. Хэрэв 1-р багана нь Огноо бол: [Огноо, Төрөл, Бараа, Хэмжээ, Тайлбар]
          dateVal = parseSafeDate(cols[0], activeMonthFallback);
          rawType = cols[1]?.toLowerCase() || "spoilage";
          ingName = cleanCell(cols[2] || "");
          qty = parseFloat((cols[3] || "0").replace(/[^0-9.-]/g, "")) || 0;
          note = cols[4] || "";
        } else {
          // 2. Хэрэв Огнооны багана БАЙХГҮЙ бол: [Төрөл, Бараа, Хэмжээ, Тайлбар]
          dateVal = activeMonthFallback; //  Сонгогдсон сарын (9-р сарын) огноог өгнө
          rawType = cols[0]?.toLowerCase() || "spoilage";
          ingName = cleanCell(cols[1] || "");
          qty = parseFloat((cols[2] || "0").replace(/[^0-9.-]/g, "")) || 0;
          note = cols[3] || "";
        }

        // Төрлүүдийг системд таниулах:
        let dbType = "spoilage";
        if (
          rawType.includes("staff") ||
          rawType.includes("хоол") ||
          rawType.includes("ажилчдын")
        )
          dbType = "staff_meal";
        else if (
          rawType.includes("test") ||
          rawType.includes("турш") ||
          rawType.includes("амталгаа")
        )
          dbType = "testing";
        else if (rawType.includes("other") || rawType.includes("бусад"))
          dbType = "other";
        else if (
          /асга|алдаа|spill/.test(rawType) &&
          !/мууд/.test(rawType)
        ) {
          dbType = "spoilage";
          if (!/асга|алдаа|spill/.test(note.toLowerCase())) {
            note = note ? `${note} · Асгарсан/Алдаа` : "Асгарсан/Алдаа";
          }
        } else if (
          rawType.includes("spoil") ||
          rawType.includes("хаягдал") ||
          rawType.includes("мууд")
        )
          dbType = "spoilage";

        const matchedIng = ingMap.get(cleanNameForMatch(ingName));
        const currentActor =
          user?.user_metadata?.full_name ||
          user?.email?.split("@")[0] ||
          "Менежер";

        if (matchedIng && qty > 0) {
          logsToInsert.push({
            client_id: activeClient,
            ingredient_id: matchedIng.id,
            quantity: -Math.abs(qty),
            type: dbType,
            notes: note || "Бөөнд хаягдал бүртгэсэн",
            date: dateVal, //  Сонгосон сард заавал багтана!
            worker_name: `${currentActor} (Хаягдал)`,
          });
        }
      }

      if (overwriteKitchen) {
        await supabase
          .from("inventory_logs")
          .delete()
          .eq("client_id", activeClient)
          .in("type", ["spoilage", "staff_meal", "testing", "other"])
          .gte("date", ubDayStartIso(startDate))
          .lte("date", ubDayEndIso(endDate));
      }

      if (logsToInsert.length > 0) {
        const { error } = await supabase
          .from("inventory_logs")
          .insert(logsToInsert);
        if (error) throw error;
      }

      setKitchenImportSuccess(true);
      setKitchenPasteText("");
      setOverwriteKitchen(false);
      await fetchDatabaseData(activeClient);
      alert(
        ` Амжилттай! Нийт ${logsToInsert.length} хаягдал [${startDate.substring(0, 7)}] сард хадгалагдлаа.`,
      );
      setTimeout(() => setKitchenImportSuccess(false), 4000);
    } catch (err: any) {
      alert(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
  // =========================================================================
  // БОСОО ТООЛЛОГО (SMART HEADER & AUTO-DETECT)
  // =========================================================================
  const handleBulkInventoryPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inventoryPasteText.trim()) return;

    setLoading(true);
    try {
      const parsed = parseInventoryCountPaste(inventoryPasteText);
      if (!parsed.ok) {
        alert(
          `Алдаа: Багануудын хооронд заавал TAB эсвэл 2-оос дээш зай (Space) авна уу!\nБуруу мөр: "${parsed.badRow}"`,
        );
        setLoading(false);
        return;
      }

      const ingMap = new Map();
      ingredients
        .filter((i) => i.client_id === activeClient)
        .forEach((i) => {
          ingMap.set(cleanNameForMatch(i.name), i);
          if (i.name.toLowerCase().includes("milk")) ingMap.set("сүү", i);
          if (i.name.toLowerCase().includes("beans")) ingMap.set("кофе", i);
        });

      const countsToInsert: any[] = [];
      const unmatched: string[] = [];
    const targetDay = auditDate || startDate;
      const todayUb = ubDay(new Date());
      const defaultDate =
        auditType === "end"
          ? targetDay >= todayUb
            ? new Date().toISOString()
            : ubDayEndIso(targetDay)
          : ubDayStartIso(targetDay);
      const cleanType = auditType === "start" ? "start" : "end";
      const currentActor =
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Менежер";

      for (const row of parsed.rows) {
        const rowDate = row.explicitDate ? parseSafeDate(row.explicitDate, defaultDate) : defaultDate;
        const matchedIng = ingMap.get(cleanNameForMatch(row.itemName));
        if (matchedIng) {
          countsToInsert.push({
            client_id: activeClient,
            ingredient_id: matchedIng.id,
            quantity: row.qty,
            type: "count",
            notes: `Бөөнөөр Тоолсон Үлдэгдэл (${cleanType})`,
            worker_name: `${currentActor} (Dashboard)`,
            date: rowDate,
          });
        } else unmatched.push(row.itemName);
      }

      if (overwriteAudit) {
        // Зөвхөн энэ импортод орсон түүхий эдийн тооллогыг дарж бичнэ: ingredient_id null Kiosk мөр болон бусад бараа хөндөгдөхгүй.
        const importedIds = [...new Set(countsToInsert.map((r) => r.ingredient_id).filter(Boolean))];
        if (importedIds.length > 0) {
          await supabase
            .from("inventory_logs")
            .delete()
            .eq("client_id", activeClient)
            .eq("type", "count")
            .gte("date", ubDayStartIso(auditDate))
            .lte("date", ubDayEndIso(auditDate))
            .in("ingredient_id", importedIds);
        }
      }

      if (countsToInsert.length > 0) {
        const { error } = await supabase
          .from("inventory_logs")
          .insert(countsToInsert);
        if (error) throw error;
      }

      setInventoryImportSuccess(true);
      setInventoryPasteText("");
      setOverwriteAudit(false);
      await fetchDatabaseData(activeClient);
      alert(inventoryImportMessage(countsToInsert.length, auditDate, unmatched));
      setTimeout(() => setInventoryImportSuccess(false), 4000);
    } catch (err: any) {
      alert(`Алдаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {notice && (
        <div
          role="status"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[200] w-[min(92vw,640px)] rounded-2xl border p-4 shadow-2xl ${
            notice.error
              ? "bg-rose-950 border-rose-800 text-rose-100"
              : "bg-zinc-900 border-zinc-700 text-zinc-100"
          }`}
        >
          <div className="flex items-start gap-3">
            <p className="flex-1 text-sm whitespace-pre-line select-text break-words">{notice.text}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-bold text-zinc-300 hover:text-white shrink-0"
            >
              Хаах
            </button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-6 w-6 text-zinc-200" />
              <h3 className="text-lg font-bold">
                Борлуулалт Импортлох
              </h3>
            </div>
            <button
              type="button"
              onClick={() => openTemplate("sales")}
              className="hover:bg-zinc-700 hover:text-white text-xs font-bold text-zinc-200 bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg cursor-pointer"
            >
              Загвар харах
            </button>
          </div>

          <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
            Google Sheets-ээс <strong>Бүтээгдэхүүн, Тоо ширхэг, Орлого</strong>{" "}
            гэсэн 3 баганыг хуулаад доор шууд хуулж тавина уу.
          </p>

          {salesImportSuccess && (
            <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-4 rounded-xl mb-4 flex items-center gap-2.5">
              <Check className="h-5 w-5" />
              <p className="text-sm font-semibold">Амжилттай импортлогдлоо!</p>
            </div>
          )}

          {/*  БОРЛУУЛАЛТЫН ТӨЛӨВ ХАРУУЛАХ ЦЭВЭРХЭН BADGE */}
  <div className="mb-4 p-3 rounded-xl border text-xs bg-zinc-950/60 border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
  {existingSales.length > 0 ? (
    <>
      <div className="flex items-center gap-2.5">
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 shrink-0" />
        <p className="text-zinc-400 leading-relaxed">
          <span className="font-mono text-zinc-300 font-medium">{startDate} ~ {endDate}</span>
          <span> хооронд нийт </span>
          <button type="button" onClick={() => toggleDetail("sales")} className="font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-2 hover:decoration-zinc-300">{existingSales.length.toLocaleString()} мөр</button>
          <span> борлуулалт </span>
          <span className="font-mono font-medium text-zinc-100">
            ({Math.round(existingSalesRevenue).toLocaleString()} ₮)
          </span>
          <span> бүртгэлтэй байна.</span>
        </p>
      </div>
      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 shrink-0">
        Борлуулалт
      </span>
      {openDetail === "sales" && (
        <div className="w-full">
          {renderDetailTable(
            ["Огноо", "Бүтээгдэхүүн", "Тоо", "Орлого"],
            existingSales.map((r: any) => [
              r.date ? ubDay(r.date) : "—",
              r.product_name || "—",
              fmtNum(r.quantity_sold),
              `${Math.round(Number(r.total_revenue) || 0).toLocaleString()} ₮`,
            ]),
          )}
        </div>
      )}
    </>
  ) : (
    <div className="flex items-center gap-2 text-zinc-500">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-700 shrink-0" />
      <span>{startDate} ~ {endDate} хооронд бүртгэгдсэн борлуулалт алга.</span>
    </div>
  )}
</div>
          <form onSubmit={handleBulkSalesPaste} className="space-y-4">
            <label className="block text-xs text-zinc-400">
              Excel (.xlsx) эсвэл CSV файл
              <input
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="mt-1 block w-full text-xs text-zinc-300"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const buf = await file.arrayBuffer();
                    let csvText: string | null = null;
                    if (/\.csv$/i.test(file.name) || (!/\.xlsx?$/i.test(file.name) && file.type === "text/csv")) {
                      try {
                        csvText = new TextDecoder("utf-8", { fatal: true }).decode(buf);
                      } catch {
                        // Fall back to the spreadsheet reader for other encodings.
                      }
                    }
                    const wb = csvText !== null
                      ? XLSX.read(csvText, { type: "string", raw: true })
                      : XLSX.read(buf, { type: "array", cellNF: true, cellDates: false });
                    const sheet = wb.Sheets[wb.SheetNames[0]];
                    const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
                    for (const [address, value] of Object.entries(sheet)) {
                      if (address.startsWith("!")) continue;
                      const cell = value as XLSX.CellObject;
                      if (cell.t !== "n" || typeof cell.v !== "number" || cell.z == null) continue;
                      const format = typeof cell.z === "number" ? String(XLSX.SSF._table?.[cell.z] || "") : String(cell.z);
                      if (!format || !XLSX.SSF.is_date(format)) continue;
                      if (!/[yd]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]/g, ""))) continue;
                      const parsed = XLSX.SSF.parse_date_code(cell.v, { date1904 });
                      if (!parsed) continue;
                      const day = [String(parsed.y).padStart(4, "0"), String(parsed.m).padStart(2, "0"), String(parsed.d).padStart(2, "0")].join("-");
                      sheet[address] = { t: "s", v: day, w: day };
                    }
                    const tsv = XLSX.utils.sheet_to_csv(sheet, { FS: "\t", dateNF: "yyyy-mm-dd" });
                    setSalesPasteText(tsv);
                    setSalesDatePrompt(null);
                    setSalesFileNote(`Файл уншлаа: ${file.name}. Доорх хүснэгтийг шалгаад оруулна уу.`);
                  } catch {
                    setSalesFileNote("Файлыг уншиж чадсангүй. Excel эсвэл CSV файл сонгоно уу.");
                  }
                }}
              />
            </label>
            {salesFileNote && <p className="text-xs text-zinc-300">{salesFileNote}</p>}
            {salesDatePrompt && !salesDatePrompt.confirmed && salesDatePrompt.key === JSON.stringify([activeClient, salesPasteText, importFallbackIso(startDate, endDate, ubDay(new Date()))]) && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <p className="text-sm text-amber-100">
                  Аль өдрийн борлуулалт вэ? {salesDatePrompt.count} мөрөнд огноо алга эсвэл огноо буруу байна. Эдгээр мөр {ubDay(importFallbackIso(startDate, endDate, ubDay(new Date())))} өдрөөр хадгалагдана.
                </p>
                <button
                  type="button"
                  onClick={() => setSalesDatePrompt({ ...salesDatePrompt, confirmed: true })}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-zinc-950"
                >
                  Энэ огноогоор оруулахыг зөвшөөрөх
                </button>
                <p className="text-xs text-amber-100/80">Зөвшөөрсний дараа дахин оруулна уу.</p>
              </div>
            )}
            <textarea
              rows={8}
              value={salesPasteText}
              onChange={(e) => {
                setSalesPasteText(e.target.value);
                setSalesDatePrompt(null);
                setSalesFileNote("");
              }}
              placeholder="Жишээ:&#10;Кафе латте&#9;34&#10;Тирамису&#9;62"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:border-zinc-700"
            />

            {/* ДАВХАРДЛААС ХАМГААЛАХ OVERWRITE CHECKBOX */}
            {existingSales.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-zinc-300 bg-zinc-800/60 p-2.5 rounded-xl border border-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteSales}
                  onChange={(e) => setOverwriteSales(e.target.checked)}
                  className="rounded border-zinc-700 accent-white"
                />
                <span>
                  Энэ хугацааны ({startDate} - {endDate}){" "}
                  <strong>
                    хуучин борлуулалтыг цэвэрлээд, шинээр дарж оруулах
                  </strong>{" "}
                  (Давхардахаас сэргийлнэ)
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`w-full font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2 ${
                overwriteSales
                  ? "bg-white hover:bg-zinc-200 text-zinc-950"
                  : "bg-white hover:bg-zinc-200 text-zinc-950"
              }`}
            >
              <UploadCloud className="h-4 w-4" />
              {overwriteSales
                ? "Хуучныг Дарж Шинэчлэх"
                : "Орлого Бөөнөөр Оруулах"}
            </button>
          </form>
        </div>

        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-6 w-6 text-zinc-300" />
              <h3 className="text-lg font-bold">
                Татан авалт Импортлох
              </h3>
            </div>
            <button
              type="button"
              onClick={() => openTemplate("purchases")}
              className="hover:bg-zinc-700 hover:text-white text-xs font-bold text-zinc-300 bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg cursor-pointer"
            >
              Загвар харах
            </button>
          </div>
          <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
            Google Sheets-ээс{" "}
            <strong>Барааны нэр, Авсан тоо, Нийт өртөг</strong> гэсэн 3 баганыг
            хуулаад доор шууд хуулж тавина уу.
          </p>

          {purchaseImportSuccess && (
            <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-4 rounded-xl mb-4 flex items-center gap-2.5">
              <Check className="h-5 w-5" />
              <p className="text-sm font-semibold">Амжилттай импортлогдлоо!</p>
            </div>
          )}
<div className="mb-4 p-3 rounded-xl border text-xs bg-zinc-950/60 border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
  {existingPurchases.length > 0 ? (
    <>
      <div className="flex items-center gap-2.5">
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 shrink-0" />
        <p className="text-zinc-400 leading-relaxed">
          <span className="font-mono text-zinc-300 font-medium">{startDate} ~ {endDate}</span>
          <span> хооронд нийт </span>
          <button type="button" onClick={() => toggleDetail("purchases")} className="font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-2 hover:decoration-zinc-300">{existingPurchases.length.toLocaleString()} мөр</button>
          <span> татан авалт </span>
          <span className="font-mono font-medium text-zinc-100">
            ({Math.round(existingPurchasesCost).toLocaleString()} ₮)
          </span>
          <span> бүртгэлтэй байна.</span>
        </p>
      </div>
      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 shrink-0">
        Татан авалт
      </span>
      {openDetail === "purchases" && (
        <div className="w-full">
          {renderDetailTable(
            ["Огноо", "Бараа", "Тоо", "Нийт өртөг"],
            existingPurchases.map((r: any) => [
              r.date ? ubDay(r.date) : "—",
              ingredientName(r.ingredient_id) || r.non_food_item || "—",
              fmtNum(r.quantity),
              `${Math.round(Number(r.total_cost) || 0).toLocaleString()} ₮`,
            ]),
          )}
        </div>
      )}
    </>
  ) : (
    <div className="flex items-center gap-2 text-zinc-500">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-700 shrink-0" />
      <span>{startDate} ~ {endDate} хооронд бүртгэгдсэн татан авалт алга.</span>
    </div>
  )}
</div>
          <form onSubmit={handleBulkPurchasePaste} className="space-y-4">
            <textarea
              rows={8}
              value={purchasePasteText}
              onChange={(e) => setPurchasePasteText(e.target.value)}
              placeholder="Жишээ:&#10;Сүү&#9;10000&#9;58000"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:border-zinc-700"
            />

            {/* OVERWRITE CHECKBOX */}
            {existingPurchases.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-zinc-300 bg-zinc-800/60 p-2.5 rounded-xl border border-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwritePurchases}
                  onChange={(e) => setOverwritePurchases(e.target.checked)}
                  className="rounded border-zinc-700 accent-amber-500"
                />
                <span>
                  Энэ хугацааны хуучин татан авалтыг{" "}
                  <strong>цэвэрлээд, шинээр дарж оруулах</strong>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`w-full font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2 ${
                overwritePurchases
                  ? "bg-white hover:bg-zinc-200 text-zinc-950"
                  : "bg-white hover:bg-zinc-200 text-zinc-950"
              }`}
            >
              <UploadCloud className="h-4 w-4" />
              {overwritePurchases
                ? "Хуучныг дарж шинэчлэхийн өмнө шалгах"
                : "Мөрүүдийг шалгах"}
            </button>
          </form>
          {purchasePreview && (
            <div className="mt-4 p-3 rounded-xl border border-zinc-700 bg-zinc-950/60 space-y-3">
              <p className="text-sm font-bold text-zinc-100">Хадгалахын өмнө мөр бүрийг шалгана уу</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                «Орц» нь агуулах болон өртөгт, «Зардал» нь үйл ажиллагааны зардалд (OPEX) орно.
                «Орц» мөр бүрийг байгаа орцтой холбоно. Ойролцоо нэр урьдчилан сонгогдоно. Шинэ орц зөвхөн «Шинэ орц үүсгэх» гэж сонгож, нэгжээ сонгосон үед үүснэ.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-zinc-400">
                      <th className="px-2 py-1.5 text-left">Бараа</th>
                      <th className="px-2 py-1.5 text-right">Тоо</th>
                      <th className="px-2 py-1.5 text-right">Нийт өртөг</th>
                      <th className="px-2 py-1.5 text-left">Төрөл</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchasePreviewPager.pageItems.map((r: any, i: number) => {
                      const idx = (purchasePreviewPager.page - 1) * 20 + i;
                      const createsNew = r.kind === "ingredient" && r.matchMode === "new";
                      const clientIngs = ingredients.filter((ing: any) => ing.client_id === activeClient);
                      return (
                        <tr key={idx} className="border-t border-zinc-800/70 align-top">
                          <td className="px-2 py-1.5 text-zinc-200">
                            {r.ingName}
                            <span className="block text-[11px] text-zinc-500">{r.guess?.reason || "—"}</span>
                            {createsNew && (
                              <span className="block text-[11px] text-amber-300">Хадгалахад шинэ орц үүснэ</span>
                            )}
                            {r.needsFix && (
                              <span className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                                Тоо уншигдаагүй
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={r.qty || ""}
                                  onChange={(e) => {
                                    const qty = Number(e.target.value);
                                    setPurchasePreview((prev) =>
                                      prev ? prev.map((row, j) => (j === idx ? { ...row, qty: Number.isFinite(qty) ? qty : 0 } : row)) : prev,
                                    );
                                  }}
                                  className="w-20 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                                  aria-label="Тоо"
                                />
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-zinc-300">{r.qty}</td>
                          <td className="px-2 py-1.5 text-right font-mono text-zinc-300">{Math.round(r.totalCost).toLocaleString()} ₮</td>
                          <td className="px-2 py-1.5">
                            <div className="flex gap-1">
                              {(["ingredient", "expense"] as PurchaseKind[]).map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() =>
                                    setPurchasePreview((prev) =>
                                      prev ? prev.map((row, j) => (j === idx ? { ...row, kind: k } : row)) : prev,
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                                    r.kind === k
                                      ? "bg-white text-zinc-950 border-white"
                                      : "bg-zinc-900 text-zinc-300 border-zinc-700"
                                  }`}
                                >
                                  {k === "ingredient" ? "Орц" : "Зардал"}
                                </button>
                              ))}
                            </div>
                            {r.kind !== "ingredient" && r.kind !== "expense" && (
                              <span className="block text-[11px] text-amber-300 mt-1">Сонгоно уу</span>
                            )}
                            {r.kind === "ingredient" && (
                              <div className="mt-1 space-y-1">
                                <select
                                  value={r.matchMode === "new" ? "__new__" : r.matchId || ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setPurchasePreview((prev) =>
                                      prev
                                        ? prev.map((row, j) => {
                                            if (j !== idx) return row;
                                            if (v === "__new__") return { ...row, matchMode: "new", matchId: "", matchName: "" };
                                            const hit = clientIngs.find((ing: any) => ing.id === v);
                                            return { ...row, matchMode: hit ? "existing" : "", matchId: hit ? hit.id : "", matchName: hit ? hit.name : "" };
                                          })
                                        : prev,
                                    );
                                  }}
                                  className="max-w-[12rem] rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                                >
                                  <option value="">Орц сонгох</option>
                                  {clientIngs.map((ing: any) => (
                                    <option key={ing.id} value={ing.id}>{ing.name}</option>
                                  ))}
                                  <option value="__new__">Шинэ орц үүсгэх</option>
                                </select>
                                {r.matchMode === "existing" && r.matchName && (
                                  <span className="block text-[11px] text-zinc-400">Холбосон: {r.matchName}</span>
                                )}
                                {r.matchMode === "new" && (
                                  <select
                                    value={r.newUnit || ""}
                                    onChange={(e) => {
                                      const unit = e.target.value;
                                      setPurchasePreview((prev) =>
                                        prev ? prev.map((row, j) => (j === idx ? { ...row, newUnit: unit } : row)) : prev,
                                      );
                                    }}
                                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                                  >
                                    <option value="">Нэгж сонгох</option>
                                    <option value="ш">ш</option>
                                    <option value="гр">гр</option>
                                    <option value="кг">кг</option>
                                    <option value="мл">мл</option>
                                    <option value="л">л</option>
                                  </select>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={purchasePreviewPager.page}
                totalPages={purchasePreviewPager.totalPages}
                total={purchasePreviewPager.total}
                onPage={purchasePreviewPager.setPage}
              />
              {purchaseSaveNote && <p className="text-xs text-amber-300">{purchaseSaveNote}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPurchasePreview(null)}
                  disabled={loading}
                  className="flex-1 bg-zinc-900 border border-zinc-700 text-zinc-300 font-bold py-2.5 rounded-xl text-sm cursor-pointer"
                >
                  Болих
                </button>
                <button
                  type="button"
                  onClick={savePurchasePreview}
                  disabled={loading || purchasePreview.some((r: any) => r.kind !== "ingredient" && r.kind !== "expense")}
                  className="flex-1 bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-2.5 rounded-xl text-sm cursor-pointer"
                >
                  {overwritePurchases ? "Хуучныг дарж хадгалах" : "Баталж хадгалах"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* БОСОО ТООЛЛОГО ИМПОРТЛОХ КАРТ */}
        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 col-span-1 md:col-span-2">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-6 w-6 text-zinc-300" />
              <h3 className="text-lg font-bold">
                Агуулахын Босоо Тооллого
              </h3>
            </div>
            {/*  ЗАГВАР ХАРАХ ТОВЧ */}
            <button
              type="button"
              onClick={() => openTemplate("audit")}
              className="text-xs font-bold text-zinc-300 hover:bg-zinc-700 hover:text-white bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
            >
              Загвар харах
            </button>
          </div>

          <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
            Excel дээрх <strong>[Барааны нэр] болон [Тоо хэмжээ]</strong> гэсэн
            2 босоо баганыг хуулаад доор тавина уу. Хэвтээ олон багана
            шаардлагагүй.
          </p>

          {inventoryImportSuccess && (
            <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-4 rounded-xl mb-4 flex items-center gap-2.5">
              <Check className="h-5 w-5" />
              <p className="text-sm font-semibold">
                Тооллого амжилттай импортлогдож, үлдэгдлүүд шинэчлэгдлээ!
              </p>
            </div>
          )}

          {/* ОГНОО БА ТӨРӨЛ СОНГОХ (УХААЛАГ КОНТРОЛ) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 bg-zinc-950 p-3 rounded-xl border border-zinc-800">
        <div>
  <label className="block text-xs font-medium text-zinc-400 mb-1.5 uppercase tracking-wider">
    Тооллогын Огноо:
  </label>
  <input
    type="date"
    lang="en-CA"
    value={auditDate}
    onChange={(e) => setAuditDate(e.target.value)}
    className="w-full bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 focus:border-zinc-500 rounded-xl px-3 py-2 text-sm text-zinc-100 font-semibold outline-none transition-colors cursor-pointer [color-scheme:dark]"
  />
  <p className="text-[11px] text-zinc-500 mt-1 font-mono">{auditDate || "YYYY-MM-DD"}</p>
</div>
          <div>
  <label className="block text-xs font-medium text-zinc-500 mb-1.5 uppercase tracking-wider">
    Тооллогын Төрөл
  </label>
  <div className="grid grid-cols-2 gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800/80">
    <button
      type="button"
      onClick={() => setAuditType("start")}
      className={`py-2 px-3 rounded-lg text-xs font-medium transition cursor-pointer ${
        auditType === "start"
          ? "bg-zinc-800 text-zinc-100 border border-zinc-700/60 shadow-sm"
          : "text-zinc-500 hover:text-zinc-300"
      }`}
    >
      Эхний үлдэгдэл
    </button>
    <button
      type="button"
      onClick={() => setAuditType("end")}
      className={`py-2 px-3 rounded-lg text-xs font-medium transition cursor-pointer ${
        auditType === "end"
          ? "bg-zinc-800 text-zinc-100 border border-zinc-700/60 shadow-sm"
          : "text-zinc-500 hover:text-zinc-300"
      }`}
    >
      Эцсийн тооллого
    </button>
  </div>
</div>
          </div>

          <form onSubmit={handleBulkInventoryPaste} className="space-y-4">
            <textarea
              rows={8}
              value={inventoryPasteText}
              onChange={(e) => setInventoryPasteText(e.target.value)}
              placeholder="Жишээ:&#10;Матча нунтаг&#9;41.9&#10;Өндөг&#9;5&#10;Самар сироп&#9;833.9"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:outline-none focus:border-zinc-700 leading-normal"
            />

            {/* OVERWRITE CHECKBOX */}
            <label className="flex items-center gap-2 text-sm text-zinc-300 bg-zinc-800/60 p-2.5 rounded-xl border border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={overwriteAudit}
                onChange={(e) => setOverwriteAudit(e.target.checked)}
                className="rounded border-zinc-700 accent-white"
              />
              <span>
                Сонгосон огнооны ({auditDate}){" "}
                <strong>хуучин тооллогыг цэвэрлээд, шинээр дарж оруулах</strong>
              </span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-xl transition text-sm flex items-center justify-center gap-2 active:scale-95"
            >
              <UploadCloud className="h-4 w-4" />
              Босоо Тооллого Хадгалах
            </button>
          </form>
        </div>

        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 col-span-1 md:col-span-2">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 mb-4">
              <Trash2 className="h-6 w-6 text-rose-400" />
              <h3 className="text-lg font-bold">
                Гал тогооны хаягдал бөөнөөр импортлох
              </h3>
            </div>

            {/*  ЖИШЭЭ ХАРАХ ТОВЧ */}
            <button
              type="button"
              onClick={() => openTemplate("kitchen")}
              className="hover:bg-zinc-700 hover:text-white text-xs font-bold text-zinc-200 hover:text-zinc-300 bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
            >
              Загвар харах
            </button>
          </div>
          <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
            Google Sheets-ээс{" "}
            <strong>Огноо, Төрөл, Бараа, Хэмжээ, Тайлбар</strong> гэсэн 5
            баганыг чирж хуулаад доор шууд хуулж тавина уу.
          </p>

          {kitchenImportSuccess && (
            <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-4 rounded-xl mb-4 flex items-center gap-2.5">
              <Check className="h-5 w-5" />
              <p className="text-sm font-semibold">
                Гал тогооны хаягдлууд амжилттай импортлогдож, үлдэгдлүүд
                хасагдлаа!
              </p>
            </div>
          )}

          {/* STATUS BADGE */}
          <div className="mb-3 p-3 rounded-xl border text-sm font-semibold flex flex-wrap items-center gap-2 bg-zinc-950 border-zinc-800">
            {existingKitchenCount > 0 ? (
              <span className="text-rose-400 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-400 " />
                {" "}
                <strong>
                  {startDate} - {endDate}
                </strong>{" "}
                хооронд нийт{" "}
                <button type="button" onClick={() => toggleDetail("waste")} className="font-bold underline decoration-rose-400/50 underline-offset-2 hover:decoration-rose-300">{existingKitchenCount} удаагийн зардал</button>{" "}
                бүртгэгдсэн байна.
              </span>
            ) : (
              <span className="text-zinc-400 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-zinc-600" />{" "}
                {startDate} - {endDate} хооронд хаягдал бүртгэгдээгүй байна.
              </span>
            )}
            {openDetail === "waste" && existingKitchenCount > 0 && (
              <div className="w-full font-normal">
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                  {["spoilage", "staff_meal", "testing", "other"].map((t) => {
                    const rows = existingKitchenLogs.filter((r: any) => r.type === t);
                    const value = rows.reduce((sum: number, r: any) => {
                      const stored = Math.abs(Number(r.total_cost) || 0);
                      if (stored > 0) return sum + stored;
                      const price = Number(ingredients.find((i: any) => i.id === r.ingredient_id)?.unit_price) || 0;
                      return sum + Math.abs(Number(r.quantity) || 0) * price;
                    }, 0);
                    return (
                      <span key={t} className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 font-mono">
                        {WASTE_TYPE_LABEL[t]}: {rows.length} удаа · {value > 0 ? `${Math.round(value).toLocaleString()} ₮` : "—"}
                      </span>
                    );
                  })}
                </div>
                {renderDetailTable(
                  ["Огноо", "Төрөл", "Бараа", "Хэмжээ", "Тайлбар", "Эх сурвалж", "Ажилтан"],
                  existingKitchenLogs.map((r: any) => {
                    const src = wasteSource(r);
                    return [
                      r.date ? ubDay(r.date) : "—",
                      WASTE_TYPE_LABEL[r.type] || r.type || "—",
                      ingredientName(r.ingredient_id) || r.non_food_item || "—",
                      fmtNum(Math.abs(Number(r.quantity) || 0)),
                      r.notes || "—",
                      src.source,
                      src.staff,
                    ];
                  }),
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleBulkKitchenLogsPaste} className="space-y-4">
            <textarea
              rows={6}
              value={kitchenPasteText}
              onChange={(e) => setKitchenPasteText(e.target.value)}
              placeholder="Жишээ:&#10;2026-06-04&#9;хаягдал&#9;Цөцгийн крем&#9;500&#9;Асгарч муудсан"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:outline-none focus:border-rose-500 leading-normal"
            />

            {/* OVERWRITE CHECKBOX */}
            {existingKitchenCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-zinc-300 bg-zinc-800/60 p-2.5 rounded-xl border border-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteKitchen}
                  onChange={(e) => setOverwriteKitchen(e.target.checked)}
                  className="rounded border-zinc-700 accent-amber-500"
                />
                <span>
                  Энэ хугацааны хуучин хаягдлыг{" "}
                  <strong>цэвэрлээд, шинээр дарж оруулах</strong>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/20 py-3 rounded-xl transition text-sm flex items-center justify-center gap-2"
            >
              <UploadCloud className="h-4 w-4" />
              Хаягдал Бөөнөөр Шивэх
            </button>
          </form>
        </div>

        {userRole === "owner" && (
          <>
            <div
              id="ingredient-bulk-import"
              className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 scroll-mt-4"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 mb-2">
                  <FileSpreadsheet className="h-6 w-6 text-zinc-200" />
                  <h3 className="text-lg font-bold">
                    1. Түүхий эд, Үнэ бөөнөөр оруулах
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={downloadIngredientTemplate}
                    className="text-xs font-bold text-zinc-200 hover:bg-zinc-700 hover:text-white bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    Загвар татах
                  </button>
                  <button
                    type="button"
                    onClick={() => openTemplate("ingredients")}
                    className="text-xs font-bold text-zinc-200 hover:bg-zinc-700 hover:text-white bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    Загвар харах
                  </button>
                </div>
              </div>
              <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
                Excel-ээс{" "}
                <strong>
                  Барааны нэр, Нэгж (мл, гр, ш, кг, л, порц), Нэгжийн үнэ, Хэвийн нөөц
                </strong>{" "}
                гэсэн 4 баганыг хуулаад доор тавина уу. Таслалтай бутархай (5,8)
                уншина. Ижил нэр байвал үнэ, нэгж, нөөц шинэчлэгдэнэ. Жор болон
                хаягдал энд орохгүй. CSV файл шууд оруулахгүй.
              </p>

              {ingredientsImportSuccess && (
                <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-3 rounded-xl mb-4 text-sm font-bold">
                  Түүхий эд, үнийн мэдээлэл амжилттай хадгалагдлаа!
                </div>
              )}

              <form onSubmit={handleBulkIngredientsPaste} className="space-y-4">
                <textarea
                  rows={6}
                  value={ingredientsPasteText}
                  onChange={(e) => setIngredientsPasteText(e.target.value)}
                  placeholder="Жишээ:&#10;Сүү&#9;мл&#9;5.8&#9;20000&#10;Кофе үр&#9;гр&#9;85&#9;5000"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:outline-none focus:border-zinc-700"
                />
                {ingredientsPasteText.trim() && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 space-y-1">
                    <p>
                      Бэлэн мөр: {ingredientPreview.items.length}.{" "}
                      {ingredientPreview.errors.length > 0
                        ? `Алдаатай мөр: ${ingredientPreview.errors.length}. Алдаатай мөр байгаа тул бүгдийг хадгалахгүй.`
                        : "Алдаагүй. Хадгалахад бүгд хамт орно."}
                    </p>
                    {ingredientPreview.errors.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-rose-200">
                        {ingredientPreview.errors.slice(0, 12).map((err, index) => (
                          <li key={`${index}-${err}`}>{err}</li>
                        ))}
                      </ul>
                    )}
                    {ingredientPreview.errors.length > 12 && (
                      <p>Бусад {ingredientPreview.errors.length - 12} мөр дээр мөн алдаа байна.</p>
                    )}
                    {ingredientPreview.singleColumn && ingredientPreview.errors.length > 0 && (
                      <p>Excel-ээс нүд хуулбал TAB-аар салгагдана. Таслалаар тусгаарласан CSV танихгүй.</p>
                    )}
                    {ingredientPreview.errors.length === 0 && ingredientPreviewNotes && (
                      <p className="whitespace-pre-line">{ingredientPreviewNotes}</p>
                    )}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2"
                >
                  <UploadCloud className="h-4 w-4" />
                  Түүхий эдүүд хадгалах
                </button>
              </form>
            </div>

            {/* 2. RECIPE / ТЕХНОЛОГИЙН КАРТ SETUP BOX */}
            <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 mb-2">
                  <FileSpreadsheet className="h-6 w-6 text-zinc-300" />
                  <h3 className="text-lg font-bold">
                    2. Технологийн карт (Жор) бөөнөөр оруулах
                  </h3>
                </div>
                {/*  ЖИШЭЭ ХАРАХ ТОВЧ */}
                <button
                  type="button"
                  onClick={() => openTemplate("recipes")}
                  className="hover:bg-zinc-700 hover:text-white text-xs font-bold text-zinc-200 hover:text-zinc-300 bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                >
                  Загвар харах
                </button>
              </div>
              <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
                Excel-ээс{" "}
                <strong>Бүтээгдэхүүн, Орцын нэр, Орцын хэмжээ</strong>{" "}
                гэсэн 3 баганыг хуулаад доор тавина уу. Хэмжээ 1,5 гэж бичсэн ч 1.5 гэж уншина.
                Байхгүй түүхий эд өөрөө үүсэхгүй.
              </p>

              {recipesImportSuccess && (
                <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-3 rounded-xl mb-4 text-sm font-bold">
                  Бүх бүтээгдэхүүний жор амжилттай бүртгэгдлээ!
                </div>
              )}

              <form onSubmit={handleBulkRecipesPaste} className="space-y-4">
                <textarea
                  rows={6}
                  value={recipesPasteText}
                  onChange={(e) => setRecipesPasteText(e.target.value)}
                  placeholder="Жишээ:&#10;Кафе латте&#9;Сүү&#9;200&#10;Кафе латте&#9;Кофе үр&#9;16&#10;Тахианы сэндвич&#9;Бяслаг&#9;1"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:outline-none focus:border-zinc-800"
                />
                {recipesPasteText.trim() && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 space-y-2">
                    <p>
                      Бэлэн мөр: {recipePreview.rows.length}.{" "}
                      {recipePreview.errors.length > 0
                        ? `Алдаатай мөр: ${recipePreview.errors.length}. Алдаатай мөр байгаа тул бүгдийг хадгалахгүй.`
                        : "Алдаагүй."}
                    </p>
                    {recipePreview.errors.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-rose-200">
                        {recipePreview.errors.slice(0, 12).map((err, index) => (
                          <li key={`${index}-${err}`}>{err}</li>
                        ))}
                      </ul>
                    )}
                    {recipePreview.errors.length > 12 && (
                      <p>Бусад {recipePreview.errors.length - 12} мөр дээр мөн алдаа байна.</p>
                    )}
                    {recipePreview.missingIngredients.length > 0 && (
                      <div className="space-y-2">
                        <p>Энэ түүхий эд байхгүй: {recipePreview.missingIngredients.join(", ")}.</p>
                        <p>Үнэ хоосон бол 0 гэж хадгалагдана. Дараа нь засна уу. Дутуу түүхий эдийг үүсгэх товч эдгээрийг үүсгээд жорыг хамт хадгална.</p>
                        <div className="space-y-2">
                          {missingPager.pageItems.map((name) => {
                            const draft = recipeIngDraft[name] || { unit: "гр", price: "" };
                            return (
                              <div key={name} className="grid grid-cols-[1fr_88px_96px] gap-2 items-center">
                                <span className="truncate">{name}</span>
                                <select
                                  value={draft.unit}
                                  onChange={(event) =>
                                    setRecipeIngDraft((prev) => ({
                                      ...prev,
                                      [name]: { ...draft, unit: event.target.value },
                                    }))
                                  }
                                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white"
                                >
                                  <option value="гр">гр</option>
                                  <option value="мл">мл</option>
                                  <option value="ш">ш</option>
                                  <option value="кг">кг</option>
                                  <option value="л">л</option>
                                  <option value="порц">порц</option>
                                </select>
                                <input
                                  value={draft.price}
                                  onChange={(event) =>
                                    setRecipeIngDraft((prev) => ({
                                      ...prev,
                                      [name]: { ...draft, price: event.target.value },
                                    }))
                                  }
                                  placeholder="Үнэ, хоосон бол 0"
                                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white"
                                />
                              </div>
                            );
                          })}
                          <Pagination page={missingPager.page} totalPages={missingPager.totalPages} total={missingPager.total} onPage={missingPager.setPage} unit="түүхий эд" />
                        </div>
                      </div>
                    )}
                    {recipePreview.duplicateKeys.length > 0 && (
                      <p>Ижил жор давхардсан, сүүлийн мөр үлдэнэ: {recipePreview.duplicateKeys.slice(0, 6).join(", ")}.</p>
                    )}
                    {recipePreview.missingMenus.length > 0 && (
                      <p>
                        Цэсэнд байхгүй нэр, жор нэрээр хадгалагдана: {recipePreview.missingMenus.slice(0, 6).join(", ")}.
                      </p>
                    )}
                  </div>
                )}
                {recipePreview.missingIngredients.length > 0 && recipePreview.errors.length === 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleBulkRecipesPaste(undefined, true)}
                    className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-bold py-3 rounded-xl transition text-sm"
                  >
                    Дутуу түүхий эдийг үүсгэх
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2"
                >
                  <UploadCloud className="h-4 w-4" />
                  Жор бөөнөөр хадгалах
                </button>
              </form>
            </div>

            <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 mb-8">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 mb-2">
                  <Coffee className="h-6 w-6 text-zinc-200" />
                  <h3 className="text-lg font-bold">
                    Меню / Цэс бөөнөөр оруулах
                  </h3>
                </div>

                {/*  ЖИШЭЭ ХАРАХ ТОВЧ */}
                <button
                  type="button"
                  onClick={() => openTemplate("products")}
                  className="hover:bg-zinc-700 hover:text-white text-xs font-bold text-zinc-200 hover:text-zinc-300 bg-zinc-800/60 border border-zinc-700/20 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                >
                  Загвар харах
                </button>
              </div>
              <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
                Excel эсвэл Google Sheets-ээс{" "}
                <strong>
                  Бүтээгдэхүүний нэр, Зарах үнэ
                </strong>{" "}
                гэсэн 2 баганыг хуулаад доор буулгана уу. Эхэнд нь{" "}
                <strong>Ангилал</strong> багана нэмж болно (заавал биш).
              </p>

              {productsImportSuccess && (
                <div className="bg-zinc-800/60 border border-zinc-700/20 text-zinc-200 p-3 rounded-xl mb-4 text-sm font-bold">
                  Бүх цэсний зарах үнэ амжилттай хадгалагдлаа!
                </div>
              )}

              <form onSubmit={handleBulkProductsPaste} className="space-y-4">
                <textarea
                  rows={5}
                  value={productsPasteText}
                  onChange={(e) => setProductsPasteText(e.target.value)}
                  placeholder="Жишээ:&#10;Тахианы сэндвич&#9;8900&#10;СЭНДВИЧ&#9;Тахианы сэндвич&#9;8900&#10;ХҮЙТЭН КОФЕ&#9;Американо /мөстэй/&#9;8500&#10;ХҮЙТЭН КОФЕ&#9;Кафе латте /мөстэй/&#9;9500"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-sm text-zinc-300 font-mono focus:outline-none focus:border-zinc-700"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2"
                >
                  <UploadCloud className="h-4 w-4" />
                  Цэсний үнийг хадгалах
                </button>
              </form>
            </div>
          </>
        )}

        {/* БҮХ 7 ТӨРЛИЙН EXCEL ЖИШЭЭ ХАРУУЛАХ ПОПАП ЦОНХ (MODAL) */}
        {templateNotice && (
          <div className="fixed top-4 left-1/2 z-[210] -translate-x-1/2 bg-zinc-800 border border-zinc-600 text-white text-sm font-bold px-4 py-2 rounded-xl shadow-xl">
            {templateNotice}
          </div>
        )}
        {activeSampleModal && (
          <div
            className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setActiveSampleModal(null)}
          >
            <div
              className="bg-zinc-900 border border-zinc-700 rounded-3xl p-6 max-w-2xl w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Толгой хэсэг */}
              <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  Excel / Sheets-ээс хуулах албан ёсны загвар
                </h3>
                <button
                  onClick={() => setActiveSampleModal(null)}
                  className="text-zinc-400 hover:text-white text-sm font-bold bg-zinc-800 px-3 py-1.5 rounded-lg cursor-pointer transition hover:bg-zinc-700"
                >
                  Хаах
                </button>
              </div>

              <p className="text-sm text-zinc-400">
                Та Excel эсвэл Google Sheets дээрх багануудаа{" "}
                <code className="bg-zinc-950 px-1.5 py-0.5 rounded text-zinc-200">
                  Ctrl+C
                </code>{" "}
                хийж хуулаад, талбарт{" "}
                <code className="bg-zinc-950 px-1.5 py-0.5 rounded text-zinc-200">
                  Ctrl+V
                </code>{" "}
                дарж оруулна.
              </p>

              {/* ========================================================================= */}
              {/* 1. БОРЛУУЛАЛТ (SALES) ЗАГВАР */}
              {/* ========================================================================= */}
              {activeSampleModal === "sales" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-4 bg-zinc-950 p-2.5 font-black text-zinc-200 border-b border-zinc-800">
                      <span>1. Бүтээгдэхүүн</span>
                      <span>2. Тоо ширхэг</span>
                      <span>3. Нийт орлого (₮)</span>
                      <span>4. Огноо</span>
                    </div>
                    <div className="grid grid-cols-4 p-2.5 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Кафе латте</span>
                      <span>30</span>
                      <span>285000</span>
                      <span>2026-09-15</span>
                    </div>
                    <div className="grid grid-cols-4 p-2.5 bg-zinc-900 text-zinc-300">
                      <span>Американо</span>
                      <span>20</span>
                      <span>160000</span>
                      <span>2026-09-15</span>
                    </div>
                  </div>

                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 text-xs text-zinc-400 space-y-1">
                    <p>
                      <strong className="text-zinc-200">Санамж:</strong>
                    </p>
                    <p>
                      • Баганын дараалал ямар ч байсан систем толгой мөрөөрөө
                      өөрөө танина.
                    </p>
                    <p>
                      • Огноо байхгүй бол хадгалахаас өмнө аль өдрийн борлуулалт болохыг асууна.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "Бүтээгдэхүүн\tТоо ширхэг\tНийт орлого\tОгноо\nКафе латте\t30\t285000\t2026-09-15\nАмерикано\t20\t160000\t2026-09-15",
                      );
                      alert(
                        "Борлуулалтын загвар хуулагдлаа! Одоо талбартаа Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-800 hover:bg-white/30 text-zinc-200 border border-zinc-800 py-2.5 rounded-xl text-sm font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Борлуулалтын загвар хуулах
                  </button>
                </div>
              )}

              {/* ========================================================================= */}
              {/* 2. ТАТАН АВАЛТ (PURCHASES) ЗАГВАР */}
              {/* ========================================================================= */}
              {activeSampleModal === "purchases" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-4 bg-zinc-950 p-2.5 font-black text-zinc-300 border-b border-zinc-800">
                      <span>1. Барааны нэр</span>
                      <span>2. Тоо хэмжээ</span>
                      <span>3. Нийт өртөг (₮)</span>
                      <span>4. Огноо</span>
                    </div>
                    <div className="grid grid-cols-4 p-2.5 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Сүү</span>
                      <span>5000</span>
                      <span>27500</span>
                      <span>2026-09-15</span>
                    </div>
                    <div className="grid grid-cols-4 p-2.5 bg-zinc-900 text-zinc-300">
                      <span>Кофе үр</span>
                      <span>1000</span>
                      <span>85000</span>
                      <span>2026-09-15</span>
                    </div>
                  </div>

                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 text-xs text-zinc-400 space-y-1">
                    <p>
                      <strong className="text-zinc-200">Санамж:</strong>
                    </p>
                    <p>
                      • Хүнсний түүхий эдээс гадна сальфетка, аяга, угаалгын
                      саван зэрэг OPEX зардлуудыг хамт хуулж болно.
                    </p>
                    <p>
                      • Хэрэв Огноо баганыг бичилгүй орхивол систем сонгогдсон
                      сарын ({startDate.substring(0, 7)}) огноог өөрөө
                      автоматаар өгнө.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "Барааны нэр\tТоо хэмжээ\tНийт өртөг\tОгноо\nСүү\t5000\t27500\t2026-09-15\nКофе үр\t1000\t85000\t2026-09-15",
                      );
                      alert(
                        "Татан авалтын загвар хуулагдлаа! Одоо талбартаа Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-200/20 hover:bg-zinc-200/30 text-zinc-300 border border-zinc-800 py-2.5 rounded-xl text-sm font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Татан авалтын загвар хуулах
                  </button>
                </div>
              )}

              {/* ========================================================================= */}
              {/* 3. АГУУЛАХЫН ТОЛЛОГО (HORIZONTAL INVENTORY AUDIT) ЗАГВАР */}
              {/* ========================================================================= */}
              {activeSampleModal === "audit" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-2 bg-zinc-950 p-2.5 font-black text-zinc-300 border-b border-zinc-800">
                      <span>1. Барааны нэр</span>
                      <span>2. Тоо хэмжээ</span>
                    </div>
                    <div className="grid grid-cols-2 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Матча нунтаг</span>
                      <span>41.9</span>
                    </div>
                    <div className="grid grid-cols-2 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Өндөг</span>
                      <span>5</span>
                    </div>
                    <div className="grid grid-cols-2 p-2 bg-zinc-900 text-zinc-300">
                      <span>Самар сироп</span>
                      <span>833.9</span>
                    </div>
                  </div>

                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 text-xs text-zinc-400 space-y-1">
                    <p>
                      <strong className="text-zinc-200">Заавар:</strong>
                    </p>
                    <p>
                      • Дээрх огноо сонгогчоос <strong>Огноо</strong> болон{" "}
                      <strong>Эхний/Эцсийн</strong> үлдэгдлээ сонгоно.
                    </p>
                    <p>
                      • Excel дээрх 2 баганаа шууд хуулаад талбарт Ctrl+V хийнэ.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      // Толгой мөртэйгөө хамт хуулагдана:
                      navigator.clipboard.writeText(
                        "Барааны нэр\tТоо хэмжээ\nМатча нунтаг\t41.9\nӨндөг\t5\nСамар сироп\t833.9\nСүү\t352.4",
                      );
                      alert(
                        "Босоо тооллогын загвар (Толгой мөртэй) хуулагдлаа! Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-800/60 hover:bg-teal-500/30 text-zinc-300 border border-zinc-700/30 py-2.5 rounded-xl text-sm font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Босоо тооллогын загвар хуулах
                  </button>
                </div>
              )}
              {/* ========================================================================= */}
              {/* 4. ГАЛ ТОГООНЫ ХАЯГДАЛ (KITCHEN LOGS - "OTHER" ОРСОН) ЗАГВАР */}
              {/* ========================================================================= */}
              {activeSampleModal === "kitchen" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-xs text-center">
                    <div className="grid grid-cols-5 bg-zinc-950 p-2 font-black text-rose-400 border-b border-zinc-800">
                      <span>1. Огноо</span>
                      <span>2. Төрөл</span>
                      <span>3. Барааны нэр</span>
                      <span>4. Хэмжээ</span>
                      <span>5. Тайлбар</span>
                    </div>
                    <div className="grid grid-cols-5 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>2026-09-15</span>
                      <span className="text-rose-400 font-bold">spoilage</span>
                      <span>Сүү</span>
                      <span>1000</span>
                      <span>Өглөө асгарсан</span>
                    </div>
                    <div className="grid grid-cols-5 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>2026-09-15</span>
                      <span className="text-zinc-300 font-bold">
                        staff_meal
                      </span>
                      <span>Өндөг</span>
                      <span>2</span>
                      <span>Ажилтны хоолонд</span>
                    </div>
                    <div className="grid grid-cols-5 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>2026-09-15</span>
                      <span className="text-zinc-300 font-bold">testing</span>
                      <span>Кофе үр</span>
                      <span>50</span>
                      <span>Кофены амталгаа</span>
                    </div>
                    <div className="grid grid-cols-5 p-2 bg-zinc-900 text-zinc-300">
                      <span>2026-09-15</span>
                      <span className="text-zinc-300 font-bold">other</span>
                      <span>Талх</span>
                      <span>1</span>
                      <span>Үзүүлэнгийн тавиурт тавьсан</span>
                    </div>
                  </div>

                  {/* БҮХ 4 ТӨРЛИЙН САНХҮҮГИЙН НАРИЙН ТАЙЛБАР */}
                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 text-xs text-zinc-300 space-y-1.5">
                    <p className="font-bold text-white">
                      Төрлийн сонголт ба санхүүгийн ялгаа:
                    </p>
                    <p>
                      •{" "}
                      <code className="text-rose-400 font-bold">spoilage</code>{" "}
                      (эсвэл <code className="text-rose-400">муудсан</code>
                      ): Хоолны хаягдал → COGS-д үлдэнэ.
                    </p>
                    <p>
                      •{" "}
                      <code className="text-zinc-300 font-bold">
                        staff_meal
                      </code>{" "}
                      (эсвэл <code className="text-zinc-300">хоол</code>):
                      Ажилтны хоол.
                    </p>
                    <p>
                      • <code className="text-zinc-300 font-bold">testing</code>{" "}
                      (эсвэл <code className="text-zinc-300">туршилт</code>):
                      Туршилт, шинэ цэс.
                    </p>
                    <p>
                      • <code className="text-zinc-300 font-bold">other</code>{" "}
                      (эсвэл <code className="text-zinc-300">бусад</code>):
                      Дотоод хэрэгцээ (үзүүлэн, сургалт г.м).
                    </p>
                    <p className="text-xs text-zinc-500 pt-1">
                      *(Хэрэв Огноо баганыг бичилгүй 4 баганаар хуулбал систем
                      сонгосон сарын огноог өөрөө автоматаар өгнө).*
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "Огноо\tТөрөл\tБарааны нэр\tХэмжээ\tТайлбар\n2026-09-15\tspoilage\tСүү\t1000\tӨглөө асгарсан\n2026-09-15\tstaff_meal\tӨндөг\t2\tАжилтны хоолонд\n2026-09-15\ttesting\tКофе үр\t50\tКофены амталгаа\n2026-09-15\tother\tТалх\t1\tҮзүүлэнгийн тавиурт тавьсан",
                      );
                      alert(
                        "Гал тогооны хаягдлын загвар (Бүх 4 төрөлтэйгөө) хуулагдлаа! Одоо талбартаа Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 py-2.5 rounded-xl text-sm font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Хаягдлын загвар хуулах
                  </button>
                </div>
              )}

              {/* 5. ТҮҮХИЙ ЭД & ҮНЭ (INGREDIENTS CATALOG) */}
              {activeSampleModal === "ingredients" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-4 bg-zinc-950 p-2 font-black text-zinc-200 border-b border-zinc-800">
                      <span>1. Нэр</span>
                      <span>2. Нэгж (мл/гр/ш)</span>
                      <span>3. Нэгжийн үнэ (₮)</span>
                      <span>4. Хэвийн нөөц</span>
                    </div>
                    <div className="grid grid-cols-4 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Сүү</span>
                      <span>мл</span>
                      <span>5.8</span>
                      <span>20000</span>
                    </div>
                    <div className="grid grid-cols-4 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Кофе үр</span>
                      <span>гр</span>
                      <span>85</span>
                      <span>5000</span>
                    </div>
                    <div className="grid grid-cols-4 p-2 bg-zinc-900 text-zinc-300">
                      <span>Өндөг</span>
                      <span>ш</span>
                      <span>500</span>
                      <span>30</span>
                    </div>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Нэгж: мл, гр, ш, кг, л, порц. ml болон gram гэж бичсэн ч мл, гр болно. Үнэ 5,8 гэж бичсэн ч 5.8 гэж уншина.
                  </p>
                  <button
                    type="button"
                    onClick={downloadIngredientTemplate}
                    className="w-full bg-white hover:bg-zinc-200 text-zinc-950 py-2 rounded-xl text-sm font-bold transition"
                  >
                    Загвар татах
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "Барааны нэр\tНэгж\tНэгжийн үнэ\tХэвийн нөөц\nСүү\tмл\t5.8\t20000\nКофе үр\tгр\t85\t5000\nӨндөг\tш\t500\t30",
                      );
                      alert(
                        "Жишээ хуулагдлаа. Талбарт Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-800 hover:bg-white/30 text-zinc-200 border border-zinc-800 py-2 rounded-xl text-sm font-bold transition"
                  >
                    Жишээ хуулах
                  </button>
                </div>
              )}

              {/* 6. ТЕХНОЛОГИЙН КАРТ БУЮУ ЖОР (RECIPES) */}
              {activeSampleModal === "recipes" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-3 bg-zinc-950 p-2 font-black text-zinc-300 border-b border-zinc-800">
                      <span>1. Бүтээгдэхүүн</span>
                      <span>2. Орцын нэр</span>
                      <span>3. Орцын хэмжээ</span>
                    </div>
                    <div className="grid grid-cols-3 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>Кафе латте</span>
                      <span>Сүү</span>
                      <span>200</span>
                    </div>
                    <div className="grid grid-cols-3 p-2 bg-zinc-900 text-zinc-300">
                      <span>Кафе латте</span>
                      <span>Кофе үр</span>
                      <span>16</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "Кафе латте\tСүү\t200\nКафе латте\tКофе үр\t16\nТахианы сэндвич\tБяслаг\t1",
                      );
                      alert(
                        "Жишээ хуулагдлаа! Та талбартаа Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-800/60 hover:bg-white/30 text-zinc-300 border border-zinc-800/30 py-2 rounded-xl text-sm font-bold transition"
                  >
                    Жишээ хуулах
                  </button>
                </div>
              )}

              {/* 7. МЕНЮ БА ЗАРАХ ҮНЭ (PRODUCTS MENU) */}
              {activeSampleModal === "products" && (
                <div className="space-y-3">
                  <div className="border border-zinc-800 rounded-xl overflow-hidden font-mono text-sm text-center">
                    <div className="grid grid-cols-3 bg-zinc-950 p-2 font-black text-zinc-300 border-b border-zinc-800">
                      <span>1. Ангилал (заавал биш)</span>
                      <span>2. Бүтээгдэхүүний нэр</span>
                      <span>3. Зарах үнэ (₮)</span>
                    </div>
                    <div className="grid grid-cols-3 p-2 bg-zinc-900 text-zinc-300 border-b border-zinc-800">
                      <span>COFFEE</span>
                      <span>Кафе латте</span>
                      <span>9500</span>
                    </div>
                    <div className="grid grid-cols-3 p-2 bg-zinc-900 text-zinc-300">
                      <span>СЭНДВИЧ</span>
                      <span>Тахианы сэндвич</span>
                      <span>12500</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        "COFFEE\tКафе латте\t9500\nCOFFEE\tАмерикано\t8000\nСЭНДВИЧ\tТахианы сэндвич\t12500",
                      );
                      alert(
                        "Жишээ хуулагдлаа! Та талбартаа Ctrl+V дарж тавина уу.",
                      );
                    }}
                    className="w-full bg-zinc-800/60 hover:bg-teal-500/30 text-zinc-300 border border-zinc-700/30 py-2 rounded-xl text-sm font-bold transition"
                  >
                    Жишээ хуулах
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
