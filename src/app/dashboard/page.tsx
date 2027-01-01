"use client";

import React, { useState, useEffect, useRef, startTransition } from "react";
import { supabase } from "../../lib/supabase";
import { detectRangeMode, monthEndDay, monthStartDay, ubDay, ubDayEndIso, ubDayStartIso, type RangeMode } from "../../lib/ubDate";
import { displayAnalytics, rangeKey, shouldApplyAnalytics } from "../../lib/analyticsRange";
import { readDashboardRangeStorage, writeDashboardRangeStorage } from "../../lib/dashboardRangeStore";
import { roleLabel } from "../../lib/roleLabel";
import ErrorActions from "../../components/ErrorActions";
import LogEditModal, { LOG_EDIT_FIELD_LABELS, logEditValue } from "../../features/inventory/LogEditModal";
import { newRowId } from "@/lib/saveQueue";
import { displaySourceNote, logTypeLabel, staffDisplayName, wasteFeedDetail } from "../../lib/shiftCycle";
import { planLabel } from "../../lib/planLabel";
import { SignedImg } from "../../components/shared/SignedImg";
import Link from "next/link";
// @ts-ignore
import * as XLSX from "xlsx";

import {
  TrendingUp,
  Trash2,
  DollarSign,
  Activity,
  AlertTriangle,
  Database,
  Coffee,
  CupSoda,
  Utensils,
  Croissant,
  Package,
  Archive,
  Layers3,
  Save,
  Check,
  FileSpreadsheet,
  UploadCloud,
  Bot,
  ShieldAlert,
  Download,
  Camera,
  ExternalLink,
  Search,
  LayoutDashboard,
  CheckSquare,
  LogOut,
  Smartphone,
  Settings,
  PanelLeftClose,
  Menu,
  ChevronDown,
  ChevronUp,
  TerminalSquare,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useRouter } from "next/navigation";
import GettingStarted from "@/features/onboarding/GettingStarted";
import HelpPanel, { type HelpItem } from "../../components/HelpPanel";
import ShiftStatusCard from "../../components/ShiftStatusCard";
import ShiftAccountabilityCard from "../../components/ShiftAccountabilityCard";

// Таб нэг удаа нээгдсэний дараа DOM-д үлдэж, нуугдаж харагдана: өөр таб руу ороод буцахад бичсэн зүйл хэвээр байна.
// key={activeClient}-ээр кафе солиход шинээр үүснэ, тиймээс бичсэн зүйл өөр кафе руу дамжихгүй.
function KeepAliveTab({
  active,
  className = "",
  children,
}: {
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (!active && !visited) return null;
  return (
    <div className={active ? className || undefined : "hidden"} aria-hidden={active ? undefined : true}>
      {children}
    </div>
  );
}

const DASHBOARD_HELP: HelpItem[] = [
  { q: "Эхний тохиргоо хэрхэн хийх вэ?", a: "Самбарын дээд талын «Эхлэх алхмууд»-ыг дарааллаар нь дагана: 1) үнэтэй түүхий эд нэмэх, 2) цэс ба жор оруулах, 3) борлуулалт оруулж (ПОС импорт эсвэл Z тайлангаас гараар), нэрсийг цэстэй холбох (борлуулалт орох хүртэл заавал биш), 4) ажилтан нэмэх, 5) таблет холбох, 6) анхны тооллого хийх, 7) хүсвэл тогтмол зардал нэмэх. Алхам бүр дээр «Нээх» дарахад холбогдох хуудас нээгдэнэ. «Дараа нь» дарвал хэсэг нуугдана, заавал хийх алхмууд дуусахад өөрөө алга болно." },
  { q: "Түүхий эд ба жор", a: "Тохиргоо хэсгийн «Түүхий эд» дээр бараагаа нэмнэ. «Жор» дээр цэс бүрд хэдий хэмжээний түүхий эд орохыг бичнэ. Жор байгаа цэс зарагдахад түүхий эд автоматаар хасагдаж, өртөг тооцогдоно." },
  { q: "ПОС нэр холбох, шар жагсаалт", a: "ПОС-оос орж ирсэн нэр цэстэй таарахгүй бол «Менюний үнэ» хэсэгт шар жагсаалтаар гарна. «Сольж нэгтгэх» нь бичиг алдсан нэрийг одоо байгаа цэстэй холбоно. «+ Шинэ цэс үүсгэх» нь шинэ цэс болгож жор бичүүлнэ." },
  { q: "Зөрүү ба өртөг, Санхүү яагаад түгжигдэх вэ?", a: "Зарагдсан цэсэнд жор байхгүй бол өртөг буруу гарна. Тиймээс Санхүү түр түгжигдэж, «Жоргүй цэсийг холбох» товч гарна. Тухайн цэсэнд жор бичих эсвэл нэрийг нь холбоход түгжээ автоматаар арилна. Зөрүү гэдэг нь жороор гарах ёстой хэмжээ болон бодит тооллогын зөрүү юм." },
  { q: "Төхөөрөмж ба ажилтан", a: "Тохиргоо хэсгийн «Гал тогооны таблет» дээр 6 оронтой код үүсгээд таблет дээр оруулж холбоно. Ажилтныг мөн Тохиргооноос нэмнэ, ажилтан таблет дээр нэр болон PIN кодоор ээлжиндээ орно." },
];
import {
  autoCategorizeProduct,
  evaluateSaleItem,
  sanitizeName,
  transliterate,
} from "../../lib/autoReconcile";
import { sameDrinkSize } from "@/lib/drinkSize";
import FinanceTab from "@/features/finance/FinanceTab";
import InventoryTab from "@/features/inventory/InventoryTab";
import OwnerWasteForm from "@/features/inventory/OwnerWasteForm";
import OwnerExpenseForm from "@/features/inventory/OwnerExpenseForm";
import { AutoPilotChange } from "@/types/dashboard";
import ImportTab from "@/features/imports/ImportTab";
import TasksTab from "@/features/tasks/TasksTab";
import MissingZSalesNotice from "@/components/MissingZSalesNotice";
import NoCountAlertBanner from "@/components/NoCountAlertBanner";
import SettingsTab from "@/features/settings/SettingsTab";
import OwnerKioskDialog, { type OwnerKioskNotice } from "@/features/kiosk/OwnerKioskDialog";
import { isLeftoverWorker } from "@/lib/leftoverWorker";
import AlertsPanel from "@/features/alerts/AlertsPanel";
import AiCfoChat from "@/features/ai-cfo/AiCfoChat";
import CheckoutModal from "@/components/shared/CheckoutModal";
import { Pagination } from "@/components/shared/ListSearch";
import { CatchupReturnBar } from "@/features/finance/ReportCatchup";
import { getCatchupReturn, setCatchupReturn } from "@/features/finance/catchupReturn";

export function OperlinkLogo({
  className = "h-8 w-8",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* 1. Brilliant White: Adds a microscopic sheen so the solid shapes look premium, not flat */}
        <linearGradient id="pureWhite" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="50%" stopColor="#f4f4f5" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>

        {/* 2. Optical Fade for the Diagonal Line: Brightest in the center, tapering off perfectly to the tips like a laser beam */}
        <linearGradient
          id="laserLine"
          x1="78"
          y1="434"
          x2="434"
          y2="78"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="30%" stopColor="#ffffff" stopOpacity="0.6" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="70%" stopColor="#ffffff" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.05" />
        </linearGradient>

        {/* 3. Optical Ring: Gives the outer circle a dynamic, glass-like reflection instead of a flat dull gray */}
        <linearGradient
          id="glassRing"
          x1="0"
          y1="0"
          x2="512"
          y2="512"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.3" />
        </linearGradient>
      </defs>

      {/* --- EXACT ORIGINAL SHAPES --- */}

      {/* Outer Circle */}
      <circle
        cx="256"
        cy="256"
        r="214"
        stroke="url(#glassRing)"
        strokeWidth="2"
      />

      {/* Thick Arcs */}
      <path
        d="M 286.9 351.1 A 100 100 0 0 1 160.9 225.1"
        stroke="url(#pureWhite)"
        strokeWidth="28"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M 225.1 160.9 A 100 100 0 0 1 351.1 286.9"
        stroke="url(#pureWhite)"
        strokeWidth="28"
        strokeLinecap="round"
        fill="none"
      />

      {/* Diagonal Line */}
      <line
        x1="78"
        y1="434"
        x2="434"
        y2="78"
        stroke="url(#laserLine)"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Center Dot */}
      <circle cx="256" cy="256" r="7" fill="#ffffff" />
    </svg>
  );
}

function getLocalDateStr(d: Date = new Date()): string {
  return ubDay(d);
}
function cleanString(str: string) {
  return String(str || "")
    .replace(/[\u00a0\s]+/g, " ")
    .trim();
}

// Үгсийн төстэй байдлыг (Fuzzy match) шалгах функц:
function getSimilarity(s1: string, s2: string): number {
  let longer = (s1 || "").toLowerCase().trim();
  let shorter = (s2 || "").toLowerCase().trim();
  if (longer.length < shorter.length) {
    let temp = longer;
    longer = shorter;
    shorter = temp;
  }
  let longerLength = longer.length;
  if (longerLength === 0) return 1.0;
  let costs: number[] = [];
  for (let i = 0; i <= longer.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= shorter.length; j++) {
      if (i === 0) costs[j] = j;
      else if (j > 0) {
        let newValue = costs[j - 1];
        if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) {
          newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
        }
        costs[j - 1] = lastValue;
        lastValue = newValue;
      }
    }
    if (i > 0) costs[shorter.length] = lastValue;
  }
  return (
    (longerLength - costs[shorter.length]) / parseFloat(longerLength.toString())
  );
}

// =====================================================================
// УНИВЕРСАЛ SKELETON ENGINE (Ачаалж байх үед датаг орлох ухаалаг дүрс)
// =====================================================================

// 1. Тоон үзүүлэлтүүд (Мөнгө, Хувь) харуулах компонент
function LiveMetric({
  isLive,
  isReady,
  liveValue,
  demoValue,
  type = "money", // "money" | "text"
  skeletonClass = "h-8 w-24",
}: {
  isLive: boolean;
  isReady: boolean;
  liveValue: any;
  demoValue: any;
  type?: "money" | "text";
  skeletonClass?: string;
}) {
  // Demo горим
  if (!isLive) {
    return (
      <>
        {type === "money"
          ? `${Math.round(demoValue).toLocaleString()}₮`
          : demoValue}
      </>
    );
  }
  // Live горим боловч дата ирээгүй үед (Skeleton лугших)
  if (!isReady) {
    return (
      <span
        className={`inline-block bg-zinc-800  rounded-md align-middle ${skeletonClass}`}
      />
    );
  }
  // Live дата ирсэн үед
  return (
    <>
      {type === "money"
        ? `${Math.round(liveValue).toLocaleString()}₮`
        : liveValue}
    </>
  );
}

// 2. Жагсаалт (Top Waste гэх мэт) ачаалж байх үеийн Skeleton
function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="border-b border-zinc-800 pb-4 last:border-0">
          <div className="flex justify-between items-center mb-2">
            <div className="h-4 w-32 bg-zinc-800/80  rounded"></div>
            <div className="h-4 w-20 bg-zinc-800/80  rounded"></div>
          </div>
          <div className="h-3 w-48 bg-zinc-800/60  rounded"></div>
        </div>
      ))}
    </div>
  );
}

function StarterAiLock({ onUpgrade }: { onUpgrade: () => void }) {
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/kiosk-ai", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${data.session?.access_token || ""}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "owner_chat_gate" }),
      });
      const json = await res.json().catch(() => null);
      if (cancelled) return;
      if (typeof json?.message === "string" && json.message) setMessage(json.message);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <div className="flex flex-col items-center justify-center h-[75vh] bg-zinc-900/40 rounded-3xl border border-zinc-800 p-6 text-center">
      <div className="bg-zinc-800/60 p-4 rounded-full mb-4"><Bot className="h-10 w-10 text-zinc-300" /></div>
      <p className="text-sm text-zinc-100 max-w-md mb-3 font-bold">{loading ? "Ачаалж байна…" : message || "—"}</p>
      <p className="text-sm text-zinc-200 max-w-md mb-6">
        Танай бизнесийн бүх датанд суурилсан AI шинжээч. Борлуулалт, орцын өртөг, цэвэр ашгаа гүнзгийрүүлэн шинжлүүлж, шууд асуулт асуух боломжтой
      </p>
      <button
        onClick={onUpgrade}
        className="bg-white hover:bg-zinc-200 text-zinc-950 px-5 py-2.5 rounded-xl font-bold text-xs transition active:scale-95 cursor-pointer shadow-sm"
      >
        Багц ахиулах
      </button>
    </div>
  );
}

const LOG_PAGE = 10;

function Home() {
  //  add session checking state
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [noCafe, setNoCafe] = useState(false);
  const [tenantInfo, setTenantInfo] = useState<{
    isExpired: boolean;
    isTrial: boolean;
    plan: string;
    daysLeft: number;
    endDate: string | null;
    formattedEndDate: string;
  } | null>(null);
  const [userClient, setUserClient] = useState<string>("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Navigation State
  const [activeTab, setActiveTab] = useState<
    | "dashboard"
    | "operations"
    | "sales"
    | "inventory"
    | "import"
    | "tasks"
    | "settings"
    | "ai_cfo"
    | "alerts"
  >("dashboard");
    useEffect(() => {
if (typeof window !== "undefined" && window.innerWidth < 768) {
setIsSidebarOpen(false);
}
}, [activeTab]);
  const [importFocus, setImportFocus] = useState<null | "ingredients">(null);
  const [tabFromUrlReady, setTabFromUrlReady] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!tabFromUrlReady) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === activeTab) return;
    url.searchParams.set("tab", activeTab);
    window.history.replaceState(window.history.state, "", url.toString());
  }, [activeTab, tabFromUrlReady]);
  // 2. Динамик Тохиргооны State-үүд
  const [fixedAssets, setFixedAssets] = useState<any[]>([]);
  const [fixedOpexList, setFixedOpexList] = useState<any[]>([]);
  const [initialCash, setInitialCash] = useState("0");
  const [initialBank, setInitialBank] = useState("0");
  const [taxMode, setTaxMode] = useState("auto");


  const [userRole, setUserRole] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [shifts, setShifts] = useState<any[]>([]);
  const [activeClient, setActiveClient] = useState<string>("");
  const [showHelp, setShowHelp] = useState(false);
  const [tasks, setTasks] = useState<any[]>([]);

const [startDate, setStartDate] = useState(() => monthStartDay(ubDay(new Date())));
  const [endDate, setEndDate] = useState(() => monthEndDay(ubDay(new Date())));

  const [rangeMode, setRangeMode] = useState<RangeMode>("month");
  // localStorage-ийг effect-д уншина (SSR/hydration зөрөхгүй).
  const [rangeReady, setRangeReady] = useState(false);

  const [workerSearchQuery, setWorkerSearchQuery] = useState("");
  const [logPageState, setLogPageState] = useState<{ page: number; key: string }>({ page: 1, key: "" });
  const activityLogKey = startDate + "|" + endDate + "|" + workerSearchQuery.trim().toLowerCase() + "|" + activeClient;
  const activityLogFiltered = (logs: any[]) => {
    const q = workerSearchQuery.trim().toLowerCase();
    return (logs || []).filter((log) => {
      const logDate = log.date ? ubDay(log.date) : "";
      const dateMatch = logDate >= startDate && logDate <= endDate;
      const workerMatch = !q || String(log.worker_name || "Үл мэдэгдэх").toLowerCase().includes(q);
      return dateMatch && workerMatch && log.client_id === activeClient;
    });
  };
  const activityLogPage = (logs: any[]) => {
    const totalPages = Math.max(1, Math.ceil(activityLogFiltered(logs).length / LOG_PAGE));
    const wanted = logPageState.key === activityLogKey ? logPageState.page : 1;
    return Math.min(Math.max(1, wanted), totalPages);
  };
  // Database States
  const [ingredients, setIngredients] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<any[]>([]);
  const [salesLogs, setSalesLogs] = useState<any[]>([]);
  const [liveAnalytics, setLiveAnalytics] = useState<any>(null);
  const [liveAnalyticsKey, setLiveAnalyticsKey] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedImageModal, setSelectedImageModal] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [signedEvidenceUrl, setSignedEvidenceUrl] = useState("");
  useEffect(() => {
    setSignedEvidenceUrl("");
  }, [selectedImageModal?.url]);
 const [upsellFeature, setUpsellFeature] = useState<string | null>(null);

  const [kioskLogoUrl, setKioskLogoUrl] = useState<string | null>(null);
  // Form States
  const [selectedIngredientId, setSelectedIngredientId] = useState("");
  const [logType, setLogType] = useState("spoilage");
  const [logQty, setLogQty] = useState("");
  const [logNote, setLogNote] = useState("");
  const [isNonFood, setIsNonFood] = useState(false); // FIXED: Tracks if it is a non-food OPEX purchase
  const [nonFoodName, setNonFoodName] = useState(""); // FIXED: Stores non-food item name


  const [logCost, setLogCost] = useState(""); // NEW: Holds the total purchase cost
  const [workersList, setWorkersList] = useState<any[]>([]);
  // Эзнийг оролцуулсан бүх профайл: эзний өөрийн ээлжид дуусах цаг асуухгүй.
  const [payProfiles, setPayProfiles] = useState<any[]>([]);
  const [companyRoles, setCompanyRoles] = useState<any[]>([]);

  const [myPin, setMyPin] = useState("");
  const [myPinNotice, setMyPinNotice] = useState<{ text: string; error: boolean } | null>(null);

  const [showWasteGuideModal, setShowWasteGuideModal] = useState(false);
  // 1. Давхардлыг арилгаж, хуучныг цэвэрлэх 4 төлөв
  const [overwriteSales, setOverwriteSales] = useState(false);


  // ОРЧУУЛГЫН ХЯНАЛТЫН СТЭЙТҮҮД (Dashboard)
  const [translationsCache, setTranslationsCache] = useState<
    Record<string, string>
  >({});
  const [editingTranslation, setEditingTranslation] = useState<{
    original: string;
    text: string;
  } | null>(null);
  // Шинээр 1 бараа / цэс / жор нэмэх Modal State-үүд
  const [showAddIngModal, setShowAddIngModal] = useState(false);
  const [learnedMenus, setLearnedMenus] = useState<any[]>([]);
  const [learnedCategories, setLearnedCategories] = useState<any[]>([]);
  const [newIngForm, setNewIngForm] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
  });

  // Төлбөрийн цонхны State-үүд:
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [checkoutInitialPlan, setCheckoutInitialPlan] =
    useState("starter");
  const [checkoutInitialCycle, setCheckoutInitialCycle] = useState("monthly");
  const [userPhone, setUserPhone] = useState("");
  const [showUpgradeSuccess, setShowUpgradeSuccess] = useState(false);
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

  // 6 АНГИЛЛЫН АНХДАГЧ ГЛОБАЛ МАРЖИН
  const DEFAULT_GLOBAL_MARGINS: Record<string, number> = {
    HOT_BEVERAGE: 65,
    COLD_BEVERAGE: 78,
    FOOD_PREP: 68,
    BAKERY_DESSERT: 75,
    RETAIL_FMCG: 50,
    GENERAL: 70,
  };

  const [categoryMargins, setCategoryMargins] = useState<
    Record<string, number>
  >(DEFAULT_GLOBAL_MARGINS);
  const [customMarginPrices, setCustomMarginPrices] = useState<
    Record<string, number>
  >({});

  // Хүснэгт дээр эможитой пайз харуулах туслах функц:
  const renderCategoryBadge = (catId: string) => {
    const found =
      UNIVERSAL_CATEGORIES.find((c) => c.id === catId) ||
      UNIVERSAL_CATEGORIES[5];
    return (
      <span
        className={`px-2.5 py-1 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 shadow-sm ${found.color}`}
      >
        <span>{found.icon}</span>
        <span>{found.name.replace(/^[^\s]+\s/, "")}</span>
      </span>
    );
  };

  const [showAddProdModal, setShowAddProdModal] = useState(false);
  const [newProdForm, setNewProdForm] = useState({
    name: "",
    category: "COFFEE",
    price: "",
  });

  const [showAddRecipeModal, setShowAddRecipeModal] = useState(false);

  // Recipe Builder-ийн State:
  const [recipeBuilder, setRecipeBuilder] = useState<{
    product_name: string;
    category: string;
    selling_price: string;
    items: Array<{ ingredient_id: string; amount: string }>;
  }>({
    product_name: "",
    category: "COFFEE",
    selling_price: "",
    items: [{ ingredient_id: "", amount: "" }],
  });

  const [editingIngredient, setEditingIngredient] = useState<any | null>(null);
  const [addIngToRecipeProduct, setAddIngToRecipeProduct] = useState<
    string | null
  >(null);
  const [quickIngId, setQuickIngId] = useState("");
  const [quickIngAmount, setQuickIngAmount] = useState("");
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  // ХҮСНЭГТ ДОТРОО ШУУД НЭМЭХ БА ЗАСАХ STATE-ҮҮД (ЦОНХГҮЙ)
  const [productsList, setProductsList] = useState<any[]>([]);
  const [catalogTab, setCatalogTab] = useState<
    "ingredients" | "products" | "recipes"
  >("ingredients");
  const [openAddNonce, setOpenAddNonce] = useState(0);
  const [openRecipeNonce, setOpenRecipeNonce] = useState(0);
  const [focusTablet, setFocusTablet] = useState(false);
  const [ingSearch, setIngSearch] = useState("");
  const [menuSearch, setMenuSearch] = useState("");
  const [recipeSearch, setRecipeSearch] = useState("");

  // 1. Түүхий эд: Хүснэгт дотор шинэ мөр нэмэх & мөр засах
  const [isAddingIngRow, setIsAddingIngRow] = useState(false);
  const [newIngDraft, setNewIngDraft] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
  });
  const [editingIngId, setEditingIngId] = useState<string | null>(null);
  const [editingIngDraft, setEditingIngDraft] = useState({
    name: "",
    unit: "гр",
    price: "",
    par: "0",
  });

  // 2. Меню: Хүснэгт дотор шинэ мөр нэмэх & мөр засах
  const [isAddingProdRow, setIsAddingProdRow] = useState(false);
  const [newProdDraft, setNewProdDraft] = useState({
    name: "",
    category: "COFFEE",
    price: "",
  });
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editingProdDraft, setEditingProdDraft] = useState({
    name: "",
    category: "COFFEE",
    price: "",
  });

  // 3. Жор: Санамсаргүй өөрчлөгдөхөөс хамгаалах ноорог тоо & Инлайн орц нэмэх
  const [recipeDrafts, setRecipeDrafts] = useState<{
    [recipeId: string]: string;
  }>({});
  const [inlineAddRecipeProduct, setInlineAddRecipeProduct] = useState<
    string | null
  >(null);
  const [inlineRecipeDraft, setInlineRecipeDraft] = useState({
    ingredient_id: "",
    amount: "",
  });

  const aliasMap: Record<string, string> = {};

  // 0.001 СЕКУНДЭД ШАЛГАХ ХЭТ ХУРДАН ХУВИЛБАР (CPU ХӨЛДӨХГҮЙ)

  const unmappedSales = React.useMemo(() => {
    // Бүх нэрсийг санах ойд (Set) 1 удаа бэлтгэх (O(1) хурд)
    const knownSet = new Set<string>();

    productsList.forEach((p: any) => {
      const clean = cleanString(p.name).toLowerCase();
      knownSet.add(clean);
      knownSet.add(sanitizeName(clean));
      // Крилл үсгийг латин болгож санах ойд нэмэх (Салями сэндвич == salami sendvich)
      if (typeof transliterate === "function")
        knownSet.add(transliterate(clean));
    });

    // САНАХ ОЙ: learned_menus дээр сурсан БҮХ товчлолуудыг шалгах!
    (learnedMenus || []).forEach((lm: any) => {
      if (lm.pos_name) {
        const cleanPos = cleanString(lm.pos_name).toLowerCase();
        knownSet.add(cleanPos);
        knownSet.add(sanitizeName(cleanPos));
        if (typeof transliterate === "function") {
          knownSet.add(transliterate(cleanPos).replace(/\s+/g, ""));
        }
      }
    });

    Object.entries(aliasMap).forEach(([k, v]) => {
      knownSet.add(k.toLowerCase());
      knownSet.add(v.toLowerCase());
    });

    const missingItems: any[] = [];
    const seen = new Set<string>();

    salesLogs
      .filter((s: any) => s.client_id === activeClient)
      .forEach((s: any) => {
        const rawName = cleanString(s.product_name);
        const pNameLower = rawName.toLowerCase();
        const pClean = sanitizeName(pNameLower);
        const pTrans =
          typeof transliterate === "function"
            ? transliterate(pNameLower)
            : pNameLower;

        // 300 сая биш, 0.00001 миллисекундэд шууд шалгана:
        const isKnown =
          knownSet.has(pNameLower) ||
          knownSet.has(pClean) ||
          knownSet.has(pTrans);

        if (!isKnown && !seen.has(pNameLower)) {
          seen.add(pNameLower);
          const calculatedPrice =
            s.quantity_sold > 0
              ? Math.round(s.total_revenue / s.quantity_sold)
              : 0;
          missingItems.push({
            name: s.product_name,
            soldCount: s.quantity_sold,
            unitPrice: calculatedPrice,
          });
        }
      });

    return missingItems;
  }, [salesLogs, productsList, activeClient, learnedMenus]);
  // ШАР САНУУЛГА ДЭЭР СОНГОСОН ЖОРЫГ НАЙДВАРТАЙ ХАДГАЛАХ СТЭЙТ:
  const [mergeSelections, setMergeSelections] = useState<
    Record<string, string>
  >({});
  // БҮХ ЦЭСНИЙ ЖОРТОЙ ЭСЭХИЙГ 0.001ms-Д УРЬДЧИЛАН БОДОХ (CPU ГАЦАХГҮЙ)
  const productRecipeStatus = React.useMemo(() => {
    const map = new Map<string, { count: number }>();

    // Бэлэн жоруудын нэрийг 1 удаа бэлтгэх
    const recipeGroups = new Map<string, any[]>();
    recipes.forEach((r: any) => {
      const clean = cleanString(r.product_name).toLowerCase();
      if (!recipeGroups.has(clean)) recipeGroups.set(clean, []);
      recipeGroups.get(clean)!.push(r);
    });

    // Бүх цэсийг хурдан шалгаж Map дотор хадгалах
    productsList.forEach((prod: any) => {
      const pClean = cleanString(prod.name).toLowerCase();
      const pTrans =
        typeof transliterate === "function"
          ? transliterate(pClean).replace(/\s+/g, "")
          : pClean;

      // 1. Яг адил нэртэй жор байна уу?
      if (recipeGroups.has(pClean)) {
        map.set(prod.id, { count: recipeGroups.get(pClean)!.length });
        return;
      }

      // 2. Алиас эсвэл Крилл-Латин (Салями сэндвич == Salami Sandwich) таарч байна уу?
      let matchedCount = 0;
      for (const [rName, rItems] of recipeGroups.entries()) {
        const rTrans =
          typeof transliterate === "function"
            ? transliterate(rName).replace(/\s+/g, "")
            : rName;
        if (
          rName === aliasMap[pClean] ||
          rTrans === pTrans ||
          (getSimilarity(rTrans, pTrans) >= 0.7 && sameDrinkSize(pClean, rName)) ||
          (pClean.includes("салями") && rName.includes("salami"))
        ) {
          matchedCount = rItems.length;
          break;
        }
      }

      map.set(prod.id, { count: matchedCount });
    });

    return map;
  }, [recipes, productsList, activeClient]);

  // Түүхий эдийн үнийн өсөлтийн дохио (% бодох):
  const priceSpikeAlerts = React.useMemo(() => {
    const alerts: any[] = [];
    const seenIngs = new Set<string>();

 const currentPurchases = inventoryLogs.filter((l: any) => {
      if (
        l.client_id !== activeClient ||
        l.type !== "purchase" ||
        !l.ingredient_id ||
        !l.date
      )
        return false;
      const d = ubDay(l.date);
      return d >= startDate && d <= endDate;
    });

    currentPurchases.forEach((p: any) => {
      const ing = ingredients.find((i: any) => i.id === p.ingredient_id);
      if (!ing || !p.quantity || !p.total_cost) return;

      const newUnitP = Math.round(
        parseFloat(p.total_cost) / parseFloat(p.quantity),
      );
      const oldUnitP = parseFloat(ing.unit_price) || 0;

      // Хэрэв үнэ 3%-иас дээш өссөн бол:
      if (oldUnitP > 0 && newUnitP > oldUnitP * 1.03 && !seenIngs.has(ing.id)) {
        seenIngs.add(ing.id);
        const pct = Math.round(((newUnitP - oldUnitP) / oldUnitP) * 100);
        alerts.push({
          id: ing.id,
          name: ing.name,
          oldPrice: oldUnitP,
          newPrice: newUnitP,
          percent: pct,
          unit: ing.unit,
        });
      }
    });

    return alerts;
  }, [inventoryLogs, ingredients, activeClient, startDate, endDate]);
  // Шинэ жор инлайнаар үүсгэх төлөвүүд
  const [isCreatingRecipeCard, setIsCreatingRecipeCard] = useState(false);
  const [newRecipeNameDraft, setNewRecipeNameDraft] = useState("");
  const [newRecipePriceDraft, setNewRecipePriceDraft] = useState("");
  const [newRecipeItemsDraft, setNewRecipeItemsDraft] = useState<
    Array<{ ingredient_id: string; amount: string }>
  >([]);
  const [draftRecipeIngId, setDraftRecipeIngId] = useState("");
  const [draftRecipeIngAmt, setDraftRecipeIngAmt] = useState("");

  const [autoPilotActivity, setAutoPilotActivity] = useState<{
    totalSales: number;
    changes: AutoPilotChange[];
  } | null>(null);

  const [showChangesModal, setShowChangesModal] = useState(false);

  // 1-CLICK ЗӨВ БУЦААХ (UNDO) ФУНКЦ
  const handleSingleUndo = async (changeId: string) => {
    if (!autoPilotActivity) return;
    const targetChange = autoPilotActivity.changes.find(
      (c) => c.id === changeId,
    );
    if (!targetChange || targetChange.reverted) return;

    setLoading(true);

    try {
      if (targetChange.type === "NEW_PRODUCT") {
        await supabase
          .from("products")
          .delete()
          .eq("client_id", activeClient)
          .or(
            `id.eq.${targetChange.productId},name.eq.${targetChange.productName}`,
          );

        setProductsList((prev) =>
          prev.filter(
            (p) =>
              p.id !== targetChange.productId &&
              p.name !== targetChange.productName,
          ),
        );
      } else {
        // Нэр ба үнийг хуучин Меню дээр байсан хэвэнд нь буцааж UPDATE хийнэ:
        await supabase
          .from("products")
          .update({
            name: targetChange.oldName,
            selling_price: targetChange.oldPrice,
            category: targetChange.oldCategory,
          })
          .eq("id", targetChange.productId);

        // Жорон дээрх нэрийг хуучин нэр рүү нь буцаана:
        await supabase
          .from("recipes")
          .update({ product_name: targetChange.oldName })
          .eq("client_id", activeClient)
          .ilike("product_name", targetChange.newName);

        // Local state-ийг шинэчлэх:
        setProductsList((prev) =>
          prev.map((p) =>
            p.id === targetChange.productId
              ? {
                  ...p,
                  name: targetChange.oldName,
                  selling_price: targetChange.oldPrice,
                  category: targetChange.oldCategory,
                }
              : p,
          ),
        );
      }

      // Төлөвийг буцаагдсан болгох:
      setAutoPilotActivity((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          changes: prev.changes.map((c) =>
            c.id === changeId ? { ...c, reverted: true } : c,
          ),
        };
      });

      alert(
        `"${targetChange.newName}" амжилттай буцаж "${targetChange.oldName}" (${targetChange.oldPrice.toLocaleString()}₮) боллоо!`,
      );
    } catch (err: any) {
      setErrorToast(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };
  // Kiosk түгжээний State-үүд:

  const [isKioskLocked, setIsKioskLocked] = useState(false);

  useEffect(() => {
    fetch("/api/dashboard/lock", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (data?.locked) setIsKioskLocked(true);
      })
      .catch(() => {});
  }, []);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [myDevice, setMyDevice] = useState(false);
  const [unlockError, setUnlockError] = useState("");
  // Эзний хуучин бичлэгийн засвар ба өөрчлөлтийн түүх.
  const [logEdits, setLogEdits] = useState<Record<string, any[]>>({});
  const [editingLog, setEditingLog] = useState<any | null>(null);
  const [historyLogId, setHistoryLogId] = useState<string | null>(null);
  // Алдааны мэдэгдэл (alert-ийн оронд): хуулах товч + Messenger.
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  // ЗӨВХӨН ТУХАЙН ХАРИЛЦАГЧИЙН (activeClient) ЖОРЫГ ТАТАХ
  const handleExportRecipeBackup = () => {
    // Өөр салбарын жор хутгалдахаас хамгаалж activeClient-ээр нарийн шүүнэ
    const clientRecipes = recipes.filter(
      (r: any) =>
        cleanString(r.client_id).toLowerCase() ===
        cleanString(activeClient).toLowerCase(),
    );
    const clientProducts = productsList.filter(
      (p: any) =>
        cleanString(p.client_id).toLowerCase() ===
        cleanString(activeClient).toLowerCase(),
    );

    const backupData = {
      tenant_client_id: activeClient,
      exported_at: new Date().toISOString(),
      total_products: clientProducts.length,
      total_recipe_items: clientRecipes.length,
      products: clientProducts,
      recipes: clientRecipes,
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Operlink_Recipes_${activeClient.replace(/\s+/g, "_")}_${getLocalDateStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // EXCEL РҮҮ МЕНЮ БА ЖОРЫГ ТАТАЖ АВАХ ФУНКЦ
  const handleExportToExcel = () => {
    // 1. Меню (Products) өгөгдлийг бэлтгэх
    const menuData = productsList
      .filter((p: any) => p.client_id === activeClient)
      .map((p: any) => ({
        "Ангилал (Category)": p.category || "General",
        "Бүтээгдэхүүний нэр (Product Name)": p.name,
        "Зарах үнэ ₮ (Selling Price)": parseFloat(p.selling_price) || 0,
      }));

    // 2. Жор (Recipes) өгөгдлийг бэлтгэх
    const recipeData = recipes
      .filter((r: any) => r.client_id === activeClient)
      .map((r: any) => {
        const ing = ingredients.find((i: any) => i.id === r.ingredient_id);
        return {
          "Бүтээгдэхүүний нэр (Product Name)": r.product_name,
          "Орцын нэр (Ingredient)": ing?.name || "Unknown",
          "Хэмжээ (Amount)": parseFloat(r.amount) || 0,
          "Нэгж (Unit)": ing?.unit || "",
        };
      });

    // 3. Excel Workbook үүсгэх
    const wb = XLSX.utils.book_new();

    // 4. Меню хуудсыг үүсгэж хавсаргах
    const wsMenu = XLSX.utils.json_to_sheet(menuData);
    XLSX.utils.book_append_sheet(wb, wsMenu, "Меню_Үнэ");

    // 5. Жор хуудсыг үүсгэж хавсаргах
    const wsRecipes = XLSX.utils.json_to_sheet(recipeData);
    XLSX.utils.book_append_sheet(wb, wsRecipes, "Технологийн_Карт");

    // 6. Файлыг татаж авах
    const fileName = `Menu_Recipes_${activeClient.replace(/\s+/g, "_")}_${getLocalDateStr()}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };
  // JSON НӨӨЦ ФАЙЛЫГ УНШИХ & СОНГОЖ СЭРГЭЭХ СТЭЙТҮҮД
  const [jsonBackupModal, setJsonBackupModal] = useState<{
    fileData: any;
    recipesByProduct: Record<string, any[]>;
  } | null>(null);

  // 1. Компьютерээс .json файл сонгож унших
  const handleJsonFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (!data.recipes || !Array.isArray(data.recipes)) {
          setErrorToast("Алдаа: Энэ файл дотор жорын мэдээлэл олдсонгүй!");
          return;
        }

        // Жорыг бүтээгдэхүүн тус бүрээр нь бүлэглэх (Сонгож сэргээхэд зориулж)
        const grouped: Record<string, any[]> = {};
        data.recipes.forEach((r: any) => {
          const pName = r.product_name;
          if (!grouped[pName]) grouped[pName] = [];
          grouped[pName].push(r);
        });

        setJsonBackupModal({
          fileData: data,
          recipesByProduct: grouped,
        });
      } catch (err) {
        setErrorToast("JSON файл уншихад алдаа гарлаа!");
      }
    };
    reader.readAsText(file);
    e.target.value = ""; // Reset
  };

  // 2. БҮХ ЖОРЫГ НЭГ ДОР СЭРГЭЭХ
  const handleRestoreAllFromJson = async () => {
    if (!jsonBackupModal) return;
    if (
      !confirm(
        `Нөөц файлаас нийт ${Object.keys(jsonBackupModal.recipesByProduct).length} бүтээгдэхүүний БҮХ жорыг сэргээх үү?`,
      )
    )
      return;

    setLoading(true);
    try {
      const { recipes, products } = jsonBackupModal.fileData;

      // Үнийг хамт сэргээх
      if (products && products.length > 0) {
        const cleanProducts = products.map((p: any) => ({
          client_id: activeClient,
          name: p.name,
          category: p.category || "General",
          selling_price: p.selling_price || 0,
        }));
        await supabase
          .from("products")
          .upsert(cleanProducts, { onConflict: "client_id,name" });
      }

      // Жорыг баазад сэргээх
      if (recipes && recipes.length > 0) {
        const cleanRecipes = recipes.map((r: any) => ({
          client_id: activeClient,
          product_name: r.product_name,
          ingredient_id: r.ingredient_id,
          amount: parseFloat(r.amount) || 0,
        }));
        await supabase.from("recipes").upsert(cleanRecipes, {
          onConflict: "client_id,product_name,ingredient_id",
        });
      }

      setJsonBackupModal(null);
      await fetchDatabaseData(activeClient);
      alert(" Бүх жор амжилттай сэргээгдлээ!");
    } catch (err: any) {
      setErrorToast(`Сэргээхэд алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // 3. ЗӨВХӨН НЭГ ТУХАЙЛСАН ЖОРЫГ СЭРГЭЭХ (Жишээ нь: Chicken Sandwich)
  const handleRestoreSingleRecipe = async (productName: string) => {
    if (!jsonBackupModal) return;
    const targetItems = jsonBackupModal.recipesByProduct[productName];
    if (!targetItems) return;

    setLoading(true);
    try {
      // Бүтээгдэхүүний үнийг сэргээх
      const matchedProd = jsonBackupModal.fileData.products?.find(
        (p: any) => p.name === productName,
      );
      if (matchedProd) {
        await supabase.from("products").upsert(
          [
            {
              client_id: activeClient,
              name: matchedProd.name,
              category: matchedProd.category || "General",
              selling_price: matchedProd.selling_price || 0,
            },
          ],
          { onConflict: "client_id,name" },
        );
      }

      // Зөвхөн энэ бүтээгдэхүүний орцуудыг баазад оруулах
      const cleanRows = targetItems.map((r: any) => ({
        client_id: activeClient,
        product_name: productName,
        ingredient_id: r.ingredient_id,
        amount: parseFloat(r.amount) || 0,
      }));
      await supabase.from("recipes").upsert(cleanRows, {
        onConflict: "client_id,product_name,ingredient_id",
      });

      await fetchDatabaseData(activeClient);
      alert(` "${productName}" амжилттай сэргээгдлээ!`);
    } catch (err: any) {
      setErrorToast(`Алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // 1. БҮТЭЭГДЭХҮҮНИЙ ЖОР ӨӨРЧЛӨГДӨХ БҮРД ТҮҮХ ХАДГАЛАХ (ТӨГС УХААЛАГ ХУВИЛБАР)
  const recordRecipeSnapshot = async (
    productName: string,
    arg2?: "created" | "updated" | "deleted" | any[],
    arg3?: "created" | "updated" | "deleted" | any[],
  ) => {
    // Параметрүүд аль ч дарааллаар орж ирсэн автоматаар зөв ялгах логик:
    let action: "created" | "updated" | "deleted" = "updated";
    let customItems: any[] | undefined = undefined;

    if (typeof arg2 === "string") {
      action = arg2 as "created" | "updated" | "deleted";
      if (Array.isArray(arg3)) customItems = arg3;
    } else if (Array.isArray(arg2)) {
      customItems = arg2;
      if (typeof arg3 === "string")
        action = arg3 as "created" | "updated" | "deleted";
    }

    const currentActor =
      user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Менежер";

    // Хэрэв бэлэн орц өгөөгүй бол одоо баазад байгаа тухайн бүтээгдэхүүний орцуудыг татна
    let itemsToSave = customItems;
    if (!itemsToSave || itemsToSave.length === 0) {
      const prodRecipes = recipes.filter(
        (r: any) =>
          cleanString(r.product_name).toLowerCase() ===
          cleanString(productName).toLowerCase(),
      );
      itemsToSave = prodRecipes.map((r: any) => {
        const ing = ingredients.find((i: any) => i.id === r.ingredient_id);
        return {
          ingredient_id: r.ingredient_id,
          name: ing?.name || "Орц",
          unit: ing?.unit || "гр",
          amount: parseFloat(r.amount) || 0,
        };
      });
    } else {
      // Орцын нэр дутуу байвал нөхөх
      itemsToSave = itemsToSave.map((it: any) => {
        const ing = ingredients.find((i: any) => i.id === it.ingredient_id);
        return {
          ingredient_id: it.ingredient_id,
          name: it.name || ing?.name || "Орц",
          unit: it.unit || ing?.unit || "гр",
          amount: parseFloat(it.amount) || 0,
        };
      });
    }

    await supabase.from("recipe_snapshots").insert([
      {
        client_id: activeClient,
        product_name: productName,
        action: action,
        ingredients_snapshot: itemsToSave,
        author: `${currentActor} (Dashboard)`,
      },
    ]);
  };
  const createSnapshotFromDb = recordRecipeSnapshot;

  // 1. ОДООГИЙН ЖОР БА ХУУЧИН ХУВИЛБАРЫГ ХАРЬЦУУЛАХ (VISUAL DIFF)
  const computeRecipeDiff = (snapshotItems: any[], productName: string) => {
    // Одоо баазад байгаа тухайн бүтээгдэхүүний идэвхтэй орцууд
    const currentActiveRows = recipes.filter(
      (r: any) =>
        cleanString(r.product_name).toLowerCase() ===
        cleanString(productName).toLowerCase(),
    );

    const currentMap = new Map();
    currentActiveRows.forEach((r: any) => {
      const ing = ingredients.find((i: any) => i.id === r.ingredient_id);
      currentMap.set(r.ingredient_id, {
        name: ing?.name || "Орц",
        unit: ing?.unit || "гр",
        amount: parseFloat(r.amount) || 0,
      });
    });

    const snapshotMap = new Map();
    const diffList: Array<{
      name: string;
      unit: string;
      snapAmount: number;
      currAmount?: number;
      status:
        | "unchanged"
        | "modified"
        | "removed_in_current"
        | "added_in_current";
    }> = [];

    // А. Хуучин хувилбарт байсан орцуудыг шалгах
    snapshotItems.forEach((snapIt: any) => {
      snapshotMap.set(snapIt.ingredient_id, snapIt);
      const curr = currentMap.get(snapIt.ingredient_id);

      if (!curr) {
        // Хуучинд байсан, гэтэл одоогийн жороос ХАСАГДСАН
        diffList.push({
          name: snapIt.name,
          unit: snapIt.unit,
          snapAmount: parseFloat(snapIt.amount) || 0,
          status: "removed_in_current",
        });
      } else if (Number(curr.amount) !== Number(snapIt.amount)) {
        // Грамм нь ӨӨРЧЛӨГДСӨН
        diffList.push({
          name: snapIt.name,
          unit: snapIt.unit,
          snapAmount: parseFloat(snapIt.amount) || 0,
          currAmount: Number(curr.amount),
          status: "modified",
        });
      } else {
        // Хэвийн, өөрчлөгдөөгүй
        diffList.push({
          name: snapIt.name,
          unit: snapIt.unit,
          snapAmount: parseFloat(snapIt.amount) || 0,
          status: "unchanged",
        });
      }
    });

    // Б. Хуучинд байгаагүй мөртлөө одоо ШИНЭЭР НЭМЭГДСЭН орцууд
    currentActiveRows.forEach((curr: any) => {
      if (!snapshotMap.has(curr.ingredient_id)) {
        const ing = ingredients.find((i: any) => i.id === curr.ingredient_id);
        diffList.push({
          name: ing?.name || "Орц",
          unit: ing?.unit || "гр",
          snapAmount: 0,
          currAmount: parseFloat(curr.amount) || 0,
          status: "added_in_current",
        });
      }
    });

    return diffList;
  };

  // =========================================================================
  // ХАЙЛТТАЙ УХААЛАГ УНАДАГ ЦЭС (SEARCHABLE DROPDOWN)
  // =========================================================================
  function SearchableSelect({
    options,
    value,
    onChange,
    placeholder = "-- Сонгоно уу --",
    className = "",
  }: {
    options: Array<{ value: string; label: string; sublabel?: string }>;
    value: string;
    onChange: (val: string) => void;
    placeholder?: string;
    className?: string;
  }) {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);

    // Гадуур дарахад цэсийг автоматаар хаах
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (
          containerRef.current &&
          !containerRef.current.contains(e.target as Node)
        ) {
          setIsOpen(false);
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const selectedOption = options.find((o) => o.value === value);
    const filtered = options.filter(
      (o) =>
        o.label.toLowerCase().includes(search.toLowerCase()) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(search.toLowerCase())),
    );

    return (
      <div ref={containerRef} className={`relative ${className}`}>
        {/* Сонгогдсон утгыг харуулах товчлуур */}
        <button
          type="button"
          onClick={() => {
            setIsOpen(!isOpen);
            setSearch("");
          }}
          className="w-full bg-zinc-950 border border-zinc-700 hover:border-zinc-800 rounded-xl px-3 py-2 text-sm text-left text-white flex items-center justify-between gap-2 transition cursor-pointer shadow-sm"
        >
          <span className="truncate font-bold">
            {selectedOption ? (
              selectedOption.label
            ) : (
              <span className="text-zinc-500 font-normal">{placeholder}</span>
            )}
          </span>
          <span className="text-xs text-zinc-500 shrink-0">▼</span>
        </button>

        {/* Хайлттай хөвөгч цэс */}
        {isOpen && (
          <div className="absolute top-full left-0 mt-1 w-full min-w-[260px] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl z-50 p-2 space-y-1.5 animate-in fade-in duration-100">
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Нэрээр хайх..."
              className="w-full bg-zinc-950 border border-zinc-800/60 rounded-xl px-3 py-2 text-sm text-white outline-none font-bold placeholder:text-zinc-500"
            />

            <div className="max-h-52 overflow-y-auto space-y-0.5 pr-1">
              {filtered.length === 0 ? (
                <p className="text-xs text-zinc-500 p-2.5 text-center">
                  Олдсонгүй
                </p>
              ) : (
                filtered.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-sm transition flex items-center justify-between cursor-pointer ${
                      opt.value === value
                        ? "bg-zinc-200/30 text-zinc-300 font-bold border border-zinc-800/30"
                        : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="text-xs text-zinc-500 ml-2 font-mono shrink-0">
                        {opt.sublabel}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Эзний нууц үгээр түгжээг тайлах функц:
  const handleUnlockDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword) return;
    setIsUnlocking(true);
    setUnlockError("");

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        router.push("/login");
        return;
      }

      const res = await fetch("/api/dashboard/lock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ unlock: true, password: unlockPassword, myDevice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.locked) {
        setUnlockError(data.message || "Эзний нууц үг буруу байна.");
      } else {
        setIsKioskLocked(false);
        setUnlockPassword("");
        setMyDevice(false);
      }
    } catch (err: any) {
      setUnlockError(err.message || "Түгжээ тайлахад алдаа гарлаа.");
    } finally {
      setIsUnlocking(false);
    }
  };
  // 2. Сонгосон огноон дахь бодит төлөвүүдийг тоолох (Status Badges)
  const existingSales = salesLogs.filter((s) => {
    if (!s.date || s.client_id !== activeClient) return false;
    const d = ubDay(s.date);
    return d >= startDate && d <= endDate;
  });
  const existingSalesRevenue = existingSales.reduce(
    (sum, s) => sum + (parseFloat(s.total_revenue) || 0),
    0,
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

  const existingKitchenCount = inventoryLogs.filter((l) => {
    if (
      !l.date ||
      l.client_id !== activeClient ||
      !["spoilage", "staff_meal", "testing", "other"].includes(l.type)
    )
      return false;
    const d = ubDay(l.date);
    return d >= startDate && d <= endDate;
  }).length;

  // 1. Олон сул зай, tab-ийг автоматаар 1 зай болгож цэвэрлэх ("Caffe   Latte" -> "Caffe Latte")
  const cleanCell = (str: string) =>
    (str || "").replace(/[\u00a0\s]+/g, " ").trim();

  // 2. Үг ба тоо хоорондоо наалдсан эсэхийг шалгах (Жишээ нь: "latte30", "талх5", "milk5000")
  const isGluedTextNumber = (str: string) =>
    /[a-zA-Zа-яА-ЯөүӨҮ]{2,}\d+$/.test((str || "").trim());
  // June 2026 Demo Data

  const demoStats: Record<string, any> = {
    "SF Coffee": {
      revenue: 2284400,
      actualCogs: 954823,
      theoCogs: 905438,
      grossMargin: "58.20%",
      opex: 2691832,
      ebit: -1362255,
      netProfit: -1226029,
      netMargin: "-53.67%",
      totalWaste: 203660,
      efficiency: "82.86%",
    },
    "Cafe B": {
      revenue: 4150000,
      actualCogs: 1450000,
      theoCogs: 1380000,
      grossMargin: "65.06%",
      opex: 2100000,
      ebit: 600000,
      netProfit: 540000,
      netMargin: "13.01%",
      totalWaste: 70000,
      efficiency: "95.17%",
    },
  };

  // Шинэ салбар нээгдэхэд crash болохоос сэргийлэх fallback
  const currentDemoStats = demoStats[activeClient] ||
    demoStats["SF Coffee"] || {
      revenue: 0,
      actualCogs: 0,
      theoCogs: 0,
      grossMargin: "0%",
      opex: 0,
      ebit: 0,
      netProfit: 0,
      netMargin: "0%",
      totalWaste: 0,
      efficiency: "0%",
    };

  const demoWasters: Record<string, any[]> = {
    "SF Coffee": [
      {
        name: "Mango fruit fr.s.",
        unit: "ml",
        impact: 14924,
        notes: "Бүртгэлгүй алдагдал",
      },
      {
        name: "Calpis Water",
        unit: "ш",
        impact: 14000,
        notes: "Зөрүү 4ш илүүдэл",
      },
      {
        name: "Eggs (Өндөг)",
        unit: "ш",
        impact: 10660,
        notes: "Муудаж хаягдсан, оройн хоолонд",
      },
    ],
    "Cafe B": [
      {
        name: "Milk (Сүү)",
        unit: "мл",
        impact: 35000,
        notes: "Сар бүрийн хэвийн хаягдал",
      },
      {
        name: "Beans (Кофе)",
        unit: "гр",
        impact: 20000,
        notes: "Тохиргоо алдагдсан",
      },
      {
        name: "Sugar (Элсэн чихэр)",
        unit: "гр",
        impact: 15000,
        notes: "Уут цоорсон",
      },
    ],
  };

  const demoProducts: Record<string, any[]> = {
    "SF Coffee": [
      {
        name: "Tiramisu",
        sold: 62,
        profit: 369489,
        cost: 5940.5,
        price: 11900,
      },
      {
        name: "Caffe Latte",
        sold: 34,
        profit: 237320,
        cost: 2520,
        price: 9500,
      },
      { name: "Americano", sold: 23, profit: 1360, price: 8000 },
    ],
    "Cafe B": [
      {
        name: "Caffe Latte",
        sold: 120,
        profit: 840000,
        cost: 2520,
        price: 9500,
      },
      { name: "Americano", sold: 95, profit: 630800, cost: 1360, price: 8000 },
      {
        name: "Mango Smoothie",
        sold: 45,
        profit: 335205,
        cost: 5051,
        price: 12500,
      },
    ],
  };

  // Эзэн самбараас киоск руу: сервер шалгаад эзний cookie тавина. Алдаа гарвал шилжихгүй.
  const [openingKiosk, setOpeningKiosk] = useState(false);
  const [kioskNotice, setKioskNotice] = useState<OwnerKioskNotice | null>(null);
  const openOwnerKiosk = async () => {
    if (openingKiosk) return;
    setOpeningKiosk(true);
    const fail = () => {
      setOpeningKiosk(false);
      setErrorToast("Киоск нээж чадсангүй. Дахин оролдоно уу.");
    };
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        router.push("/login");
        return;
      }
      const res = await fetch("/api/dashboard/owner-kiosk", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ deviceToken: localStorage.getItem("kiosk_device_token") || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok !== true) {
        fail();
        return;
      }
      if (data.ownerKiosk !== true || !data.deviceToken || !data.clientId) {
        setOpeningKiosk(false);
        if (data.reason === "locked") {
          setKioskNotice(null);
          setUnlockError("Киоск нээгдсэнгүй: самбар түгжээтэй байна. Нууц үгээрээ тайлна уу.");
          setIsKioskLocked(true);
        } else if (data.reason === "shared" || data.reason === "other_cafe") {
          setKioskNotice(data.reason);
        } else {
          setKioskNotice(null);
          setErrorToast("Киоск нээгдсэнгүй: эзний эрхтэй хаягаар нэвтэрнэ үү.");
        }
        return;
      }
      localStorage.setItem("kiosk_device_token", data.deviceToken);
      localStorage.setItem("kiosk_client_id", data.clientId);
      // Ажилтны үлдсэн нэвтрэлтийг л хаяна. Ээлж, хадгалах дараалал, дуусаагүй хаалт өөрийн токентой тул хэвээр.
      if (isLeftoverWorker(localStorage.getItem("kiosk_worker_token"), String(data.ownerId || ""))) {
        localStorage.removeItem("kiosk_worker_token");
      }
      if (data.hasPin !== true) {
        setOpeningKiosk(false);
        setKioskNotice("no_pin");
        return;
      }
      router.push("/kiosk");
    } catch {
      fail();
    }
  };

  const clearOwnerKioskCookie = () =>
    fetch("/api/dashboard/owner-kiosk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => null);

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await clearOwnerKioskCookie();
      await supabase.auth.signOut();
      router.push("/login");
    } catch (err) {
      console.error("Sign out failed:", err);
    } finally {
      setLoading(false);
    }
  };

  const checkUserSession = async () => {
    // Хугацаа дууссан токеныг шинэчлэх үед сүлжээ түр тасарвал getSession алдаа буцааж session=null өгдөг
    // (сесси хадгалагдсан хэвээр). Үүнийг гарсан гэж үзэлгүй хэд дахин оролдоно.
    let session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"] = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase.auth.getSession();
      session = data.session;
      if (session || !error) break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    if (!session) {
      router.push("/login");
    } else {
      setUser(session.user);

      // ЗАСВАР: Жинхэнэ үүргийг нь шууд авах:
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, client_id, phone")
        .eq("id", session.user.id)
        .single();

      if (profile?.phone) {
        setUserPhone(profile.phone);
      } else if (session.user.user_metadata?.phone) {
        setUserPhone(session.user.user_metadata.phone);
      }

      // Кафе тодорхойгүй бол өөр кафейн (SF Coffee) өгөгдлийг харуулахгүй.
      const realBranch = String(
        profile?.client_id ||
        session.user.user_metadata?.client_id ||
        ""
      ).trim();
      if (!realBranch) {
        setNoCafe(true);
        setIsAuthChecking(false);
        setTabFromUrlReady(true);
        return;
      }
      setNoCafe(false);

      if (realBranch) {
        setUserClient(realBranch);
        setActiveClient(realBranch);

        // Үүргийг цэвэрлэж шалгах:
        const rawRole = (
          profile?.role ||
          session.user.user_metadata?.role ||
          "Ажилтан"
        ).trim();
        const userIsOwner = rawRole.toLowerCase() === "owner";
        setIsOwner(userIsOwner);
        setUserRole(userIsOwner ? "owner" : rawRole); // Бааз дээрх 'Тогооч', 'Бармен' гэдэг нэр нь шууд хадгалагдана

        // URL-ын ?tab=... байвал тэр цэсийг нээнэ (хуваалцах, шинэчлэхэд хадгалагдана).
        const urlTab =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("tab")
            : null;
        const ownerTabs = ["dashboard", "operations", "sales", "inventory", "import", "tasks", "settings", "ai_cfo", "alerts"] as const;
        if (userIsOwner) {
          const wanted = ownerTabs.find((t) => t === urlTab);
          setActiveTab(wanted || "dashboard");
        } else {
          setActiveTab("operations");
        }

      }
      setTabFromUrlReady(true);
      setIsAuthChecking(false);
    }
  };

  useEffect(() => {
    checkUserSession();
  }, []);

  // Хэрэв нүүр хуудаснаас "Сонгож төлөх" гэж орж ирсэн бол цонхыг шууд нээх:
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("checkout") === "open") {
        setShowCheckoutModal(true);
        if (params.get("plan")) setCheckoutInitialPlan(params.get("plan")!);
        if (params.get("cycle")) setCheckoutInitialCycle(params.get("cycle")!);
        if (params.get("phone")) setUserPhone(params.get("phone")!);
      }
    }
  }, []);

  // Огноо болон Салбарын дагуу санхүүгийн бодит тооцооллыг анхнаасаа зөв татах
  // БҮХ ТОВЧЛУУРЫГ 0ms ХУРДТАЙ БОЛГОХ ХӨНГӨН ФУНКЦ
  // Range бүрийн аналитикийг санах ойд хадгалж, буцаж ороход шууд харуулна.
  const analyticsCacheRef = useRef<Map<string, any>>(new Map());
  const analyticsReqRef = useRef(0);
  const analyticsSelectedKeyRef = useRef("");
  const selectedRangeRef = useRef({ start: startDate, end: endDate, mode: rangeMode });
  selectedRangeRef.current = { start: startDate, end: endDate, mode: rangeMode };

  const loadAnalytics = async (client: string, activeStart: string, activeEnd: string) => {
    const startDay = ubDay(activeStart);
    const endDay = ubDay(activeEnd);
    const key = rangeKey(client, startDay, endDay);
    const reqId = ++analyticsReqRef.current;
    analyticsSelectedKeyRef.current = key;
    const cached = analyticsCacheRef.current.get(key);
    if (cached) {
      setLiveAnalytics(cached);
      setLiveAnalyticsKey(key);
    } else {
      // Өөр хүрээний (ж.нь сарын) тоог шинэ Өдөр дээр бүү үлдээ. Ачаалал дуустал «—»/скелетон.
      setLiveAnalytics(null);
      setLiveAnalyticsKey(null);
    }
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token || "";
    const res = await fetch(
      `/api/analytics?startDate=${encodeURIComponent(ubDayStartIso(startDay))}&endDate=${encodeURIComponent(ubDayEndIso(endDay))}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      },
    );
    if (!res.ok) return;
    const analData = await res.json();
    analyticsCacheRef.current.set(key, analData);
    // Хуучин хүсэлт эсвэл өөр хүрээний хариу одоогийн сонголтыг дарахгүй.
    if (
      shouldApplyAnalytics({
        reqId,
        currentReqId: analyticsReqRef.current,
        requestedKey: key,
        selectedKey: analyticsSelectedKeyRef.current,
      })
    ) {
      setLiveAnalytics(analData);
      setLiveAnalyticsKey(key);
    }
  };

  const fetchDatabaseData = async (
    clientId?: string,
    start?: string,
    end?: string,
    includeAnalytics: boolean = false, // Байнга хүнд аналитик дуудахгүй!
    targetTab?: string,
  ) => {
    const targetClient = (clientId || activeClient || userClient || "").trim();
    if (!targetClient) {
      setWorkersList([]);
      setPayProfiles([]);
      return;
    }
    setLoading(true);
    const tabToLoad = targetTab || activeTab;
    const range = selectedRangeRef.current;
    const startDay = ubDay(String(start || range.start));
    const endDay = ubDay(String(end || range.end));

    // Аналитикийг бусад query-тэй зэрэг эхлүүлнэ (өмнө нь хамгийн сүүлд дараалж дууддаг байсан).
    const analyticsPromise =
      includeAnalytics || tabToLoad === "dashboard"
        ? loadAnalytics(targetClient, startDay, endDay).catch((err) =>
            console.error("Error fetching analytics:", err),
          )
        : null;

    try {
      //  Зөвхөн үндсэн өгөгдлийг татах (Маш хурдан 0.1s)
      const [
        { data: ingData },
        { data: recData },
        { data: logData },
        { data: saleData },
        { data: staffData },
        { data: settData },
        { data: prodData },
        { data: lmData },
      ] = await Promise.all([
        supabase
          .from("ingredients")
          .select("*")
          .eq("client_id", targetClient)
          .order("name", { ascending: true }),
        supabase.from("recipes").select("*").eq("client_id", targetClient),
        (async () => {
          const fromIso = ubDayStartIso(startDay);
          const toIso = ubDayEndIso(endDay);
          const rows: any[] = [];
          for (let offset = 0; offset < 20000; offset += 1000) {
            const { data, error } = await supabase
              .from("inventory_logs")
              .select("*")
              .eq("client_id", targetClient)
              .gte("date", fromIso)
              .lte("date", toIso)
              .order("date", { ascending: false })
              .range(offset, offset + 999);
            if (error || !data || data.length === 0) break;
            rows.push(...data);
            if (data.length < 1000) break;
          }
          return { data: rows };
        })(),
        (async () => {
          const rows: any[] = [];
          for (let offset = 0; offset < 50000; offset += 1000) {
            const { data, error } = await supabase
              .from("sales_logs")
              .select("*")
              .eq("client_id", targetClient)
              .order("date", { ascending: false })
              .range(offset, offset + 999);
            if (error || !data || data.length === 0) break;
            rows.push(...data);
            if (data.length < 1000) break;
          }
          return { data: rows };
        })(),
        supabase
          .from("profiles")
          .select("*")
          .eq("client_id", targetClient),
        supabase
          .from("client_settings")
          .select("*")
          .eq("client_id", targetClient)
          .maybeSingle(),
        supabase.from("products").select("*").eq("client_id", targetClient),
        supabase
          .from("learned_menus")
          .select("*")
          .eq("client_id", targetClient),
      ]);

      if (ingData) setIngredients(ingData);
      if (recData) {
        setRecipes(recData);
      }
      if (logData) setInventoryLogs(logData);
      const shiftFrom = new Date(new Date(ubDayStartIso(startDay)).getTime() - 45 * 86400000).toISOString();
      const { data: periodShifts } = await supabase
        .from("shifts")
        .select("id, character_role, start_time, end_time, is_active")
        .eq("client_id", targetClient)
        .gte("start_time", shiftFrom)
        .order("start_time", { ascending: false })
        .limit(1000);
      if (periodShifts) setShifts(periodShifts);
      if (saleData) setSalesLogs(saleData);
      if (staffData) {
        setPayProfiles(staffData);
        setWorkersList(staffData.filter((p: any) => p.role && p.role !== "owner"));
      }
      if (settData) {
        setInitialCash(settData.initial_cash?.toString() || "0");
        setInitialBank(settData.initial_bank?.toString() || "0");
        setTaxMode(settData.tax_mode || "auto");
        setKioskLogoUrl(settData.logo_url || null);

        // Хэрэв эзэн өөрөө маржин тохируулсан бол тэрийг авна, үгүй бол глобал стандартыг авна:
        if (
          settData.category_margins &&
          Object.keys(settData.category_margins).length > 0
        ) {
          setCategoryMargins({
            ...DEFAULT_GLOBAL_MARGINS,
            ...settData.category_margins,
          });
        } else {
          setCategoryMargins(DEFAULT_GLOBAL_MARGINS);
        }
      }
      if (prodData) setProductsList(prodData);
      if (lmData) setLearnedMenus(lmData);

      // LAZY LOADING: ЗӨВХӨН "ТОХИРГОО" БА "ДААЛГАВАР" ТАБ РУУ ОРОХОД Л ЭНЭ ХҮНД 7 ХҮСНЭГТИЙГ ТАТНА!
      if (tabToLoad === "settings" || tabToLoad === "tasks") {
        const [
          { data: taskData },
          { data: shiftData },
          { data: rolesData },
          { data: faData },
          { data: opexData },
          { data: lcData },
          { data: transData },
        ] = await Promise.all([
          supabase.from("tasks").select("*").eq("client_id", targetClient),
          supabase
            .from("shifts")
            .select("*")
            .eq("client_id", targetClient)
            .order("start_time", { ascending: false }),
          supabase
            .from("company_roles")
            .select("*")
            .eq("client_id", targetClient),
          supabase
            .from("fixed_assets")
            .select("*")
            .eq("client_id", targetClient),
          supabase
            .from("fixed_opex")
            .select("*")
            .eq("client_id", targetClient)
            .eq("is_active", true),
          supabase
            .from("learned_categories")
            .select("*")
            .eq("client_id", targetClient),
          supabase
            .from("learned_translations")
            .select("*")
            .eq("client_id", targetClient),
        ]);
        if (taskData) setTasks(taskData);
        if (shiftData) setShifts(shiftData);
        if (rolesData) setCompanyRoles(rolesData);
        if (faData) setFixedAssets(faData);
        if (opexData) setFixedOpexList(opexData);
        if (lcData) setLearnedCategories(lcData);
        if (transData) {
          const tMap: Record<string, string> = {};
          transData.forEach((t: any) => {
            tMap[t.original_text.toLowerCase()] = t.translated_text;
          });
          setTranslationsCache(tMap);
        }
      }

      // 1. Эрх сунгагдсан эсэхийг шалгах

      const { data: tenantData } = await supabase
        .from("tenants")
        .select("status, plan, subscription_end_date, feature_flags")
        .eq("client_id", targetClient)
        .maybeSingle();

      if (tenantData && tenantData.subscription_end_date) {
        const end = new Date(tenantData.subscription_end_date);
        const now = new Date();
        const diffTime = end.getTime() - now.getTime();
        const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const isExpired = diffTime <= 0;
        const isTrial =
          tenantData.status === "trial" || tenantData.plan === "trial";
        const formattedEndDate = `${end.getFullYear()} оны ${end.getMonth() + 1}-р сарын ${end.getDate()}`;

        setTenantInfo({
          isExpired,
          isTrial,
          plan: tenantData.plan || "professional",
          daysLeft,
          endDate: tenantData.subscription_end_date,
          formattedEndDate,
        });

        // ШИНЭ ЛОГИК: Хэрэв админ шинээр огноо сунгасан бөгөөд хэрэглэгч хараахан "Хаах" дараагүй бол 1 удаа харуулна
        const ackKey = `ack_sub_${targetClient.toLowerCase().trim()}`;
        const lastAckDate = localStorage.getItem(ackKey);

        if (!lastAckDate) {
          // Анх удаа орж ирж байгаа бол одоогийн огноог цээжилж, зүгээр өнгөрнө
          localStorage.setItem(ackKey, tenantData.subscription_end_date);
        } else if (
          lastAckDate !== tenantData.subscription_end_date &&
          !isTrial
        ) {
          // Хэрэв админ огноог шинэчилсэн бол цонхыг 1 удаа нээнэ!
          setShowUpgradeSuccess(true);
        }
      }

      if (analyticsPromise) await analyticsPromise;
    } catch (err) {
      console.error("Error fetching database:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeClient || userRole !== "owner") return;
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from("inventory_log_edits")
        .select("*")
        .eq("client_id", activeClient)
        .order("edited_at", { ascending: false })
        .limit(2000);
      if (!alive || !data) return;
      const map: Record<string, any[]> = {};
      for (const row of data) (map[row.log_id] ||= []).push(row);
      setLogEdits(map);
    })();
    return () => {
      alive = false;
    };
  }, [activeClient, userRole]);

  useEffect(() => {
    const stored = readDashboardRangeStorage(new Date());
    if (stored) {
      setRangeMode(stored.mode);
      setStartDate(stored.startDay);
      setEndDate(stored.endDay);
      selectedRangeRef.current = { start: stored.startDay, end: stored.endDay, mode: stored.mode };
    }
    setRangeReady(true);
  }, []);

  useEffect(() => {
    if (!rangeReady) return;
    writeDashboardRangeStorage({ mode: rangeMode, startDay: startDate, endDay: endDate });
  }, [rangeReady, rangeMode, startDate, endDate]);

  // Анхны ачаалал болон нэвтрэлт: range, session, салбар бэлэн болсны дараа татана.
  useEffect(() => {
    if (!rangeReady || isAuthChecking || !activeClient) return;
    void fetchDatabaseData(activeClient, startDate, endDate, true);
    // startDate/endDate changes still go through the range buttons; this effect covers ready-state races.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeReady, isAuthChecking, activeClient]);

  // «Тайлангаа гүйцээх»-ээс өөр таб руу очоод (товчоор эсвэл цэсээр) буцахад өмнөх хугацаа сэргэнэ.
  useEffect(() => {
    if (activeTab !== "dashboard" || !tabFromUrlReady || !rangeReady || isAuthChecking || !activeClient) return;
    const back = getCatchupReturn();
    if (!back) return;
    setCatchupReturn(null);
    setStartDate(back.prevStart);
    setEndDate(back.prevEnd);
    setRangeMode(back.prevMode);
    void fetchDatabaseData(activeClient, back.prevStart, back.prevEnd, true, "dashboard");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, tabFromUrlReady, rangeReady, isAuthChecking, activeClient]);

  const handleSaveCategoryMargins = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.from("client_settings").upsert(
        {
          client_id: activeClient,
          category_margins: categoryMargins,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "client_id" },
      );

      if (error) throw error;
      alert(
        " Ангилал тус бүрийн ашгийн маржингийн бодлого амжилттай хадгалагдлаа!",
      );
      // Аналитикийг шинэчлэн бодох
      await fetchDatabaseData(activeClient, startDate, endDate, true);
    } catch (err: any) {
      setErrorToast("Маржин хадгалахад алдаа гарлаа: " + err.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!activeClient) return;

    // 1. Салбарын нэрээр тусгай суваг үүсгэнэ
    const channelName = `shop-updates-${activeClient.replace(/\s+/g, "_")}`;

    const channel = supabase
      .channel(channelName)
      // 2. БААЗААС БИШ, АДМИНААС ШУУД ИРЭХ ДОХИОГ БАРЬЖ АВАХ (Broadcast)
      .on("broadcast", { event: "payment_approved" }, () => {
        console.log("Админаас шууд дохио ирлээ! Батлагдлаа!");
        fetchDatabaseData(activeClient);
        // 1. ТӨЛБӨРИЙН ЦОНХЫГ АВТОМАТААР ХААХ:
        setShowCheckoutModal(false);
        setShowUpgradeSuccess(true);
          // 2. URL ЦЭВЭРЛЭХ (Refresh хийхэд дахиж гарч ирэхээс сэргийлнэ)
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.delete("checkout");
          url.searchParams.delete("plan");
          url.searchParams.delete("cycle");
          url.searchParams.delete("phone");
          window.history.replaceState({}, "", url.pathname + url.search);
        }
      })
      // Бусад жирийн хүснэгтүүдийн шинэчлэлт (Хуучнаараа байна)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventory_logs" },
        () => fetchDatabaseData(activeClient),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shifts" },
        () => fetchDatabaseData(activeClient),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        () => fetchDatabaseData(activeClient),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks" },
        () => fetchDatabaseData(activeClient),
      )
      .subscribe((status) => {
        console.log("Холболтын төлөв:", status);
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeClient]);

  const cleanNameForMatch = (str: string) => {
    return str
      .replace(/[\r\n\u00a0"'\.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  };

  // 1. БАРИСТА ГАРААР ЗАРЛАГА БҮРТГЭХ (Зассан)
  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isNonFood && !selectedIngredientId) return;
    if (isNonFood && !nonFoodName) return;
    if (!logQty) return;

    const parsedQty = parseFloat(logQty);
    const finalQty = isNonFood
      ? Math.abs(parsedQty)
      : logType === "purchase" || logType === "count"
        ? Math.abs(parsedQty)
        : -Math.abs(parsedQty);
    const costValue = logType === "purchase" ? parseFloat(logCost) || 0 : 0;
    const finalType = isNonFood ? "purchase" : logType;
    const currentDate = new Date().toISOString();

    const draft = { selectedIngredientId, nonFoodName, isNonFood, logQty, logNote, logCost };
    // Маягт шууд цэвэрлэгдэнэ; амжилтгүй бол бичсэн утга буцаж ирнэ.
    setSelectedIngredientId("");
    setNonFoodName("");
    setIsNonFood(false);
    setLogQty("");
    setLogNote("");
    setLogCost("");
    const rowId = newRowId();
    try {
      const { data: logData, error } = await supabase
        .from("inventory_logs")
        .insert([
          {
            id: rowId,
            client_id: activeClient, //
            ingredient_id: isNonFood ? null : selectedIngredientId,
            non_food_item: isNonFood ? nonFoodName : null,
            quantity: finalQty,
            type: finalType,
            total_cost: costValue,
            notes: logNote || `${finalType} logged manually`,
            date: currentDate, //  Бодит огноо
            worker_name: "Менежер",
          },
        ])
        .select()
        .single();

      if (error && error.code === "23505") {
        const { data: mine } = await supabase.from("inventory_logs").select("id").eq("id", rowId).eq("client_id", activeClient).maybeSingle();
        if (!mine) throw error;
      } else if (error) throw error;
      void logData;
      await fetchDatabaseData(activeClient);
    } catch (err: any) {
      setSelectedIngredientId(draft.selectedIngredientId);
      setNonFoodName(draft.nonFoodName);
      setIsNonFood(draft.isNonFood);
      setLogQty(draft.logQty);
      setLogNote(draft.logNote);
      setLogCost(draft.logCost);
      setErrorToast(`Бүртгэл хийхэд алдаа гарлаа: ${err.message}`);
    }
  };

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
      hour12: false,
    }).format(now);

    let targetDay = getLocalDateStr(now);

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
        if (match) targetDay = match[0];
      }
    } else if (fallbackIso) {
      targetDay = ubDay(fallbackIso);
    }

    // Улаанбаатарын цагийн бүсээр (+08:00) ISO string үүсгэх
    return new Date(`${targetDay}T${timeParts}+08:00`).toISOString();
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

  // Стэйт өөрчлөгдөх бүрд sessionStorage-д синхрончлох туслах функц
  const updatePendingReview = (val: any) => {
    setPendingCategoryReview(val);
    if (typeof window !== "undefined") {
      if (val)
        sessionStorage.setItem("operlink_pending_review", JSON.stringify(val));
      else sessionStorage.removeItem("operlink_pending_review");
    }
  };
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
      setErrorToast(`Хадгалах үед алдаа гарлаа: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Тухайн сонгогдсон салбарын дататай БҮХ саруудыг автоматаар илрүүлж жагсаах

  const availableMonths = React.useMemo(() => {
  const monthsSet = new Set<string>();

    // Яг одоогийн сарыг ҮРГЭЛЖ оруулна (Борлуулалт ороогүй байсан ч сонгож болох ёстой):
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    monthsSet.add(currentYm);


    // 1б. Одоогийн жилийн 1-р сараас одоогийн сар хүртэл бүх сарыг оруулна (өгөгдөлгүй сар ч сонгож болно).
    const ubNow = ubDay(now);
    const nowYear = Number(ubNow.slice(0, 4));
    const nowMonth = Number(ubNow.slice(5, 7));
    for (let m = 1; m <= nowMonth; m++) monthsSet.add(String(nowYear) + "-" + String(m).padStart(2, "0"));
    // Өгөгдөлтэй өмнөх жилүүдийн 12 сарыг бүгдийг оруулна.
    const dataYears = new Set<number>();
    [...salesLogs, ...(inventoryLogs || [])]
      .filter((r: any) => r.client_id === activeClient && r.date)
      .forEach((r: any) => {
        const y = Number(ubDay(r.date).slice(0, 4));
        if (y < nowYear) dataYears.add(y);
      });
    dataYears.forEach((y) => {
      for (let m = 1; m <= 12; m++) monthsSet.add(String(y) + "-" + String(m).padStart(2, "0"));
    });

salesLogs
      .filter((s) => s.client_id === activeClient && s.date)
      .forEach((s) => monthsSet.add(ubDay(s.date).substring(0, 7)));

        // 3. Тооллого эсвэл зардал орсон саруудыг нэмэх:
    (inventoryLogs || [])
      .filter((l) => l.client_id === activeClient && l.date)
      .forEach((l) => monthsSet.add(ubDay(l.date).substring(0, 7)));

    // Хэрэв огт борлуулалт ороогүй шинэ салбар бол одоогийн сарыг харуулна
    if (monthsSet.size === 0) {
      monthsSet.add(new Date().toISOString().substring(0, 7));
    }

    return Array.from(monthsSet).sort().reverse();
  }, [salesLogs, inventoryLogs, activeClient]);

  // Түүхийн «Эхлэх/Дуусах» огноо: сонгосон хүрээний өгөгдлийг шинээр татаж, жагсаалтыг шүүнэ.
  const applyLogRange = (start: string, end: string) => {
    if (!start || !end) return;
    setRangeMode(detectRangeMode(start, end));
    setStartDate(start);
    setEndDate(end);
    void fetchDatabaseData(activeClient, start, end);
  };

  // Сар сонгох үед тухайн сарын эхний ба эцсийн огноог автоматаар бодож датаг дуудах
  const handleMonthChange = (selectedYearMonth: string) => {
    const [year, month] = selectedYearMonth.split("-").map(Number);

    // Тухайн сарын эхний өдөр: YYYY-MM-01
    const firstDay = `${selectedYearMonth}-01`;

    // Тухайн сарын хамгийн сүүлийн өдрийг автоматаар бодно (28, 30 эсвэл 31)
    const lastDayNum = new Date(year, month, 0).getDate();
    const lastDay = `${selectedYearMonth}-${String(lastDayNum).padStart(2, "0")}`;

    setRangeMode("month");
    setStartDate(firstDay);
    setEndDate(lastDay);
    fetchDatabaseData(activeClient, firstDay, lastDay);
  };

  // console.log(liveAnalytics?.menu_performance,"menu_performance")
  // console.log(liveAnalytics?.financial_ladder,"financial_ladder")
  // console.log(liveAnalytics?.tax_summary,"tax_summary")
  // console.log(liveAnalytics?.cashflow_summary,"cashflow_summary")
  // console.log(liveAnalytics?.payroll_summary,"payroll_summary")
  // console.log(liveAnalytics?.top_wasters,"top_wasters")
  // console.log(liveAnalytics?.top_expensive,"top_expensive")
  // console.log(liveAnalytics?.all_inventory_data,"all_inventory_data")
  // console.log(liveAnalytics?.wasted_only,"wasted_only")
  // console.log(liveAnalytics?.underpoured_only,"underpoured_only")
  // console.log(liveAnalytics?.menu_performance,"menu_performance")
  // console.log(liveAnalytics?.all_recipes,"all_recipes")
  // console.log(liveAnalytics?.opex_details,"opex_details")
  // console.log(liveAnalytics?.all_timeline_logs,"all_timeline_logs")
  // console.log(liveAnalytics?.recent_shifts,"recent_shifts")
  // console.log(liveAnalytics?.recent_worker_log,"recent_worker_log")
  // console.log(liveAnalytics?.total_waste_loss,"total_waste_loss")
  // console.log(liveAnalytics?.total_unexplained_waste,"total_unexplained_waste")
  // console.log(liveAnalytics?.total_logged_spoilage,"total_logged_spoilage")
  // console.log(liveAnalytics?.total_logged_testing,"total_logged_testing")
  // console.log(liveAnalytics?.total_logged_staff_meal,"total_logged_staff_meal")
  // console.log(liveAnalytics?.total_logged_other,"total_logged_other")
  // console.log(liveAnalytics?.total_surplus_savings,"total_surplus_savings")
  // console.log(liveAnalytics?.efficiency,"efficiency")
  // ХЭРЭВ KIOSK ГАЛ ТОГООНЫ ТӨХӨӨРӨМЖӨӨС ОРОХ ГЭЖ БАЙГАА БОЛ ЭНЭ ДЭЛГЭЦ ГАРНА:
  if (isKioskLocked) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-zinc-900/60 p-8 rounded-3xl border border-zinc-800 shadow-2xl backdrop-blur-md text-center">



          <p className="text-sm text-zinc-400 mt-1 mb-6">
             Мэдээлэл харахын тулд
            нууц үгээ оруулна уу.
          </p>

          {unlockError && (
            <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 p-3 rounded-xl mb-4 text-sm font-bold">
              {unlockError}
              <div className="mt-1">
                <ErrorActions text={unlockError} />
              </div>
            </div>
          )}

          <form onSubmit={handleUnlockDashboard} className="space-y-4">
            <input
              type="password"
              required
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder="Нууц үг оруулах..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-white text-sm font-semibold focus:border-zinc-700 outline-none text-center tracking-widest"
            />

            {(userRole === null || userRole === "owner") && (
              <label className="flex items-start gap-3 text-left cursor-pointer">
                <input
                  type="checkbox"
                  checked={myDevice}
                  onChange={(e) => setMyDevice(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-white"
                />
                <span className="text-sm text-zinc-200 font-bold">
                  Энэ миний төхөөрөмж
                  <span className="block text-xs text-zinc-400 font-medium">Кафены таблет дээр бүү сонгоорой.</span>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-xl transition text-sm shadow-lg"
            >
              {isUnlocking
                ? "Шалгаж байна..."
                : "Түгжээ тайлах"}
            </button>
          </form>

          {/* ӨӨР ХАЯГААР НЭВТРЭХ: Safari дээр найдвартай гарахын тулд window.location ашиглана */}
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={async () => {
                await clearOwnerKioskCookie();
                await supabase.auth.signOut();
                router.push("/login");
              }}
              className="text-sm text-zinc-400 hover:text-zinc-200 transition underline underline-offset-4 font-bold"
            >
              Өөр хаягаар нэвтрэх
            </button>
          </div>

          {/*  KIOSK РУУ БУЦАХ ТОМ ТОВЧИЙГ Link БОЛГОХ: */}
          <div className="mt-4 pt-4 border-t border-zinc-800">
            <Link
              href="/kiosk"
              className="w-full bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-200 font-bold py-3 rounded-xl text-sm transition flex items-center justify-center gap-2 cursor-pointer"
            >
              Гал тогооны таблет руу буцах
            </Link>
          </div>
        </div>
      </div>
    );
  }
  // АЛТАН ХАМГААЛАЛТ: Эрхийг шалгаж дуустал Ажилтны дэлгэцийг огт харуулахгүй
  //   if (loading && userRole !=="owner") {
  //   return (
  //     <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center select-none">
  //       <div className="relative w-12 h-12 flex items-center justify-center mb-4">
  //         <div className="absolute inset-0 bg-zinc-800 rounded-full " />
  //         <div className="h-8 w-8 border-2 border-zinc-700 border-t-transparent rounded-full animate-spin" />
  //       </div>
  //     </div>
  //   );
  // }

  return (
    <div className="flex h-screen max-sm:h-dvh bg-zinc-950 overflow-hidden max-sm:overflow-clip text-zinc-100 font-sans antialiased selection:bg-zinc-800">
      {/* ========================================== */}
      {/* 1. LEFT SIDEBAR (БОСОО ЦЭС) */}
      {/* ========================================== */}
      {/* УТСАН ДЭЭР: Цэс нээлттэй үед арын дэвсгэрийг бүдгэрүүлэх (Backdrop) */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* БОСОО ЦЭС (Sidebar) */}
      <aside
        className={`
          fixed md:relative inset-y-0 left-0 z-40 h-full
          flex flex-col flex-shrink-0 bg-zinc-950 border-zinc-800/80
          transition-transform duration-150 ease-out overflow-hidden whitespace-nowrap
          ${
            isSidebarOpen
              ? "translate-x-0 w-64 border-r"
              : "-translate-x-full w-64 md:translate-x-0 md:w-0 border-r-0"
          }
        `}
      >
        {/* Logo & Close Button Area */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-zinc-800/80">
          <div className="flex items-center gap-2">
            <div className="bg-black p-1.5 rounded-xl border border-zinc-700/20 flex items-center justify-center">
              <OperlinkLogo className="h-5 w-5" />
            </div>
          </div>

          {/* ХУРААХ ТОВЧ */}
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="text-zinc-400 hover:text-white p-1.5 rounded-lg hover:bg-zinc-800 transition-colors md:block"
            title="Цэс хураах"
          >
            <PanelLeftClose className="h-5 w-5" />
          </button>
        </div>

        {/* Menu Items */}
        <div className="flex-1 overflow-y-auto py-6 flex flex-col gap-1 px-3">
          {isAuthChecking ? (
            /* Ачаалж байх үед харагдах зүүн талын Скелетон (Гялсхийхээс хамгаална) */
            <div className="space-y-3  px-2 pt-4">
              <div className="h-10 bg-zinc-800/60 rounded-xl w-full"></div>
              <div className="h-10 bg-zinc-800/60 rounded-xl w-full"></div>
              <div className="h-10 bg-zinc-800/60 rounded-xl w-full"></div>
            </div>
          ) : (
            <>
              <div className="text-xs font-black text-zinc-500 uppercase tracking-widest px-3 mb-2">
                Үйл ажиллагаа
              </div>

              {/* AI CFO ЗӨВЛӨХ (LAZY LOAD НЭМСЭН) */}
              {isOwner && (
                <>
                  <button
                    onClick={() => {
                      setActiveTab("dashboard");
                      fetchDatabaseData(
                        activeClient,
                        startDate,
                        endDate,
                        true,
                        "dashboard",
                      );
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "dashboard" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                  >
                    <LayoutDashboard className="h-4 w-4" /> Санхүүгийн Самбар
                  </button>
                  <button
                    onClick={() => setActiveTab("alerts")}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "alerts" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                  >
                    Мэдэгдэл ба баталгаа
                  </button>
                  <button
                    onClick={() => {
                      startTransition(() => {
                        setActiveTab("ai_cfo");
                        setLoading(true);
                        fetchDatabaseData(
                          activeClient,
                          startDate,
                          endDate,
                          true,
                          "ai_cfo",
                        ); // CFO нь аналитик шаардана
                      });
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "ai_cfo" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                  >
                    <TerminalSquare className="h-4 w-4" /> OP Ai
                  </button>
                </>
              )}

              {!isOwner && (
                <button
                  onClick={() => setActiveTab("operations")}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "operations" || (userRole === "barista" && activeTab === "dashboard") ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                >
                  <Coffee className="h-4 w-4" /> Үйл ажиллагаа
                </button>
              )}

              {!isOwner && (
                <button
                  onClick={() => router.push("/kiosk")}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-zinc-300 hover:bg-zinc-800/60 transition-all mt-1"
                >
                  <Smartphone className="h-4 w-4" /> Гал тогооны таблет
                </button>
              )}

              <div className="text-xs font-black text-zinc-500 uppercase tracking-widest px-3 mt-6 mb-2">
                Агуулах & Бүртгэл
              </div>

              <button
                onClick={() => {
                  startTransition(() => {
                    setActiveTab("inventory");
                    setLoading(true);
                    fetchDatabaseData(
                      activeClient,
                      startDate,
                      endDate,
                      false,
                      "inventory",
                    ); // Аналитик татахгүй хурдан онгойно
                  });
                }}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "inventory" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
              >
                <Database className="h-4 w-4" /> Агуулахын Тооллого
              </button>

              <button
                onClick={() => {
                  startTransition(() => {
                    setImportFocus(null);
                    setActiveTab("import");
                    setLoading(true);
                    fetchDatabaseData(
                      activeClient,
                      startDate,
                      endDate,
                      false,
                      "import",
                    ); // Аналитик татахгүй хурдан онгойно
                  });
                }}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "import" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
              >
                <UploadCloud className="h-4 w-4" /> Бөөнөөр Импортлох
              </button>

              {isOwner && (
                <>
                  <div className="text-xs font-black text-zinc-500 uppercase tracking-widest px-3 mt-6 mb-2">
                    Тохиргоо
                  </div>
                  <button
                    onClick={() => {
                      setActiveTab("tasks");
                      setLoading(true); // Татах хооронд loading харуулна
                      fetchDatabaseData(
                        activeClient,
                        startDate,
                        endDate,
                        false,
                        "tasks",
                      ); // Зөвхөн Tasks-ийн хүнд датаг татна
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "tasks" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                  >
                    <CheckSquare className="h-4 w-4" /> Ажлын Даалгавар
                  </button>
                  <button
                    onClick={() => {
                      setActiveTab("settings");
                      setLoading(true); // Татах хооронд loading харуулна
                      fetchDatabaseData(
                        activeClient,
                        startDate,
                        endDate,
                        false,
                        "settings",
                      ); // Тохиргооны 10 хүснэгтийг дөнгөж одоо л татна
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === "settings" ? "bg-zinc-800/60 text-zinc-200" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"}`}
                  >
                    <Settings className="h-4 w-4" /> Системийн Тохиргоо
                  </button>
                </>
              )}
            </>
          )}
        </div>
        {/* CHATGPT ЗАГВАРЫН UPGRADE ТОBЧ (Зөвхөн туршилттай үед зүүн цэсэнд ил харагдана) */}
        {tenantInfo?.isTrial && (
          <div className="px-3 pb-2">
            <button
              type="button"
              onClick={() => setShowCheckoutModal(true)}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-between shadow-lg transition active:scale-95 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                  <span>Эрх идэвхжүүлэх</span>
              </span>
              <span className="text-xs bg-zinc-950/20 px-1.5 py-0.5 rounded">
                 Авах
              </span>
            </button>
          </div>
        )}
        {/* User Profile Footer */}
        {user && (
          <div className="p-4 border-t border-zinc-800/80 bg-zinc-900/30">
            <div className="flex items-center justify-between">
              <div className="overflow-hidden">
                <p className="text-white font-bold text-sm truncate">
                  {user.email}
                </p>
                <p className="text-zinc-500 text-xs uppercase font-bold mt-0.5">
                  {userRole == null ? (
                    <span className="inline-block h-3 w-16 rounded bg-zinc-800 animate-pulse align-middle" aria-hidden />
                  ) : (
                    roleLabel(userRole)
                  )}
                </p>
              </div>
              <button
                onClick={handleSignOut}
                title="Гарах"
                className="p-2 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* ========================================== */}
      {/* 2. MAIN CONTENT WRAPPER */}
      {/* ========================================== */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden max-sm:overflow-clip relative">
        {/* TOP HEADER BAR */}
        {/* TOP HEADER BAR */}
        <header className="min-h-16 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80 flex flex-col gap-2 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6 shrink-0 z-10 max-sm:sticky max-sm:top-0 max-sm:z-20 max-sm:bg-zinc-950 max-sm:backdrop-blur-none max-sm:[&>*]:shrink-0">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 max-w-full w-full sm:w-auto">
            {/* HAMBURGER MENU (Зөвхөн цэс хураагдсан үед л гарч ирнэ) */}
            {/* Утсан дээр үргэлж харагдана: гарч ирэхэд бусад товч шилжихгүй. */}
            {(
              <button
                onClick={() => setIsSidebarOpen((v) => !v)}
                className={(isSidebarOpen ? "md:hidden " : "") + "shrink-0 text-zinc-400 hover:text-white p-2 rounded-xl hover:bg-zinc-800 transition-colors cursor-pointer mr-1"}
                title="Цэс дэлгэх"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="shrink-0 min-h-[40px] bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer"
            >
              Тусламж
            </button>
            {isOwner && (
              <button
                type="button"
                disabled={openingKiosk}
                onClick={() => void openOwnerKiosk()}
                className="shrink-0 min-h-[40px] flex items-center gap-1.5 bg-white text-zinc-950 disabled:opacity-60 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer"
              >
                <Smartphone className="h-4 w-4" /> Киоск
              </button>
            )}
            <select
              value={activeClient}
              onChange={(e) => {
                const selected = e.target.value;
                setActiveClient(selected);
                fetchDatabaseData(selected);
              }}
              className="flex-1 min-w-0 sm:flex-none sm:min-w-[9.5rem] sm:max-w-[14rem] truncate min-h-[40px] bg-zinc-900 border border-zinc-700 text-white font-bold text-sm rounded-lg px-2 sm:px-3 py-2 outline-none cursor-pointer focus:border-zinc-700"
            >
              <option value={userClient}>{userClient}</option>
              {/* Хэрэв олон салбартай бол энд map хийж болно */}
            </select>
          </div>

          {/* Ачаалж байх үед Header дээр гарч ирэх гоёмсог ногоон цагираг */}

          <div className="shrink-0 flex items-center justify-center gap-1 sm:gap-2 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800 w-full sm:w-auto">
            <button
              onClick={() => setIsLive(false)}
              className={`min-h-[40px] px-2 sm:px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${!isLive ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-white"}`}
            >
              Жишээ
            </button>
            <button
              onClick={() => setIsLive(true)}
              className={`min-h-[40px] px-2 sm:px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1 ${isLive ? "bg-zinc-800 text-white shadow-md" : "text-zinc-400 hover:text-white"}`}
            >
              <Database className="h-3 w-3" /> Бодит өгөгдөл
            </button>
          </div>
        </header>
        {showHelp && <HelpPanel items={DASHBOARD_HELP} onClose={() => setShowHelp(false)} />}
        {/* SCROLLABLE BODY (Tab Contents go here) */}
      <main className={`flex-1 p-4  relative w-full ${activeTab === "ai_cfo" ? "min-h-0 overflow-y-auto overflow-x-hidden md:p-2" : "overflow-y-auto overflow-x-hidden md:p-8 "}`}>
          <div className="max-w-7xl mx-auto w-full max-w-full relative">
            <CatchupReturnBar
              activeTab={activeTab}
              onBack={() => setActiveTab("dashboard")}
            />
            {/* ЭРХ ДУУССАН ҮЕД ДЭЛГЭЦИЙГ БҮХЭЛД НЬ ТҮГЖИХ (FIXED VIEWPORT LOCK) */}
            {tenantInfo?.isExpired && (
              <div className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
                <ShieldAlert className="h-16 w-16 text-rose-500 mb-4 " />
                <h2 className="text-2xl font-black text-white mb-2">
                  Үйлчилгээний эрх зогссон байна
                </h2>
                <p className="text-zinc-400 text-sm max-w-md mb-6 leading-relaxed">
                  Таны{" "}
                  {tenantInfo.isTrial ? "үнэгүй туршилтын" : "үйлчилгээний"}{" "}
                  хугацаа <strong>{tenantInfo.formattedEndDate}</strong>-нд
                  дууссан байна. Системээ үргэлжлүүлэн ашиглахын тулд эрхээ
                  сунгана уу.
                </p>
                <button
                  onClick={() => setShowCheckoutModal(true)}
                  className="bg-white hover:bg-zinc-200 text-zinc-950 px-8 py-3.5 rounded-2xl font-black transition shadow-lg active:scale-95 cursor-pointer"
                >
                   ЭРХ СЭРГЭЭХ
                </button>
              </div>
            )}

            {/* 3 ХОНОГ ҮЛДСЭН ҮЕД ХАРАГДАХ ДАРУУХАН ШАР ТУУЗ (Vercel, ChatGPT загвар) */}
            {tenantInfo &&
              tenantInfo.daysLeft <= 3 &&
              !tenantInfo.isExpired && (
                <div className="bg-gradient-to-r from-amber-500/10 via-zinc-900 to-zinc-900 border border-amber-500/30 p-3.5 rounded-2xl mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg">
                  <div className="flex items-center gap-2.5">
                    <p className="text-xs text-zinc-300">
                      Таны{" "}
                      {tenantInfo.isTrial
                        ? "14 хоногийн туршилт"
                        : `«${planLabel(tenantInfo.plan, tenantInfo.isTrial)}» эрх`}{" "}
                      <strong>{tenantInfo.formattedEndDate}</strong>-нд дуусна.
                      Үйл ажиллагаагаа тасалдуулахгүйн тулд сунгана уу.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCheckoutModal(true)}
                    className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-3.5 py-1.5 rounded-xl text-xs transition active:scale-95 shrink-0 shadow cursor-pointer"
                  >
                    {tenantInfo.isTrial
                      ? "Албан ёсны эрх авах ➔"
                      : "Эрх сунгах ➔"}
                  </button>
                </div>
              )}

            <div className="max-w-7xl mx-auto w-full max-w-full">
              {noCafe ? (
                <div className="mx-auto mt-10 max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 text-center space-y-4">
                  <p className="text-base font-black text-white">Кафе олдсонгүй. Дахин нэвтэрнэ үү.</p>
                  <button
                    type="button"
                    onClick={async () => {
                      await clearOwnerKioskCookie();
                      await supabase.auth.signOut();
                      router.push("/login");
                    }}
                    className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-xl text-sm"
                  >
                    Гарах
                  </button>
                </div>
              ) : isAuthChecking ? (
                <div className=" space-y-6">
                  {/* 1. Толгой хэсгийн скелетон - Голд нь томорсон цагираг тасралтгүй эргэлдэнэ */}
                  <div className="relative h-24 w-full rounded-2xl border border-zinc-700/50 overflow-hidden flex items-center justify-center">
                    {/* Арын дэвсгэр нь л лугшина (Pulse) */}
                    <div className="absolute inset-0 bg-zinc-800/40 " />

                    {/* Урд талын ногоон цагираг хэзээ ч бүдгэрэхгүй (Relative & Set Middle) */}
                    <div className="relative z-10 flex items-center justify-center">
                      <div className="absolute inset-0 bg-zinc-800 rounded-full " />
                      {/* Арай томруулсан цагираг: h-10 w-10 */}
                      <div className="h-10 w-10 border-[3px] border-zinc-700 border-t-transparent rounded-full animate-spin " />
                    </div>
                  </div>

                  {/* 2. Доод талын 4 картын скелетон (Эдгээр нь хэвийн лугшина) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="h-32 bg-zinc-800/40 rounded-2xl w-full border border-zinc-700/50 "></div>
                    <div className="h-32 bg-zinc-800/40 rounded-2xl w-full border border-zinc-700/50 "></div>
                    <div className="h-32 bg-zinc-800/40 rounded-2xl w-full border border-zinc-700/50 "></div>
                    <div className="h-32 bg-zinc-800/40 rounded-2xl w-full border border-zinc-700/50 "></div>
                  </div>

                  {/* 3. Том графикийн скелетон */}
                  <div className="h-96 bg-zinc-800/40 rounded-2xl w-full border border-zinc-700/50 "></div>
                </div>
              ) : (
                <>
                  {/* ========================================================================= */}
                  {/* 1. САНХҮҮГИЙН ХЯНАЛТ (COGS ALIGNMENT & LIVE FEED БҮХИЙ ШИНЭ ИНТЕРФЕЙС)      */}
                  {/* ========================================================================= */}
                  {userRole === "owner" && (
                  <KeepAliveTab key={activeClient} active={activeTab === "dashboard"}>
                    <>
                      <MissingZSalesNotice
                        clientId={activeClient}
                        onEnterSales={() => setActiveTab("import")}
                      />
                      <NoCountAlertBanner
                        clientId={activeClient}
                        onGoToCount={() => setActiveTab("inventory")}
                      />
                      {tenantInfo && tenantInfo.daysLeft <= 3 && (
                        <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                          {tenantInfo.daysLeft < 0
                            ? "Багцын хугацаа дууссан. AI болон автомат ажил зогсоно. Эрхээ сунгана уу."
                            : `Багц ${tenantInfo.daysLeft} хоногийн дараа дуусна. Эрхээ сунгана уу.`}
                        </div>
                      )}
                    <ShiftStatusCard clientId={activeClient} />
                    <ShiftAccountabilityCard />
                    <GettingStarted
                      clientId={activeClient}
                      pos={{
                        hasSales: salesLogs.some((s: any) => s.client_id === activeClient),
                        unmapped: unmappedSales.length,
                      }}
                      onOpenIngredientImport={() => {
                        setImportFocus("ingredients");
                        setActiveTab("import");
                      }}
                      onTemplateLoaded={() => {
                        void fetchDatabaseData(activeClient, startDate, endDate, true);
                      }}
                      onOpenStep={(step) => {
                        if (step === "count") {
                          setActiveTab("inventory");
                          return;
                        }
                        if (step === "staff") {
                          setActiveTab("tasks");
                          return;
                        }
                        if (step === "pos") {
                          if (salesLogs.some((s: any) => s.client_id === activeClient)) {
                            setCatalogTab("products");
                            setActiveTab("settings");
                          } else {
                            setActiveTab("import");
                          }
                          return;
                        }
                        if (step === "opex") {
                          setActiveTab("settings");
                          return;
                        }
                        if (step === "ingredients") {
                          setCatalogTab("ingredients");
                          setOpenAddNonce((n) => n + 1);
                        } else if (step === "recipe") {
                          setCatalogTab("recipes");
                          setOpenRecipeNonce((n) => n + 1);
                        } else {
                          setFocusTablet(true);
                        }
                        setActiveTab("settings");
                      }}
                    />
                    <OwnerExpenseForm
                      activeClient={activeClient}
                      workerName={
                        user?.user_metadata?.full_name ||
                        user?.email?.split("@")[0] ||
                        "Эзэн"
                      }
                      onSaved={() => {
                        void fetchDatabaseData(activeClient, startDate, endDate, true);
                      }}
                    />
                    <OwnerWasteForm
                      activeClient={activeClient}
                      ingredients={ingredients}
                      workerName={
                        user?.user_metadata?.full_name ||
                        user?.email?.split("@")[0] ||
                        "Эзэн"
                      }
                      onSaved={() => {
                        void fetchDatabaseData(activeClient, startDate, endDate, true);
                      }}
                    />
                    <FinanceTab
                      isLive={isLive}
                      activeClient={activeClient}
                      startDate={startDate}
                      endDate={endDate}
                      setStartDate={setStartDate}
                      setEndDate={setEndDate}
                      rangeMode={rangeMode}
                      setRangeMode={setRangeMode}
                      availableMonths={availableMonths}
                      handleMonthChange={handleMonthChange}
                      priceSpikeAlerts={priceSpikeAlerts}
                      liveAnalytics={displayAnalytics(liveAnalytics, liveAnalyticsKey, rangeKey(activeClient, startDate, endDate))}
                      loading={loading}
                      setLoading={setLoading}
                      productsList={productsList}
                      fetchDatabaseData={fetchDatabaseData}
                      tenantInfo={tenantInfo}
                      setShowWasteGuideModal={setShowWasteGuideModal}
                      setActiveTab={setActiveTab}
                      setCatalogTab={setCatalogTab}
                       setShowCheckoutModal={setShowCheckoutModal}
                       setUpsellFeature = {setUpsellFeature}
                    />
                    </>
                  </KeepAliveTab>
                  )}

                  {userRole === "owner" && (
                    <KeepAliveTab key={activeClient} active={activeTab === "alerts"}>
                      <AlertsPanel />
                    </KeepAliveTab>
                  )}

         {/* 2. AI CFO CHAT TAB (OWNER ONLY) */}

              {userRole === "owner" && (
                <div key={activeClient} className={activeTab === "ai_cfo" ? "block" : "hidden"}>
                  {String(tenantInfo?.plan || "").toLowerCase() === "starter" && !tenantInfo?.isTrial ? (
                    <StarterAiLock
                      onUpgrade={() => {
                        setUpsellFeature("AI CFO Санхүүгийн зөвлөх");
                        setCheckoutInitialPlan("professional");
                        setShowCheckoutModal(true);
                      }}
                    />
                  ) : (
                    <AiCfoChat
                      activeClient={activeClient}
                      startDate={startDate}
                      endDate={endDate}
                      rangeMode={rangeMode}
                    />
                  )}
                </div>
              )}
                  {/* 3.  STAFF PORTAL (INPUTS) */}
                  <KeepAliveTab key={activeClient} active={activeTab === "operations"}>
                    <div>
                      {/* ЗӨВХӨН АЖИЛТАНД ХАРАГДАХ PIN ТОХИРУУЛАХ КАРТ */}
                      {userRole !== "owner" && (
                        <div className="bg-zinc-900/60 p-4 rounded-2xl border border-zinc-800 mb-6 flex flex-col sm:flex-row sm:flex-wrap justify-between items-start sm:items-center gap-4">
                          <div>
                            <p className="text-sm font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                             Миний таблетын PIN код
                            </p>
                            <p className="text-sm text-zinc-400 mt-0.5">
                              Гал тогооны таблет дээр нэвтрэх нууц код.
                              <span className="ml-2 font-mono font-black text-sm text-zinc-200 bg-zinc-950 px-2.5 py-1 rounded-lg border border-zinc-700">
                                PIN нууцлагдсан
                              </span>
                            </p>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto">
                            <input
                              type="password"
                              maxLength={4}
                              value={myPin}
                              onChange={(e) =>
                                setMyPin(e.target.value.replace(/\D/g, ""))
                              }
                              placeholder="Шинэ PIN (4 тоо)"
                              className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-center text-white font-bold text-sm tracking-widest w-32 focus:border-zinc-700 outline-none"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (myPin.length !== 4) {
                                  setMyPinNotice({ text: "PIN код 4 оронтой тоо байх ёстой.", error: true });
                                  return;
                                }
                                setMyPinNotice(null);
                                const {
                                  data: { session },
                                } = await supabase.auth.getSession();
                                const res = await fetch("/api/staff/pin", {
                                  method: "POST",
                                  headers: {
                                    "Content-Type": "application/json",
                                    Authorization: `Bearer ${session?.access_token || ""}`,
                                  },
                                  body: JSON.stringify({ pin: myPin }),
                                });
                                const data = await res.json().catch(() => ({}));
                                if (!res.ok) {
                                  setMyPinNotice({ text: data.message || "PIN хадгалж чадсангүй.", error: true });
                                } else {
                                  setMyPin("");
                                  setMyPinNotice({ text: "PIN хадгалагдлаа. Таблет дээр шинэ кодоо ашиглана уу.", error: false });
                                }
                              }}
                              className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-2 rounded-xl text-sm transition"
                            >
                              Шинэчлэх
                            </button>
                          </div>
                          {myPinNotice && (
                            <p
                              role="status"
                              className={`w-full text-sm font-bold ${myPinNotice.error ? "text-rose-300" : "text-emerald-300"}`}
                            >
                              {myPinNotice.text}
                            </p>
                          )}
                          {myPinNotice?.error && <ErrorActions text={myPinNotice.text} className="text-rose-300" />}
                        </div>
                      )}
                    </div>
                  </KeepAliveTab>

                  {/* 5. SPREADSHEET BULK STOCK TAKE TAB */}
                  <KeepAliveTab key={activeClient} active={activeTab === "inventory"}>
                    <InventoryTab
                      active={activeTab === "inventory"}
                      onAddIngredients={() => {
                        setCatalogTab("ingredients");
                        setOpenAddNonce((n) => n + 1);
                        setActiveTab("settings");
                      }}
                      activeClient={activeClient}
                      ingredients={ingredients}
                      setIngredients={setIngredients}
                      liveAnalytics={liveAnalytics}
                      loading={loading}
                      fetchDatabaseData={fetchDatabaseData}
                      translationsCache={translationsCache}
                      setTranslationsCache={setTranslationsCache}
                      editingTranslation={editingTranslation}
                      setEditingTranslation={setEditingTranslation}
                    />
                  </KeepAliveTab>

                  {/* 6. BULK CLIPBOARD PASTE TAB */}

                  <KeepAliveTab key={activeClient} active={activeTab === "import"}>
                    <ImportTab
                      focusSection={importFocus}
                      onFocusConsumed={() => setImportFocus(null)}
                      activeClient={activeClient}
                      startDate={startDate}
                      endDate={endDate}
                      ingredients={ingredients}
                      salesLogs={salesLogs}
                      inventoryLogs={inventoryLogs}
                      productsList={productsList}
                      setProductsList={setProductsList}
                      learnedMenus={learnedMenus}
                      learnedCategories={learnedCategories}
                      userRole={userRole ?? ""}
                      user={user}
                      loading={loading}
                      setLoading={setLoading}
                      fetchDatabaseData={fetchDatabaseData}
                      setAutoPilotActivity={setAutoPilotActivity}
                      updatePendingReview={updatePendingReview}
                    />
                  </KeepAliveTab>

                  {/* 7. TASK & ROLE MANAGEMENT TAB */}
                  {userRole === "owner" && (
                  <KeepAliveTab key={activeClient} active={activeTab === "tasks"}>
                    <TasksTab
                      activeClient={activeClient}
                      workersList={workersList}
                      payProfiles={payProfiles}
                      companyRoles={companyRoles}
                      tasks={tasks}
                      shifts={shifts}
                      loading={loading}
                      setLoading={setLoading}
                      fetchDatabaseData={fetchDatabaseData}
                      setSelectedImageModal={setSelectedImageModal}
                    />
                  </KeepAliveTab>
                  )}

                  {/* DYNAMIC DAILY OPERATIONAL AUDIT TIMELINE */}
                  {userRole === "owner" &&
                    activeTab !== "inventory" &&
                    activeTab !== "import" &&
                    activeTab !== "ai_cfo" &&
                    activeTab !== "operations" &&
                    activeTab !== "sales" &&
                    activeTab !== "dashboard" &&
                    activeTab !== "settings" && (
                      <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 mb-8 mt-8">
                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 pb-4 border-b border-zinc-800">
                          <div>
                            <h3 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                              <Activity className="h-5 w-5 text-zinc-200" />
                              Өдөр тутмын үйл ажиллагааны Хяналтын Лог
                            </h3>
                            <p className="text-sm text-zinc-400 mt-1">
                              Ажилтан тус бүрийн хийсэн бүх гүйлгээ, зураг болон
                              баримтын хяналт
                            </p>
                          </div>

                          {/* Date & Worker Range Filter Inputs */}
                          <div className="flex items-center gap-4 bg-zinc-950 px-4 py-2 rounded-xl border border-zinc-800 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-zinc-400">
                                Ажилтан Хайх:
                              </span>
                              <input
                                type="text"
                                value={workerSearchQuery}
                                onChange={(e) =>
                                  setWorkerSearchQuery(e.target.value)
                                }
                                placeholder="Нэр бичих..."
                                className="bg-transparent text-sm text-white font-bold outline-none border-0 p-0 focus:ring-0 w-36 placeholder:text-zinc-600"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-zinc-400">
                                Эхлэх:
                              </span>
                              <input
                                type="date"
                                value={startDate}
                                onChange={(e) => applyLogRange(e.target.value, endDate < e.target.value ? e.target.value : endDate)}
                                className="bg-transparent text-sm text-white font-bold outline-none cursor-pointer border-0 p-0"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-zinc-400">
                                Дуусах:
                              </span>
                              <input
                                type="date"
                                value={endDate}
                                onChange={(e) => applyLogRange(startDate > e.target.value ? e.target.value : startDate, e.target.value)}
                                className="bg-transparent text-sm text-white font-bold outline-none cursor-pointer border-0 p-0"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left">
                            <thead className="sticky top-0 bg-zinc-900/90 backdrop-blur">
                              <tr className="text-zinc-400 text-sm font-bold uppercase border-b border-zinc-800">
                                <th className="pb-3 px-2">Төрөл</th>
                                <th className="pb-3 px-2">Ажилтан</th>
                                <th className="pb-3 px-2">Барааны Нэр</th>
                                <th className="pb-3 px-2 text-right">Хэмжээ</th>
                                <th className="pb-3 px-2 text-right">
                                  Үнэ
                                </th>
                                <th className="pb-3 px-2 text-center">
                                  Баримт
                                </th>
                                <th className="pb-3 px-2">Тайлбар</th>
                                <th className="pb-3 px-2">Огноо</th>
                                <th className="pb-3 px-2 text-center">Засвар</th>
                              </tr>
                            </thead>
                            <tbody className="text-sm divide-y divide-slate-800/50">
                              {inventoryLogs.filter((log) => {
                                const logDate = log.date
                                  ? ubDay(log.date)
                                  : "";
                                const dateMatch =
                                  logDate >= startDate && logDate <= endDate;

                                // Live, case-insensitive partial match search logic
                                const workerMatch =
                                  !workerSearchQuery.trim() ||
                                  (log.worker_name || "Үл мэдэгдэх")
                                    .toLowerCase()
                                    .includes(
                                      workerSearchQuery.toLowerCase().trim(),
                                    );

                                return (
                                  dateMatch &&
                                  workerMatch &&
                                  log.client_id === activeClient
                                );
                              }).length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={9}
                                    className="py-8 text-center text-zinc-500 italic"
                                  >
                                    Энэ хугацаанд агуулахын ямар нэгэн хөдөлгөөн
                                    бүртгэгдээгүй байна.
                                  </td>
                                </tr>
                              ) : (
                                inventoryLogs
                                  .filter((log) => {
                                    const logDate = log.date
                                      ? ubDay(log.date)
                                      : "";
                                    const dateMatch =
                                      logDate >= startDate &&
                                      logDate <= endDate;

                                    // Same dynamic search matching applied to the mapping loop
                                    const workerMatch =
                                      !workerSearchQuery.trim() ||
                                      (log.worker_name || "Үл мэдэгдэх")
                                        .toLowerCase()
                                        .includes(
                                          workerSearchQuery
                                            .toLowerCase()
                                            .trim(),
                                        );

                                    return (
                                      dateMatch &&
                                      workerMatch &&
                                      log.client_id === activeClient
                                    );
                                  })
                                  .slice(
                                    (activityLogPage(inventoryLogs) - 1) * LOG_PAGE,
                                    activityLogPage(inventoryLogs) * LOG_PAGE,
                                  )
                                  .map((log, logIdx, logRows) => {
                                    const logDay = log.date ? ubDay(log.date) : "";
                                    const prevDay = logIdx > 0 && logRows[logIdx - 1].date ? ubDay(logRows[logIdx - 1].date) : null;
                                    const showDayHeader = logIdx === 0 || prevDay !== logDay;
                                    const ing = ingredients.find(
                                      (i) => i.id === log.ingredient_id,
                                    );
                                    const name = ing
                                      ? ing.name
                                      : log.non_food_item || "Unknown";
                                    const unit = ing ? ing.unit : "ш";
                                    const noteText = (
                                      log.notes || ""
                                    ).toLowerCase();
                                    const isPhotoVerified =
                                      noteText.includes("scan") ||
                                      noteText.includes("e-barimt") ||
                                      noteText.includes("proof") ||
                                      noteText.includes("зураг");

                                    return (
                                      <React.Fragment key={log.id}>
                                      {showDayHeader && (
                                        <tr className="bg-zinc-900/70">
                                          <td colSpan={9} className="py-2 px-2 text-xs font-black text-zinc-300">
                                            {logDay || "—"}
                                          </td>
                                        </tr>
                                      )}
                                      <tr className="hover:bg-zinc-900/30">
                                        <td className="py-3 px-2">
                                          <span
                                            className={`px-2 py-1 rounded-lg text-sm font-black uppercase ${
                                              log.type === "purchase"
                                                ? "bg-zinc-800/60 text-zinc-300"
                                                : log.type === "count"
                                                  ? "bg-zinc-800/60 text-zinc-300"
                                                  : "bg-rose-500/10 text-rose-400"
                                            }`}
                                          >
                                            {log.non_food_item?.includes("Касс") ? "Касс" : logTypeLabel(log.type, log.notes)}
                                          </span>
                                          {logEdits[log.id]?.length ? (
                                            <span className="ml-1.5 text-xs font-bold text-zinc-400 border border-zinc-700 rounded-md px-1.5 py-0.5">Засварласан</span>
                                          ) : null}
                                        </td>
                                        {/* АЖИЛТАН БАГАНА */}
                                        <td className="py-3 px-2 text-zinc-300 font-medium">
                                          <div>{staffDisplayName(workersList.find((w) => w.id === log.staff_id)?.full_name || log.worker_name || "Үл мэдэгдэх")}</div>
                                          <div className="text-xs text-zinc-500">
                                            {(() => {
                                              const shift = shifts.find((s) => s.id === log.shift_id);
                                              return shift
                                                ? `${shift.character_role || "Ээлж"} · ${ubDay(shift.start_time)}`
                                                : "Ээлж бүртгэгдээгүй";
                                            })()}
                                          </div>
                                        </td>
                                        <td className="py-3 px-2 font-bold text-zinc-200">
                                          {name}
                                        </td>
                                        <td className="py-3 px-2 text-right font-semibold">
                                          {Math.abs(
                                            log.quantity,
                                          ).toLocaleString()}{" "}
                                          {unit}
                                        </td>
                                        <td className="py-3 px-2 text-right text-zinc-400">
                                          {log.total_cost
                                            ? `${parseFloat(log.total_cost).toLocaleString()}₮`
                                            : "—"}
                                        </td>
                                        <td className="py-3 px-2 text-center">
                                          {log.image_url ? (
                                            <button
                                              onClick={() =>
                                                setSelectedImageModal({
                                                  url: log.image_url,
                                                  title: `Нотлох баримт: ${name}`,
                                                  subtitle: `${staffDisplayName(log.worker_name)} • ${new Date(log.date).toLocaleString("sv-SE", { timeZone: "Asia/Ulaanbaatar" }).slice(0, 16)}`,
                                                })
                                              }
                                              className="bg-zinc-800/60 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 px-2.5 py-1 rounded-lg text-sm font-black transition flex items-center gap-1 mx-auto"
                                            >
                                              <Camera className="h-3 w-3" />{" "}
                                              Зураг үзэх
                                            </button>
                                          ) : isPhotoVerified ? (
                                            <span className="bg-zinc-800/60 text-zinc-200 px-2 py-1 rounded-lg text-sm font-bold border border-zinc-700/20">
                                              Баримттай
                                            </span>
                                          ) : log.type === "purchase" ? (
                                            <span className="bg-rose-500/10 text-rose-400 px-2 py-1 rounded-lg text-sm font-bold border border-rose-500/20">
                                              Зураггүй
                                            </span>
                                          ) : (
                                            <span className="text-zinc-500 text-sm italic">
                                              Дотоод
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-3 px-2 text-zinc-400 max-w-[200px] truncate">
                                          {["spoilage", "testing", "staff_meal", "other", "spill", "spilled"].includes(String(log.type || "").toLowerCase())
                                            ? (wasteFeedDetail({ type: log.type, notes: log.notes, worker: log.worker_name }) || "—")
                                            : (displaySourceNote(log.notes) || "—")}
                                        </td>
                                        <td className="py-3 px-2 text-zinc-400 text-sm font-mono">
                                          {log.date
                                            ? new Date(log.date).toLocaleString("sv-SE", {
                                                year: "numeric",
                                                month: "2-digit",
                                                day: "2-digit",
                                                hour: "2-digit",
                                                minute: "2-digit",
                                                timeZone: "Asia/Ulaanbaatar",
                                              })
                                            : "—"}
                                          {log.created_at && log.date && ubDay(log.created_at) !== ubDay(log.date) ? (
                                            <span className="block text-xs text-zinc-500">
                                              Оруулсан: {new Date(log.created_at).toLocaleString("sv-SE", {
                                                year: "numeric",
                                                month: "2-digit",
                                                day: "2-digit",
                                                hour: "2-digit",
                                                minute: "2-digit",
                                                timeZone: "Asia/Ulaanbaatar",
                                              })}
                                            </span>
                                          ) : null}
                                        </td>
                                        <td className="py-3 px-2 text-center whitespace-nowrap">
                                          <button
                                            type="button"
                                            onClick={() => setEditingLog(log)}
                                            className="text-xs font-bold text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
                                          >
                                            Засах
                                          </button>
                                          {logEdits[log.id]?.length ? (
                                            <button
                                              type="button"
                                              onClick={() => setHistoryLogId(historyLogId === log.id ? null : log.id)}
                                              className="ml-2 text-xs font-bold text-zinc-400 hover:text-white underline underline-offset-2 cursor-pointer"
                                            >
                                              Өөрчлөлтийн түүх
                                            </button>
                                          ) : null}
                                        </td>
                                      </tr>
                                      {historyLogId === log.id && logEdits[log.id]?.length ? (
                                        <tr className="bg-zinc-950/60">
                                          <td colSpan={9} className="px-4 py-2">
                                            <ul className="space-y-1 text-xs text-zinc-300">
                                              {logEdits[log.id].map((edit: any) => (
                                                <li key={edit.id} className="font-mono">
                                                  {edit.edited_at
                                                    ? new Date(edit.edited_at).toLocaleString("sv-SE", { timeZone: "Asia/Ulaanbaatar" }).slice(0, 16)
                                                    : "—"}
                                                  {" · "}
                                                  {edit.edited_by_email || "—"}
                                                  {" · "}
                                                  {LOG_EDIT_FIELD_LABELS[edit.field] || edit.field}: {logEditValue(edit.field, edit.old_value)} → {logEditValue(edit.field, edit.new_value)}
                                                </li>
                                              ))}
                                            </ul>
                                          </td>
                                        </tr>
                                      ) : null}
                                      </React.Fragment>
                                    );
                                  })
                              )}
                            </tbody>
                          </table>
                        </div>
                        {(() => {
                          const total = activityLogFiltered(inventoryLogs).length;
                          const totalPages = Math.max(1, Math.ceil(total / LOG_PAGE));
                          const page = activityLogPage(inventoryLogs);
                          return (
                            <div className="pt-3">
                              <Pagination page={page} totalPages={totalPages} total={total} onPage={(next) => setLogPageState({ page: next, key: activityLogKey })} />
                            </div>
                          );
                        })()}
                      </div>
                    )}

                  {/* 8. 100% ДИНАМИК САНХҮҮ, ХӨРӨНГӨ, ТОХИРГООНЫ ТАБ */}
                  {userRole === "owner" && (
                  <KeepAliveTab key={activeClient} active={activeTab === "settings"}>
                    <div className="space-y-6">
                      {/* ХЭРЭГЛЭГЧИЙН ИДЭВХТЭЙ БАГЦЫН МЭДЭЭЛЭЛ (SETTINGS) */}
                      <div className="bg-zinc-900/60 p-5 rounded-2xl border border-zinc-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-xl">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-zinc-200"></span>
                            <h3 className="font-black text-white text-sm uppercase">
                              Идэвхтэй багц:{" "}
                              <span className="text-zinc-200">
                                {planLabel(tenantInfo?.plan, tenantInfo?.isTrial)}
                              </span>
                            </h3>
                            {tenantInfo?.isTrial && (
                              <span className="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-black">
                                Туршилт
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400">
                            Дараагийн сунгалт:{" "}
                            <strong className="text-zinc-200">
                              {tenantInfo?.formattedEndDate || "2026.11.20"}{" "}
                              хүртэл
                            </strong>
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowCheckoutModal(true)}
                          className="bg-zinc-800 hover:bg-zinc-700 text-white font-bold px-4 py-2 rounded-xl text-xs transition border border-zinc-700 active:scale-95 cursor-pointer"
                        >
                          {tenantInfo?.isTrial ? "Эрх идэвхжүүлэх" : "Хугацаа сунгах"}
                        </button>
                      </div>

                      <SettingsTab
                        catalogTab={catalogTab}
                        setCatalogTab={setCatalogTab}
                        openAddNonce={openAddNonce}
                        openRecipeNonce={openRecipeNonce}
                        focusTablet={focusTablet}
                        onTabletFocused={() => setFocusTablet(false)}
                        user={user}
                        startDate={startDate}
                        endDate={endDate}
                        activeClient={activeClient}
                        salesLogs={salesLogs}
                        missingRecipeNames={liveAnalytics?.financial_ladder?.unmatched_sales_names || []}
                        learnedMenus={learnedMenus}
                        fixedAssets={fixedAssets}
                        fixedOpexList={fixedOpexList}
                        initialCash={initialCash}
                        setInitialCash={setInitialCash}
                        initialBank={initialBank}
                        setInitialBank={setInitialBank}
                        taxMode={taxMode}
                        setTaxMode={setTaxMode}
                        kioskLogoUrl={kioskLogoUrl}
                        setKioskLogoUrl={setKioskLogoUrl}
                        categoryMargins={categoryMargins}
                        setCategoryMargins={setCategoryMargins}
                        loading={loading}
                        setLoading={setLoading}
                        fetchDatabaseData={fetchDatabaseData}
                        productRecipeStatus={productRecipeStatus}
                        unmappedSales={unmappedSales}
                        handleExportRecipeBackup={handleExportRecipeBackup}
                        handleExportToExcel={handleExportToExcel}
                        handleJsonFileSelect={handleJsonFileSelect}
                        pendingCategoryReview={pendingCategoryReview}
                        updatePendingReview={updatePendingReview}
                        commitFinalSales={commitFinalSales}
                        visible={activeTab === "settings"}
                        isOwner={userRole === "owner"}
                      />
                    </div>
                  </KeepAliveTab>
                  )}

                  {/* FULL-SCREEN EVIDENCE IMAGE VIEWER MODAL */}
                  {selectedImageModal && (
                    <div
                      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
                      onClick={() => setSelectedImageModal(null)}
                    >
                      <div
                        className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-between items-center pb-3 border-b border-zinc-800">
                          <div>
                            <h3 className="text-base font-black text-white">
                              {selectedImageModal.title}
                            </h3>
                            {selectedImageModal.subtitle && (
                              <p className="text-sm text-zinc-400 mt-0.5">
                                {selectedImageModal.subtitle}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={() => setSelectedImageModal(null)}
                            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white px-3 py-1.5 rounded-xl text-sm font-bold transition"
                          >
                            ✕ Хаах
                          </button>
                        </div>

                        <div className="flex-1 min-h-0 py-4 flex items-center justify-center overflow-auto">
                          <SignedImg
                            stored={selectedImageModal.url}
                            alt="Evidence Preview"
                            onSigned={setSignedEvidenceUrl}
                            className="max-h-[65vh] w-auto rounded-2xl object-contain shadow-md border border-zinc-800"
                          />
                        </div>

                        <div className="pt-2 border-t border-zinc-800 flex justify-end">
                          {signedEvidenceUrl && (
                          <a
                            href={signedEvidenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-white hover:bg-zinc-200 text-zinc-950 font-bold px-4 py-2 rounded-xl text-sm transition flex items-center gap-1.5"
                          >
                            <span>Эх хувилбараар нээх</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* UNEXPLAINED WASTE ANALYSIS GUIDE MODAL */}
                  {showWasteGuideModal && (
                    <div
                      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
                      onClick={() => setShowWasteGuideModal(false)}
                    >
                      <div
                        className="bg-zinc-950 border border-zinc-700 rounded-3xl p-6 md:p-8 max-w-3xl w-full shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-between items-start border-b border-zinc-800 pb-4">
                          <div>
                            <h3 className="text-lg md:text-xl font-black text-white flex items-center gap-2">
                              <Search className="h-6 w-6 text-zinc-300" />
                              Алдагдлын Шинжилгээний Гарын Авлага
                            </h3>
                            <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
                              Систем дээр үүссэн "Тайлбаргүй зөрүү" ихэвчлэн
                              тооллого, орц, эсвэл бүртгээгүй худалдан авалт,
                              борлуулалтаас үүсдэг. Дараах 4 нөхцөлийг шалгаарай.
                            </p>
                          </div>
                          <button
                            onClick={() => setShowWasteGuideModal(false)}
                            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-3 py-1.5 rounded-xl text-sm font-bold transition"
                          >
                            ✕ Хаах
                          </button>
                        </div>
                        {/* AI ЗӨВЛӨХТЭЙ ЯРИЛЦАХ ЗААВАР */}
                        <div className="bg-zinc-800/60 border border-blue-500/30 p-5 rounded-2xl mb-6">
                          <h4 className="font-black text-zinc-300 text-sm flex items-center gap-2 mb-2">
                            <Bot className="h-5 w-5" />
                            AI Зөвлөхөөс хэрхэн асуух вэ? (Хамгийн хурдан арга)
                          </h4>
                          <p className="text-sm text-zinc-300 mb-3 leading-relaxed">
                            Зөрүүний шалтгааныг өөрөө таах шаардлагагүй.{" "}
                            <strong>"AI Зөвлөх"</strong> таб руу ороод доорх
                            асуултуудаас хуулж асуугаарай. AI датаг шинжлээд
                            дахин тоолох, орц шалгах зэрэг дараагийн алхмыг санал болгоно.
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="bg-zinc-950 border border-zinc-800 p-3 rounded-xl">
                              <p className="text-xs text-zinc-500 font-bold mb-1 uppercase">
                                Жишээ асуулт 1:
                              </p>
                              <p className="text-sm text-white font-mono">
                                "Өнөөдрийн 15,000₮-ийн сүүний зөрүү юунаас болсон
                                байж болох вэ? Орц, бүртгэлийг шалгаж өг."
                              </p>
                            </div>
                            <div className="bg-zinc-950 border border-zinc-800 p-3 rounded-xl">
                              <p className="text-xs text-zinc-500 font-bold mb-1 uppercase">
                                Жишээ асуулт 2:
                              </p>
                              <p className="text-sm text-white font-mono">
                                "Сүү, Кофе хоёр зэрэгцээд дутсан байна. Бүртгээгүй
                                борлуулалт эсвэл худалдан авалт байна уу? Z тайлантай
                                тулгаж шалгая."
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* НӨХЦӨЛ 1 */}
                          <div className="bg-zinc-900 p-5 rounded-2xl border border-zinc-800 hover:border-zinc-700 transition">
                            <div className="flex items-center gap-3 mb-3">
                              <div className="bg-zinc-800/60 p-2 rounded-xl">
                                <Coffee className="h-5 w-5 text-zinc-200" />
                              </div>
                              <h4 className="font-bold text-zinc-200 text-sm">
                                1. Орц хэтрүүлэлт
                              </h4>
                            </div>
                            <p className="text-sm text-zinc-400 mb-2">
                              <strong>Шинж тэмдэг:</strong> Аяга бүрээс 10-20мл
                              гэх мэт маш бага хэмжээгээр, тогтмол дутаад байх.
                            </p>
                            <div className="bg-white/5 border-l-2 border-zinc-700 p-2.5 text-sm text-zinc-300/90 rounded-r-lg">
                              <strong>Авах арга хэмжээ:</strong> Бариста нарт
                              сүүний хөөсрүүлэгч савны зураасаар сүүгээ тааруулж
                              хийхийг анхааруулах, кофены бутлагчийн (grinder)
                              граммын тохиргоог дахин жигнэж тааруулах.
                            </div>
                          </div>

                          {/* НӨХЦӨЛ 2 */}
                          <div className="bg-zinc-900 p-5 rounded-2xl border border-zinc-800 hover:border-zinc-700 transition">
                            <div className="flex items-center gap-3 mb-3">
                              <div className="bg-zinc-800/60 p-2 rounded-xl">
                                <Layers3 className="h-5 w-5 text-zinc-300" />
                              </div>
                              <h4 className="font-bold text-zinc-200 text-sm">
                                2. Бүртгэхээ мартсан
                              </h4>
                            </div>
                            <p className="text-sm text-zinc-400 mb-2">
                              <strong>Шинж тэмдэг:</strong> Ажилтан хоолондоо
                              хэрэглэсэн, эсвэл санамсаргүй асгасан ч Kiosk-д
                              оруулж амжаагүй байх.
                            </p>
                            <div className="bg-blue-500/5 border-l-2 border-blue-500 p-2.5 text-sm text-zinc-300/90 rounded-r-lg">
                              <strong>Авах арга хэмжээ:</strong> Ажилтнаас
                              асуух. Хэрэв асгасан байвал Таблет руу ороод "1л
                              сүү асгасан" гэж нөхөж оруулахад л системийн энэ
                              алдагдал автоматаар 0 болж засагдана.
                            </div>
                          </div>

                          {/* НӨХЦӨЛ 3 */}
                          <div className="bg-zinc-900 p-5 rounded-2xl border border-rose-900/50 hover:border-rose-500/30 transition md:col-span-2">
                            <div className="flex items-center gap-3 mb-3">
                              <div className="bg-rose-500/10 p-2 rounded-xl">
                                <DollarSign className="h-5 w-5 text-rose-400" />
                              </div>
                              <h4 className="font-bold text-rose-400 text-sm">
                                3. Бэлэн мөнгөний тооцоо зөрөх
                              </h4>
                            </div>
                            <p className="text-sm text-zinc-400 mb-2">
                              <strong>Шинж тэмдэг:</strong> Системд ямар ч
                              борлуулалт (Орлого) ороогүй мөртлөө Сүү, Кофе үр,
                              Аяга 3 зэрэг дутсан байх.
                            </p>
                            <div className="bg-rose-500/5 border-l-2 border-rose-500 p-2.5 text-sm text-rose-300/90 rounded-r-lg flex flex-col gap-1.5">
                              <span>
                                <strong>Авах арга хэмжээ:</strong> Бүртгээгүй
                                борлуулалт байж болзошгүй. Өдрийн Z тайлан болон ПОС-ын
                                борлуулалтыг системийн борлуулалттай тулгаж шалгана уу.
                              </span>
                              <span>
                                Агуулахын Тооллого цэсний "Үйл ажиллагааны
                                Хяналтын Лог" хэсгээс зөрүү гарсан цагийг шүүж,
                                дараагийн хаалтад дахин тоолно уу.
                              </span>
                            </div>
                          </div>

                          {/* НӨХЦӨЛ 4 */}
                          <div className="bg-zinc-900 p-5 rounded-2xl border border-amber-900/50 hover:border-amber-500/30 transition md:col-span-2">
                            <div className="flex items-center gap-3 mb-3">
                              <div className="bg-amber-500/10 p-2 rounded-xl">
                                <AlertTriangle className="h-5 w-5 text-amber-400" />
                              </div>
                              <h4 className="font-bold text-amber-400 text-sm">
                                4. Том асгаралт эсвэл бүртгээгүй хэрэглээ
                              </h4>
                            </div>
                            <p className="text-sm text-zinc-400 mb-2">
                              <strong>Шинж тэмдэг:</strong> Бүтэн 1 хайрцаг сүү
                              (12л), эсвэл 1 бүтэн уут кофе гэнэт алга болох.
                            </p>
                            <div className="bg-amber-500/5 border-l-2 border-amber-500 p-2.5 text-sm text-amber-300/90 rounded-r-lg">
                              <strong>Авах арга хэмжээ:</strong> Kiosk дээр
                              "Хаягдал" бүртгэгдээгүй бол дараагийн хаалтад дахин
                              тоолж, асгарсан эсвэл бүртгээгүй худалдан авалт байвал
                              Kiosk дээр нөхөж бүртгэнэ үү.
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ========================================================================= */}
                  {/* JSON НӨӨЦӨӨС БҮГДИЙГ ЭСВЭЛ СОНГОЖ СЭРГЭЭХ ЦОНХ                        */}
                  {/* ========================================================================= */}
                  {jsonBackupModal && (
                    <div
                      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 animate-in fade-in duration-150"
                      onClick={() => setJsonBackupModal(null)}
                    >
                      <div
                        className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-lg shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                          <div>
                            <h3 className="text-base font-black text-white flex items-center gap-2">
                              <span>Нөөц Файлаас Жор Сэргээх</span>
                            </h3>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              Файлд нийт{" "}
                              <strong className="text-zinc-300">
                                {
                                  Object.keys(jsonBackupModal.recipesByProduct)
                                    .length
                                }
                              </strong>{" "}
                              бүтээгдэхүүний жор байна.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setJsonBackupModal(null)}
                            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            ✕ Хаах
                          </button>
                        </div>

                        {/* БҮГДИЙГ НЭГ ДОР СЭРГЭЭХ ТОМ ТОВЧ */}
                        <button
                          type="button"
                          onClick={handleRestoreAllFromJson}
                          className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-2xl text-xs transition shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                        >
                          <span>✓ БҮХ ЖОРЫГ БӨӨНӨӨР НЬ СЭРГЭЭХ</span>
                        </button>

                        <div className="relative flex py-1 items-center">
                          <div className="flex-grow border-t border-zinc-800"></div>
                          <span className="flex-shrink mx-3 text-xs text-zinc-500 font-bold uppercase">
                            эсвэл тус тусад нь сонгох
                          </span>
                          <div className="flex-grow border-t border-zinc-800"></div>
                        </div>

                        {/* ТУХАЙЛСАН ЖОРЫГ СОНГОЖ СЭРГЭЭХ ЖАГСААЛТ (Жишээ нь: Chicken Sandwich) */}
                        <div className="flex-1 overflow-y-auto space-y-2 pr-1 divide-y divide-slate-800/60">
                          {Object.keys(jsonBackupModal.recipesByProduct).map(
                            (pName) => {
                              const itemsCount =
                                jsonBackupModal.recipesByProduct[pName].length;
                              return (
                                <div
                                  key={pName}
                                  className="pt-2 flex justify-between items-center text-xs"
                                >
                                  <div>
                                    <span className="font-bold text-white text-sm block">
                                      {pName}
                                    </span>
                                    <span className="text-xs text-zinc-400 font-mono">
                                      {itemsCount} төрлийн орцтой
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRestoreSingleRecipe(pName)
                                    }
                                    className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 px-3 py-1.5 rounded-xl text-xs font-black transition active:scale-95 cursor-pointer"
                                  >
                                    Сэргээх
                                  </button>
                                </div>
                              );
                            },
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            {/* ТӨЛБӨРИЙН БЭЛЭН ЦОНХ (CHECKOUT MODAL) */}
            <CheckoutModal
              isOpen={showCheckoutModal}
               onClose={() => {
                setShowCheckoutModal(false);
                setUpsellFeature(null);
              }}
              clientId={activeClient}
              userPhone={userPhone}
              initialPlan={upsellFeature ? "professional" : checkoutInitialPlan}
              initialCycle={checkoutInitialCycle}
              currentPlan={tenantInfo?.plan || "trial"}
              upsellFeature={upsellFeature}
            />
            {/* АМЖИЛТТАЙ СУНГАГДСАНЫГ МЭДЭГДЭХ ЦОНХ */}
            {showUpgradeSuccess && (
              <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in zoom-in duration-300">
                <div className="bg-zinc-950 border-2 border-zinc-700 rounded-3xl p-8 max-w-md w-full shadow-[0_0_50px_rgba(16,185,129,0.2)] text-center space-y-4">
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Таны төлбөр баталгаажиж, үйлчилгээний эрх амжилттай
                    сунгагдлаа.
                  </p>

                  <div className="bg-zinc-950 border border-zinc-800 p-4 rounded-2xl inline-block mt-2 min-w-[200px]">
                    <span className="text-xs text-zinc-500 block uppercase font-bold mb-1">
                      Таны эрх:
                    </span>
                    <span className="text-zinc-200 block font-black text-lg mb-1">
                      {tenantInfo?.formattedEndDate}
                    </span>
                    <span className="text-xs text-zinc-500 block uppercase font-bold">
                      хүртэл нээлттэй
                    </span>
                  </div>

                  <button
                    onClick={async () => {
                      // 1. Дэлгэцээс хаах
                      setShowUpgradeSuccess(false);

                      // 2. Баазаас "модал харуулах" дохиог устгаж цэвэрлэх
                      const { data: tData } = await supabase
                        .from("tenants")
                        .select("feature_flags")
                        .eq("client_id", activeClient)
                        .single();
                      const currentFlags = tData?.feature_flags || {};

                      // show_success_modal-ийг false болгоно
                      const newFlags = {
                        ...currentFlags,
                        show_success_modal: false,
                      };

                      await supabase
                        .from("tenants")
                        .update({ feature_flags: newFlags })
                        .eq("client_id", activeClient);

                      if (tenantInfo?.endDate) {
                        localStorage.setItem(
                          `ack_sub_${activeClient.toLowerCase().trim()}`,
                          tenantInfo.endDate,
                        );
                      }
                    }}
                    className="w-full mt-6 bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3.5 rounded-xl transition shadow-lg active:scale-95 cursor-pointer"
                  >
                    Хаах
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      {kioskNotice && (
        <OwnerKioskDialog
          kind={kioskNotice}
          onClose={() => setKioskNotice(null)}
          onRetry={() => void openOwnerKiosk()}
          onPlainKiosk={() => router.push("/kiosk")}
        />
      )}
      {editingLog && (
        <LogEditModal
          log={editingLog}
          name={ingredients.find((i) => i.id === editingLog.ingredient_id)?.name || editingLog.non_food_item || "—"}
          unit={ingredients.find((i) => i.id === editingLog.ingredient_id)?.unit || "ш"}
          onClose={() => setEditingLog(null)}
          onFailed={(log) => setEditingLog((prev: any) => prev || log)}
          onSaved={(saved, edits) => {
            setInventoryLogs((prev) => prev.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)));
            if (edits.length) {
              setLogEdits((prev) => ({ ...prev, [saved.id]: [...edits, ...(prev[saved.id] || [])] }));
            }
            // «Орц» / «Зардал» солиход үлдэгдэл, шинэ орц шинэчлэгдэнэ.
            if (edits.some((e: any) => e.field === "purchase_kind")) void fetchDatabaseData(activeClient);
          }}
        />
      )}
      {errorToast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] w-[92%] max-w-md bg-zinc-900 border border-rose-500/30 text-rose-300 rounded-2xl p-3 shadow-2xl">
          <p className="text-sm font-bold">{errorToast}</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <ErrorActions text={errorToast} />
            <button type="button" onClick={() => setErrorToast(null)} className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
              Хаах
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return <Home />;
}
