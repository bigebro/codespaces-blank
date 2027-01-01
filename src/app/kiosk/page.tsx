"use client";
import React, { useState, useEffect, useRef } from "react";
import { kioskBootstrap, kioskCheckDuplicatePurchase, kioskConfirm, kioskOps, kioskSaveLogs, kioskTodayLogs, kioskTokens, kioskTrust, type KioskTokens, setKioskConfirm } from "../../lib/kioskClient";
import { sortLogsNewestFirst } from "../../lib/logSort";
import { chatErrorMessage, isTransientChatFailure } from "../../lib/chatError";
import { fixMnBusinessSpelling } from "../../ai/runtime/mnSpelling";
import OwnScore from "../../features/kiosk/OwnScore";
import CupCheck from "../../features/finance/CupCheck";
import TeamGoalBar from "../../features/finance/TeamGoalBar";
import { canPostponeCount } from "@/lib/lateShiftClose";
import CycleCount, { type CycleResult } from "../../features/kiosk/CycleCount";
import StartingCount from "../../features/kiosk/StartingCount";
import CountEntryFields from "../../features/kiosk/CountEntryFields";
import { clearCountDraft, countDraftKey, countSummary, isDraftFilled, loadCountDraft, saveCountDraft } from "../../lib/countDraft";
import { closingReminderDue } from "../../lib/shiftAccountability";
import { bestIngredientMatch } from "../../lib/importNameMatch";
import { BOTTLE_SETUP_FALLBACK, resolveCountValue, showBottleCount, sizesFromIngredient } from "../../lib/bottleCount";
import { displayUnit, logTypeLabel, releaseSaveLock, streakText, tabletSourceNote, takeSaveLock, KIOSK_WASTE_REASONS, type CycleItem } from "../../lib/shiftCycle";
import { BOTTLED_DRINK_GROUP_EN, BOTTLED_DRINK_GROUP_MN, bottledDrinkIdsByCategory, partitionBottledDrinks } from "../../lib/countGroups";
import { roleLabel } from "../../lib/roleLabel";
import { guessPurchaseKind, type PurchaseKind } from "@/lib/purchaseKind";
import { enqueueSave, failLane, holdLane, newRowId, releaseLane, saveLane, trackInsert, waitForInsert, waitForLane } from "../../lib/saveQueue";
import SaveQueueStatus from "../../components/shared/SaveQueueStatus";
import { deleteCloseSnapshot, loadCloseSnapshot, loadQueuePhoto, saveCloseSnapshot, saveQueuePhoto, withTimeout, type CloseSnapshot } from "../../lib/closeSnapshot";
import { restoreFailedSave, retrySave, storedSavesForCafe, type StoredSave } from "../../lib/saveQueue";
import { formatUbTime } from "../../lib/formatUbTime";
import { localizedItemName, splitItemName } from "../../lib/itemDisplayName";
import TruthMeter from "../../features/finance/TruthMeter";
import {
  Coffee,
  CheckCircle,
  Users,
  LogOut,
  Camera,
  MessageSquare,
  CheckSquare,
  ListOrdered,
  Send,
  ShieldAlert,
  ChevronRight,
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  Mic,
  MicOff,
  Wifi,
  WifiOff,
  Sparkles,
  Check,
  X,
  BookOpen,
  PlusCircle,
  Trash2,
  Utensils,
  Beaker,
  Package,
  DollarSign,
  Image as ImageIcon,
  Wallet,
  Banknote,
  Crown,
  Receipt,
  ShoppingCart,
  ChefHat,
  Smartphone,
  Loader2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useRouter } from "next/navigation";
import { EN_TO_MN_DICT, STATIC_DICT } from "../../lib/autoReconcile";
import { SignedImg } from "../../components/shared/SignedImg";
import { Z_MSG } from "../../lib/zReport";

import HelpPanel, { MESSENGER_URL, copyErrorText, type HelpItem } from "../../components/HelpPanel";
import ErrorActions, { looksLikeError } from "../../components/ErrorActions";
import type { ShiftStatus } from "../../lib/shiftStatus";
// Ээлж хаасны дараа борлуулалт ороогүй эсвэл орох нь тодорхойгүй үед таблетад харуулах нэг мөр.
const Z_NOT_ADDED = "Энэ ээлжийн борлуулалт автоматаар ороогүй. Эзэнд хэлнэ үү.";

const KIOSK_HELP: HelpItem[] = [
  { q: "Ээлжийг хэрхэн эхлүүлэх вэ?", a: "Эхний дэлгэц дээр өөрийн нэрээ сонгоод PIN кодоо оруулна. Дараа нь хүсвэл гал тогооны зураг дарж, тэмдэглэл бичээд «Ээлж Албан Ёсоор Эхлүүлэх» товчийг дарна." },
  { q: "Хаягдал, худалдан авалтыг хэрхэн бүртгэх вэ?", a: "Цэс дээрх «Хаягдал» эсвэл «Орлого» горимыг сонгоно. Барааг дарж тоо хэмжээг оруулна. Хаягдал дээр шалтгаанаа заавал сонгоно. Орлого дээр үнэ болон төлбөрийн хэлбэрийг оруулна, 10000₮-өөс дээш бол баримтын зураг шаардана. «Хоол», «Туршилт» горим ижил зарчмаар ажиллана." },
  { q: "Тоолох хэсэг хэрхэн ажилладаг вэ?", a: "«Тоолох» горимыг сонгоод бараа бүрийн тоог шууд бичнэ. Тоо бүр автоматаар хадгалагдана. Дуусмагц «Тооллого дуусгах» товчийг дарна." },
  { q: "Z тайлангийн зургийг хаана оруулах вэ?", a: "«Ээлж хаах»-ыг дараад эхлээд тооллогоо дуусгана. Дараа нь ПОС-ын Z тайлангийн зургийг «Камер» эсвэл «Цомог» товчоор оруулна. Зураг сонгогдвол ногоон «Зураг сонгогдлоо» гарна. Зураггүй бол ээлж хаагдахгүй." },
  { q: "Бэлэн мөнгө, ээлж хаах", a: "Z тайлангийн зургийн доор кассанд байгаа бэлэн мөнгийг бичээд (байхгүй бол 0) «Хаах» товчийг дарна. Ээлжийн дундуур кассаас мөнгө гаргасан бол цэс дээрх «Мөнгө гаргах» товчоор бүртгэнэ." },
  { q: "Хэлийг хэрхэн солих вэ?", a: "Дээд талын «MN» / «EN» товчийг дарахад бараа болон товчнуудын нэр монгол, англи хооронд солигдоно. Тусламжийн текст үргэлж монгол хэлээр байна." },
];

let pushNote: (text: string) => void = () => {};
let pushAsk: (text: string) => Promise<boolean> = async () => false;
function notify(text: string) {
  pushNote(text);
}
function confirmUi(text: string) {
  return pushAsk(text);
}
// =========================================================================
// 1. КИРИЛЛ ТООГ ЦИФР БОЛГОХ
// =========================================================================
const MN_NUMBERS = [
  { w: "нэг зуун", v: 100 },
  { w: "хоёр зуун", v: 200 },
  { w: "гурван зуун", v: 300 },
  { w: "арван есөн", v: 19 },
  { w: "арван ес", v: 19 },
  { w: "арван найман", v: 18 },
  { w: "арван найм", v: 18 },
  { w: "арван долоон", v: 17 },
  { w: "арван долоо", v: 17 },
  { w: "арван зургаан", v: 16 },
  { w: "арван зургаа", v: 16 },
  { w: "арван таван", v: 15 },
  { w: "арван тав", v: 15 },
  { w: "арван дөрвөн", v: 14 },
  { w: "арван дөрөв", v: 14 },
  { w: "арван гурван", v: 13 },
  { w: "арван гурав", v: 13 },
  { w: "арван хоёр", v: 12 },
  { w: "арван нэгэн", v: 11 },
  { w: "арван нэг", v: 11 },
  { w: "арван", v: 10 },
  { w: "арав", v: 10 },
  { w: "хорин", v: 20 },
  { w: "хорь", v: 20 },
  { w: "гучин", v: 30 },
  { w: "гуч", v: 30 },
  { w: "дөчин", v: 40 },
  { w: "дөч", v: 40 },
  { w: "тавин", v: 50 },
  { w: "тавь", v: 50 },
  { w: "жаран", v: 60 },
  { w: "жар", v: 60 },
  { w: "далан", v: 70 },
  { w: "дал", v: 70 },
  { w: "наян", v: 80 },
  { w: "ная", v: 80 },
  { w: "ерэн", v: 90 },
  { w: "ер", v: 90 },
  { w: "нэгэн", v: 1 },
  { w: "нэг", v: 1 },
  { w: "ганц", v: 1 },
  { w: "хоёр", v: 2 },
  { w: "гурав", v: 3 },
  { w: "дөрвөн", v: 4 },
  { w: "дөрөв", v: 4 },
  { w: "таван", v: 5 },
  { w: "тав", v: 5 },
  { w: "зургаан", v: 6 },
  { w: "зургаа", v: 6 },
  { w: "долоон", v: 7 },
  { w: "долоо", v: 7 },
  { w: "найман", v: 8 },
  { w: "найм", v: 8 },
  { w: "есөн", v: 9 },
  { w: "ес", v: 9 },
  { w: "хагас", v: 0.5 },
  { w: "тал", v: 0.5 },
];

// =========================================================================
// 3. АЯНГА ШИГ ХУРДАН ОНООНЫ МАШИН + АВТОМАТ СУРАЛЦАХ СИСТЕМ
// =========================================================================
function advancedMongolianVoiceParser(
  rawText: string,
  ingredients: any[],
  learnedAliases: { phrase: string; ingredient_id: string }[] = [],
) {
  let text = rawText.toLowerCase().trim();

  // 1. Амаар хэлсэн тоог цифр болгох
  for (const { w, v } of MN_NUMBERS) {
    const reg = new RegExp(`(^|[\\s,.:;!?])${w}(?=[\\s,.:;!?]|$)`, "gi");
    text = text.replace(reg, `$1${v} `);
  }

  // 2. Тоо ба нэгжийг ялгах
  const numMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(л|литр|l|мл|ml|кг|kg|гр|грамм|gram|ш|ширхэг|хайрцаг|уут|багц|сав)?/,
  );
  if (!numMatch) return null;

  let qty = parseFloat(numMatch[1]);
  const unitStr = numMatch[2] || "";
  if (["л", "литр", "l", "кг", "kg"].includes(unitStr)) {
    qty *= 1000;
  }

  // 3. Үйлдлийг язгуураар нь таних
  let type: "spoilage" | "purchase" | "staff_meal" | "testing" | null = null;
  if (/асг|мууд|гаш|хая|цуц|хагар|уна|дуус|эвд|алд|урс|түлс|хэтрүүл|overpour|over pour/.test(text) || /илүү\s*(хий|цутга|хэм|нэм)/.test(text))
    type = "spoilage";
  else if (/ава|авс|татан|ирл|нэм|худалд|оруул|авчир/.test(text))
    type = "purchase";
  else if (/хоол|идс|уус|ажилчдын|цайны/.test(text)) type = "staff_meal";
  else if (/турш|амт|шалга/.test(text)) type = "testing";

  if (!type) return null;

  // 4. FEEDBACK LOOP: Өмнө нь Gemini-аас суралцсан үгсийг хамгийн түрүүнд шалгах! (0.001ms)
  for (const alias of learnedAliases) {
    if (text.includes(alias.phrase.toLowerCase().trim())) {
      const matched = ingredients.find((i) => i.id === alias.ingredient_id);
      if (matched) {
        return {
          is_transaction: true,
          success: true,
          item_id: matched.id,
          item_name: matched.name,
          unit: matched.unit,
          quantity: type === "purchase" ? Math.abs(qty) : -Math.abs(qty),
          type: type,
          notes: tabletSourceNote(type === "purchase" ? "Орлого" : type === "testing" ? "Туршилт" : type === "staff_meal" ? "Хоол" : "Хаягдал", rawText),
        };
      }
    }
  }

  // 5. ОНООНЫ МАШИН: Таны 100+ барааг үг үгээр нь шалгах
  let bestMatch: any = null;
  let highestScore = 0;

  for (const ing of ingredients) {
    let currentScore = 0;
    const dbNameLower = ing.name.toLowerCase();

    // Бүтэн нэрээрээ байвал шууд 100 оноо!
    if (text.includes(dbNameLower)) {
      currentScore += 100;
    }

    const dbWords = dbNameLower.split(/[\s.\-\/]+/);

    for (const word of dbWords) {
      if (word.length < 2) continue;

      if (text.includes(word)) {
        currentScore += 15;
      }

      const mnSynonyms = EN_TO_MN_DICT[word] || [];
      for (const syn of mnSynonyms) {
        if (syn.length <= 2) {
          const safeReg = new RegExp(
            `(^|[\\s,.:;!?])${syn}(?=[\\s,.:;!?]|$)`,
            "i",
          );
          if (safeReg.test(text)) currentScore += 20;
        } else if (text.includes(syn)) {
          currentScore += 20;
        }
      }
    }

    if (currentScore > highestScore) {
      highestScore = currentScore;
      bestMatch = ing;
    }
  }

  // Багадаа 1 үг бүтэн таарсан (20 оноо) байх ёстой
  if (highestScore < 20 || !bestMatch) {
    return null; // Олсонгүй -> Gemini руу илгээнэ!
  }

  return {
    is_transaction: true,
    success: true,
    item_id: bestMatch.id,
    item_name: bestMatch.name,
    unit: bestMatch.unit,
    quantity: type === "purchase" ? Math.abs(qty) : -Math.abs(qty),
    type: type,
    notes: tabletSourceNote(type === "purchase" ? "Орлого" : type === "testing" ? "Туршилт" : type === "staff_meal" ? "Хоол" : "Хаягдал", rawText),
  };
}

// Z тайлан уншихад: урт цаасан тайлан тод харагдахаар илүү том хэмжээгээр base64 болгоно.
// Браузер зургийг задалж чадахгүй бол (жишээ нь цомгийн том PNG) эх файлыг бодит төрлөөр нь илгээнэ.
const Z_RAW_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const Z_RAW_MAX_BYTES = 3 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve("");
    reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.readAsDataURL(file);
  });
}

function decodeZImage(file: File): Promise<string> {
  return new Promise((resolve) => {
    let url = "";
    try {
      url = URL.createObjectURL(file);
    } catch {
      resolve("");
      return;
    }
    const done = (value: string) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const img = new Image();
    img.onerror = () => done("");
    img.onload = () => {
      try {
        if (!img.width || !img.height) return done("");
        const MAX = 1800;
        const scale = Math.min(1, MAX / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return done("");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL("image/jpeg", 0.85).split(",")[1] || "");
      } catch {
        done("");
      }
    };
    img.src = url;
  });
}

async function zReportBase64(file: File): Promise<{ data: string; mimeType: string } | null> {
  const jpeg = await decodeZImage(file);
  if (jpeg) return { data: jpeg, mimeType: "image/jpeg" };
  const type = (file.type || "").toLowerCase();
  if (!Z_RAW_TYPES.includes(type) || file.size > Z_RAW_MAX_BYTES) return null;
  const raw = await fileToBase64(file);
  return raw ? { data: raw, mimeType: type } : null;
}

// Зургийг 10 дахин хөнгөн болгож шахах функц
async function compressImageForUpload(
  file: File,
): Promise<{ file: File; base64: string }> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const MAX_WIDTH = 850;
        let width = img.width;
        let height = img.height;
        if (width > height && width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        } else if (height > MAX_WIDTH) {
          width = Math.round((width * MAX_WIDTH) / height);
          height = MAX_WIDTH;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) ctx.drawImage(img, 0, 0, width, height);

        const base64Url = canvas.toDataURL("image/jpeg", 0.6);
        const cleanBase64 = base64Url.split(",")[1];
        canvas.toBlob(
          (blob) => {
            const compressedFile = blob
              ? new File([blob], file.name.replace(/\.[^/.]+$/, ".jpg"), {
                  type: "image/jpeg",
                })
              : file;
            resolve({ file: compressedFile, base64: cleanBase64 });
          },
          "image/jpeg",
          0.75,
        );
      };
      img.onerror = () => resolve({ file, base64: "" });
    };
    reader.onerror = () => resolve({ file, base64: "" });
  });
}

// =========================================================================
// 2. UPLOAD EVIDENCE PHOTO TO SUPABASE STORAGE
// =========================================================================
async function uploadEvidencePhoto(
  file: File,
  folder: string = "logs",
): Promise<string | null> {
  try {
    const { file: compressedFile } = await compressImageForUpload(file);
    const deviceToken =
      typeof window !== "undefined"
        ? localStorage.getItem("kiosk_device_token") || ""
        : "";
    if (!deviceToken) {
      if (folder !== "pos_z_reports") alert("Зураг хадгалагдсангүй. Бичлэг зураггүй хадгалагдана.");
      return null;
    }
    const form = new FormData();
    form.append("deviceToken", deviceToken);
    form.append("folder", folder);
    form.append("file", compressedFile);
    const res = await fetch("/api/kiosk/upload", { method: "POST", body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.path) {
      if (folder !== "pos_z_reports") alert("Зураг хадгалагдсангүй. Бичлэг зураггүй хадгалагдана.");
      return null;
    }
    return json.path as string;
  } catch (err) {
    console.error("Storage upload error:", err);
    if (folder !== "pos_z_reports") alert("Зураг хадгалагдсангүй. Бичлэг зураггүй хадгалагдана.");
    return null;
  }
}
// =========================================================================
// 3. KIOSK AI CHAT & VOICE RECORDING SECTION
// =========================================================================
function KioskAiChatSection({
  selectedWorker,
  activeShift,
  ingredients,
  learnedAliases = [],
  onBack,
}: {
  selectedWorker: any;
  activeShift: any;
  ingredients: any[];
  learnedAliases?: any[];
  onBack: () => void;
}) {
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<
    { sender: "worker" | "ai"; text: string; logId?: string }[]
  >([]);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const isCancelledRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  // 1-Tap Quick Action Presets (Хамгийн түгээмэл 5 хаягдал)
  const QUICK_SPILLS = [
    { label: "500мл Сүү", text: "500 мл сүү асгарсан" },
    { label: "1л Сүү", text: "1 литр сүү асгарсан" },
    { label: " 18г Кофе", text: "18 грамм кофе асгарсан" },
    { label: " 1ш Өндөг", text: "1 ширхэг өндөг хагарсан" },
    { label: "1ш Талх", text: "1 ширхэг талх муудсан" },
  ];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setIsOnline(navigator.onLine);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [chatHistory, isAiLoading]);

  // ТӨХӨӨРӨМЖ ТАНИГЧ: iOS (iPhone/iPad) мөн эсэхийг шалгах
  const isAppleDevice = () => {
    if (typeof window === "undefined") return false;
    return (
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  };

  // INSTANT CANCEL & RESET: Aborts network fetch and removes ghost bubbles
  const cancelVoiceRecording = () => {
    isCancelledRef.current = true;
    abortControllerRef.current?.abort(); // Kills any in-flight request!

    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state === "recording"
    ) {
      mediaRecorderRef.current.onstop = null; // Do not send to API!
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream?.getTracks().forEach((t) => t.stop());
    }

    setIsListening(false);
    setIsAiLoading(false);

    // Erase the temporary "sending..." bubble so the screen looks clean
    setChatHistory((prev) => {
      const updated = [...prev];
      if (
        updated.length > 0 &&
        updated[updated.length - 1].text.includes("Дуут бүртгэл илгээж байна")
      ) {
        updated.pop();
      }
      return updated;
    });
  };
  // УХААЛАГ ДУУТ БҮРТГЭЛ (Android ба Apple хоёуланг нь бүрэн агуулсан)
  const startVoiceRecording = async () => {
    // 1. If already listening, tap to stop immediately
    if (isListening) {
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state === "recording"
      ) {
        mediaRecorderRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    // АЛХАМ 1: ХЭРЭВ IPAD / IPHONE БАЙВАЛ
    if (isAppleDevice()) {
      isCancelledRef.current = false;
      abortControllerRef.current = new AbortController();

      if (!navigator.mediaDevices?.getUserMedia) {
        notify(
          "iPad/iOS дээр дуу бичихийн тулд заавал HTTPS эсвэл localhost байх шаардлагатай.",
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });

        let chosenMime = "audio/webm";
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          chosenMime = "audio/webm;codecs=opus";
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          chosenMime = "audio/mp4";
        }

        const mediaRecorder = new MediaRecorder(stream, {
          mimeType: chosenMime,
        });
        mediaRecorderRef.current = mediaRecorder;
        const audioChunks: Blob[] = [];

        setIsListening(true);

        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) audioChunks.push(event.data);
        };

        mediaRecorder.onerror = () => {
          setIsListening(false);
          setIsAiLoading(false);
        };

        mediaRecorder.onstop = async () => {
          setIsListening(false);
          setIsAiLoading(true);
          setTimeout(() => {
            stream.getTracks().forEach((track) => track.stop());
          }, 100);

          if (audioChunks.length === 0 || isCancelledRef.current) {
            setIsAiLoading(false);
            return;
          }

          const cleanMime = chosenMime.split(";")[0];
          const ext = cleanMime.includes("webm") ? "webm" : "mp4";
          const audioBlob = new Blob(audioChunks, { type: cleanMime });

          const slangHints = (learnedAliases || [])
            .map((a) => a.phrase)
            .slice(0, 15)
            .join(", ");

          const formData = new FormData();
          formData.append("file", audioBlob, `audio.${ext}`);
          formData.append("mimeType", cleanMime); // Sends real MIME so Gemini never crashes
          formData.append("slangHints", slangHints);

          try {
            const voiceTokens = kioskTokens();
            const res = await fetch("/api/transcribe", {
              method: "POST",
              headers: {
                "x-kiosk-device": voiceTokens.deviceToken,
                "x-kiosk-worker": voiceTokens.workerToken,
              },
              body: formData,
              signal: abortControllerRef.current?.signal,
            });
            if (isCancelledRef.current) return;

            const data = await res.json();
            if (isCancelledRef.current) return;

            if (data.text && data.text.trim()) {
              handleAiChatSubmit(undefined, undefined, data.text.trim());
            } else {
              setIsAiLoading(false);
              setChatHistory((prev) => [
                ...prev,
                {
                  sender: "ai",
                  text: data.error
                    ? `${data.error}`
                    : "Дуу сонсогдсонгүй. Дахин тод ярина уу.",
                },
              ]);
            }
          } catch (err: any) {
            if (err.name === "AbortError" || isCancelledRef.current) return;
            setIsAiLoading(false);
            setChatHistory((prev) => [
              ...prev,
              {
                sender: "ai",
                text: chatErrorMessage(err),
              },
            ]);
          }
        };

        mediaRecorder.start();

        setTimeout(() => {
          if (mediaRecorder.state === "recording") mediaRecorder.stop();
        }, 3500);
      } catch (err: any) {
        setIsListening(false);
        setIsAiLoading(false);
        notify("Микрофоны зөвшөөрөл өгнө үү: " + err.message);
      }
      return;
    }

    // АЛХАМ 2: ХЭРЭВ ANDROID / CHROME БАЙВАЛ (Одоо буцаж орсон!)
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      notify("Энэ хөтөч дээр дуу таних боломжгүй байна.");
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "mn-MN";
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) handleAiChatSubmit(undefined, undefined, transcript);
      };

      recognition.onerror = () => {
        setIsListening(false);
        setIsAiLoading(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (err) {
      setIsListening(false);
    }
  };

  const handleAiChatSubmit = async (
    e?: React.FormEvent,
    file?: File,
    directText?: string,
  ) => {
    if (e) e.preventDefault();
    const textToProcess = directText || chatInput.trim();
    if (!textToProcess && !file) return;

    // Optimistic Bubble: Хэрэглэгчийн бичсэн зүйл дэлгэцэнд 0 миллисекундэд шууд гарна!
    setChatHistory((prev) => [
      ...prev,
      {
        sender: "worker",
        text: file ? "Зураг илгээлээ (E-Barimt/Бараа)" : textToProcess,
      },
    ]);

    setChatInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setIsAiLoading(true);

    // ОФЛАЙН ГОРИМ ШАЛГАЛТ (Интернэт тасарсан бол LocalStorage-д хадгалах)
    if (!navigator.onLine && !file) {
      setChatHistory((prev) => [
        ...prev,
        {
          sender: "ai",
          text: "Интернэт тасарсан тул бүртгэл хадгалагдаагүй. Сүлжээ ормогц дахин илгээнэ үү.",
        },
      ]);
      setIsAiLoading(false);
      return;
    }

    let uploadedImageUrl: string | null = null;
    let base64Data: string | null = null;

    if (file) {
      base64Data = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onerror = () => resolve(null); // Never freeze
        reader.onload = (event) => {
          const img = new Image();
          img.onerror = () => resolve(null); // Never freeze on HEIC/Safari
          img.onload = () => {
            try {
              const canvas = document.createElement("canvas");
              const MAX_WIDTH = 1000;
              let width = img.width;
              let height = img.height;
              if (width > height && width > MAX_WIDTH) {
                height = Math.round((height * MAX_WIDTH) / width);
                width = MAX_WIDTH;
              } else if (height > MAX_WIDTH) {
                width = Math.round((width * MAX_WIDTH) / height);
                height = MAX_WIDTH;
              }
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext("2d");
              if (!ctx) return resolve(null);
              ctx.drawImage(img, 0, 0, width, height);
              resolve(canvas.toDataURL("image/jpeg", 0.75).split(",")[1]);
            } catch (err) {
              resolve(null);
            }
          };
          img.src = event.target?.result as string;
        };
        reader.readAsDataURL(file);
      });

      if (!base64Data) {
        setIsAiLoading(false);
        notify("Зургийг боловсруулж чадсангүй. Дахин дарна уу.");
        return;
      }
    } else {
      // 0.01ms LOCAL MONGOLIAN MATCH (Сервер, AI дуудахгүйгээр шууд баазад хадгалах)
      const localMatch = advancedMongolianVoiceParser(
        textToProcess,
        ingredients,
        learnedAliases,
      );
      if (localMatch && localMatch.success) {
        try {
          const saved = await kioskSaveLogs([
              {
                ingredient_id: localMatch.item_id,
                quantity: localMatch.quantity,
                type: localMatch.type,
                notes: localMatch.notes,
                input_unit: localMatch.unit,
              },
            ],
          );
          const newLogId = saved.ids?.[0];
          // FEEDBACK LOOP: Clean numbers/units and save the spoken phrase to learned_aliases
          let cleanPhrase = textToProcess.toLowerCase();

          // 1. Remove spoken numbers
          for (const { w } of MN_NUMBERS) {
            cleanPhrase = cleanPhrase.replace(
              new RegExp(`(^|[\\s,.:;!?])${w}(?=[\\s,.:;!?]|$)`, "gi"),
              " ",
            );
          }

          // 2. Remove digits, units, and all verb conjugations
          cleanPhrase = cleanPhrase
            .replace(/[\d\.]+/g, "")
            .replace(
              /\b(литр|мл|кг|гр|грамм|грам|ш|ширхэг|хайрцаг|уут|сав|боодол)\b/gi,
              "",
            )
            .replace(
              /\b(асг|ав|мууд|гаш|хая|цуц|хагар|уна|дуус|эвд|алд|урс|түл)[а-яөү]*\b/gi,
              "",
            ) // Strips "авав", "аву", "асгачихсан"
            .replace(/\s+/g, " ")
            .trim();

          const words = cleanPhrase.split(" ").filter((w) => w.length >= 2);
          const finalAlias = words.slice(0, 2).join(" "); // Keeps only the item noun

          if (finalAlias && finalAlias.length >= 2) {
            await kioskOps("alias.upsert", {
              phrase: finalAlias,
              ingredient_id: localMatch.item_id,
            });
          }

          setChatHistory((prev) => [
            ...prev,
            {
              sender: "ai",
              text: `Бүртгэгдлээ:\n• Төрөл: **${logTypeLabel(localMatch.type, textToProcess)}**\n• Бараа: **${localMatch.item_name}**\n• Хэмжээ: **${Math.abs(localMatch.quantity)} ${localMatch.unit}**`,
              logId: newLogId,
            },
          ]);
          setIsAiLoading(false);
          return;
        } catch (saveErr: any) {
          setChatHistory((prev) => [
            ...prev,
            { sender: "ai", text: `Хадгалж чадсангүй: ${saveErr.message}` },
          ]);
          setIsAiLoading(false);
          return;
        }
      }
    }

    // Хэрэв шууд танигдаагүй бол Gemini API руу илгээх
    try {
      // If triggered by typing text instead of voice, ensure we have an abort controller
      if (!abortControllerRef.current) {
        isCancelledRef.current = false;
        abortControllerRef.current = new AbortController();
      }

      const tokens = kioskTokens();
      const request = {
        method: "POST" as const,
        headers: {
          "Content-Type": "application/json",
          "x-kiosk-device": tokens.deviceToken,
          "x-kiosk-worker": tokens.workerToken,
        },
        body: JSON.stringify({
          text: textToProcess,
          imageBase64: base64Data,
          imageUrl: uploadedImageUrl,
        }),
        signal: abortControllerRef.current.signal,
      };
      let res = await fetch("/api/kiosk-ai", request);
      let data = await res.json().catch(() => ({}));
      const noReply =
        !res.ok ||
        data?.ai_failed ||
        /хариу өгсөнгүй/i.test(String(data?.message || ""));
      if (noReply && !isCancelledRef.current && isTransientChatFailure(`HTTP ${res.status} ${data?.message || ""}`)) {
        res = await fetch("/api/kiosk-ai", request);
        data = await res.json().catch(() => ({}));
      }
      if (isCancelledRef.current) return;
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      if (data.log_id) window.dispatchEvent(new Event("kiosk-logs-changed"));

      setChatHistory((prev) => [
        ...prev,
        {
          sender: "ai",
          text: fixMnBusinessSpelling(data.message || "Гүйлгээ боловсруулагдлаа."),
          logId: data.log_id,
          learnedAliasId: data.learned_alias_id,
        },
      ]);
    } catch (err: any) {
      if (err.name === "AbortError" || isCancelledRef.current) return;
      setChatHistory((prev) => [
        ...prev,
        {
          sender: "ai",
          text: chatErrorMessage(err),
        },
      ]);
    } finally {
      if (!isCancelledRef.current) setIsAiLoading(false);
    }
  };

  // 2. handleUndo функцийг шинэчлэх (learnedAliasId хүлээн авдаг болгоно):
  const handleUndo = async (
    logId: string,
    index: number,
    learnedAliasId?: string,
  ) => {
    setIsAiLoading(true);
    try {
      // А. Агуулахын лог устгах
      await kioskOps("logs.delete", { id: logId, aliasId: learnedAliasId || null });

      const newHistory = [...chatHistory];
      newHistory[index] = {
        sender: "ai",
        text: "Бүртгэл цуцлагдаж, буруу таасан үгийг систем санах ойгоосоо устгалаа.",
      };
      setChatHistory(newHistory);
    } catch (err) {
      notify("Буцаах үйлдэл амжилтгүй.");
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-zinc-900 rounded-3xl border border-zinc-800 shadow-xl p-3 sm:p-4 overflow-hidden">
      {/* Дэд толгой */}
      <div className="flex justify-between items-center pb-2.5 border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-zinc-300" />
          <h2 className="font-bold text-zinc-300 text-sm sm:text-base">
            AI Туслах & Зарлага
          </h2>
          {!isOnline && (
            <span className="bg-zinc-800 text-zinc-300 text-xs font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
              <WifiOff className="h-3 w-3" /> Офлайн
            </span>
          )}
        </div>
        <button
          onClick={onBack}
          className="bg-zinc-900 px-3 py-1.5 rounded-xl text-xs font-bold border border-zinc-800 hover:bg-zinc-800 text-zinc-300 active:scale-95 transition"
        >
          ← Буцах
        </button>
      </div>

      {/* Мессежүүд гүйх талбар */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 py-3 overscroll-contain pr-1">
        {chatHistory.length === 0 && (
          <div className="text-center text-zinc-400 text-xs sm:text-sm mt-4 space-y-2">
            <div className="bg-zinc-800/60 p-3.5 rounded-2xl border border-zinc-700/20 w-fit mx-auto">
              <Mic className="h-7 w-7 text-zinc-300" />
            </div>
            <p className="font-black text-white text-base">
              Монголоор ярьж эсвэл зураг дарж бүртгэнэ үү
            </p>
            <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
              Микрофон товчийг дараад <strong>"2 литр сүү асгарсан"</strong> гэж
              хэлэхэд л AI шууд ойлгоно!
            </p>
          </div>
        )}

        {chatHistory.map((msg, i) => (
          <div
            key={i}
            className={`flex ${msg.sender === "worker" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[85%] p-3.5 rounded-2xl text-sm leading-relaxed ${
                msg.sender === "worker"
                  ? "bg-white text-zinc-950 rounded-tr-none font-medium shadow-md"
                  : "bg-zinc-900 text-zinc-100 rounded-tl-none border border-zinc-800/80 shadow-md"
              }`}
            >
              {msg.sender === "worker" ? (
                msg.text
              ) : (
                <div className="prose prose-invert max-w-none text-xs leading-relaxed font-normal">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {msg.text}
                  </ReactMarkdown>
                </div>
              )}

              {msg.logId && (
                <button
                  onClick={() =>
                    handleUndo(msg.logId!, i, (msg as any).learnedAliasId)
                  }
                  className="mt-2.5 w-full bg-zinc-950 border border-zinc-700 hover:bg-rose-500/20 hover:text-rose-400 text-zinc-300 py-1.5 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition"
                >
                  <RotateCcw className="h-3 w-3" /> Буцаах
                </button>
              )}
            </div>
          </div>
        ))}
        {isAiLoading && (
          <div className="flex items-center gap-2 text-zinc-300 text-xs font-bold px-2 py-1 bg-zinc-800/60 rounded-xl w-fit">
            <span className="animate-spin text-sm"></span>
            <span>AI бүртгэж байна...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 1-TAP ХУРДАН ХАЯГДАЛ СОНГОХ ТОВЧНУУД (Гар бохир үед шууд товших) */}
      <div className="flex gap-1.5 overflow-x-auto py-1.5 shrink-0 no-scrollbar">
        {QUICK_SPILLS.map((preset, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() =>
              handleAiChatSubmit(undefined, undefined, preset.text)
            }
            className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap active:scale-95 transition flex items-center gap-1 shrink-0"
          >
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      {/* Оруулах талбар + Зураг + Дуу хоолой (Mic) */}
      <div className="pt-1.5 shrink-0 w-full">
        <form
          onSubmit={(e) => handleAiChatSubmit(e)}
          className="bg-zinc-900 border border-zinc-700 rounded-2xl p-2.5 flex flex-col gap-2 shadow-lg focus-within:border-zinc-700 w-full"
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={chatInput}
            onChange={(e) => {
              setChatInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 100)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (chatInput.trim()) handleAiChatSubmit();
              }
            }}
            placeholder={
              isListening
                ? "Ярьж байна... '2 литр сүү асгасан' гэж хэлнэ үү"
                : "Зарлага бичих эсвэл микрофоноор ярих..."
            }
            className={`w-full bg-transparent text-white text-[15px] leading-relaxed resize-none outline-none placeholder:text-zinc-500 px-1 ${isListening ? " text-zinc-200 font-bold" : ""}`}
            style={{ minHeight: "38px", maxHeight: "100px" }}
          />

          <div className="flex justify-between items-center pt-1.5 border-t border-zinc-800/60 shrink-0 w-full gap-1">
            {/* ⬅️ Зүүн талын товчнууд: Камер, Цомог, Ярих, Цуцлах */}
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-x-auto no-scrollbar py-0.5">
              {/* 1. Камераар шууд зураг дарах */}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                id="kiosk-ai-camera"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleAiChatSubmit(undefined, e.target.files[0]);
                    e.target.value = ""; // iOS дээр дахин зураг сонгоход гацахаас сэргийлнэ
                  }
                }}
              />
              <label
                htmlFor="kiosk-ai-camera"
                className="h-8 sm:h-9 px-2 sm:px-2.5 bg-zinc-800 hover:bg-zinc-700 active:scale-95 rounded-xl flex items-center gap-1 cursor-pointer text-zinc-200 font-bold text-xs sm:text-xs transition shrink-0 select-none"
                title="Шууд камераар зураг дарах"
              >
                <Camera className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span className="hidden min-[360px]:inline">Камер</span>
              </label>

              {/* 2. Галерей / Утасны цомгоос зураг оруулах */}
              <input
                type="file"
                accept="image/*"
                id="kiosk-ai-gallery"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleAiChatSubmit(undefined, e.target.files[0]);
                    e.target.value = ""; // iOS reset
                  }
                }}
              />
              <label
                htmlFor="kiosk-ai-gallery"
                className="h-8 sm:h-9 px-2 sm:px-2.5 bg-zinc-800 hover:bg-zinc-700 active:scale-95 rounded-xl flex items-center gap-1 cursor-pointer text-zinc-300 font-bold text-xs sm:text-xs transition shrink-0 select-none"
                title="iPad эсвэл утасны цомгоос сонгох"
              >
                <span className="hidden min-[360px]:inline">Цомог</span>
              </label>

              {/* 3. Монгол дуу хоолойгоор ярих (Mic) */}
              <button
                type="button"
                onClick={startVoiceRecording}
                className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl flex items-center gap-1 font-bold text-xs sm:text-xs active:scale-95 transition-all shrink-0 select-none ${
                  isListening
                    ? "bg-rose-600 text-white  shadow-[0_0_12px_rgba(225,29,72,0.6)]"
                    : "bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                }`}
                title={isListening ? "Дуу бичихийг зогсоох" : "Дуугаар ярих"}
              >
                {isListening ? (
                  <MicOff className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                ) : (
                  <Mic className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                )}
                <span>{isListening ? "Сонсож байна..." : "Ярих"}</span>
              </button>

              {/* 4. Цуцлах товч (Зөвхөн ярьж эсвэл AI ажиллаж байх үед гарна) */}
              {(isListening || isAiLoading) && (
                <button
                  type="button"
                  onClick={cancelVoiceRecording}
                  className="h-8 sm:h-9 px-2 sm:px-2.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 rounded-xl flex items-center gap-1 font-bold text-xs sm:text-xs active:scale-95 transition shrink-0 select-none"
                  title="Цуцлах / Дахин ярих"
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden min-[380px]:inline">Болих</span>
                </button>
              )}
            </div>

            {/* ➡️ Баруун талын Илгээх товч (Хэзээ ч доошоо унахгүй, байрандаа цэвэрхэн үлдэнэ) */}
            <button
              type="submit"
              disabled={isAiLoading || !chatInput.trim()}
              className={`h-8 sm:h-9 px-3 sm:px-4 rounded-xl font-bold text-xs sm:text-xs flex items-center gap-1.5 transition-all shrink-0 select-none ml-1 ${
                chatInput.trim() && !isAiLoading
                  ? "bg-white hover:bg-zinc-200 text-zinc-950 shadow-md active:scale-95 cursor-pointer"
                  : "bg-zinc-800 text-zinc-500 cursor-not-allowed"
              }`}
            >
              <span>{isAiLoading ? "..." : "Илгээх"}</span>
              <Send className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =========================================================================
// 4. MAIN COMPONENT: KIOSK PAGE
// =========================================================================
function kioskPhoneDay(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function MissedCountBanner({ text, cafe }: { text: string; cafe: string }) {
  const day = kioskPhoneDay();
  // Өдөр бүр давтагддаг «Өчигдрийн» сануулгыг тухайн өдрөөр нь салгаж хадгална.
  const period = text.startsWith("Өчигдрийн ") ? day : day.slice(0, 4);
  const storageKey = "kiosk_missed_count_dismissed:" + JSON.stringify([cafe, period, text]);
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(storageKey) === "1" ? storageKey : null;
    } catch {
      return null;
    }
  });
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    try {
      setDismissedKey(window.localStorage.getItem(storageKey) === "1" ? storageKey : null);
    } catch {
      setDismissedKey((current) => (current === storageKey ? current : null));
    }
  }, [storageKey]);

  const dismiss = () => {
    setDismissedKey(storageKey);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // Хадгалалт боломжгүй үед зөвхөн энэ удаад нууна.
    }
  };

  return (
    <div className={"shrink-0 mb-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 kiosk-missed" + (dismissedKey === storageKey ? " kiosk-missed-dismissed" : "")}>
      <p className="text-sm font-bold text-amber-200 kiosk-desktop-notice">{text}</p>
      <button
        type="button"
        className={"kiosk-missed-mobile text-amber-200" + (expanded ? " is-expanded" : "")}
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span>{text}</span>
      </button>
      <button type="button" className="kiosk-missed-close" aria-label="Сануулгыг хаах" title="Хаах" onClick={dismiss}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

function KioskPage() {
  const router = useRouter();
  const [step, setStep] = useState<
    | "initializing"
    | "pairing"   
    | "select_worker"
    | "pin_code"
    | "shift_handover"
    | "menu"
    | "ai_chat"
    | "tasks"
    | "incident_report"
    | "close_shift"
    | "shift_closed"
    | "shift_closing"
    | "opening_recount"
    | "pending_count"
    | "starting_count"
  >("initializing");
  const [zRetake, setZRetake] = useState(false);
  // Z зураг хоёр удаа хадгалагдаагүй: тооллогоо алдахгүйгээр дэлгэц дээр үлдээж, дахин оролдох эсвэл зураггүй хаахыг асууна.
  const [zUploadFailed, setZUploadFailed] = useState(false);
  const [zBgNote, setZBgNote] = useState(false);
  // Z тайлан хадгалагдаагүй эсвэл эзний шалгалтад үлдсэн бол таблетад шууд харуулах богино мөр.
  const [zResultNote, setZResultNote] = useState<string | null>(null);
// ХОЛБОЛТЫН СТЭЙТ (PAIRING)
  const [pairingCodeInput, setPairingCodeInput] = useState("");
  const [isPairing, setIsPairing] = useState(false);
  const [recipeSearch, setRecipeSearch] = useState(""); 
  const [tenantClientId, setTenantClientId] = useState<string>("");
  const [trustMeter, setTrustMeter] = useState<{ pct: number; missing: number; check: number } | null>(null);
  const [countStreak, setCountStreak] = useState<number | null>(null);
  const [phase4Home, setPhase4Home] = useState<any>(null);
  const [closeItems, setCloseItems] = useState<CycleItem[]>([]);
  const [closeAllItems, setCloseAllItems] = useState<CycleItem[]>([]);
  const [closeCountMode, setCloseCountMode] = useState<"daily" | "drinks" | "all">("daily");
  const [closeDrinksItems, setCloseDrinksItems] = useState<CycleItem[]>([]);
  const [closeDrinksDue, setCloseDrinksDue] = useState(false);
  const [closeDrinksOldestDays, setCloseDrinksOldestDays] = useState<number | null>(null);
  const [closePlanLabel, setClosePlanLabel] = useState("");
  const [skipScheduledCount, setSkipScheduledCount] = useState(false);
  const [missedReminder, setMissedReminder] = useState<string | null>(null);
  const [closePrecheck, setClosePrecheck] = useState<{ missingDays: string[]; lastPurchaseDay: string | null } | null>(null);
  const [startingDue, setStartingDue] = useState(false);
  const [startingItems, setStartingItems] = useState<CycleItem[]>([]);
  // Алдсан тооллогын сануулга: цэс рүү орох бүрд шалгана.
  useEffect(() => {
    if (step !== "menu") return;
    let cancelled = false;
    kioskOps("cycle.plan", { activeShiftId: null })
      .then((plan) => {
        if (!cancelled) setMissedReminder(typeof plan.missedReminder === "string" ? plan.missedReminder : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [step]);
  const closedTokensRef = useRef<KioskTokens | null>(null);
  const [openingItems, setOpeningItems] = useState<CycleItem[]>([]);
  const [cycleResult, setCycleResult] = useState<CycleResult | null>(null);
  const [noteText, setNoteText] = useState<string | null>(null);
  const [msgTone, setMsgTone] = useState<"success" | "error">("error");
  const [wasteReason, setWasteReason] = useState<(typeof KIOSK_WASTE_REASONS)[number] | null>(null);
  const confirmRef = useRef<(value: boolean) => void>(() => {});
  const openingSaveRef = useRef(false);
  const closeSaveRef = useRef(false);
  const startSaveRef = useRef(false);
  const pinCheckRef = useRef(false);
  const quickSavingRef = useRef(false);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [askText, setAskText] = useState<string | null>(null);
  useEffect(() => {
    pushNote = (text) => setNoteText(text);
    pushAsk = (text) =>
      new Promise<boolean>((resolve) => {
        confirmRef.current = resolve;
        setAskText(text);
      });
    setKioskConfirm((message) => confirmUi(message));
    return () => {
      pushNote = () => {};
      pushAsk = async () => false;
    };
  }, []);
  useEffect(() => {
    if (step !== "opening_recount") openingSaveRef.current = false;
    if (step !== "close_shift") closeSaveRef.current = false;
  }, [step]);
  const [clientLogo, setClientLogo] = useState<string | null>(null);
  const [isLoadingKiosk, setIsLoadingKiosk] = useState<boolean>(true);
  const [workers, setWorkers] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<any[]>([]);
  const [learnedAliases, setLearnedAliases] = useState<any[]>([]);
  const [selectedWorker, setSelectedWorker] = useState<any>(null);
  const [pin, setPin] = useState("");
  const [activeShift, setActiveShift] = useState<any>(null);
  const [drinkCategoryIds, setDrinkCategoryIds] = useState<Set<string>>(new Set());
  const [unfinishedShift, setUnfinishedShift] = useState<any>(null);
  const [closingHour, setClosingHour] = useState<string | null>(null);
  const [closingPrevious, setClosingPrevious] = useState(false);
  // Өмнөх өдрийн нээлттэй ээлж: энгийн асуулт, цагийн ажилтны дууссан цаг.
  const [lateInfoOpen, setLateInfoOpen] = useState(false);
  const phoneBottomRef = useRef<HTMLDivElement>(null);
  const [phoneBottomHeight, setPhoneBottomHeight] = useState<number | null>(null);
  useEffect(() => {
    if (step !== "menu") return;
    const el = phoneBottomRef.current;
    if (!el) return;
    const update = () => setPhoneBottomHeight(Math.ceil(el.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [step]);

  const [lateClose, setLateClose] = useState<{ prompt: string | null; hours: { ask: boolean; question: string | null; prefill: string | null }; preferUncounted?: boolean } | null>(null);
  const [endTimeAnswer, setEndTimeAnswer] = useState("");
  const [postponeClose, setPostponeClose] = useState(false);
  const [pendingCountAsk, setPendingCountAsk] = useState(false);
  const [pendingCounting, setPendingCounting] = useState(false);
  // Дэлгэцээс ямар ч замаар гарвал (нэвтрэх, гарах, буцах) «тоолохгүй» сонголт үлдэхгүй.
  useEffect(() => {
    if (step !== "close_shift") setPostponeClose(false);
    if (step !== "pending_count") setPendingCounting(false);
  }, [step]);
  useEffect(() => {
    if (step !== "menu" || !activeShift?.id) return;
    let cancelled = false;
    kioskOps("shift.closeInfo", { id: activeShift.id })
      .then((info) => {
        if (cancelled) return;
        setLateClose(info.prompt ? { prompt: String(info.prompt), hours: info.hours || { ask: false, question: null, prefill: null }, preferUncounted: Boolean(info.preferUncounted) } : null);
        setEndTimeAnswer(info.hours?.ask && info.hours?.prefill ? String(info.hours.prefill) : "");
      })
      .catch(() => {
        if (!cancelled) setLateClose(null);
      });
    return () => {
      cancelled = true;
    };
  }, [step, activeShift?.id]);
  const [msg, setMsg] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [errCopied, setErrCopied] = useState(false);
  const [shiftNow, setShiftNow] = useState<ShiftStatus | null>(null);
  const [hideNoShiftBanner, setHideNoShiftBanner] = useState(false);
  const [posZPreview, setPosZPreview] = useState<string | null>(null);
  // Мессеж хоосон болмогц өнгийг алдаа болгож буцаана (өмнөх амжилтын өнгө үлдэхгүй).
  useEffect(() => {
    if (!msg) {
      setMsgTone("error");
      setErrCopied(false);
    }
  }, [msg]);
  // Ээлж сонгох дэлгэц дээр нээлттэй ээлж байгаа эсэхийг шинэчилнэ.
  useEffect(() => {
    if (step !== "select_worker" || !tenantClientId) return;
    let cancelled = false;
    setShiftNow(null);
    kioskBootstrap()
      .then((data) => {
        if (!cancelled && data.shiftStatus) setShiftNow(data.shiftStatus as ShiftStatus);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [step, tenantClientId]);
  const [isAiLoading, setIsAiLoading] = useState(false);

  // ХОС ХЭЛНИЙ ТОХИРГОО (tenantClientId-ийн дараа байрлана)
  const [lang, setLang] = useState<"mn" | "en">("mn");
  const [translationsCache, setTranslationsCache] = useState<
    Record<string, string>
  >({});
  // 1. Системийн 4 горимын текстүүд
  const UI_TEXT = {
    mn: {
      spoilage: "Хаягдал",
      meal: "Хоол",
      test: "Туршилт",
      purchase: "Орлого",
    },
    en: {
      spoilage: "Waste",
      meal: "Meal",
      test: "Test",
      purchase: "Purchase",
    },
  };

  // 2. Баазад хадгалагдсан орчуулгыг татах
  useEffect(() => {
    if (!tenantClientId) return;
    kioskBootstrap()
      .then((data) => {
        const map: Record<string, string> = {};
        (data.translations || []).forEach((row: any) => {
          if (row.original_text) map[String(row.original_text).toLowerCase()] = row.translated_text;
        });
        setTranslationsCache(map);
      })
      .catch(() => {});
  }, [tenantClientId]);

  useEffect(() => {
    if (!tenantClientId || step !== "menu") return;
    let cancelled = false;
    kioskTrust()
      .then((data) => {
        if (cancelled) return;
        setTrustMeter({
          pct: Number(data.purchase_pct) || 0,
          missing: Number(data.missing) || 0,
          check: Number(data.check) || 0,
        });
      })
      .catch(() => {});
    kioskOps("cycle.plan")
      .then((plan) => {
        if (cancelled) return;
        setCountStreak(Number(plan.streak) || 0);
        // Ээлж эхлэх тооллогын асуулт хасагдсан. Ээлж хаах тооллого хэвээр.
      })
      .catch(() => {});
    kioskOps("phase4.home")
      .then((home) => {
        if (!cancelled) setPhase4Home(home);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tenantClientId, step]);



  // 3. УХААЛАГ НЭР ХӨРВҮҮЛЭГЧ (Толинд байхгүй бол AI-аар шууд орчуулж баазад цээжилнэ)

  // 3. УХААЛАГ НЭР ХӨРВҮҮЛЭГЧ (Эхний үгээр тасдаж алдаа гаргахгүй хувилбар)
  const tName = (rawName: string) => {
    if (!rawName) return "";
    const base = splitItemName(rawName).name || rawName;
    if (lang === "en") {
      const m = base.match(/^(.*?)\s*\(/);
      return (m ? m[1] : base).trim();
    }
    const localized = localizedItemName(base, "mn");
    if (/[А-Яа-яӨөҮүЁё]/.test(localized)) return localized;
    const clean = localized.toLowerCase().trim();
    if (translationsCache[clean]) return translationsCache[clean];
    if (typeof STATIC_DICT !== "undefined" && STATIC_DICT[clean]) return STATIC_DICT[clean];
    if (!translationsCache[clean]) {
      const tokens = kioskTokens();
      fetch("/api/kiosk-ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-kiosk-device": tokens.deviceToken,
          "x-kiosk-worker": tokens.workerToken,
        },
        body: JSON.stringify({ action: "translate", text: localized }),
      })
        .then((res) => res.json())
        .then((d) => {
          if (d.success && d.translation) {
            setTranslationsCache((prev) => ({
              ...prev,
              [clean]: d.translation,
            }));
          }
        })
        .catch(() => {});
    }
    return localized;
  };

  const tUnit = (u: string) => {
    if (!u) return "";
    if (lang === "en")
      return u === "ш" ? "pc" : u === "мл" ? "ml" : u === "гр" ? "g" : u;
    return u.includes("ml")
      ? "мл"
      : u.includes("gram") || u === "g"
        ? "гр"
        : u.includes("pc") || u.includes("item")
          ? "ш"
          : u;
  };
  // Shift Handover Start States
  const [handoverNote, setHandoverNote] = useState("");
  const [handoverFile, setHandoverFile] = useState<File | null>(null);

  // Incident Report States (Previous Shift Damage)
  const [incidentWorker, setIncidentWorker] = useState("");
  const [incidentItem, setIncidentItem] = useState("");
  const [incidentQty, setIncidentQty] = useState("");
  const [incidentNote, setIncidentNote] = useState("");
  const [incidentFile, setIncidentFile] = useState<File | null>(null);

  // Tasks & Shift Close States
  const [tasks, setTasks] = useState<any[]>([]);
  const [countDraft, setCountDraft] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [posZFile, setPosZFile] = useState<File | null>(null);
  useEffect(() => {
    if (!posZFile) {
      setPosZPreview(null);
      return;
    }
    const url = URL.createObjectURL(posZFile);
    setPosZPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [posZFile]);
  // ШИНЭ: Kiosk 2-Tap Горим & Numpad State-үүд
  const [kioskMode, setKioskMode] = useState<
    "spoilage" | "staff_meal" | "testing" | "purchase"| "count"
  >("spoilage");
  const [quickItemModal, setQuickItemModal] = useState<any | null>(null);
  const [numpadTarget, setNumpadTarget] = useState<"qty" | "cost">("qty");
  const [kioskBulkStock, setKioskBulkStock] = useState<Record<string, string>>({});
  const [bulkDraftNote, setBulkDraftNote] = useState(false);
  const [showBulkFinish, setShowBulkFinish] = useState(false);
  const bulkDraftReadyRef = useRef("");
  const bulkDraftKey = tenantClientId ? countDraftKey(tenantClientId, "kiosk_count") : "";

  // Тооллогын ноорог сэргээх (дуудлага, дахин ачаалалтын дараа)
  useEffect(() => {
    if (!bulkDraftKey || bulkDraftReadyRef.current === bulkDraftKey) return;
    bulkDraftReadyRef.current = bulkDraftKey;
    const draft = loadCountDraft(bulkDraftKey);
    if (draft) {
      setKioskBulkStock((prev) => ({ ...draft, ...prev }));
      setKioskMode("count");
      setBulkDraftNote(true);
    }
  }, [bulkDraftKey]);

  // Бараа бүрийн тоог оруулах бүрд ноорогт хадгална
  useEffect(() => {
    if (!bulkDraftKey || bulkDraftReadyRef.current !== bulkDraftKey) return;
    saveCountDraft(bulkDraftKey, kioskBulkStock);
  }, [bulkDraftKey, kioskBulkStock]);

  const discardBulkDraft = () => {
    if (bulkDraftKey) clearCountDraft(bulkDraftKey);
    setKioskBulkStock({});
    setBulkDraftNote(false);
    setShowBulkFinish(false);
  };
   // 1. Заагч (Cursor)-ийг удирдах рефүүд:
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const costInputRef = useRef<HTMLInputElement>(null);

// 0ms Чичиргээ үүсгэгч (Тооны машин шиг хурдан мэдрэмж)
  const triggerHaptic = (ms = 8) => {
    if (typeof window !== "undefined" && window.navigator?.vibrate) {
      window.navigator.vibrate(ms);
    }
  };



const handleKioskBulkSave = async () => {

    try {
      // 1. ХАДГАЛАХААС ӨМНӨХ УХААЛАГ ШАЛГАЛТУУД (Грамм/Кг андуурах, илүү 0 дарахыг барих)
      const resolvedCounts: Record<string, { quantity: number; method: "bottle" | "exact" | "rough"; detail?: Record<string, unknown> }> = {};
      for (const id of Object.keys(kioskBulkStock)) {
        let val = kioskBulkStock[id];
        if (val === undefined || !isDraftFilled(val)) continue;

        const ing = ingredients.find((i) => i.id === id);
        if (!ing) continue;
        const resolved = resolveCountValue(val, ing);
        if (!resolved.ok) {
          notify(`Алдаа: [${tName(ing.name)}] ${resolved.error}`);
          
          return;
        }
        let qty = resolved.quantity;
        resolvedCounts[id] = resolved;
        if (resolved.method === "bottle") {
          // Лаазны нийлбэр мл дээр грамм/кг сануулга хэрэггүй.
        } else {

        // Хамгаалалт 1: Хасах тоог шууд хориглох
        if (qty < 0) {
          notify(`Алдаа: [${tName(ing.name)}] дээр хасах тоо (${qty}) оруулсан байна. Үлдэгдэл 0-ээс бага байж болохгүй!`);
          
          return;
        }

        // Хамгаалалт 2: Грамм / Килограмм андуурах алдааг барих (Жишээ нь 2 кг-ийг 2 гр гэж бичвэл)
        if ((ing.unit === "гр" || ing.unit === "мл") && qty > 0 && qty < 10) {
          const confirmUnit = await confirmUi(
            `САНУУЛГА: Та [${tName(ing.name)}]-ийг ердөө "${qty} ${ing.unit}" гэж орууллаа.\n\nТа үүнийг ${qty} КИЛОГРАММ/ЛИТР (${qty * 1000} ${ing.unit}) гэж бичих гэсэн юм биш биз?\n\nТийм бол [OK] дарна уу. Үгүй бол [Cancel].`
          );
          if (confirmUnit) {
            qty = qty * 1000;
            kioskBulkStock[id] = qty.toString(); // Санах ойд автоматаар засаж хадгална
          }
        }

        // Хамгаалалт 3: Хуруу андуурч хэт их тоо бичих (15 гэх гэж байгаад 1500 гээд дарчихвал)
        const prevStock = parseFloat(ing.current_stock) || 0;
        if (prevStock > 0 && qty > (prevStock * 3) && (qty - prevStock) > 500) {
          const confirmVariance = await confirmUi(
            `АНХААР: [${tName(ing.name)}] дээр "${qty} ${ing.unit}" гэж маш их хэмжээгээр бичсэн байна. (Өмнөх үлдэгдэл: ${prevStock} ${ing.unit})\n\nТа 100% зөв тоолсон гэдэгтээ итгэлтэй байна уу?`
          );
          if (!confirmVariance) {
            
            return;
          }
        }
        resolvedCounts[id] = { ...resolved, quantity: qty };
        }
      }

      // 2. БААЗ РУУ ХАДГАЛАХ (Таны баталсан ЦЭВЭРХЭН логик: Зөвхөн "kiosk_count")
      const logsToInsert: any[] = [];
      const currentDate = new Date().toISOString();
      const currentWorkerName = activeShift?.character_role || selectedWorker?.full_name || "Ажилтан";

      Object.keys(resolvedCounts).forEach((id) => {
        const resolved = resolvedCounts[id];
        logsToInsert.push({
            client_id: tenantClientId,
            ingredient_id: id,
            quantity: resolved.quantity,
            type: "count",
            incident_type: "kiosk_count",
            count_method: resolved.method,
            count_detail: resolved.detail ?? {},
            notes: resolved.method === "bottle" ? `Таблет Тооллого: ${resolved.quantity} мл` : `Таблет Тооллого: ${resolved.quantity}`,
            date: currentDate,
            worker_name: currentWorkerName,
          });
      });

      if (logsToInsert.length === 0) {
        notify("Та тоолох барааны тоо хэмжээг оруулна уу.");
        
        return;
      }

      const draftBefore = { ...kioskBulkStock };
const rows = logsToInsert.map((row) => ({
            ingredient_id: row.ingredient_id,
            quantity: row.quantity,
            type: row.type,
            incident_type: row.incident_type,
            notes: row.notes,
            count_method: row.count_method,
             count_detail: row.count_detail ?? {},
}));
const draftKeyAtSave = bulkDraftKey;
queueKioskLogs({
  key: "bulk:" + currentDate,
  label: `Тооллого (${rows.length} бараа)`,
  logs: rows,
  onDone: () => {
    if (draftKeyAtSave) clearCountDraft(draftKeyAtSave);
    notify(`Амжилттай! ${rows.length} барааны тооллого хадгалагдлаа.`);
    refreshTodayLogs();
  },
  onFail: () => {
    setKioskBulkStock((prev) => (Object.keys(prev).length ? prev : draftBefore));
  },
});
// Ноорог амжилттай хадгалагдтал үлдэнэ.
        setBulkDraftNote(false);
        setShowBulkFinish(false);
        setKioskBulkStock({});
    } catch (e: any) {
      notify(`Алдаа гарлаа: ${e.message}`);
    }
  };
  // Хуруу хүрэх тэр агшинд 0ms-д тоо оруулах
  const handleFastInsert = (digit: string) => {
    triggerHaptic(8);
    const isQty = numpadTarget === "qty";
    const input = isQty ? qtyInputRef.current : costInputRef.current;
    const setVal = isQty ? setQuickQty : setPurchaseCost;

    if (input) {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const prev = input.value;
      if (digit === "." && prev.includes(".")) return;

      const next = prev.substring(0, start) + digit + prev.substring(end);
      setVal(next);

      requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.setSelectionRange(start + digit.length, start + digit.length);
      });
    } else {
      setVal((prev) => prev + digit);
    }
  };


  // 1 тоо устгах суурь функц
  const executeSingleDelete = () => {
    triggerHaptic(6);
    const isQty = numpadTarget === "qty";
    const input = isQty ? qtyInputRef.current : costInputRef.current;
    const setVal = isQty ? setQuickQty : setPurchaseCost;

    if (input) {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const prev = input.value;

      if (start === end) {
        if (start === 0) return;
        const next = prev.substring(0, start - 1) + prev.substring(end);
        setVal(next);
        requestAnimationFrame(() => {
          input.focus({ preventScroll: true });
          input.setSelectionRange(start - 1, start - 1);
        });
      } else {
        const next = prev.substring(0, start) + prev.substring(end);
        setVal(next);
        requestAnimationFrame(() => {
          input.focus({ preventScroll: true });
          input.setSelectionRange(start, start);
        });
      }
    } else {
      setVal((prev) => prev.slice(0, -1));
    }
  };

  // ДАРААД БАЙВАЛ ТОНЫ МАШИН ШИГ ХУРДАН ТАСРАЛТГҮЙ УСТГАХ
  const deleteTimerRef = useRef<NodeJS.Timeout | null>(null);
  const deleteIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const startContinuousDelete = () => {
    executeSingleDelete();
    // 250ms дарсны дараа 50ms тутамд зогсолтгүй устгана:
    deleteTimerRef.current = setTimeout(() => {
      deleteIntervalRef.current = setInterval(() => {
        executeSingleDelete();
      }, 50);
    }, 250);
  };

  const stopContinuousDelete = () => {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    if (deleteIntervalRef.current) clearInterval(deleteIntervalRef.current);
  };

  // "C" (Бүгдийг арилгах) товч
  const handleClearAll = () => {
    triggerHaptic(15);
    if (numpadTarget === "qty") {
      setQuickQty("");
      qtyInputRef.current?.focus({ preventScroll: true });
    } else {
      setPurchaseCost("");
      costInputRef.current?.focus({ preventScroll: true });
    }
  };
  const [quickQty, setQuickQty] = useState<string>("");
  const [purchaseCost, setPurchaseCost] = useState<string>("");
  const [kioskSearch, setKioskSearch] = useState<string>("");
  const [recentToast, setRecentToast] = useState<{
    id: string;
    text: string;
  } | null>(null);
  // Татан авалтын мөр бүрийн «Орц» / «Зардал» сонголт (таамгаар урьдчилан сонгоно).
  const [quickPurchaseKind, setQuickPurchaseKind] = useState<PurchaseKind>("ingredient");
  const recipeIngredientIds = () =>
    new Set<string>((recipesList || []).map((r: any) => r.ingredient_id).filter(Boolean));
  const guessForIngredient = (ing: any): PurchaseKind =>
    guessPurchaseKind(String(ing?.name || ""), ingredients, recipeIngredientIds()).kind || "ingredient";
  const withGuessedKind = (items: any[]) =>
    (items || []).map((it: any) => {
      const matched = it.ingredient_id
        ? ingredients.find((ing) => ing.id === it.ingredient_id)
        : matchIngredient(it.item_name);
      const guess = guessPurchaseKind(String(it.item_name || ""), ingredients, recipeIngredientIds());
      let kind: PurchaseKind | null = guess.kind;
      if (matched && guess.known !== "non_food") kind = "ingredient";
      if (!kind && it.is_food === false) kind = "expense";
      return { ...it, kind, guessReason: guess.reason, matchedId: matched?.id || null };
    });

  // САГСНЫ STATE (Олон барааг бөөнд нь зураг дарахад зориулав)
  const [purchaseCart, setPurchaseCart] = useState<
    Array<{
      ing_id: string;
      name: string;
      unit: string;
      qty: number;
      cost: number;
      kind?: PurchaseKind;
    }>
  >([]);
  const [showCartModal, setShowCartModal] = useState(false);
  const [cartFile, setCartFile] = useState<File | null>(null);
  // Бэлэн мөнгө гаргах (Cash Out) & Хаалтын касс тоолох State-үүд
  const [cashOutModal, setCashOutModal] = useState(false);
  const [cashOutType, setCashOutType] = useState<"owner_draw" | "petty_cash">(
    "owner_draw",
  );
  const [cashOutAmount, setCashOutAmount] = useState("");
  const [cashOutNote, setCashOutNote] = useState("");
  const [cashOutFile, setCashOutFile] = useState<File | null>(null);
  const [actualCashDrawer, setActualCashDrawer] = useState(""); // Ээлж хаах үеийн бодит бэлэн мөнгө
  // 1. Дижитал Жор (SOP) харах State-үүд
  const [showRecipeModal, setShowRecipeModal] = useState(false);
  const [recipesList, setRecipesList] = useState<any[]>([]);
  const [selectedProductRecipe, setSelectedProductRecipe] = useState<
    string | null
  >(null);
  // 1. E-Barimt-гүй үед барааны зураг хавсаргах State
  const [noEbarimtFile, setNoEbarimtFile] = useState<File | null>(null);
  const [purchasePayMethod, setPurchasePayMethod] = useState<"bank" | "cash">(
    "bank",
  );
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  // Өнөөдрийн бүх үйлдлүүдийн гүйдэг жагсаалт:
  const [todayLogs, setTodayLogs] = useState<any[]>([]);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);
  const [previewLogImage, setPreviewLogImage] = useState<string | null>(null);
  // ШИНЭ БАРАА НЭМЭХЭД ДУТАГДАЖ БАЙСАН STATE-ҮҮД:
  const [showAddNewItemModal, setShowAddNewItemModal] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemUnit, setNewItemUnit] = useState("ш");
  const [newItemQty, setNewItemQty] = useState("");
  const [newItemCost, setNewItemCost] = useState("");
  const [newItemFile, setNewItemFile] = useState<File | null>(null);
  // 2. E-Barimt уншсаны дараа ШАЛГАХ / ЗАСАХ (Preview/Approve) Modal-ийн State
  const [ebarimtReview, setEbarimtReview] = useState<{
    file: File;
    previewUrl: string;
    items: Array<{
      new_unit?: string;
      item_name: string;
      quantity: number;
      total_cost: number;
      is_food: boolean;
      ingredient_id?: string | null;
      unit?: string | null;
      kind?: PurchaseKind | null;
    }>;
    payMethod: "bank" | "cash";
  } | null>(null);

  // Эзэн самбараас орсон үед л «Самбар» товч. Шийдвэрийг сервер cookie-гоор гаргана.
  const [ownerKiosk, setOwnerKiosk] = useState(false);
  const refreshOwnerKiosk = (): Promise<string | null> =>
    fetch("/api/dashboard/owner-kiosk", {
      cache: "no-store",
      headers: { "x-kiosk-device": localStorage.getItem("kiosk_device_token") || "" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setOwnerKiosk(data?.ownerKiosk === true);
        return data?.ownerKiosk === true && data.ownerId ? String(data.ownerId) : null;
      })
      .catch(() => {
        setOwnerKiosk(false);
        return null;
      });

  useEffect(() => {
    initKioskContext();
    fetch("/api/dashboard/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceToken: localStorage.getItem("kiosk_device_token") || "" }),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!recentToast) return;

    const timer = setTimeout(() => {
      setRecentToast(null);
    }, 4000); // 4 seconds

    return () => clearTimeout(timer);
  }, [recentToast]);
  const [logsRefreshing, setLogsRefreshing] = useState(false);
  const fetchTodayLogs = async () => {
    // Токен байхгүй (PIN өгөөгүй) үед сервер рүү хандахгүй, жагсаалтыг хэвээр үлдээнэ.
    if (!kioskTokens().workerToken) return;
    setLogsRefreshing(true);
    try {
      setTodayLogs(sortLogsNewestFirst(await kioskTodayLogs()));
    } catch {
      // Алдаа гарвал одоо байгаа жагсаалтыг устгахгүй.
    } finally {
      setLogsRefreshing(false);
    }
  };
  const fetchTodayLogsRef = useRef(fetchTodayLogs);
  fetchTodayLogsRef.current = fetchTodayLogs;
  useEffect(() => {
    const onChanged = () => {
      void fetchTodayLogsRef.current();
    };
    window.addEventListener("kiosk-logs-changed", onChanged);
    return () => window.removeEventListener("kiosk-logs-changed", onChanged);
  }, []);

// DEEP HARDWARE & DEVICE MODEL PROFILER
  const getDeepDeviceInfo = async (): Promise<string> => {
    if (typeof window === "undefined") return "Үл мэдэгдэх төхөөрөмж";

    const ua = navigator.userAgent;
    const width = window.screen.width;
    const height = window.screen.height;
    const dpr = window.devicePixelRatio || 1;
    const isTouch = navigator.maxTouchPoints > 0;

    // 1. WebGL Graphics Renderer (Reveals M1/M2/M3 chips, Intel Iris, Nvidia, Adreno)
    let gpu = "";
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (gl) {
        const debugInfo = (gl as any).getExtension("WEBGL_debug_renderer_info");
        if (debugInfo) {
          gpu = (gl as any).getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || "";
          // Clean up common vendor noise
          gpu = gpu.replace(/ANGLE \(|Direct3D.*|vs_.*|\)/gi, "").trim();
        }
      }
    } catch (e) {}

    // 2. High-Entropy Client Hints (Works on Chrome / Android to get exact OEM models)
    let modelName = "";
    try {
      if ((navigator as any).userAgentData?.getHighEntropyValues) {
        const hints = await (navigator as any).userAgentData.getHighEntropyValues(["model", "platformVersion"]);
        if (hints.model) modelName = hints.model;
      }
    } catch (e) {}

    // 3. Apple Hardware Matrix (iPad & iPhone model resolution matching)
    if (/iPad/i.test(ua) || (navigator.platform === "MacIntel" && isTouch)) {
      const maxDim = Math.max(width, height);
      const minDim = Math.min(width, height);

      if (maxDim === 1366 && minDim === 1024) modelName = "iPad Pro 12.9\"";
      else if (maxDim === 1194 && minDim === 834) modelName = "iPad Pro 11\"";
      else if (maxDim === 1180 && minDim === 820) modelName = "iPad Air (10.9\")";
      else if (maxDim === 1080 && minDim === 810) modelName = "iPad (10.2\")";
      else if (maxDim === 1133 && minDim === 744) modelName = "iPad mini";
      else modelName = "Apple iPad";
    } else if (/iPhone/i.test(ua)) {
      const maxDim = Math.max(width, height);
      const minDim = Math.min(width, height);

      if (maxDim === 932 && minDim === 430) modelName = "iPhone 15/14 Pro Max";
      else if (maxDim === 852 && minDim === 393) modelName = "iPhone 15/14 Pro";
      else if (maxDim === 844 && minDim === 390) modelName = "iPhone 14/13/12";
      else if (maxDim === 926 && minDim === 428) modelName = "iPhone 13/12 Pro Max";
      else if (maxDim === 812 && minDim === 375) modelName = "iPhone X/11/12 mini";
      else modelName = "Apple iPhone";
    }

    // 4. Fallback OS categorization
    let osLabel = "PC / Төхөөрөмж";
    if (/Windows/i.test(ua)) osLabel = "Windows PC";
    else if (/Android/i.test(ua)) osLabel = modelName ? `Android (${modelName})` : "Android Таблет";
    else if (/Macintosh/i.test(ua) && !isTouch) osLabel = "Mac Компьютер";
    else if (modelName) osLabel = modelName;

    // 5. Construct deep display signature
    const parts = [modelName || osLabel];
    if (gpu) parts.push(gpu.split(",")[0].trim());
    parts.push(`${width}×${height} @${dpr}x`);

    return parts.join(" • ");
  };

const initKioskContext = async () => {
  setIsLoadingKiosk(true);

  const savedToken = localStorage.getItem("kiosk_device_token");
  const savedClient = localStorage.getItem("kiosk_client_id");

  // 1. Цоо шинэ төхөөрөмж бол холболтын код нэхнэ:
  if (!savedToken || !savedClient) {
    setStep("pairing");
    setIsLoadingKiosk(false);
    return;
  }

  // 2. Өмнө нь холбогдсон л бол ШУУД нэвтрүүлнэ (Сүлжээ тасарсан ч хэзээ ч код нэхэхгүй):
  setTenantClientId(savedClient);
  setStep("select_worker");

  // 3. Төхөөрөмж шалгах, салбарын лого, дата татах гурвыг зэрэг хийнэ (өмнө нь дарааллаар явдаг байсан).
  try {
    const [verifyJson, data, ownerId] = await Promise.all([
      fetch("/api/kiosk/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceToken: savedToken }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetchKioskData(savedClient).catch(() => null),
      refreshOwnerKiosk(),
    ]);

    // ЗӨВХӨН админ Dashboard-аас тухайн таблетыг зориуд устгасан үед л салгана:
    if (verifyJson && verifyJson.valid === false) {
      localStorage.removeItem("kiosk_device_token");
      localStorage.removeItem("kiosk_client_id");
      localStorage.removeItem("kiosk_worker_token");
      setStep("pairing");
      return;
    }

    const restored = data ? await restoreOpenShiftSession(savedClient, data) : false;
    // Эзэн самбараасаа орсон: нэрийг нь сонгоод PIN л асууна. Дуусаагүй хаалт байвал түүнийг түрүүлнэ.
    if (data && ownerId && !restored && !(await loadCloseSnapshot(savedClient))) {
      const ownerRow = (data.staff || []).find((row: any) => row.id === ownerId);
      if (ownerRow) {
        setSelectedWorker(ownerRow);
        setStep("pin_code");
      } else {
        setMsg("Танд PIN алга. Самбар руу буцаад «Киоск» товч дарж PIN-ээ тавина уу.");
      }
    }
    if (data?.sharedDevice === true) setOwnerKiosk(false);
  } catch (err) {
    // Сүлжээ унасан, сервер гацсан ч түлхүүрийг ХЭЗЭЭ Ч УСТГАХГҮЙ, ажилласаар байна!
    console.warn("Kiosk verify skipped due to network, using offline session.");
  } finally {
    setIsLoadingKiosk(false);
  }
};

  // Хуудас шинэчлэхэд нээлттэй ээлжтэй ажилтныг PIN дахин асуухгүй сэргээнэ.
  // Аюулгүй байдал: bootstrap нь (1) идэвхтэй төхөөрөмжийн токен, (2) тэр төхөөрөмж ба
  // салбарт холбогдсон HMAC-ээр гарын үсэглэсэн, 16 цагт дуусах ажилтны токенийг сервер талд
  // шалгаж, worker-ийг буцаана. Түүнээс гадна (3) тэр ажилтны нээлттэй ээлж байх ёстой.
  // Аль нэг нь дутвал токеныг устгаад ажилтан сонгох дэлгэц рүү буцаана, PIN заавал шаардана.
  const restoreOpenShiftSession = async (client: string, data: Record<string, any>): Promise<boolean> => {
    const hasToken = Boolean(localStorage.getItem("kiosk_worker_token"));
    if (!data.worker || !data.activeShift) {
      if (hasToken) localStorage.removeItem("kiosk_worker_token");
      return false;
    }
    const staffRow =
      (data.staff || []).find((row: any) => row.id === data.worker.workerId) || {
        id: data.worker.workerId,
        full_name: data.worker.fullName,
        role: data.worker.role,
        client_id: data.worker.clientId,
      };
    setSelectedWorker(staffRow);
    const liveTasks = await loadLiveTodayTasks(client, staffRow, data);
    setTasks(liveTasks);
    setActiveShift(data.activeShift);
    setStep("menu");
    return true;
  };

  const matchIngredient = (name: string) => {
    const key = String(name || "").toLowerCase().trim();
    const alias = learnedAliases.find((row: any) => String(row.phrase || "").toLowerCase() === key);
    if (alias) return ingredients.find((ing) => ing.id === alias.ingredient_id) || null;
    return ingredients.find((ing) => String(ing.name || "").toLowerCase().trim() === key) || null;
  };

  /** Баримтын мөрийн орц: сонгосон, нэрээр таарсан, эсвэл ойролцоо нэр. "__new__" = шинэ орц. */
  const receiptMatch = (item: any): { id: string; suggested: boolean } => {
    if (item.ingredient_id === "__new__") return { id: "", suggested: false };
    if (item.ingredient_id) return { id: item.ingredient_id, suggested: false };
    const exact = matchIngredient(item.item_name);
    if (exact) return { id: exact.id, suggested: false };
    const near = bestIngredientMatch(String(item.item_name || ""), ingredients);
    return near ? { id: near.id, suggested: true } : { id: "", suggested: false };
  };

  const fetchKioskData = async (_client?: string) => {
    // Лого болон дата хоёрыг зэрэг татна.
    const brandingPromise = fetch("/api/kiosk/branding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceToken: localStorage.getItem("kiosk_device_token") || "" }),
    })
      .then((res) => res.json())
      .catch(() => ({}));
    const [branding, data] = await Promise.all([brandingPromise, kioskBootstrap()]);
    setClientLogo(branding?.logoUrl || null);
    if (data.staff) setWorkers(data.staff);
    if (data.ingredients) setIngredients(data.ingredients);
    if (data.aliases) setLearnedAliases(data.aliases);
    if (data.recipes) setRecipesList(data.recipes);
    if (Array.isArray(data.bottledDrinkIds)) setDrinkCategoryIds(new Set(data.bottledDrinkIds.map(String)));
    if (data.todayLogs) setTodayLogs(sortLogsNewestFirst(data.todayLogs));
    if (data.translations) {
      const map: Record<string, string> = {};
      data.translations.forEach((row: any) => {
        if (row.original_text) map[String(row.original_text).toLowerCase()] = row.translated_text;
      });
      setTranslationsCache(map);
    }
    kioskTrust()
      .then((data) => {
        setTrustMeter({
          pct: Number(data.purchase_pct) || 0,
          missing: Number(data.missing) || 0,
          check: Number(data.check) || 0,
        });
      })
      .catch(() => {});
    return data;
  };

  const refreshTodayLogs = () => {
    kioskTodayLogs()
      .then((logs) => setTodayLogs(sortLogsNewestFirst(logs)))
      .catch(() => {});
  };

 const loadLiveTodayTasks = async (tenantId: string, worker: any, pre?: any) => {
    const data = pre || (await kioskBootstrap());
    const allTasks = data.tasks || [];
    const workerName = worker?.email
      ? worker.email.split("@")[0]
      : worker?.full_name || "Ажилтан";
    const workerDisplayName = (worker.full_name || workerName).trim();
    const workerRoleLower = (worker.role || "").toLowerCase().trim();
    const workerNameLower = workerDisplayName.toLowerCase().trim();
    const isBarista =
      workerRoleLower.includes("barista") ||
      workerRoleLower.includes("бариста");
    const isCook =
      workerRoleLower.includes("cook") ||
      workerRoleLower.includes("chef") ||
      workerRoleLower.includes("тогооч");

    const matchedTemplateTasks = (allTasks || [])
      .filter((t: any) => {
        if (t.is_active === false) return false;
        const tRole = (t.role || "").toLowerCase().trim();
        if (tRole === "бүх ажилтан" || tRole.includes("бүх")) return true;
        if (tRole === workerNameLower || tRole.includes(workerNameLower))
          return true;
        if (
          isBarista &&
          (tRole.includes("бариста") || tRole.includes("barista"))
        )
          return true;
        if (
          isCook &&
          (tRole.includes("тогооч") ||
            tRole.includes("cook") ||
            tRole.includes("chef"))
        )
          return true;
        return false;
      })
      .map((t: any) => ({
        id: t.id,
        name: t.task_name,
        weight: t.weight || 10,
        done: false,
        task_type: t.task_type || "checklist",
        ingredient_ids: Array.isArray(t.ingredient_ids) ? t.ingredient_ids : [],
      }));

    const completedTasksToday = new Set<string>();
    (data.todayShifts || []).forEach((s: any) => {
      let list = s.daily_tasks_checklist;
      if (typeof list === "string") list = JSON.parse(list);
      if (Array.isArray(list)) {
        list.forEach((item: any) => {
          if (item.done && item.name)
            completedTasksToday.add(item.name.toLowerCase().trim());
        });
      }
    });

    return matchedTemplateTasks.map((t: any) => ({
      ...t,
      done: completedTasksToday.has(t.name.toLowerCase().trim()),
    }));
  };

  const openTasksScreen = () => {
    // Шууд дэлгэцийг нээнэ (0ms)
    setStep("tasks");

    // Цаана нь датаг сэмхэн шинэчлэх (Background sync)
    if (selectedWorker) {
      loadLiveTodayTasks(tenantClientId, selectedWorker).then((liveTasks) => {
        setTasks(liveTasks);
        if (activeShift) {
          kioskOps("shift.patch", { id: activeShift.id, daily_tasks_checklist: liveTasks }).catch((err) => {
            setMsg(err.message || "Даалгавар хадгалагдсангүй.");
          });
        }
      });
    }
  };

  const handleKeypadPress = (digit: string) => {
    if (typeof window !== "undefined" && window.navigator?.vibrate) {
      window.navigator.vibrate(8);
    }
    setPin((p) => (p.length < 4 ? p + digit : p));
  };

  const handleVerifyPin = async () => {
    if (!selectedWorker) return;
    if (!takeSaveLock(pinCheckRef)) return;
    setVerifyingPin(true);
    setMsg("");
    try {
      const pinRes = await fetch("/api/kiosk/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: selectedWorker.id,
          pin,
          deviceToken: localStorage.getItem("kiosk_device_token") || "",
        }),
      });
      const pinJson = await pinRes.json().catch(() => ({ valid: false }));

      if (!pinRes.ok || !pinJson.valid) {
        setMsg(pinJson.message || "Буруу PIN код!");
        setPin("");
        return;
      }
      if (pinJson.workerToken) localStorage.setItem("kiosk_worker_token", pinJson.workerToken);
      if (pinJson.sharedDevice === true) setOwnerKiosk(false);
      const waitingClose = closeSnapRef.current;
      if (waitingClose && waitingClose.stage === "pin") {
        if (waitingClose.workerId && String(selectedWorker.id) !== waitingClose.workerId && !canPostponeCount(selectedWorker.role)) {
          setMsg("Ээлжээ хаасан ажилтан эсвэл эзний PIN кодыг оруулна уу.");
          setPin("");
          return;
        }
        if (pinJson.workerToken) waitingClose.tokens = { ...waitingClose.tokens, workerToken: pinJson.workerToken };
        waitingClose.stage = "closing";
        setPin("");
        setStep("shift_closing");
        void saveCloseSnapshot(waitingClose).then(() => runCloseSnapshot(waitingClose));
        return;
      }
      const session = await kioskBootstrap();
      if (session.ingredients) setIngredients(session.ingredients);
      if (session.aliases) setLearnedAliases(session.aliases);
      if (session.recipes) setRecipesList(session.recipes);
      if (session.todayLogs) setTodayLogs(sortLogsNewestFirst(session.todayLogs));
      if (session.sharedDevice === true) setOwnerKiosk(false);
      const liveTasks = await loadLiveTodayTasks(tenantClientId, selectedWorker, session);
      setTasks(liveTasks);
      setUnfinishedShift(session.unfinishedShift || null);
      setClosingHour(typeof session.closingHour === "string" ? session.closingHour : null);
      setClosingPrevious(false);
      if (Array.isArray(session.bottledDrinkIds)) setDrinkCategoryIds(new Set(session.bottledDrinkIds.map(String)));
      if (!session.activeShift) {
        // Бүх ээлж хаалттай, өмнөх тооллого хойшилсон бол нээхийн өмнө асууна.
        let pendingAsk = false;
        try {
          pendingAsk = (await kioskOps("count.pendingInfo", {})).ask === true;
        } catch {
          pendingAsk = false;
        }
        setPendingCountAsk(pendingAsk);
        setPendingCounting(false);
        setStep(pendingAsk ? "pending_count" : "shift_handover");
      } else {
        setActiveShift(session.activeShift);
        setStep("menu");
      }

      setPin("");
      setMsg("");
    } catch (err: any) {
      setMsg(`Нэвтэрч чадсангүй: ${err?.message || "Сүлжээ шалгаад дахин оролдоно уу."}`);
      setPin("");
    } finally {
      releaseSaveLock(pinCheckRef);
      setVerifyingPin(false);
    }
  };
  const [shiftStarting, setShiftStarting] = useState(false);
  // Дараалал ажилтан бүрт тусдаа: дараагийн ажилтан өмнөхийн бичлэгийг хуваалцахгүй, алдахгүй.
  const kioskLane = () => "kiosk:" + String(selectedWorker?.id || (kioskTokens().workerToken || "anon").slice(-24));
  /** Гарахын өмнө: хадгалагдаж буй бичлэг дуустал хүлээнэ, амжилтгүй үлдсэн бол шалтгаантай нь харагдана. */
  const leaveWorker = async (go: () => void) => {
    const lane = kioskLane();
    if (saveLane(lane).pending > 0) {
      setMsg("Хадгалж дуустал түр хүлээнэ үү.");
      await waitForLane(lane);
    }
    const failed = saveLane(lane).failed.length;
    go();
    if (failed > 0) setMsg(`${failed} бичлэг хадгалагдсангүй. Доор шалтгааныг хараад «Дахин оролдох» дарна уу.`);
  };
  /** Лог хадгалах: клиент id-тай, товч дарах үеийн ажилтан, ээлжээр. Давхардлын 409 асуулт хэвээр. */
  const queueKioskLogs = (opts: {
    key: string;
    label: string;
    logs: Record<string, unknown>[];
    aliases?: Record<string, unknown>[];
    confirmed?: boolean;
    prepare?: () => Promise<Record<string, unknown>[]>;
    photo?: { blob: Blob; folder: string } | null;
    onDone?: (ids: string[]) => void;
    onFail?: (message: string) => void;
  }) => {
    const tokens: KioskTokens = kioskTokens();
    const lane = kioskLane();
    const shiftId = activeShift?.id || null;
    const ids = opts.logs.map(() => newRowId());
    const base = opts.logs.map((row, i) => ({ ...row, id: ids[i] }));
    const send = async (logs: Record<string, unknown>[], sid: string | null | undefined, confirmed: boolean) => {
      const payload: Record<string, unknown> = { logs, aliases: opts.aliases || [], confirmDuplicate: confirmed || undefined };
      if (sid) payload.shift_id = sid;
      try {
        return await kioskOps("logs.insert", payload, tokens);
      } catch (error) {
        const err = error as Error & { status?: number; data?: { code?: string } };
        if (err.status === 409 && err.data?.code === "duplicate" && !confirmed) {
          const ok = await kioskConfirm(`${err.message}\n\nДавхардаж хадгалах уу?`);
          if (ok) return kioskOps("logs.insert", { ...payload, confirmDuplicate: true }, tokens);
        }
        throw error;
      }
    };
    let resolveDone: () => void = () => {};
    const done = new Promise<void>((r) => (resolveDone = r));
    trackInsert(ids, done);
    if (opts.photo) void saveQueuePhoto(opts.key, opts.photo.blob);
    void enqueueSave({
      key: opts.key,
      lane,
      label: opts.label,
      draft: opts.logs,
      shiftId,
      store: {
        key: opts.key,
        lane,
        label: opts.label,
        cafeId: typeof window !== "undefined" ? localStorage.getItem("kiosk_client_id") || "" : "",
        workerName: String(selectedWorker?.full_name || ""),
        ids,
        logs: base,
        aliases: opts.aliases || [],
        shiftId,
        heldAtStart: false,
        tokens,
        hasPhoto: Boolean(opts.photo),
        photoFolder: opts.photo?.folder,
        status: "pending",
      },
      run: async ({ shiftId: laneShift }) => {
        let logs = base;
        if (opts.prepare) {
          logs = (await opts.prepare()).map((row, i) => ({ ...row, id: ids[i] }));
        }
        await send(logs, laneShift !== undefined ? laneShift : shiftId, Boolean(opts.confirmed));
      },
      onDone: () => {
        resolveDone();
        opts.onDone?.(ids);
      },
      onFail: (m) => {
        resolveDone();
        opts.onFail?.(m);
      },
    });
    return ids;
  };

  // Дахин ачаалсны дараа: энэ кафейн хадгалагдаагүй бичлэгүүдийг шалтгаантай нь буцааж харуулна.
  const restoredRef = useRef(false);
  const selectedWorkerIdRef = useRef("");
  selectedWorkerIdRef.current = String(selectedWorker?.id || "");
  useEffect(() => {
    if (restoredRef.current || typeof window === "undefined") return;
    const cafeId = localStorage.getItem("kiosk_client_id") || "";
    if (!cafeId) return;
    restoredRef.current = true;
    for (const e of storedSavesForCafe(cafeId)) {
      const job = {
        key: e.key,
        lane: e.lane,
        label: e.label,
        shiftId: e.heldAtStart ? null : e.shiftId,
        store: e,
        onDone: () => {
          refreshTodayLogs();
        },
        run: async () => {
          let logs = e.logs;
          // Тэр ажилтан дахин нэвтэрсэн бол шинэ токеноор нь илгээнэ.
          const tokens = "kiosk:" + String(selectedWorkerIdRef.current || "") === e.lane ? kioskTokens() : e.tokens;
          if (e.hasPhoto) {
            const blob = await loadQueuePhoto(e.key);
            if (blob) {
              const url = await uploadEvidencePhoto(blob as File, e.photoFolder || "logs");
              if (url) logs = logs.map((row) => ({ ...row, image_url: url }));
            } else {
              // Зураг хадгалагдаагүй: бичлэг зураггүй хадгалагдана.
              logs = logs.map((row) => ({ ...row, notes: `${String(row.notes || "")} (зураг хадгалагдаагүй)`.trim().slice(0, 500) }));
            }
          }
          if (e.heldAtStart && !e.shiftId) throw new Error("Ээлж эхлээгүй тул хадгалагдсангүй.");
          const payload: Record<string, unknown> = { logs, aliases: e.aliases || [] };
          if (e.shiftId && !e.heldAtStart) payload.shift_id = e.shiftId;
          try {
            await kioskOps("logs.insert", payload, tokens);
          } catch (error) {
            const err = error as Error & { status?: number; data?: { code?: string } };
            if (err.status === 409 && err.data?.code === "duplicate") {
              const ok = await kioskConfirm(`${err.message}\n\nДавхардаж хадгалах уу?`);
              if (ok) return void (await kioskOps("logs.insert", { ...payload, confirmDuplicate: true }, tokens));
            }
            throw error;
          }
        },
      };
      const why = e.heldAtStart && !e.shiftId
        ? "Ээлж эхлээгүй тул хадгалагдсангүй."
        : e.status === "failed" && e.message
          ? e.message
          : "Хуудас дахин ачаалагдсан тул хадгалалт дуусаагүй.";
      restoreFailedSave(job, why);
      // Тасарсан хадгалалт өөрөө дахин илгээгдэнэ: мөрийн id ижил тул давхардахгүй.
      if (e.status === "pending" && e.shiftId && !e.heldAtStart) void retrySave(e.lane, e.key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantClientId]);

  const handleStartShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!takeSaveLock(startSaveRef)) return;
    const unfinished = closeSnapRef.current || (await loadCloseSnapshot(tenantClientId || localStorage.getItem("kiosk_client_id") || ""));
    if (unfinished) {
      releaseSaveLock(startSaveRef);
      closeSnapRef.current = unfinished;
      setMsg("");
      setStep("shift_closing");
      setCloseMessage("Өмнөх ээлж хаагдаж, хадгалагдаж байна.");
      if (unfinished.stage === "closing") void runCloseSnapshot(unfinished);
      else setCloseStage(unfinished.stage);
      return;
    }
    const fileToUpload = handoverFile;
    const noteToSave = handoverNote;
    const tasksToSave = tasks;
    const lane = kioskLane();
    // Дэлгэц шууд нүүр рүү: ээлжийн id иртэл бичлэгүүд дараалалд хүлээнэ.
    holdLane(lane);
    setShiftStarting(true);
    setMsg("");
    setStep("menu");

    (async () => {
      try {
    let startImgUrl = null;
        if (fileToUpload) {
          startImgUrl = await uploadEvidencePhoto(fileToUpload, "handover_starts");
    }
      const saved = await kioskOps("shift.start", {
          start_notes: noteToSave || "Ээлж хэвийн хүлээн авсан.",
        start_evidence_image: startImgUrl,
          daily_tasks_checklist: tasksToSave,
      });
      setActiveShift(saved.shift);
        releaseLane(lane, saved.shift?.id || null);
        setShiftStarting(false);
      try {
        const plan = await kioskOps("cycle.plan", { activeShiftId: saved.shift?.id });
        setCountStreak(Number(plan.streak) || 0);
        } catch {}
      } catch (err: any) {
        const reason = `Алдаа: ${err.message || "Ээлж үүсгэж чадсангүй."}`;
        failLane(lane, "Ээлж эхлээгүй тул хадгалагдсангүй.");
        setShiftStarting(false);
        setActiveShift(null);
        setMsg(reason);
        setStep("shift_handover");
      } finally {
        releaseSaveLock(startSaveRef);
      }
    })();
  };

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incidentItem || !incidentQty) return;
    const fileToUpload = incidentFile;
    const ing = ingredients.find((i) => i.id === incidentItem);
    const qty = parseFloat(incidentQty) || 0;
    const lossCost = ing ? qty * (parseFloat(ing.unit_price) || 0) : 0;
    const workerAgainst = incidentWorker || "Өмнөх ээлжийн ажилтан";
    const note = incidentNote;
    const draft = { incidentItem, incidentQty, incidentNote, incidentWorker };

    setIncidentItem("");
    setIncidentQty("");
    setIncidentNote("");
    setIncidentFile(null);
    setStep("menu");

    queueKioskLogs({
      key: "incident:" + newRowId(),
      label: `Өмнөх ээлжийн алдагдал: ${ing?.name || ""} ${qty}`,
        logs: [
          {
            ingredient_id: ing ? ing.id : null,
            quantity: -Math.abs(qty),
            total_cost: lossCost,
            type: "spoilage",
            incident_type: "previous_shift_damage",
          reported_against_worker: workerAgainst,
          image_url: null,
          notes: `Өмнөх ээлжийн алдагдал: ${note || "Тайлбаргүй зөрүү илэрсэн"}`,
            is_food: false,
          },
        ],
      photo: fileToUpload ? { blob: fileToUpload, folder: "damage_proofs" } : null,
      prepare: fileToUpload
        ? async () => {
            const damageImgUrl = await uploadEvidencePhoto(fileToUpload, "damage_proofs");
            return [
              {
                ingredient_id: ing ? ing.id : null,
                quantity: -Math.abs(qty),
                total_cost: lossCost,
                type: "spoilage",
                incident_type: "previous_shift_damage",
                reported_against_worker: workerAgainst,
                image_url: damageImgUrl,
                notes: `Өмнөх ээлжийн алдагдал: ${note || "Тайлбаргүй зөрүү илэрсэн"}`,
                is_food: false,
              },
            ];
          }
        : undefined,
      onDone: () => {
        setMsgTone("success");
        setMsg("Өмнөх ээлжийн алдагдал менежерийн хяналтад бүртгэгдлээ!");
        refreshTodayLogs();
      },
      onFail: () => {
        setIncidentItem(draft.incidentItem);
        setIncidentQty(draft.incidentQty);
        setIncidentNote(draft.incidentNote);
        if (draft.incidentWorker) setIncidentWorker(draft.incidentWorker);
        if (fileToUpload) setIncidentFile(fileToUpload);
      },
      });
  };

  const saveCountTask = async (task: any) => {
    const ids: string[] = task.ingredient_ids || [];
    if (ids.length === 0) return;
    let logs: Record<string, unknown>[];
    try {
      logs = ids.map((id) => {
      const raw = String(countDraft[`${task.id}:${id}`] ?? "");
      const ing = ingredients.find((row) => row.id === id);
      const resolved = resolveCountValue(raw, ing || {});
      if (!resolved.ok) throw new Error(resolved.error);
      return {
        ingredient_id: id,
        quantity: resolved.quantity,
        type: "count",
        count_method: resolved.method,
        count_detail: resolved.detail ?? {},
        notes: `Тоолох даалгавар: ${ing?.name || ""}`.slice(0, 180),
      };
    });
    } catch (err: any) {
      setMsg(err.message || "Тооллого хадгалагдсангүй.");
      return;
    }
    const tokens = kioskTokens();
    setTasks((prev) => prev.map((row) => (row.id === task.id ? { ...row, done: true } : row)));
    queueKioskLogs({
      key: "counttask:" + task.id,
      label: "Тоолох даалгавар",
      logs,
      onDone: () => {
        void kioskOps("task.complete", { id: task.id }, tokens).catch((err: any) => {
          setMsg(err.message || "Даалгавар хаагдсангүй.");
        });
        setMsgTone("success"); setMsg("Тооллого хадгалагдлаа.");
        refreshTodayLogs();
      },
      onFail: () => {
        setTasks((prev) => prev.map((row) => (row.id === task.id ? { ...row, done: false } : row)));
      },
    });
  };

  const completeTask = async (index: number) => {
    const updatedTasks = [...tasks];
    if (updatedTasks[index].done) return;
    const taskId = updatedTasks[index].id;
    updatedTasks[index].done = true;
    setTasks(updatedTasks);
    if (activeShift) {
      const tokens = kioskTokens();
      const shiftId = activeShift.id;
      void enqueueSave({
        key: "task:" + (taskId || index) + ":" + newRowId(),
        lane: kioskLane(),
        label: "Даалгавар",
        shiftId,
        run: async () => {
          await kioskOps("shift.patch", { id: shiftId, daily_tasks_checklist: updatedTasks }, tokens);
        },
        onFail: () => {
          setTasks((prev) => prev.map((row, i) => ((taskId ? row.id === taskId : i === index) ? { ...row, done: false } : row)));
        },
      });
    }
  };

  // Тооллогын жагсаалт: өдөр бүрийн ээлжит (анхдагч), ундаа, бүгд. Хаалт ба хойшлуулсан тооллогод ижил.
  const applyClosePlan = (plan: any): boolean => {
    const items: CycleItem[] = plan.closeItems || [];
    const planDrinks: CycleItem[] = Array.isArray(plan.drinksItems) ? plan.drinksItems : [];
    if (items.length === 0 && planDrinks.length === 0) return false;
    setCloseItems(items);
    setCloseAllItems(Array.isArray(plan.allItems) && plan.allItems.length ? plan.allItems : items);
    setCloseDrinksItems(planDrinks);
    setCloseDrinksDue(plan.drinksDue === true);
    setCloseDrinksOldestDays(typeof plan.drinksOldestDays === "number" ? plan.drinksOldestDays : null);
    setCloseCountMode(items.length === 0 ? "drinks" : "daily");
    setClosePlanLabel(typeof plan.planLabel === "string" ? plan.planLabel : "");
    setMissedReminder(typeof plan.missedReminder === "string" ? plan.missedReminder : null);
    return true;
  };

  const openCloseShift = async () => {
    setPostponeClose(false);
    setMsg("");
    setIsAiLoading(true);
    try {
      const plan = await kioskOps("cycle.plan", { activeShiftId: activeShift?.id || null });
      setSkipScheduledCount(false);
      setClosePrecheck(null);
      if (plan.skipCount === true) {
        // Хуваарийн дагуу өнөөдөр тооллого хийхгүй: тооллогогүй, хойшлуулсан гэж тэмдэглэхгүйгээр хаана.
        setCloseItems([]);
        setCloseAllItems([]);
        setCloseDrinksItems([]);
        setClosePlanLabel(typeof plan.planLabel === "string" ? plan.planLabel : "");
        setSkipScheduledCount(true);
        setCycleResult(null);
        setActualCashDrawer("");
        setPosZFile(null); setZUploadFailed(false);
        setStep("close_shift");
        return;
      }
      if (!applyClosePlan(plan)) {
        setMsg("Тоолох бараа алга.");
        return;
      }
      if (plan.precheck === true && plan.precheckInfo) setClosePrecheck(plan.precheckInfo);
      setCycleResult(null);
      setCountStreak(Number(plan.streak) || 0);
      setCounts({});
      setActualCashDrawer("");
      setPosZFile(null); setZUploadFailed(false);
      setStep("close_shift");
    } catch (err: any) {
      setMsgTone("error");
      setMsg(err.message || "Тооллогын жагсаалт гарсангүй.");
    } finally {
      setIsAiLoading(false);
    }
  };

  const saveOpeningCount = async (result: CycleResult) => {
    if (!takeSaveLock(openingSaveRef)) return;
    setMsg("");
           const countedAt = new Date().toISOString();
      const logs = [
        ...result.counts.map((item) => ({
          ingredient_id: item.ingredientId,
          quantity: item.quantity,
          type: "count",
          incident_type: "opening_recount",
          notes: `Ээлж нээх тооллого: ${item.name}`,
          date: countedAt,
        })),
        ...result.waste.map((item) => ({
          ingredient_id: item.ingredientId,
          quantity: -Math.abs(item.qty),
          type: item.type,
          incident_type: "shift_waste",
          notes: item.reason,
          date: countedAt,
        })),
        ...result.unexplained.map((item) => ({
          ingredient_id: item.ingredientId,
          quantity: item.qty,
          total_cost: item.money,
          type: "other",
          incident_type: "unexplained_gap",
          notes: "Тайлбаргүй зөрүү",
          date: countedAt,
        })),
      ];
      setOpeningItems([]);
      setStep("menu");
    if (!logs.length) {
      releaseSaveLock(openingSaveRef);
      return;
    }
    queueKioskLogs({
      key: "opening:" + countedAt,
      label: "Нээлтийн тооллого",
      logs,
      onDone: () => {
        releaseSaveLock(openingSaveRef);
      setMsgTone("success"); setMsg("Нээлтийн тооллого хадгалагдлаа.");
        refreshTodayLogs();
      },
      onFail: () => {
      releaseSaveLock(openingSaveRef);
      },
    });
  };

  // 0 МИЛЛИСЕКУНДЭД ШУУД ХААГДАЖ ГАРДАГ ХАМГИЙН ХУРДАН ХААЛТ

  const [closeStage, setCloseStage] = useState<CloseSnapshot["stage"] | "working">("working");
  const [closeMessage, setCloseMessage] = useState("");
  const closeSnapRef = useRef<CloseSnapshot | null>(null);
  const closeRunningRef = useRef(false);

  const showCloseStage = async (snap: CloseSnapshot, stage: CloseSnapshot["stage"], message: string) => {
    snap.stage = stage;
    snap.message = message;
    closeSnapRef.current = snap;
    await saveCloseSnapshot(snap);
    setCloseStage(stage);
    setCloseMessage(message);
  };

  /** Хаалтын алхмууд ард нь: зураг шалгах, байршуулах (нэг дахин), shift.close, дараа нь Z уншилт. */
  const runCloseSnapshot = async (snap: CloseSnapshot) => {
    if (closeRunningRef.current) return;
    closeRunningRef.current = true;
    closeSnapRef.current = snap;
    setCloseStage("working");
    setCloseMessage("");
    releaseSaveLock(closeSaveRef);
    try {
      const zTokens = snap.tokens;
      const fileToUpload = snap.photo ? new File([snap.photo], snap.photoName || "z.jpg", { type: snap.photo.type || "image/jpeg" }) : null;
      let zBase64 = "";
      let zMime = "image/jpeg";
      let zReadable = !snap.skipRead && !!snap.shiftId && !!zTokens.deviceToken && !!zTokens.workerToken && !!fileToUpload;
      if (zReadable && fileToUpload) {
        const z = await zReportBase64(fileToUpload);
        if (!z) {
          await showCloseStage(snap, "retake", "Зургийг уншиж чадсангүй. Z тайланг камераар дахин авна уу.");
          return;
        }
        zBase64 = z.data;
        zMime = z.mimeType;
      }
      if (zReadable) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
          const res = await fetch("/api/kiosk/z-report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deviceToken: zTokens.deviceToken, workerToken: zTokens.workerToken, shiftId: snap.shiftId, action: "check", imageBase64: zBase64, mimeType: zMime }),
            signal: ctrl.signal,
          });
          const check = await res.json().catch(() => null);
          if (check?.ok && check.status === "retake") {
            await showCloseStage(snap, "retake", Z_MSG.retake);
            return;
          }
          if (check?.ok && (check.status === "photo_only" || check.status === "blocked")) zReadable = false;
        } catch {
          // шалгалт алдсан бол үргэлжлүүлнэ
        } finally {
          clearTimeout(timer);
        }
      }

      let posZUrl = snap.photoUrl;
      if (!posZUrl && fileToUpload && !snap.withoutPhoto) {
        posZUrl = await uploadEvidencePhoto(fileToUpload, "pos_z_reports");
        if (!posZUrl) posZUrl = await uploadEvidencePhoto(fileToUpload, "pos_z_reports");
        if (!posZUrl) {
          await showCloseStage(snap, "upload_failed", "Z тайлангийн зураг хадгалагдсангүй. Тооллого, касс хэвээр байна. Дахин оролдох эсвэл зураггүй хаана уу.");
          return;
        }
        snap.photoUrl = posZUrl;
        await saveCloseSnapshot(snap);
      }
      if (snap.withoutPhoto) posZUrl = null;

      const counted = snap.counted || { counts: [], waste: [], unexplained: [] };
      const postponed = snap.postponed;
      try {
        await withTimeout(kioskOps("shift.close", {
          id: snap.shiftId,
          pos_z_image_url: posZUrl,
          cash: parseFloat(snap.cash),
          counts: counted.counts.map((item: any) => ({
            ingredient_id: item.ingredientId,
            name: item.name,
            quantity: item.quantity,
            count_method: item.countMethod,
            count_detail: item.countDetail ?? {},
          })),
          waste: counted.waste,
          unexplained: postponed ? [] : counted.unexplained,
          postpone_count: postponed || undefined,
          end_time_answer: snap.hoursAsk && snap.endTimeAnswer ? snap.endTimeAnswer : undefined,
          closing_checklist: postponed ? [] : counted.counts.map((item: any) => ({
            ingredient_id: item.ingredientId,
            name: item.name,
            quantity: item.quantity,
            unit: item.unit,
            count_category: "daily_cycle_count",
            counted_at: snap.endTime,
          })),
        }, snap.tokens), 30000);
      } catch (e: any) {
        if (e?.data?.code === "closed_elsewhere") {
          await showCloseStage(snap, "gone", e.message);
          return;
        }
        if (e?.status === 401) {
          await showCloseStage(snap, "pin", "Нэвтрэх хугацаа дууссан. Ээлжээ хаасан ажилтны PIN кодыг дахин оруулна уу.");
          return;
        }
        await showCloseStage(snap, "error", `Хадгалахад алдаа гарлаа: ${e?.message || "Сүлжээ шалгана уу"}`);
        return;
      }

      // Сервер баталгаажуулсны дараа л «Ээлж хаагдлаа».
      await deleteCloseSnapshot(snap.cafeId);
      closeSnapRef.current = null;
      if (snap.shiftId) clearCountDraft(countDraftKey(snap.cafeId || tenantClientId || "cafe", "shift-close:" + snap.shiftId));
      setMsg("");
      setHideNoShiftBanner(false);
      const readQueued = zReadable && !!posZUrl && !!zBase64;
      if (readQueued) {
        void fetch("/api/kiosk/z-report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceToken: zTokens.deviceToken, workerToken: zTokens.workerToken, shiftId: snap.shiftId, action: "read", imageBase64: zBase64, mimeType: zMime, imagePath: posZUrl }),
        })
          .then(async (res) => {
            const j = await res.json().catch(() => null);
            if (!res.ok || !j?.ok || j.status === "photo_only" || j.status === "blocked") setZResultNote(Z_NOT_ADDED);
          })
          .catch(() => setZResultNote(Z_NOT_ADDED));
      }
      setZBgNote(readQueued);
      setZResultNote(readQueued ? null : Z_NOT_ADDED);
      if (readQueued) {
        const pollShiftId = snap.shiftId;
        void (async () => {
          for (let i = 0; i < 20; i++) {
            await new Promise((resolve) => setTimeout(resolve, 3000));
            try {
              const res = await fetch("/api/kiosk/z-report", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ deviceToken: zTokens.deviceToken, workerToken: zTokens.workerToken, shiftId: pollShiftId, action: "status" }),
              });
              const st = await res.json().catch(() => null);
              if (!st?.ok) {
                setZBgNote(false);
                setZResultNote(Z_NOT_ADDED);
                return;
              }
              if (st.status === "pending" || st.status === "none") continue;
              setZBgNote(false);
              if (st.status === "duplicate") setZResultNote("Энэ Z тайлан өмнө нь бүртгэгдсэн тул дахин хадгалсангүй.");
              else if (st.status === "review") setZResultNote("Z тайлан хадгалагдаагүй, эзний шалгалтад үлдсэн.");
              else if (st.status === "retake" || st.status === "no_lines") setZResultNote("Z тайлан хадгалагдаагүй. Эзэн шалгана.");
              else if (st.status === "partial") setZResultNote("Z тайлангийн зарим мөр эзний шалгалтад үлдсэн.");
              return;
            } catch {
              // дараагийн оролдлого
            }
          }
          setZBgNote(false);
          setZResultNote(Z_NOT_ADDED);
        })();
      }
      closedTokensRef.current = snap.tokens || null;
      setStartingDue(false);
      if (snap.tokens) {
        kioskOps("cycle.plan", { activeShiftId: null }, snap.tokens)
          .then((plan) => setStartingDue(plan.startingDue === true))
          .catch(() => undefined);
      }
      setStep("shift_closed");
      setSelectedWorker(null);
      localStorage.removeItem("kiosk_worker_token");
      setActiveShift(null);
      setTasks([]);
      setCounts({});
      setCycleResult(null);
      setCloseItems([]);
      setPosZFile(null); setZUploadFailed(false);
      setActualCashDrawer("");
      await fetchKioskData(tenantClientId);
    } catch (e: any) {
      await showCloseStage(snap, "error", `Хадгалахад алдаа гарлаа: ${e?.message || "Сүлжээ шалгана уу"}`);
    } finally {
      closeRunningRef.current = false;
      setIsAiLoading(false);
    }
  };

  /** Хаалтын дэлгэцээс маягт руу: оруулсан бүх утга хуулбараас буцна. */
  const backToCloseForm = () => {
    const snap = closeSnapRef.current;
    if (snap) {
      setActualCashDrawer(snap.cash);
      if (snap.counted) setCycleResult(snap.counted);
      setPostponeClose(Boolean(snap.postponed));
      setEndTimeAnswer(snap.endTimeAnswer || "");
      if (snap.photo) setPosZFile(new File([snap.photo], snap.photoName || "z.jpg", { type: snap.photo.type || "image/jpeg" }));
      void deleteCloseSnapshot(snap.cafeId);
    }
    closeSnapRef.current = null;
    setStep("close_shift");
  };

  /** Ээлж өөр газраас хаагдсан: хуулбарыг устгаад ажилтан сонгох дэлгэц рүү буцна. */
  const dropCloseSnapshot = () => {
    if (closeSnapRef.current) void deleteCloseSnapshot(closeSnapRef.current.cafeId);
    closeSnapRef.current = null;
    setSelectedWorker(null);
    localStorage.removeItem("kiosk_worker_token");
    setActiveShift(null);
    setCycleResult(null);
    setPosZFile(null);
    setActualCashDrawer("");
    setMsg("");
    setStep("select_worker");
  };

  // Дуусаагүй хаалт байвал өөр дэлгэц (дахин ачаалсны дараах цэс г.м.) түүнийг дарахгүй.
  useEffect(() => {
    const snap = closeSnapRef.current;
    if (!snap || ["shift_closing", "initializing", "pairing"].includes(step)) return;
    if (snap.stage === "pin" && ["select_worker", "pin_code"].includes(step)) return;
    setStep("shift_closing");
  }, [step]);

  const retryCloseSnapshot = (opts: { skipRead?: boolean; withoutPhoto?: boolean; photo?: File | null }) => {
    const snap = closeSnapRef.current;
    if (!snap) return;
    if (opts.photo) {
      snap.photo = opts.photo;
      snap.photoName = opts.photo.name;
      snap.photoUrl = null;
    }
    if (opts.skipRead) snap.skipRead = true;
    if (opts.withoutPhoto) snap.withoutPhoto = true;
    snap.stage = "closing";
    void saveCloseSnapshot(snap).then(() => runCloseSnapshot(snap));
  };

  // Дахин ачаалсны дараа дуусаагүй хаалт: хаалтын дэлгэц буцаж, үргэлжилнэ.
  const closeRestoredRef = useRef(false);
  useEffect(() => {
    if (closeRestoredRef.current || !tenantClientId) return;
    closeRestoredRef.current = true;
    void loadCloseSnapshot(tenantClientId).then((snap) => {
      if (!snap) return;
      closeSnapRef.current = snap;
      setStep("shift_closing");
      if (snap.stage === "closing") void runCloseSnapshot(snap);
      else {
        setCloseStage(snap.stage);
        setCloseMessage(snap.message);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantClientId]);

  const handleCloseShift = async (skipRead = false, withoutPhoto = false) => {
    if (!postponeClose && !skipScheduledCount && (!cycleResult || cycleResult.counts.length === 0)) {
      setMsg("Эхлээд тооллогоо дуусгана уу.");
      return;
    }
    if (!posZFile) {
      setMsg("ПОС-ын Z-Тайлангийн зургийг заавал дарж оруулна уу!");
      return;
    }
    if (
      actualCashDrawer.trim() === "" ||
      isNaN(Number(actualCashDrawer)) ||
      Number(actualCashDrawer) < 0
    ) {
      setMsg("Кассын бэлэн мөнгийг бичнэ үү (Байхгүй бол 0)!");
      return;
    }
    if (!takeSaveLock(closeSaveRef)) return;
    const lane = kioskLane();
    if (saveLane(lane).pending > 0) {
      setMsg("Хадгалж буй бичлэг дуустал түр хүлээнэ үү.");
      await waitForLane(lane);
    }
    const failedCount = saveLane(lane).failed.length;
    if (failedCount > 0) {
      releaseSaveLock(closeSaveRef);
      setMsg(`${failedCount} бичлэг хадгалагдсангүй. Доорх жагсаалтаас «Дахин оролдох» дараад ээлжээ хаана уу.`);
      return;
    }
    const tokens = kioskTokens();
    const snap: CloseSnapshot = {
      cafeId: tenantClientId || localStorage.getItem("kiosk_client_id") || "",
      shiftId: activeShift?.id || "",
      workerName: String(activeShift?.character_role || selectedWorker?.full_name || ""),
      workerId: String(selectedWorker?.id || ""),
      lane,
      tokens,
      cash: actualCashDrawer,
      counted: cycleResult || { counts: [], waste: [], unexplained: [] },
      postponed: postponeClose,
      endTimeAnswer,
      hoursAsk: Boolean(lateClose?.hours?.ask),
      skipRead,
      withoutPhoto,
      endTime: new Date().toISOString(),
      photo: posZFile,
      photoName: posZFile.name || "z.jpg",
      photoUrl: null,
      stage: "closing",
      message: "",
    };
    await saveCloseSnapshot(snap);
    closeSnapRef.current = snap;
    setMsg("");
    setStep("shift_closing");
    void runCloseSnapshot(snap);
  };
  if (step === "initializing" || (isLoadingKiosk && !tenantClientId && step !== "pairing")) {
    return (
      <div className="h-[100dvh] w-full bg-zinc-950 text-zinc-100 flex flex-col items-center p-2.5 sm:p-4 select-none overflow-hidden">
        <div className="w-full max-w-2xl lg:max-w-3xl flex justify-between items-center border-b border-zinc-800/80 pb-2.5 mb-2 shrink-0 px-1">
          <div className="h-8 w-40 rounded-xl bg-zinc-800 animate-pulse" />
          <div className="h-8 w-24 rounded-xl bg-zinc-800 animate-pulse" />
        </div>
        <div className="w-full max-w-2xl lg:max-w-3xl flex-1 rounded-3xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
          <div className="h-10 w-1/2 rounded-xl bg-zinc-800 animate-pulse" />
          <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
          <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
          <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
        </div>
      </div>
    );
  }

  const countListProps = {
    items: closeCountMode === "all" ? closeAllItems : closeCountMode === "drinks" ? closeDrinksItems : closeItems,
    countMode: closeAllItems.length > closeItems.length || closeDrinksItems.length > 0 ? closeCountMode : undefined,
    dailyCount: closeItems.length,
    totalCount: closeAllItems.length,
    totalItems: closeAllItems,
    drinksItems: closeDrinksItems,
    drinksDue: closeDrinksDue,
    drinksOldestDays: closeDrinksOldestDays,
    onModeChange: closeAllItems.length > closeItems.length || closeDrinksItems.length > 0 ? setCloseCountMode : undefined,
  };
  const isOwner = canPostponeCount(selectedWorker?.role);

  return (
    <div className={"h-[100dvh] w-full bg-zinc-950 text-zinc-100 flex flex-col items-center p-2 sm:p-4 select-none overflow-hidden kiosk-count-root" + (step === "menu" ? " kiosk-phone-root" : "")}>
      {/* HEADER */}
      <header className="kiosk-phone-header w-full max-w-2xl lg:max-w-3xl flex justify-between items-center max-sm:flex-col max-sm:items-stretch max-sm:gap-2 border-b border-zinc-800/80 pb-2.5 mb-2 shrink-0 px-1">
        <div className="flex items-center gap-2.5 max-sm:min-w-0">
          {
            isLoadingKiosk ? (
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-zinc-800/80  shrink-0" />
            ) : clientLogo ? (
              /* 2. Зөвхөн эзэн лого оруулсан үед л зургийг харуулна */
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl overflow-hidden border border-zinc-700 bg-zinc-900 flex items-center justify-center shrink-0">
                <img
                  src={clientLogo}
                  alt={`${tenantClientId} Logo`}
                  className="h-full w-full object-cover"
                />
              </div>
            ) : null /* 3. Хэрэв лого оруулаагүй бол ямар ч дүрс гарахгүй, хоосон байна */
          }

          <div className="max-sm:min-w-0 max-sm:flex-1">
            {/* Салбарын нэр */}
            {tenantClientId ? (
              <h1 className="text-sm sm:text-base font-black tracking-tight text-white uppercase leading-none truncate max-w-[140px] sm:max-w-none max-sm:max-w-none max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere] max-sm:leading-tight">
                {tenantClientId} · Таблет
              </h1>
            ) : (
              <div className="h-4 w-28 bg-zinc-800  rounded" />
            )}
            <p className="text-xs sm:text-xs text-zinc-200 font-bold uppercase mt-1">
              Ээлжийн самбар
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 max-sm:flex-wrap max-sm:justify-end">
          {/* ХЭЛ СОЛИХ ТОВЧ */}
          <button
            type="button"
            onClick={() => setLang(lang === "mn" ? "en" : "mn")}
            className="bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 px-2.5 py-1.5 rounded-xl text-xs font-black uppercase transition active:scale-95 cursor-pointer shadow-sm"
          >
            {lang === "mn" ? "MN" : "EN"}
          </button>
          <span className="hidden sm:inline text-xs text-zinc-400 font-bold leading-tight max-w-[8.5rem]">
            {lang === "mn" ? "Одоо MN · EN рүү солих" : "Now EN, tap for MN"}
          </span>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            aria-label="Тусламж"
            className="bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 w-8 h-8 rounded-xl text-sm font-black active:scale-95 cursor-pointer"
          >
            ?
          </button>
          {ownerKiosk && (
            <a
              href="/dashboard"
              className="text-zinc-300 hover:text-white text-xs font-bold bg-zinc-900 px-2 py-1.5 rounded-xl border border-zinc-800 active:scale-95 transition"
            >
              Самбар
            </a>
          )}
          {/* ЭНЭ НЬ button ХЭВЭЭРЭЭ БАЙНА (Хуудас солихгүй тул): */}
          {selectedWorker && (
            <button
              onClick={() => {
                void leaveWorker(() => {
                setSelectedWorker(null);
                localStorage.removeItem("kiosk_worker_token");
                setStep("select_worker");
                setMsg("");
                });
              }}
              className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 px-2.5 py-1.5 rounded-xl text-xs font-bold active:scale-95 transition flex items-center gap-1"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Гарах</span>
            </button>
          )}
        </div>
      </header>

      {/* MAIN CONTENT */}
       <main className="kiosk-phone-main w-full max-w-2xl lg:max-w-3xl flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* 1. CLEAN LOADING SCREEN WHILE VERIFYING (Eliminates the glimpse!) */}
        {isLoadingKiosk ? (
          <div className="w-full h-full bg-zinc-900 p-4 rounded-3xl border border-zinc-800 space-y-3 select-none">
            <div className="h-10 w-1/2 rounded-xl bg-zinc-800 animate-pulse" />
            <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
            <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
            <div className="h-20 rounded-2xl bg-zinc-800 animate-pulse" />
          </div>
        ) : (
          <>
            {msg && (
              <div className={`${msgTone === "success" ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30" : "bg-rose-500/10 text-rose-400 border-rose-500/20"} p-2.5 rounded-xl mb-2 w-full text-center font-bold text-xs border flex items-center justify-center gap-2 shrink-0`}>
                {msgTone === "success" ? null : <ShieldAlert className="h-4 w-4 shrink-0" />}
                <span>{msg}</span>
                {msgTone === "error" && (
                  <span className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => setErrCopied(await copyErrorText(msg))}
                      className="underline underline-offset-2 text-[11px] font-bold cursor-pointer"
                    >
                      {errCopied ? "Хуулсан" : "Алдааг хуулах"}
                    </button>
                    <a href={MESSENGER_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-[11px] font-bold">
                      Messenger-ээр бичих
                    </a>
                  </span>
                )}
              </div>
            )}

        {/* 0. PAIRING SCREEN (АЖИЛЛАХААС ӨМНӨ 1 УДАА КОД НЭХЭХ) */}
        {step === "pairing" && (
          <div className="w-full h-full bg-zinc-900 p-6 rounded-3xl border border-zinc-800 shadow-xl flex flex-col items-center justify-center text-center">
            <div className="bg-zinc-800/60 p-4 rounded-full mb-6 border border-zinc-700/50">
              <Smartphone className="h-10 w-10 text-zinc-300" />
            </div>
            <h2 className="text-2xl font-black text-white mb-2">Шинэ төхөөрөмж</h2>
            <p className="text-sm text-zinc-400 mb-8 max-w-sm">
              Таблетыг холбохын тулд Dashboard-ийн <strong>Тохиргоо</strong> цэснээс үүсгэсэн 6 оронтой кодыг оруулна уу.
            </p>

            <input
              type="text"
              maxLength={6}
              value={pairingCodeInput}
              onChange={(e) => setPairingCodeInput(e.target.value.replace(/\D/g, ""))}
              placeholder="000000"
              className="bg-zinc-950 border border-zinc-700 focus:border-zinc-500 rounded-2xl px-6 py-4 text-center text-3xl text-white font-mono font-black tracking-[0.5em] w-64 outline-none mb-6 shadow-inner"
            />

            <button
              type="button"
              disabled={pairingCodeInput.length !== 6 || isPairing}
                onClick={async () => {
                  setIsPairing(true);
                  setMsg("");
                  try {
                    // Await the deep hardware inspection
                    const deepHardwareInfo = await getDeepDeviceInfo();

                    const res = await fetch("/api/kiosk/pair", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ 
                        code: pairingCodeInput,
                        deviceInfo: deepHardwareInfo
                      }),
                    });
                    const data = await res.json();
                    
                    if (data.success) {
                      localStorage.setItem("kiosk_device_token", data.deviceToken);
                      localStorage.setItem("kiosk_client_id", data.clientId);
                      setTenantClientId(data.clientId);
                      await fetchKioskData(data.clientId);
                      setStep("select_worker");
                    } else {
                      setMsg(data.message || "Код буруу байна.");
                    }
                  } catch (err) {
                    setMsg("Сүлжээнд алдаа гарлаа.");
                  } finally {
                    setIsPairing(false);
                  }
                }}
              className="bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black px-8 py-3.5 rounded-xl text-sm transition shadow-lg w-64"
            >
              {isPairing ? "Холбогдож байна..." : "Холбох"}
            </button>
          </div>
        )}

        {/* 1. SELECT WORKER */}
        {step === "select_worker" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between overflow-hidden">
            <div className="text-center pt-2 shrink-0">
              <div className="bg-zinc-800/60 p-3 rounded-2xl border border-zinc-700/20 w-fit mx-auto mb-2">
                <Users className="text-zinc-200 h-7 w-7" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                Ээлж эхлүүлэх
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Өөрийн нэр дээр дарж ээлжиндээ нэвтэрнэ үү
              </p>
            </div>

            {shiftNow && !shiftNow.open && !hideNoShiftBanner && (
              <div className="mt-2 shrink-0 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-3 py-2 text-xs font-bold text-center">
                Одоогоор нээлттэй ээлж алга. Ажил эхэлсэн бол нэрээ сонгож ээлж эхлүүлнэ үү.
              </div>
            )}

            <div className="space-y-3 w-full my-auto overflow-y-auto max-h-[60vh] px-1">
              {/* 1. Хэрэв дата ачаалж байгаа бол түр зуур 2 саарал товчлуур лугшина (Гацалтгүй шууд онгойно) */}
              {isLoadingKiosk ? (
                <div className="space-y-3 ">
                  <div className="h-20 bg-zinc-900/60 border border-zinc-800 rounded-2xl w-full" />
                  <div className="h-20 bg-zinc-900/60 border border-zinc-800 rounded-2xl w-full" />
                </div>
              ) : workers.length === 0 ? (
                /* 2. Ажилтан байхгүй бол */
                <div className="text-center text-zinc-500 text-xs py-8">
                  Энэ салбарт ажилтан бүртгэгдээгүй байна.
                  <br />
                  (Dashboard-аас ажилтан нэмнэ үү)
                </div>
              ) : (
                /* 3. Ажилтнууд бэлэн болмогц товчлуурууд гарна */
                workers.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => {
                      setSelectedWorker(w);
                      setStep("pin_code");
                    }}
                    className="bg-zinc-950 hover:bg-zinc-800 active:scale-95 border-2 border-zinc-800 hover:border-zinc-700/50 p-4 rounded-2xl text-left transition-all shadow-md flex justify-between items-center group w-full cursor-pointer"
                  >
                    <div>
                      <span className="text-base sm:text-lg font-black text-white uppercase block group-hover:text-zinc-200 transition">
                        {w.full_name ||
                          (w.email ? w.email.split("@")[0] : "Ажилтан")}
                      </span>
                      <span className="text-xs text-zinc-200 font-bold mt-0.5 block">
                        {roleLabel(w.role) || "Ажилтан"}
                      </span>
                    </div>
                    <div className="bg-zinc-950 p-2.5 rounded-xl text-zinc-500 group-hover:text-zinc-200 font-black text-xs">
                      ➔
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="text-center text-xs text-zinc-500 pb-1 shrink-0">
              {tenantClientId} · Гал тогооны таблет
            </div>
          </div>
        )}

                {step === "shift_closing" && (
          <div className="w-full h-full bg-zinc-900 p-6 rounded-3xl border border-zinc-800 shadow-xl flex flex-col items-center justify-center text-center gap-4">
            {closeStage === "working" || closeStage === "closing" ? (
              <>
                <Loader2 className="h-10 w-10 animate-spin text-zinc-300" />
                <h2 className="text-xl font-black text-white">Ээлж хааж байна. Хадгалж байна</h2>
              </>
            ) : (
              <>
                <h2 className="text-xl font-black text-white">Ээлж хаагдаагүй байна</h2>
                <p className="text-sm text-amber-300 max-w-sm">{closeMessage}</p>
                {closeStage === "retake" && (
                  <button type="button" onClick={() => retryCloseSnapshot({ skipRead: true })} className="w-full max-w-xs bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold py-3 rounded-xl text-sm cursor-pointer">
                    Алгасах
                  </button>
                )}
                {closeStage === "upload_failed" && (
                  <div className="flex gap-2 w-full max-w-xs">
                    <button type="button" onClick={() => retryCloseSnapshot({})} className="flex-1 bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer">Дахин оролдох</button>
                    <button type="button" onClick={() => retryCloseSnapshot({ withoutPhoto: true })} className="flex-1 bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold py-3 rounded-xl text-sm cursor-pointer">Зураггүй хаах</button>
                  </div>
                )}
                {(closeStage === "error" || closeStage === "pin") && (
                  <button type="button" onClick={() => (closeStage === "pin" ? setStep(selectedWorker ? "pin_code" : "select_worker") : retryCloseSnapshot({}))} className="w-full max-w-xs bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer">
                    {closeStage === "pin" ? "PIN код оруулах" : "Дахин оролдох"}
                  </button>
                )}
                {closeStage === "gone" ? (
                  <button type="button" onClick={dropCloseSnapshot} className="w-full max-w-xs bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer">Ойлголоо</button>
                ) : (<>
                <label className="w-full max-w-xs bg-zinc-950 border border-zinc-700 text-zinc-200 font-bold py-3 rounded-xl text-sm cursor-pointer">
                  Шинэ зураг авах
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) retryCloseSnapshot({ photo: f }); }} />
                </label>
                {selectedWorker && activeShift?.id === closeSnapRef.current?.shiftId && (lateClose || !closeSnapRef.current?.hoursAsk) && (
                  <button type="button" onClick={backToCloseForm} className="text-xs text-zinc-400 underline underline-offset-2 cursor-pointer">
                    Буцах: оруулсан утгууд хэвээр
                  </button>
                )}
                </>)}
              </>
            )}
          </div>
        )}

        {/* ЭЭЛЖ ХААГДСАНЫ ДАРАА */}
        {step === "shift_closed" && (
          <div className="w-full h-full bg-zinc-900 p-6 rounded-3xl border border-zinc-800 shadow-xl flex flex-col items-center justify-center text-center gap-4">
            <ShieldCheck className="text-emerald-400 h-12 w-12" />
            <h2 className="text-2xl font-black text-white">Ээлж хаагдлаа</h2>
            {zBgNote && <p className="text-sm text-emerald-300 max-w-xs">Z тайланг автоматаар уншиж байна.</p>}
            {zResultNote && <p className="text-sm text-zinc-200 max-w-xs">{zResultNote}</p>}
            <p className="text-sm text-zinc-400 max-w-xs">Дараагийн ээлжийг эхлүүлэхийн тулд доорх товчийг дарна уу</p>
            {startingDue && closedTokensRef.current ? (
              <div className="w-full max-w-xs bg-zinc-950 border border-zinc-700 rounded-2xl p-3 space-y-2">
                <p className="text-sm font-black text-white">Эхний тооллого</p>
                <p className="text-xs text-zinc-400">Бүх барааг нэг нэгээр тоолно. Хамгийн үнэтэй 10 барааг дахин тоолж шалгана. Зөвхөн эхний удаа.</p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const plan = await kioskOps("cycle.plan", { activeShiftId: null }, closedTokensRef.current || undefined);
                      setStartingItems(Array.isArray(plan.allItems) ? plan.allItems : []);
                      setStep("starting_count");
                    } catch (err: any) {
                      setMsgTone("error");
                      setMsg(err?.message || "Тооллогын жагсаалт гарсангүй.");
                    }
                  }}
                  className="w-full bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer"
                >
                  Эхний тооллого эхлүүлэх
                </button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => setStep("select_worker")}
              className="w-full max-w-xs bg-white hover:bg-zinc-200 active:scale-95 text-zinc-950 font-black py-5 rounded-2xl text-lg shadow-lg cursor-pointer"
            >
              Шинэ ээлж эхлүүлэх
            </button>
            <button
              type="button"
              onClick={() => {
                setHideNoShiftBanner(true);
                setStep("select_worker");
              }}
              className="text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 cursor-pointer"
            >
              Өнөөдөр дахин нээхгүй
            </button>
          </div>
        )}

        {step === "starting_count" && closedTokensRef.current && (
          <StartingCount
            items={startingItems}
            tokens={closedTokensRef.current}
            onClose={() => {
              setStartingDue(false);
              setStep("shift_closed");
            }}
          />
        )}

        {/* 2. PIN PAD */}
        {step === "pin_code" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between items-center overflow-hidden touch-none">
            <div className="text-center w-full shrink-0 pt-1">
              <h2 className="text-xl sm:text-2xl font-black text-zinc-200 tracking-tight">
                PIN код оруулна уу
              </h2>
              <p className="text-xs text-zinc-300 font-medium mt-0.5">
                Өөрийн хувийн нууц кодыг оруулна уу
              </p>
              <div className="mt-1.5 inline-block bg-zinc-950 px-3.5 py-1 rounded-xl border border-zinc-800">
                <span className="text-xs sm:text-sm text-zinc-300 font-black">
                  {" "}
                  {selectedWorker?.full_name ||
                    selectedWorker?.email.split("@")[0]}{" "}
                  ({roleLabel(selectedWorker?.role) || "Ажилтан"})
                </span>
              </div>
            </div>

            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl py-2 px-6 flex justify-center items-center gap-4 w-full max-w-[200px] my-1 shrink-0">
              {[0, 1, 2, 3].map((dotIndex) => (
                <div
                  key={dotIndex}
                  className={`h-3.5 w-3.5 rounded-full transition-all duration-75 ${
                    pin.length > dotIndex
                      ? "bg-zinc-200  scale-110"
                      : "bg-zinc-800"
                  }`}
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 w-full flex-1 max-h-[50vh] sm:max-h-[52vh] my-1 px-1">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((num) => (
                <button
                  key={num}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleKeypadPress(num);
                  }}
                  className="w-full h-full min-h-[50px] sm:min-h-[56px] bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-700 active:scale-95 border border-zinc-800 rounded-xl text-2xl sm:text-3xl font-semibold text-white shadow-md flex items-center justify-center select-none transition-transform"
                >
                  {num}
                </button>
              ))}

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setPin("");
                }}
                className="w-full h-full min-h-[50px] sm:min-h-[56px] bg-zinc-900 hover:bg-zinc-800 active:scale-95 border border-zinc-700 text-zinc-300 rounded-2xl text-sm sm:text-base font-black shadow-md flex items-center justify-center select-none transition-transform cursor-pointer"
              >
                Арилгах
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  handleKeypadPress("0");
                }}
                className="w-full h-full min-h-[50px] sm:min-h-[56px] bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-700 active:scale-95 border border-zinc-800 rounded-2xl text-2xl sm:text-3xl font-black text-white shadow-md flex items-center justify-center select-none transition-transform"
              >
                0
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  handleVerifyPin();
                }}
                disabled={verifyingPin}
                className="w-full h-full min-h-[50px] sm:min-h-[56px] bg-white hover:bg-zinc-200 active:scale-95 text-zinc-950 rounded-2xl text-base sm:text-lg font-black  flex items-center justify-center select-none transition-transform cursor-pointer disabled:opacity-60 disabled:cursor-wait gap-2"
              >
                {verifyingPin ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                {verifyingPin ? "Шалгаж байна..." : "Нэвтрэх"}
              </button>
            </div>
            <p className="text-center text-xs text-zinc-500 pt-2">
              PIN мартсан бол эзэн самбарын «Ажлын Даалгавар» хэсгээс солино.
            </p>
            <div className="text-center space-y-1 w-full pt-1 shrink-0">
              <button
                onClick={() => {
                  setStep("select_worker");
                  setPin("");
                  setMsg("");
                }}
                className="text-xs text-zinc-400 hover:text-white font-bold"
              >
                ← Буцах
              </button>
            </div>
          </div>
        )}

        {/* 3. SHIFT START HANDOVER */}
        {step === "shift_handover" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between overflow-hidden">
            <div className="text-center shrink-0">
              <div className="bg-zinc-800/60 p-3 rounded-2xl border border-zinc-700/20 w-fit mx-auto mb-2">
                <ShieldCheck className="text-zinc-300 h-7 w-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white">
                Шинэ Ээлж Эхлүүлэх
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Гал тогооны цэвэрлэгээ, хөргөгчийн төлөвийг шалгаж хүлээн авна
                уу
              </p>
            </div>

            {unfinishedShift?.id && (
              <div className="shrink-0 mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <p className="text-sm font-bold text-amber-100">
                  Өмнөх ээлж хаагдаагүй: {String(unfinishedShift.character_role || "—")}
                </p>
                <p className="text-xs text-amber-100/80">Тоолоод хаавал хэн хаасныг хадгална. Дараа нь өөрийн ээлжээ эхлүүлж болно.</p>
                <button
                  type="button"
                  onClick={() => {
                    setClosingPrevious(true);
                    setActiveShift(unfinishedShift);
                    void openCloseShift();
                  }}
                  className="w-full bg-white text-zinc-950 font-black py-3 rounded-xl text-sm cursor-pointer"
                >
                  Өмнөх ээлжийг тоолоод хаах
                </button>
              </div>
            )}
            <form
              onSubmit={handleStartShiftSubmit}
              className="space-y-4 my-auto"
            >
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  Ээлж хүлээж авах үеийн зураг (Нотлох зураг)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    id="handover-start-cam"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0])
                        setHandoverFile(e.target.files[0]);
                    }}
                  />
                  <label
                    htmlFor="handover-start-cam"
                    className="flex-1 bg-zinc-950 border border-zinc-800 p-3 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs font-bold text-zinc-300 hover:border-zinc-700 transition"
                  >
                    <Camera className="h-4 w-4 text-zinc-300" />
                    <span>
                      {handoverFile
                        ? ` ${handoverFile.name.substring(0, 20)}...`
                        : "Гал тогооны зураг дарах"}
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                   Тэмдэглэл / Хүлээлцэх тайлбар
                </label>
                <textarea
                  rows={3}
                  value={handoverNote}
                  onChange={(e) => setHandoverNote(e.target.value)}
                  placeholder="Жишээ: Өмнөх ээлжээс хөргөгч цэвэрхэн, сүү 4 хайрцаг үлдсэн..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-xs font-medium outline-none focus:border-zinc-700"
                />
              </div>

              <button
                type="submit"
                disabled={isAiLoading}
                className="w-full bg-white hover:bg-zinc-200 active:scale-95 text-zinc-950 font-black py-3.5 rounded-xl text-sm transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-wait"
              >
                {isAiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>
                  {isAiLoading
                    ? "Эхлүүлж байна..."
                    : "Ээлж Албан Ёсоор Эхлүүлэх"}
                </span>
              </button>
            </form>

            <div className="text-center">
              <button
                onClick={() => {
                  void leaveWorker(() => {
                  setStep("select_worker");
                  setSelectedWorker(null);
                  localStorage.removeItem("kiosk_worker_token");
                  });
                }}
                className="text-xs text-zinc-400 hover:text-white font-bold"
              >
                ← Буцах
              </button>
            </div>
          </div>
        )}

        {/* 4. MAIN ACTION MENU & DIGITAL KITCHEN */}
        {step === "menu" && (
          <div
            className="kiosk-phone-menu w-full h-full bg-zinc-900 p-3 sm:p-4 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between overflow-hidden relative"
            style={phoneBottomHeight ? ({ "--kiosk-bottom-height": phoneBottomHeight + "px" } as React.CSSProperties) : undefined}
          >
            {activeShift?.id && closingReminderDue(closingHour, new Date().toISOString()) && (
              <p className="shrink-0 mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-bold text-amber-100">
                Ээлж хаах цаг боллоо ({closingHour}). Тоолоод хаана уу.
              </p>
            )}
            {closingPrevious && unfinishedShift && (
              <p className="shrink-0 mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-bold text-amber-100">
                Өмнөх ээлжийг хааж байна: {String(unfinishedShift.character_role || "—")}
              </p>
            )}
            {/* СҮҮЛИЙН ҮЙЛДЭЛ (ХЭЗЭЭ Ч АЛГА БОЛОХГҮЙ, ХҮССЭН ЦАГТАА БУЦААХ БОЛОМЖТОЙ) */}


            {missedReminder ? <MissedCountBanner key={missedReminder} text={missedReminder} cafe={tenantClientId} /> : null}
            {lateClose?.prompt && (() => {
              // Хуучин ээлж (2+ хоногийн өмнөх) эсвэл өнөөдрийн борлуулалт эхэлсэн: «Тоолохгүй хаах» үндсэн.
              const preferUncounted = Boolean(lateClose.preferUncounted) && isOwner;
              const countedBtn = (
                <button
                  key="counted"
                  type="button"
                  onClick={() => void openCloseShift()}
                  className={"shrink-0 font-black px-3 py-2 rounded-lg text-xs cursor-pointer " + (preferUncounted ? "bg-zinc-800 border border-zinc-600 text-zinc-100" : "bg-white text-zinc-950")}
                >
                  Тоолоод хаах
                </button>
              );
              const uncountedBtn = isOwner ? (
                <button
                  key="uncounted"
                  type="button"
                  onClick={() => {
                    setPostponeClose(true);
                    setCycleResult(null);
                    setActualCashDrawer("");
                    setPosZFile(null); setZUploadFailed(false);
                    setStep("close_shift");
                  }}
                  className={"shrink-0 font-black px-3 py-2 rounded-lg text-xs cursor-pointer " + (preferUncounted ? "bg-white text-zinc-950" : "bg-zinc-800 border border-zinc-600 text-zinc-100")}
                >
                  Тоолохгүй хаах
                </button>
              ) : null;
              return (
                <div className="kiosk-late shrink-0 mb-2 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="kiosk-late-text min-w-0">
                    <p className="kiosk-desktop-notice text-sm font-bold text-zinc-200">{lateClose.prompt}</p>
                    <div className="kiosk-late-mobile">
                      <span className="truncate">{lateClose.prompt.replace("ээлжээ тоолоод хаах уу?", "ээлж нээлттэй")}</span>
                      {preferUncounted && (
                        <button
                          type="button"
                          className="kiosk-late-help"
                          aria-label="Тайлбар"
                          title="Тайлбар"
                          aria-expanded={lateInfoOpen}
                          onClick={() => setLateInfoOpen((v) => !v)}
                        >
                          ?
                        </button>
                      )}
                    </div>
                    {preferUncounted && (
                      <p className={"kiosk-late-explanation text-xs text-zinc-400 mt-0.5" + (lateInfoOpen ? " is-open" : "")}>Энэ ээлж хуучин эсвэл өнөөдрийн борлуулалт эхэлсэн. Одоо тоолбол өнөөдрийн үлдэгдэл хуучин өдрийн тоо болно. Тиймээс тоолохгүй хаахыг санал болгож байна.</p>
                    )}
                  </div>
                  {preferUncounted ? uncountedBtn : countedBtn}
                  {preferUncounted ? countedBtn : uncountedBtn}
                </div>
              );
            })()}
            {/* ТОЛГОЙ БА ШУУРХАЙ ТОХИРГОО */}
            <div className="kiosk-phone-controls shrink-0 space-y-2">
              {/* 1-Р ЭГНЭЭ: АЖИЛТАН ТУСДАА + 3 АВСААРХАН ТОВЧ */}
                           <div className="kiosk-phone-worker flex justify-between items-center gap-2 pb-3 border-b border-zinc-800/80 mb-3 px-1">
                {/* Ажилтан тусдаа тод статус пайзтай */}

                <div className="flex items-center gap-2 bg-zinc-900 rounded-xl shadow-inner min-w-0">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className=" absolute inline-flex h-full w-full rounded-full bg-zinc-200 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
                  </span>
                  <span className="text-xs sm:text-sm font-black text-white uppercase tracking-tight truncate max-w-[100px] sm:max-w-[150px]">
                    {selectedWorker?.full_name ||
                      selectedWorker?.email.split("@")[0]}
                  </span>
                </div>

                {/* Авсаархан 3 товч (Үгсийг богиносгосон) */}
                <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      fetchTodayLogs();
                      setShowLogsDrawer(true);
                    }}
                    className="bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/80 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition active:scale-95 shadow-sm"
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Түүх</span>
                    <span>({todayLogs.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowRecipeModal(true);
                      setSelectedProductRecipe(null);
                    }}
                    className="bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700/80 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition active:scale-95 shadow-sm"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                       <span className="hidden sm:inline">Жор</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStep("incident_report")}
                    className="bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/80 px-2.5 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 shadow-sm"
                  >
                    Алдагдал
                  </button>

                  {/* <button
                    type="button"
                    onClick={() => setStep("ai_chat")}
                    className="bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/80 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition active:scale-95 shadow-sm"
                  >
                    <Mic className="h-3.5 w-3.5" />
                       <span className="hidden sm:inline">Чат</span>
                  </button> */}
                </div>
              </div>

                            <details className="kiosk-phone-trust shrink-0 bg-zinc-950 border border-zinc-800 rounded-2xl px-3 py-2">
                <summary className="text-sm font-bold text-zinc-200 cursor-pointer">
                  {`Үнэн зөв ${trustMeter?.pct ?? 0}% · Баг ${countStreak ?? 0} ээлж`}
                </summary>
                <div className="kiosk-phone-flow max-h-[35vh] overflow-y-auto space-y-3 pr-1 mt-2">
              {trustMeter && (
                <TruthMeter pct={trustMeter.pct} missing={trustMeter.missing} check={trustMeter.check} />
              )}
              {countStreak != null && (
                <p className="text-sm font-bold text-zinc-200 px-1">{"Баг: " + streakText(countStreak)}</p>
              )}
              {phase4Home ? (
                <p className="text-xs text-zinc-400 px-1">Багийн хамгийн урт: {phase4Home.teamLongest} ээлж</p>
              ) : null}
              {phase4Home?.team ? <TeamGoalBar team={phase4Home.team} /> : null}
              {phase4Home?.cup?.enabled ? <CupCheck data={phase4Home.cup} /> : null}
                            {phase4Home?.me ? (
                <details className="shrink-0 bg-zinc-950 border border-zinc-800 rounded-2xl px-3 py-2">
                  <summary className="text-sm font-bold text-zinc-200 cursor-pointer">Миний тоо</summary>
                  <div className="kiosk-phone-flow max-h-[40vh] overflow-y-auto mt-2">
                    <OwnScore me={phase4Home.me} />
                  </div>
                </details>
              ) : null}
                              </div>
              </details>

              {/* 4 ГОРИМ: Хаягдал / Хоол / Туршилт / Орлого */}
              <div className="kiosk-phone-tabs grid grid-cols-5 gap-1.5 sm:gap-2 bg-zinc-950 p-1.5 rounded-2xl border border-zinc-800/80">
                
                 {/* 5. ТОOЛОХ (Нэмэх) */}
          <button
            type="button"
            onClick={() => setKioskMode("count")}
            className={`py-2 sm:py-2.5 px-1 rounded-xl transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer ${
              kioskMode === "count"
                ? "bg-white text-zinc-950 font-black shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ListOrdered className="h-4 w-4 shrink-0" />
            <span className="text-xs sm:text-xs font-bold leading-none">
              {lang === "mn" ? "Тоолох" : "Count"}
            </span>
          </button>
                {/* ХАЯГДАЛ */}
                <button
                  type="button"
                  onClick={() => setKioskMode("spoilage")}
                  className={`py-2 sm:py-2.5 px-1 rounded-xl transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer ${
                    kioskMode === "spoilage"
                      ? "bg-white text-zinc-950 font-black shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span className="text-xs sm:text-xs font-bold leading-none">
                    {UI_TEXT[lang].spoilage}
                  </span>
                </button>

                {/* ХООЛ */}
                <button
                  type="button"
                  onClick={() => setKioskMode("staff_meal")}
                  className={`py-2 sm:py-2.5 px-1 rounded-xl transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer ${
                    kioskMode === "staff_meal"
                      ? "bg-white text-zinc-950 font-black shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Utensils className="h-4 w-4 shrink-0" />
                  <span className="text-xs sm:text-xs font-bold leading-none">
                    {UI_TEXT[lang].meal}
                  </span>
                </button>

                {/* ТУРШИЛТ */}
                <button
                  type="button"
                  onClick={() => setKioskMode("testing")}
                  className={`py-2 sm:py-2.5 px-1 rounded-xl transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer ${
                    kioskMode === "testing"
                      ? "bg-white text-zinc-950 font-black shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Beaker className="h-4 w-4 shrink-0" />
                  <span className="text-xs sm:text-xs font-bold leading-none">
                    {UI_TEXT[lang].test}
                  </span>
                </button>

                {/* ОРЛОГО */}
                <button
                  type="button"
                  onClick={() => setKioskMode("purchase")}
                  className={`py-2 sm:py-2.5 px-1 rounded-xl transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer ${
                    kioskMode === "purchase"
                      ? "bg-white text-zinc-950 font-black shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Package className="h-4 w-4 shrink-0" />
                  <span className="text-xs sm:text-xs font-bold leading-none">
                    {UI_TEXT[lang].purchase}
                  </span>
                </button>
              </div>
            </div>

            {/* 1. ОЛОН БАРААТАЙ E-BARIMT УНШУУЛАХ КАРТ */}
    {kioskMode === "purchase" && (
  <div className="bg-zinc-900/60 border border-zinc-800 p-3 rounded-2xl my-2 shrink-0 flex items-center justify-between shadow-sm">
                <div>
                  <h4 className="text-xs font-black text-white flex items-center gap-1.5">
                    <Receipt className="h-4 w-4 text-zinc-400 shrink-0" />
                    <span>Олон бараатай E-Barimt уншуулах</span>
                  </h4>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Шууд камераар зураг авах */}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    id="kiosk-receipt-cam"
                    className="hidden"
                    onChange={async (e) => {
                      if (e.target.files?.[0]) {
                        const rawFile = e.target.files[0];
                        setIsScanningReceipt(true);

                        // iPad дээр зургийг 0.05 секундэд 97% жижигрүүлж авна:
                        const { file: compressedFile, base64 } =
                          await compressImageForUpload(rawFile);

                        try {
                          const tokens = kioskTokens();
                          const res = await fetch("/api/kiosk-ai", {
                            method: "POST",
                            headers: {
                              "Content-Type": "application/json",
                              "x-kiosk-device": tokens.deviceToken,
                              "x-kiosk-worker": tokens.workerToken,
                            },
                            body: JSON.stringify({ imageBase64: base64 }),
                          });
                          const data = await res.json();
                          setIsScanningReceipt(false);

                          if (data.success && data.purchases) {
                            setEbarimtReview({
                              file: compressedFile, // Жижигхэн шахсан файлыг хадгалалтад бэлдэнэ
                              previewUrl: URL.createObjectURL(compressedFile),
                              items: withGuessedKind(data.purchases),
                              payMethod: "bank",
                            });
                          } else {
                            notify(data.message || "Баримтыг уншиж чадсангүй.");
                          }
                        } catch (err) {
                          setIsScanningReceipt(false);
                          notify("Сүлжээний алдаа гарлаа.");
                        }
                      }
                    }}
                  />
                  <label
                    htmlFor="kiosk-receipt-cam"
                    className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-3 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1 active:scale-95 shadow"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Камер</span>
                  </label>

                  {/* Галерей / Цомгоос сонгох */}
                  <input
                    type="file"
                    accept="image/*"
                    id="kiosk-receipt-gallery"
                    className="hidden"
                    onChange={async (e) => {
                      if (e.target.files?.[0]) {
                        const file = e.target.files[0];
                        setIsScanningReceipt(true); // Сканнерын дэлгэцийг нээх

                        const reader = new FileReader();
                        reader.onload = async () => {
                          const base64 = (reader.result as string).split(
                            ",",
                          )[1];
                          try {
                            const tokens = kioskTokens();
                            const res = await fetch("/api/kiosk-ai", {
                              method: "POST",
                              headers: {
                                "Content-Type": "application/json",
                                "x-kiosk-device": tokens.deviceToken,
                                "x-kiosk-worker": tokens.workerToken,
                              },
                              body: JSON.stringify({ imageBase64: base64 }),
                            });
                            const data = await res.json();
                            setIsScanningReceipt(false); // Уншиж дуусмагц сканнерыг хаах

                            if (data.success && data.purchases) {
                              setEbarimtReview({
                                file: file,
                                previewUrl: URL.createObjectURL(file),
                                items: withGuessedKind(data.purchases),
                                payMethod: "bank",
                              });
                            } else {
                              notify(
                                data.message || "Баримтыг уншиж чадсангүй.",
                              );
                            }
                          } catch (err) {
                            setIsScanningReceipt(false);
                            notify("Холболтын алдаа гарлаа.");
                          }
                        };
                        reader.readAsDataURL(file);
                      }
                    }}
                  />
                  <label
                    htmlFor="kiosk-receipt-gallery"
                    className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold px-2.5 py-2 rounded-xl text-xs cursor-pointer flex items-center gap-1 active:scale-95 border border-zinc-700"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Цомог</span>
                  </label>
                </div>
              </div>
            )}

{kioskMode === "count" ? (
  /* ХУРДАН ТООЛЛОГЫН ХҮСНЭГТ (DASHBOARD ШИГ ШУУД ШИВЭХ) */
  <div className="kiosk-phone-section flex-1 min-h-0 flex flex-col bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden p-2">
    <div className="flex justify-between items-center pb-2 border-b border-zinc-800">
      <span className="text-xs font-bold text-zinc-400">Тоо бүр автоматаар хадгалагдана. Дуусмагц «Тооллого дуусгах» дарна уу.</span>
      <button
        type="button"
        onClick={() => setShowBulkFinish(true)}
        disabled={isAiLoading || countSummary(ingredients, kioskBulkStock).counted === 0}
        className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-1.5 rounded-xl text-xs transition shadow cursor-pointer disabled:opacity-40 shrink-0"
      >
        Тооллого дуусгах
      </button>
    </div>
    {bulkDraftNote && (
      <div className="mt-2 flex items-center justify-between gap-2 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2">
        <span className="text-xs text-zinc-200">Өмнөх тооллогыг сэргээлээ.</span>
        <div className="flex gap-2 shrink-0">
          <button type="button" onClick={() => setBulkDraftNote(false)} className="text-xs font-bold text-zinc-300">Ойлголоо</button>
          <button
            type="button"
            onClick={async () => {
              if (await confirmUi("Оруулсан бүх тоог устгаж, тооллогыг шинээр эхлэх үү?")) discardBulkDraft();
            }}
            className="text-xs font-bold text-rose-300"
          >
            Ноорог устгах
          </button>
        </div>
      </div>
    )}
    {showBulkFinish && (() => {
      const summary = countSummary(ingredients, kioskBulkStock);
      return (
        <div className="mt-2 bg-zinc-900 border border-zinc-700 rounded-xl p-3 space-y-2">
          <p className="text-sm font-black text-white">Тооллого дуусгах</p>
          <p className="text-xs text-zinc-200">{summary.counted} / {summary.total} бараа тоологдсон.</p>
          {summary.uncounted.length > 0 && (
            <div className="kiosk-phone-flow text-xs text-zinc-400 max-h-28 overflow-y-auto">
              <p className="font-bold text-zinc-300 mb-1">Тоолоогүй ({summary.uncounted.length}):</p>
              <p>{summary.uncounted.map((ing: any) => tName(ing.name)).join(", ")}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setShowBulkFinish(false)} className="h-10 rounded-xl border border-zinc-700 text-zinc-200 text-xs font-bold">
              Тооллого руу буцах
            </button>
            <button
              type="button"
              onClick={handleKioskBulkSave}
              disabled={isAiLoading || summary.counted === 0}
              className="h-10 rounded-xl bg-white text-zinc-950 text-xs font-black disabled:opacity-40"
            >
              {isAiLoading ? "Хадгалж байна..." : "Эцэслэн хадгалах"}
            </button>
          </div>
        </div>
      );
    })()}

    <input
      type="text"
      value={kioskSearch}
      onChange={(e) => setKioskSearch(e.target.value)}
      placeholder="Бараа хайх"
      className="mt-2 w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-zinc-700"
    />
    <div className="kiosk-phone-flow flex-1 overflow-y-auto divide-y divide-zinc-800/60 pr-1">
      {(() => {
        const visible = ingredients.filter((ing) => !kioskSearch.trim() || tName(ing.name).toLowerCase().includes(kioskSearch.toLowerCase().trim()));
        const { drinks, others } = partitionBottledDrinks(visible, drinkCategoryIds);
        const drinkLabel = lang === "en" ? BOTTLED_DRINK_GROUP_EN : BOTTLED_DRINK_GROUP_MN;
        const renderItem = (ing: any) => (
          <div key={ing.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="font-bold text-sm text-white block">{tName(ing.name)}</span>
              <span className="text-xs text-zinc-500 font-mono">Нэгж: {tUnit(showBottleCount(ing, sizesFromIngredient(ing)) ? "мл" : ing.unit)}</span>
            </div>
            <div className="w-full max-w-xs">
              <CountEntryFields
                compact
                item={ing}
                sizes={sizesFromIngredient(ing)}
                value={kioskBulkStock[ing.id] ?? ""}
                onChange={(next) => setKioskBulkStock({ ...kioskBulkStock, [ing.id]: next })}
              />
            </div>
          </div>
        );
        return (
          <>
            {drinks.length > 0 ? (
              <>
                <div className="py-2 text-xs font-black uppercase tracking-wider text-zinc-300">{drinkLabel}</div>
                {drinks.map(renderItem)}
              </>
            ) : null}
            {others.map(renderItem)}
          </>
        );
      })()}
    </div>
  </div>
) : (
 <>
   {/*  А-CLASS БАРААНУУД БА ХАЙЛТ */}
            <div className="kiosk-phone-section flex-1 min-h-0 my-1 flex flex-col overflow-hidden">
              <div className="pb-1.5 shrink-0">
                <input
                  type="text"
                  value={kioskSearch}
                  onChange={(e) => setKioskSearch(e.target.value)}
                  placeholder="Бараа хайх (нэг товшилтоор бүртгэнэ)..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-zinc-700"
                />
                {/* ХЭРЭВ БААЗАД БАЙХГҮЙ БАРАА ХАЙВАЛ ШУУД НЭМЭХ ТОВЧ ГАРНА */}
                {kioskSearch.trim() &&
                  !ingredients.some((i) => {
                    const q = kioskSearch.toLowerCase().trim();
                    return tName(i.name).toLowerCase().trim() === q; // Зөвхөн идэвхтэй хэлээрээ шалгана
                  }) && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewItemName(kioskSearch.trim());
                        setNewItemQty("");
                        setNewItemCost("");
                        setNewItemFile(null);
                        setShowAddNewItemModal(true);
                      }}
                      className="w-full bg-zinc-800/60 hover:bg-zinc-800 border-2 border-dashed border-zinc-700/40 text-zinc-200 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition active:scale-95"
                    >
                      <PlusCircle className="h-4 w-4" />
                      <span>Шинэ түүхий эд: "{kioskSearch.trim()}" үүсгэх</span>
                    </button>
                  )}
              </div>

              {kioskMode === "staff_meal" && (() => {
                const drinks = partitionBottledDrinks(ingredients, drinkCategoryIds).drinks;
                if (!drinks.length) return null;
                return (
                  <div className="shrink-0 pb-2">
                    <p className="text-xs font-bold text-zinc-300 mb-1">Ажилчдын ундаа: нэг дарахад 1 ширхэг бүртгэнэ</p>
                    <div className="flex flex-wrap gap-1.5">
                      {drinks.slice(0, 8).map((ing) => (
                        <button
                          key={ing.id}
                          type="button"
                          onClick={() => {
                            queueKioskLogs({
                              key: "staffdrink:" + newRowId(),
                              label: `${ing.name}: 1 ${ing.unit}`,
                              logs: [{
                                ingredient_id: ing.id,
                                quantity: -1,
                                total_cost: 0,
                                type: "staff_meal",
                                payment_method: null,
                                image_url: null,
                                is_ebarimt: false,
                                incident_type: null,
                                notes: tabletSourceNote("Хоол", "Ажилчдын ундаа"),
                                input_unit: ing.unit,
                              }],
                              onDone: (savedIds) => {
                                setRecentToast({ id: savedIds[0], text: `Ажилчдын ундаа: ${ing.name} 1 ${ing.unit} хадгалагдлаа` });
                                refreshTodayLogs();
                              },
                            });
                          }}
                          className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 px-3 py-2 rounded-xl text-xs font-bold active:scale-95"
                        >
                          {tName(ing.name)} · 1 {ing.unit}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              <div className="kiosk-phone-flow flex-1 overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 gap-2 auto-rows-max">
                {ingredients
                  .filter((ing) => {
                    if (kioskSearch.trim()) {
                      const q = kioskSearch.toLowerCase().trim();
                      // Зөвхөн тухайн сонгосон хэлнийхээ (MN эсвэл EN) нэрээр л хайна!
                      return tName(ing.name).toLowerCase().includes(q);
                    }
                    return true;
                  })

                  .sort((a, b) => {
                    if (a.is_critical && !b.is_critical) return -1;
                    if (!a.is_critical && b.is_critical) return 1;
                    return (
                      (parseFloat(b.current_stock) || 0) -
                      (parseFloat(a.current_stock) || 0)
                    );
                  })
                  .slice(0, 15)
                  .map((ing) => (
                    <button
                      key={ing.id}
                      type="button"
                      onClick={() => {
                        setQuickItemModal(ing);
                        setQuickPurchaseKind(guessForIngredient(ing));
                        setQuickQty("");
                        setPurchaseCost("");
                        setWasteReason(null);
                      }}
                      className="bg-zinc-950 hover:bg-zinc-800 active:scale-95 border border-zinc-800 hover:border-zinc-700 p-3 rounded-2xl flex flex-col justify-between text-left transition shadow-sm min-h-[80px]"
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="font-bold text-sm sm:text-base text-white line-clamp-2 leading-snug">
                          {tName(ing.name)}
                          {splitItemName(ing.name).isTest ? (
                            <span className="ml-1 align-middle text-[10px] font-bold normal-case text-zinc-400 border border-zinc-700 rounded px-1 py-0.5">Туршилт</span>
                          ) : null}
                        </span>
                        {ing.is_critical && (
                          <span className="text-[11px] font-black bg-zinc-800 text-zinc-300 border border-zinc-700 px-1 py-0.2 rounded shrink-0">
                            ★ A
                          </span>
                        )}
                      </div>

                      <div className="flex justify-between items-center mt-1">
                        <span className="text-xs text-zinc-400 font-medium">
                          {tUnit(ing.unit)}
                        </span>
                        <span
                          className={`text-[11px] font-black uppercase px-1.5 py-0.5 rounded ${
                            kioskMode === "spoilage"
                              ? "bg-rose-500/10 text-rose-400"
                              : kioskMode === "staff_meal"
                                ? "bg-zinc-800/60 text-zinc-300"
                                : kioskMode === "testing"
                                  ? "bg-zinc-800/60 text-zinc-300"
                                  : "bg-zinc-800/60 text-zinc-200"
                          }`}
                        >
                          {kioskMode === "spoilage"
                            ? "Хасах"
                            : kioskMode === "staff_meal"
                              ? "Хоол"
                              : kioskMode === "testing"
                                ? "Туршилт"
                                : "Нэмэх"}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
 </>
)}

          

            {/* ДООД 3 ТОМ ТОВЧ: Даалгавар / Мөнгө гаргах / Ээлж хаах */}
            <div ref={phoneBottomRef} className="kiosk-phone-bottom grid grid-cols-3 gap-1.5 pt-1.5 shrink-0 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={openTasksScreen}
                className="p-2.5 bg-zinc-800/60 hover:bg-zinc-800 active:scale-95 rounded-2xl border border-zinc-800/30 text-zinc-300 font-black text-xs flex flex-col items-center justify-center gap-1 transition cursor"
              >
                <CheckSquare className="h-4 w-4" />
                <span>Даалгавар</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCashOutModal(true);
                  setCashOutAmount("");
                  setCashOutNote("");
                  setCashOutFile(null);
                }}
                className="p-2.5 bg-zinc-800/60 hover:bg-zinc-800 active:scale-95 rounded-2xl border border-zinc-800 text-zinc-300 font-black text-xs flex flex-col items-center justify-center gap-1 transition"
              >
                <Banknote className="h-4 w-4" />
                <span>Мөнгө гаргах</span>
              </button>

              <button
                type="button"
                onClick={openCloseShift}
                className="p-2.5 bg-zinc-800/60 hover:bg-zinc-800 active:scale-95 rounded-2xl border border-zinc-800 text-zinc-200 font-black text-xs flex flex-col items-center justify-center gap-1 transition"
              >
                <ListOrdered className="h-4 w-4" />
                <span>{isAiLoading && step === "menu" ? "Түр хүлээнэ үү..." : "Ээлж хаах"}</span>
              </button>
            </div>

            {/* ========================================================================= */}
            {/* ДИЖИТАЛ ЖОР (SOP) ХАРАХ МОДАЛ (Ээжийн оролцоог бүрэн хаах хэсэг) */}
            {/* ========================================================================= */}
            {showRecipeModal && (
              <div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3"
                onClick={() => setShowRecipeModal(false)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-lg shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                    <div className="flex items-center gap-2">
                      <div className="bg-zinc-800/60 p-2 rounded-xl border border-zinc-700/20">
                        <BookOpen className="h-5 w-5 text-zinc-200" />
                      </div>
                      <div>
                        <h3 className="font-black text-white text-base">
                          Стандарт Жор & Заавар (SOP)
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Хэнээс ч асуухгүйгээр жороо яг граммаар нь хийнэ үү
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRecipeModal(false)}
                      className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 p-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Хаах
                    </button>
                  </div>

                  {/* Бүтээгдэхүүн сонгох хэсэг */}
                 {/* Бүтээгдэхүүн сонгох хэсэг */}
                  {!selectedProductRecipe ? (
                    <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                      {/* ХАЙЛТЫН ТАЛБАР */}
                      <input
                        type="text"
                        value={recipeSearch}
                        onChange={(e) => setRecipeSearch(e.target.value)}
                        placeholder="Цэс, жорын нэрээр хайх..."
                        className="w-full bg-zinc-950 border border-zinc-800 focus:border-zinc-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none transition"
                      />

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {Array.from(
                          new Set(recipesList.map((r: any) => r.product_name)),
                        )
                          .filter((pName: any) =>
                            !recipeSearch.trim() ||
                            pName.toLowerCase().includes(recipeSearch.toLowerCase().trim())
                          )
                          .map((pName: any) => (
                            <button
                              key={pName}
                              type="button"
                              onClick={() => {
                                setSelectedProductRecipe(pName);
                                setRecipeSearch("");
                              }}
                              className="bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 p-3 rounded-2xl text-left font-bold text-xs text-white flex justify-between items-center active:scale-95 transition cursor-pointer"
                            >
                              <span className="truncate pr-1">{pName}</span>
                              <span className="text-zinc-400 text-xs shrink-0">➔</span>
                            </button>
                          ))}
                      </div>

                      {/* Илэрц олдоогүй үед */}
                      {recipeSearch.trim() &&
                        Array.from(new Set(recipesList.map((r: any) => r.product_name)))
                          .filter((pName: any) =>
                            pName.toLowerCase().includes(recipeSearch.toLowerCase().trim())
                          ).length === 0 && (
                          <p className="text-xs text-zinc-500 italic text-center py-8">
                            "{recipeSearch}" нэртэй жор олдсонгүй.
                          </p>
                        )}
                    </div>
                  )  : (
                    /* Сонгосон жорын орцын задаргаа */
                    <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                      <div className="flex justify-between items-center bg-zinc-950 p-3 rounded-2xl border border-zinc-800">
                        <div>
                          <span className="text-xs text-zinc-200 font-bold uppercase tracking-wider">
                            Сонгосон Жор:
                          </span>
                          <h4 className="text-base font-black text-white">
                            {selectedProductRecipe}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedProductRecipe(null)}
                          className="text-xs text-zinc-400 hover:text-white underline font-bold cursor-pointer"
                        >
                          ← Бусад цэс
                        </button>
                      </div>

                      <div className="space-y-2">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                          Орц, хэмжээ (Граммаар):
                        </p>
                        <div className="divide-y divide-slate-800/80 bg-zinc-950 rounded-2xl border border-zinc-800 overflow-hidden">
                          {recipesList
                            .filter(
                              (r: any) =>
                                r.product_name === selectedProductRecipe,
                            )
                            .map((item: any, idx: number) => (
                              <div
                                key={idx}
                                className="flex justify-between items-center p-3 text-xs"
                              >
                                <span className="font-bold text-zinc-200">
                                  {tName(item.ingredients?.name || "Орц")}
                                </span>
                                <span className="font-mono font-black text-zinc-200 bg-zinc-800/60 px-2.5 py-1 rounded-lg border border-zinc-700/20">
                                  {item.amount}{" "}
                                  {tUnit(item.ingredients?.unit || "гр/мл")}
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>

                      <div className="bg-zinc-800/60 border border-zinc-700/20 p-3 rounded-2xl text-xs text-zinc-300 space-y-1">
                        <p className="font-bold">Санамж:</p>
                        <p>
                          Дээрх граммыг яг баримталснаар кофены амт үргэлж
                          стандартын дагуу 100% жигд гарна.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* БИЕ ДААСАН МӨНГӨ ГАРГАХ МОДАЛ (Гадаа гарч бие даасан) */}
            {/* ========================================================================= */}
            {cashOutModal && (
              <div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4"
                onClick={() => setCashOutModal(false)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-sm shadow-2xl space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
                    <h3 className="text-base font-black text-white flex items-center gap-2">
                      <Banknote className="h-5 w-5 text-zinc-100" />
                      <span>Касснаас Бэлэн Мөнгө Гаргах</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setCashOutModal(false)}
                      className="text-zinc-400 hover:text-white bg-zinc-800 p-1.5 rounded-xl text-xs font-bold"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 bg-zinc-950 p-1 rounded-2xl border border-zinc-800">
                    {/* ЭЗНИЙ ТАТАЛТ (Яг голдоо тэгшхэн байрлана) */}
                    <button
                      type="button"
                      onClick={() => setCashOutType("owner_draw")}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                        cashOutType === "owner_draw"
                          ? "bg-white text-zinc-950 shadow-sm"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Crown className="h-4 w-4 shrink-0" />
                      <span>Эзний таталт</span>
                    </button>

                    {/* ЖИЖИГ ЗАРДАЛ (Яг голдоо тэгшхэн байрлана) */}
                    <button
                      type="button"
                      onClick={() => setCashOutType("petty_cash")}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                        cashOutType === "petty_cash"
                          ? "bg-white text-zinc-950 shadow-sm"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Receipt className="h-4 w-4 shrink-0" />
                      <span>Жижиг зардал</span>
                    </button>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 text-center">
                    <span className="text-3xl font-black text-white font-mono">
                      {cashOutAmount
                        ? Number(cashOutAmount).toLocaleString()
                        : "0"}
                    </span>
                    <span className="ml-1 text-sm font-bold text-zinc-300">
                      ₮
                    </span>
                  </div>

                  <input
                    type="text"
                    value={cashOutNote}
                    onChange={(e) => setCashOutNote(e.target.value)}
                    placeholder={
                      cashOutType === "owner_draw"
                        ? "Тайлбар (Захирал хувийн хэрэгцээнд авсан)"
                        : "Юу авсан бэ? (Саван, уут)"
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-amber-500"
                  />

                  {cashOutType === "petty_cash" && (
                    <div className="flex gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        id="petty-cash-receipt"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            setCashOutFile(e.target.files[0]);
                        }}
                      />
                      <label
                        htmlFor="petty-cash-receipt"
                        className="w-full bg-zinc-900 border border-zinc-800 p-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs font-bold text-zinc-300 hover:border-zinc-700 transition"
                      >
                        <Camera className="h-4 w-4 text-zinc-300" />
                        <span>
                          {cashOutFile
                            ? ` ${cashOutFile.name.substring(0, 18)}...`
                            : "Баримт/Барааны зураг заавал дарах"}
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      "1",
                      "2",
                      "3",
                      "4",
                      "5",
                      "6",
                      "7",
                      "8",
                      "9",
                      "000",
                      "0",
                    ].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => setCashOutAmount((prev) => prev + digit)}
                        className="bg-zinc-950 hover:bg-zinc-800 active:scale-95 text-white font-black text-lg py-2.5 rounded-2xl border border-zinc-800 transition"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setCashOutAmount((prev) => prev.slice(0, -1))
                      }
                      className="bg-rose-500/10 text-rose-400 font-bold text-xs py-2.5 rounded-2xl border border-rose-500/20 active:scale-95 flex items-center justify-center"
                    >
                      ← Засах
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={
                      !cashOutAmount ||
                      parseFloat(cashOutAmount) <= 0 ||
                      (cashOutType === "petty_cash" && !cashOutFile) ||
                      isAiLoading
                    }
                    onClick={() => {
                      const amount = parseFloat(cashOutAmount);
                      const fileToUpload = cashOutFile;
                      const typeToSave = cashOutType;
                      const noteToSave = cashOutNote;

                      // 1. ЦОНХ ТЭР ДОРОО АЛГА БОЛНО (0 миллисекунд!)
                      setCashOutModal(false);
                      setCashOutAmount("");
                      setCashOutNote("");
                      setCashOutFile(null);

// 2. Хадгалагдсаны дараа л «Бүртгэгдсэн» гарна.
                          const noteText =
                            typeToSave === "owner_draw"
                              ? `Эзний хувийн таталт (Cash Draw): ${noteToSave || "Бэлнээр авсан"}`
                              : `Жижиг зардал (Petty Cash): ${noteToSave || "Ахуйн хэрэгсэл"}`;
                      const cashRow = {
                              ingredient_id: null,
                        non_food_item: typeToSave === "owner_draw" ? "Эзний таталт" : noteToSave || "Ахуйн зардал",
                              quantity: 1,
                              total_cost: amount,
                              type: typeToSave === "owner_draw" ? "other" : "purchase",
                              payment_method: "cash",
                              notes: noteText,
                        image_url: null as string | null,
                              is_food: false,
                      };
                      queueKioskLogs({
                        key: "cashout:" + newRowId(),
                        label: `Касснаас гарсан: ${amount.toLocaleString()}₮`,
                        logs: [cashRow],
                        photo: fileToUpload ? { blob: fileToUpload, folder: "petty_cash" } : null,
                        prepare: fileToUpload
                          ? async () => [{ ...cashRow, image_url: await uploadEvidencePhoto(fileToUpload, "petty_cash") }]
                          : undefined,
                        onDone: (savedIds) => {
                            setRecentToast({
                            id: savedIds[0],
                              text: `Касснаас гарсан: ${amount.toLocaleString()}₮ (${typeToSave === "owner_draw" ? "Эзний таталт" : "Жижиг зардал"})`,
                            });
                          refreshTodayLogs();
                        },
                        onFail: () => {
                          setCashOutAmount((prev) => prev || String(amount));
                          setCashOutNote((prev) => prev || noteToSave);
                          if (fileToUpload) setCashOutFile((prev) => prev || fileToUpload);
                        },
                      });
                    }}
                    className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3.5 rounded-2xl text-xs sm:text-sm transition shadow-lg active:scale-95"
                  >
                    {isAiLoading
                      ? "Хадгалж байна..."
                      : cashOutType === "petty_cash" && !cashOutFile
                        ? "ЗУРАГ ДАРНА УУ"
                        : "МӨНГӨ ГАРГАХЫГ БАТЛАХ"}
                  </button>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* NUMPAD ЦОНХ (Бараан дээр дарахад гарах тооны машин) */}
            {/* ========================================================================= */}
            {quickItemModal && (
              <div
                className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                onClick={() => setQuickItemModal(null)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-sm shadow-2xl space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
                    <div>
                      <span
                        className={`text-xs font-black uppercase px-2 py-0.5 rounded ${
                          kioskMode === "spoilage"
                            ? "bg-rose-500/20 text-rose-400"
                            : kioskMode === "staff_meal"
                              ? "bg-zinc-200/20 text-zinc-300"
                              : kioskMode === "testing"
                                ? "bg-zinc-800/60 text-zinc-300"
                                : "bg-zinc-800 text-zinc-200"
                        }`}
                      >
                        {kioskMode === "spoilage"
                          ? "Хаягдал бүртгэх"
                          : kioskMode === "staff_meal"
                            ? "Ажилтны хоол"
                            : kioskMode === "testing"
                              ? "Туршилт"
                              : "Орлого авах"}
                      </span>
                      <h3 className="text-base font-black text-white mt-1">
                        {quickItemModal.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuickItemModal(null)}
                      className="text-zinc-400 hover:text-white bg-zinc-800 p-1.5 rounded-xl text-xs font-bold"
                    >
                      ✕
                    </button>
                  </div>

         {/* 1. ТОO ХЭМЖЭЭ (Хуруугаараа хүссэн тоон дээрээ дарж Cursor аваачна) */}
                  <div 
                    onClick={() => {
                      setNumpadTarget("qty");
                      qtyInputRef.current?.focus({ preventScroll: true });
                    }}
                    className={`p-3 rounded-2xl border text-center cursor-pointer transition select-none ${
                      numpadTarget === "qty" 
                        ? "bg-zinc-900 border-white shadow-sm ring-1 ring-white/20" 
                        : "bg-zinc-950 border-zinc-800 opacity-60"
                    }`}
                  >
                    {kioskMode === "spoilage" && (
                      <div className="grid grid-cols-2 gap-2 pb-2">
                        {KIOSK_WASTE_REASONS.map((row) => (
                          <button
                            key={row.label}
                            type="button"
                            onClick={() => setWasteReason(row)}
                            className={`py-2 rounded-xl text-xs font-bold border ${
                              wasteReason?.label === row.label
                                ? "bg-white text-zinc-950 border-white"
                                : "bg-zinc-950 text-zinc-200 border-zinc-800"
                            }`}
                          >
                            {row.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <span className="text-xs text-zinc-400 font-bold uppercase block mb-0.5">
                      Тоо хэмжээ ({quickItemModal.unit}):
                    </span>
                    <div className="flex items-center justify-center gap-1.5">
                      <input
                        ref={qtyInputRef}
                        type="text"
                        inputMode="none"
                        autoComplete="off"
                        value={quickQty}
                        onFocus={() => setNumpadTarget("qty")}
                        onChange={(e) => setQuickQty(e.target.value)}
                        placeholder="0"
                        className="w-full bg-transparent text-2xl sm:text-3xl font-black text-white font-mono text-center outline-none cursor-text tracking-wider caret-emerald-400 selection:bg-zinc-700"
                      />
                      <span className="text-xs font-bold text-zinc-400 shrink-0">
                        {quickItemModal.unit}
                      </span>
                    </div>
                  </div>

                  {/* 2. НИЙТ ҮНЭ (Хуруугаараа хүссэн тоон дээрээ дарж Cursor аваачна) */}
                  {kioskMode === "purchase" && (
                    <div className="space-y-2 pt-1 border-t border-zinc-800/80">
                      <div 
                        onClick={() => {
                          setNumpadTarget("cost");
                          costInputRef.current?.focus({ preventScroll: true });
                        }}
                        className={`p-3 rounded-2xl border text-center cursor-pointer transition select-none ${
                          numpadTarget === "cost" 
                            ? "bg-zinc-900 border-white shadow-sm ring-1 ring-white/20" 
                            : "bg-zinc-950 border-zinc-800 opacity-60"
                        }`}
                      >
                        <span className="text-xs text-zinc-400 font-bold uppercase block mb-0.5">
                          Нийт төлсөн үнэ (₮):
                        </span>
                        <div className="flex items-center justify-center gap-1">
                          <input
                            ref={costInputRef}
                            type="text"
                            inputMode="none"
                            autoComplete="off"
                            value={purchaseCost}
                            onFocus={() => setNumpadTarget("cost")}
                            onChange={(e) => setPurchaseCost(e.target.value)}
                            placeholder="0"
                            className="w-full bg-transparent text-2xl sm:text-3xl font-black text-white font-mono text-center outline-none cursor-text tracking-wider caret-emerald-400 selection:bg-zinc-700"
                          />
                          <span className="text-sm font-bold text-zinc-400 shrink-0">₮</span>
                        </div>
                      </div>

                      {/* Үнийн өсөлт / бууралтын дохио */}
                      {(() => {
                        const qtyNum = parseFloat(quickQty) || 0;
                        const costNum = parseFloat(purchaseCost) || 0;
                        const oldPrice = parseFloat(quickItemModal.unit_price) || 0;
                        if (qtyNum > 0 && costNum > 0 && oldPrice > 0) {
                          const currentUnitPrice = Math.round(costNum / qtyNum);
                          const diff = currentUnitPrice - oldPrice;
                          const pct = Math.round((diff / oldPrice) * 100);

                          if (diff > 0) {
                            return (
                              <div className="bg-rose-500/10 border border-rose-500/30 p-2 rounded-xl text-center">
                                <span className="text-xs font-black text-rose-400">
                                  ҮНЭ ӨССӨН: {oldPrice.toLocaleString()}₮ ➔ {currentUnitPrice.toLocaleString()}₮ (+{pct}%)
                                </span>
                              </div>
                            );
                          } else if (diff < 0) {
                            return (
                              <div className="bg-zinc-800/60 border border-zinc-800 p-2 rounded-xl text-center">
                                <span className="text-xs font-black text-zinc-200">
                                  ҮНЭ ХЯМДАРСАН: {oldPrice.toLocaleString()}₮ ➔ {currentUnitPrice.toLocaleString()}₮ ({pct}%)
                                </span>
                              </div>
                            );
                          }
                        }
                        return null;
                      })()}

                      <div className="space-y-1">
                        <span className="text-xs text-zinc-400 font-bold block">Энэ худалдан авалт:</span>
                        <div className="grid grid-cols-2 gap-2">
                          {(["ingredient", "expense"] as PurchaseKind[]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setQuickPurchaseKind(k)}
                              className={`py-2 rounded-xl text-xs font-bold border ${
                                quickPurchaseKind === k
                                  ? "bg-white text-zinc-950 border-white"
                                  : "bg-zinc-950 text-zinc-200 border-zinc-800"
                              }`}
                            >
                              {k === "ingredient" ? "Орц" : "Зардал"}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-zinc-500 text-center">
                          {quickPurchaseKind === "expense"
                            ? "Зардал: үйл ажиллагааны зардалд (OPEX) орно, агуулах нэмэгдэхгүй."
                            : "Орц: агуулах болон өртөгт орно."}
                        </p>
                      </div>

                      {/* Камер ба Зураг авах хэсэг */}
                      <div className="space-y-1">
                        <div className="flex gap-2">
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            id="single-pur-cam"
                            className="hidden"
                            onChange={(e) => {
                              if (e.target.files?.[0]) setNoEbarimtFile(e.target.files[0]);
                            }}
                          />
                          <label
                            htmlFor="single-pur-cam"
                            className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs font-bold text-zinc-300 transition"
                          >
                            <Camera className="h-4 w-4 text-zinc-200" />
                            <span>Камер</span>
                          </label>

                          <input
                            type="file"
                            accept="image/*"
                            id="single-pur-gallery"
                            className="hidden"
                            onChange={(e) => {
                              if (e.target.files?.[0]) setNoEbarimtFile(e.target.files[0]);
                            }}
                          />
                          <label
                            htmlFor="single-pur-gallery"
                            className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs font-bold text-zinc-300 transition"
                          >
                            <ImageIcon className="h-4 w-4 text-zinc-200" />
                            <span>Цомог</span>
                          </label>
                        </div>

                        <p className={`text-xs font-bold text-center ${noEbarimtFile ? "text-zinc-200" : "text-zinc-400"}`}>
                          {noEbarimtFile
                            ? `Зураг бэлэн: ${noEbarimtFile.name.substring(0, 15)}...`
                            : (parseFloat(purchaseCost) || 0) >= 10000
                              ? "10,000₮-өөс дээш бол зураг хавсаргана уу"
                              : "Зураг хавсаргах нь сайн дурынх"}
                        </p>
                        <p className="text-[11px] text-zinc-500 text-center">Баримтыг бүтнээр нь, тэгш, гэрэлтэй газар авна уу. Бичиг нь тод уншигдах ёстой.</p>
                      </div>
                    </div>
                  )}

              {/* ХУРДАН ХЭРЭГСЛҮҮД: [ C Арилгах ] болон [ Дараах: Үнэ ➔ ] */}
                  <div className="flex items-center justify-between gap-2 pt-1 pb-1">
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        handleClearAll();
                      }}
                      className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-700 active:scale-95 text-zinc-300 font-bold text-xs rounded-xl border border-zinc-700/60 transition cursor-pointer flex items-center gap-1.5 touch-manipulation select-none"
                    >
                      <span className="font-mono font-black text-rose-400">C</span>
                      <span className="text-[11px] text-zinc-400">Бүгдийг арилгах</span>
                    </button>

                    {/* Хэрэв Орлого горимд байвал автоматаар ҮНЭ рүү шилжих товч */}
                    {kioskMode === "purchase" && (
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          triggerHaptic(10);
                          if (numpadTarget === "qty") {
                            setNumpadTarget("cost");
                            costInputRef.current?.focus({ preventScroll: true });
                          } else {
                            setNumpadTarget("qty");
                            qtyInputRef.current?.focus({ preventScroll: true });
                          }
                        }}
                        className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-700 active:scale-95 text-zinc-200 font-bold text-xs rounded-xl border border-zinc-700 transition cursor-pointer flex items-center gap-1.5 touch-manipulation select-none"
                      >
                        <span>{numpadTarget === "qty" ? "Дараах: Үнэ ➔" : "Буцах: Хэмжээ ➔"}</span>
                      </button>
                    )}
                  </div>

                  {/* ДЭЛГЭЦИЙН ТОМ ТООВЧЛУУР (Хуруу хүрэхэд шууд 0ms-д бичнэ + Чичирнэ) */}
                  <div className="grid grid-cols-3 gap-2">
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          handleFastInsert(digit);
                        }}
                        className="bg-zinc-950 hover:bg-zinc-800 active:bg-zinc-800 active:scale-95 text-white font-black text-xl py-2.5 rounded-2xl border border-zinc-800 transition-transform cursor-pointer select-none touch-manipulation"
                      >
                        {digit}
                      </button>
                    ))}

                    {/* ← Засах товч (ДАРЖ БАЙВАЛ ЗОГСОЛТГҮЙ ХУРДАН АРИЛГАНА) */}
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        startContinuousDelete();
                      }}
                      onPointerUp={stopContinuousDelete}
                      onPointerLeave={stopContinuousDelete}
                      onPointerCancel={stopContinuousDelete}
                      className="bg-rose-500/10 active:bg-rose-500/25 text-rose-400 font-bold text-sm py-2.5 rounded-2xl border border-rose-500/20 active:scale-95 flex items-center justify-center cursor-pointer select-none touch-manipulation"
                    >
                      ← Засах
                    </button>
                  </div>
                  {/*  УХААЛАГ БАТЛАХ ТОВЧ (Дарахад автоматаар камер нээгдэнэ) */}
                  <button
                    type="button"
                    disabled={
                      !quickQty ||
                      parseFloat(quickQty) <= 0 ||
                      (kioskMode === "purchase" &&
                        (!purchaseCost || parseFloat(purchaseCost) <= 0)) ||
                      (kioskMode === "spoilage" && !wasteReason) ||
                      isAiLoading
                    }
                 onClick={async () => {
  if (quickSavingRef.current || isAiLoading) return;
  const costVal = parseFloat(purchaseCost) || 0;

  if (
    kioskMode === "purchase" &&
    costVal >= 10000 &&
    !noEbarimtFile
  ) {
    document.getElementById("single-pur-cam")?.click();
    return;
  }

  const qtyNum = parseFloat(quickQty);
  const finalQty =
    kioskMode === "purchase" || kioskMode === "count"
      ? Math.abs(qtyNum)
      : -Math.abs(qtyNum);

  const itemToSave = quickItemModal;
  const fileToUpload = noEbarimtFile;
  const payMethod = purchasePayMethod;
  const chosenReason = wasteReason;
  const modeLabel =
    kioskMode === "spoilage"
      ? "Хаягдал"
      : kioskMode === "staff_meal"
        ? "Хоол"
        : kioskMode === "testing"
          ? "Туршилт"
          : kioskMode === "count"
            ? "Тооллого"
            : "Орлого";

    const asExpense = kioskMode === "purchase" && quickPurchaseKind === "expense";
const logRow = {
        ingredient_id: asExpense ? null : itemToSave.id,
        ...(asExpense ? { non_food_item: itemToSave.name, is_food: false } : {}),
        quantity: finalQty,
        total_cost: costVal,
        type: kioskMode === "spoilage" && chosenReason ? chosenReason.type : kioskMode,
        payment_method: kioskMode === "purchase" ? payMethod : null,
  image_url: null as string | null,
        is_ebarimt: false,
        incident_type: kioskMode === "count" ? "kiosk_count" : null,
        notes: kioskMode === "count"
          ? `Таблет тооллого: ${itemToSave.name}`
          : tabletSourceNote(modeLabel, chosenReason?.label || chosenReason?.notes),
        input_unit: itemToSave.unit,
};
queueKioskLogs({
  key: "quick:" + newRowId(),
  label: `${itemToSave.name}: ${qtyNum} ${itemToSave.unit}`,
  logs: [logRow],
  photo: kioskMode === "purchase" && fileToUpload ? { blob: fileToUpload, folder: "purchases_proofs" } : null,
  prepare: kioskMode === "purchase" && fileToUpload
    ? async () => [{ ...logRow, image_url: await uploadEvidencePhoto(fileToUpload, "purchases_proofs") }]
    : undefined,
  onDone: (savedIds) => {
    setRecentToast({
      id: savedIds[0],
      text: `${itemToSave.name}: ${qtyNum} ${itemToSave.unit} (${costVal > 0 ? costVal.toLocaleString() + "₮" : modeLabel}) хадгалагдлаа`,
    });
    refreshTodayLogs();
      },
  onFail: () => {
    setQuickItemModal((prev: any) => prev || itemToSave);
    setQuickQty((prev) => prev || quickQty);
    setPurchaseCost((prev) => prev || purchaseCost);
    if (fileToUpload) setNoEbarimtFile((prev) => prev || fileToUpload);
  },
});
    setQuickItemModal(null);
    setQuickQty("");
    setPurchaseCost("");
    setNoEbarimtFile(null);
}}
                    className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3.5 rounded-2xl text-[13px] sm:text-sm transition shadow-lg active:scale-95"
                       >
                    {isAiLoading
                      ? "Хадгалж байна..."
                      : kioskMode === "purchase" &&
                          (parseFloat(purchaseCost) || 0) >= 10000 &&
                          !noEbarimtFile
                        ? "ЗУРАГ ДАРЖ БАТЛАХ"
                        : kioskMode === "purchase" && !noEbarimtFile
                          ? "БАТЛАХ"
                          : "БАТЛАХ"}
                  </button>
                  {/* ШИНЭ: САГСАНД НЭМЭХ ТОВЧ (Зөвхөн Орлого горимд гарна) */}
                  {kioskMode === "purchase" && (
                    <button
                      type="button"
                      disabled={
                        !quickQty ||
                        parseFloat(quickQty) <= 0 ||
                        !purchaseCost ||
                        parseFloat(purchaseCost) <= 0
                      }
                      onClick={() => {
                        setPurchaseCart((prev) => [
                          ...prev,
                          {
                            ing_id: quickItemModal.id,
                            name: quickItemModal.name,
                            unit: quickItemModal.unit,
                            qty: parseFloat(quickQty),
                            cost: parseFloat(purchaseCost),
                            kind: quickPurchaseKind,
                          },
                        ]);
                        setQuickItemModal(null);
                        setQuickQty("");
                        setPurchaseCost("");
                        setNoEbarimtFile(null);
                      }}
                      className="w-full bg-zinc-800/60 hover:bg-zinc-200/20 disabled:opacity-40 text-zinc-300 border border-zinc-800 font-black py-3 rounded-2xl text-[13px] sm:text-sm transition active:scale-95 mt-2"
                    >
                      <span className="flex items-center justify-center gap-2">
                        <ShoppingCart className="h-3.5 w-3.5" />
                        <span> САГСАНД ХАДГАЛАХ (Бөөнд нь зураг дарах)</span>
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* 2. ТАНЫ ХОЁР ДАХЬ ЦОНХ: E-BARIMT ШАЛГАХ БИЕ ДААСАН МОДАЛ    */}
            {/* ========================================================= */}
            {/* ========================================================================= */}
            {/* E-BARIMT ШАЛГАХ, ЗАСАХ, БАТЛАХ & БУЦААХ (UNDO) МОДАЛ */}
            {/* ========================================================================= */}
            {ebarimtReview && (
              <div
                className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 animate-in fade-in duration-150"
                onClick={() => setEbarimtReview(null)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-md shadow-2xl space-y-3 max-h-[90vh] flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Толгой хэсэг */}
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
                    <div>
                      <h3 className="text-base font-black text-white flex items-center gap-1.5">
                        <span>E-Barimt Шалгах</span>
                      </h3>
                      <p className="text-xs text-zinc-400">
                        AI-ийн таньсан тоо, үнийг шалгаж засна уу
                      </p>
                    </div>
                    {/* ЦУЦЛАХ ТОВЧ (Баазад юу ч хадгалагдахгүй, цэвэрхэн хаагдана) */}
                    <button
                      type="button"
                      onClick={() => setEbarimtReview(null)}
                      className="bg-zinc-800 hover:bg-zinc-700 p-1.5 rounded-xl text-xs font-bold text-zinc-300"
                    >
                      ✕ Цуцлах
                    </button>
                  </div>

                  {/* Эх баримтын зургийн thumbnail */}
                  <div className="flex items-center gap-3 bg-zinc-950 p-2.5 rounded-2xl border border-zinc-800 shrink-0">
                    <img
                      src={ebarimtReview.previewUrl}
                      alt="Receipt"
                      className="h-12 w-12 object-cover rounded-xl border border-zinc-700 shrink-0"
                    />
                    <div className="text-xs">
                      <span className="text-zinc-200 font-bold block">
                        Баримтын эх зураг бэлэн
                      </span>
                      <span className="text-zinc-400">
                        Нийт {ebarimtReview.items.length} бараа илэрсэн
                      </span>
                    </div>
                  </div>

                  {/* Төлбөрийн хэлбэр сонгох */}
                  <div className="grid grid-cols-2 gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setEbarimtReview({
                          ...ebarimtReview,
                          payMethod: "bank",
                        })
                      }
                      className={`py-1.5 rounded-xl text-xs font-bold transition ${
                        ebarimtReview.payMethod === "bank"
                          ? "bg-white text-zinc-950 shadow-sm"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      Банк / Дансаар
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEbarimtReview({
                          ...ebarimtReview,
                          payMethod: "cash",
                        })
                      }
                      className={`py-1.5 rounded-xl text-xs font-bold transition ${
                        ebarimtReview.payMethod === "cash"
                          ? "bg-white text-zinc-950 font-black shadow-sm"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      Кассын бэлнээр
                    </button>
                  </div>

                  {/* ТАНЬСАН БАРААНУУДЫН ЖАГСААЛТ (ШУУД ЗАСАХ БОЛОМЖТОЙ) */}
                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 divide-y divide-slate-800/80">
                    {ebarimtReview.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="pt-2 flex justify-between items-center gap-2 text-xs"
                      >
                        {/* Буруу уншсан барааг устгах [✕] товч */}
                        <button
                          type="button"
                          onClick={() => {
                            const updated = ebarimtReview.items.filter(
                              (_, i) => i !== idx,
                            );
                            setEbarimtReview({
                              ...ebarimtReview,
                              items: updated,
                            });
                          }}
                          className="text-rose-400 hover:text-rose-300 font-black p-1 text-sm shrink-0"
                          title="Энэ барааг хасах"
                        >
                          ✕
                        </button>

                        <div className="flex-1 min-w-0">
                          <span className="font-bold text-white block truncate">
                            {item.item_name}
                          </span>
                          <div className="mt-1 flex gap-1">
                            {(["ingredient", "expense"] as PurchaseKind[]).map((k) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => {
                                  const updated = [...ebarimtReview.items];
                                  updated[idx] = { ...updated[idx], kind: k, is_food: k === "ingredient" };
                                  setEbarimtReview({ ...ebarimtReview, items: updated });
                                }}
                                className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
                                  item.kind === k ? "bg-white text-zinc-950 border-white" : "bg-zinc-950 text-zinc-300 border-zinc-700"
                                }`}
                              >
                                {k === "ingredient" ? "Орц" : "Зардал"}
                              </button>
                            ))}
                          </div>
                          {item.kind !== "ingredient" && item.kind !== "expense" && (
                            <span className="block text-[11px] text-amber-300 mt-0.5">«Орц» эсвэл «Зардал» сонгоно уу</span>
                          )}
                          {item.kind === "ingredient" && (
                            <select
                              value={item.ingredient_id === "__new__" ? "__new__" : receiptMatch(item).id}
                              onChange={(e) => {
                                const updated = [...ebarimtReview.items];
                                updated[idx] = { ...updated[idx], ingredient_id: e.target.value };
                                setEbarimtReview({ ...ebarimtReview, items: updated });
                              }}
                              className="mt-1 w-full bg-zinc-950 border border-zinc-700 rounded px-1 py-1 text-xs text-zinc-200"
                            >
                              <option value="">Орц сонгох</option>
                              <option value="__new__">Шинэ орц үүсгэх</option>
                              {ingredients.map((ing) => (
                                <option key={ing.id} value={ing.id}>{ing.name}</option>
                              ))}
                            </select>
                          )}
                          {item.kind === "ingredient" && receiptMatch(item).suggested && (
                            <span className="block text-[11px] text-zinc-400 mt-0.5">Ойролцоо нэрээр санал болгов. Шалгана уу.</span>
                          )}
                          {item.kind === "ingredient" && item.ingredient_id !== "__new__" && !receiptMatch(item).id && (
                            <span className="block text-[11px] text-amber-300 mt-0.5">Байгаа орцтой холбох эсвэл «Шинэ орц үүсгэх» сонгоно уу</span>
                          )}
                          {item.kind === "ingredient" && item.ingredient_id === "__new__" && (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-[11px] text-amber-300">Шинэ орц үүснэ. Нэгж:</span>
                              <select
                                value={item.new_unit || ""}
                                onChange={(e) => {
                                  const updated = [...ebarimtReview.items];
                                  updated[idx] = { ...updated[idx], new_unit: e.target.value };
                                  setEbarimtReview({ ...ebarimtReview, items: updated });
                                }}
                                className="bg-zinc-950 border border-zinc-700 rounded px-1 py-1 text-xs text-zinc-200"
                              >
                                <option value="">Нэгж сонгох</option>
                                <option value="ш">ш</option>
                                <option value="гр">гр</option>
                                <option value="кг">кг</option>
                                <option value="мл">мл</option>
                                <option value="л">л</option>
                              </select>
                            </div>
                          )}
                          {item.kind === "expense" && (
                            <span className="block text-[11px] text-zinc-500 mt-0.5">Үйл ажиллагааны зардалд (OPEX) орно</span>
                          )}
                          {/* Нийт үнийг засах input */}
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className="text-xs text-zinc-500">Үнэ:</span>
                            <input
                              type="number"
                              value={item.total_cost || ""}
                              onChange={(e) => {
                                const newCost = parseFloat(e.target.value) || 0;
                                const updated = [...ebarimtReview.items];
                                updated[idx].total_cost = newCost;
                                setEbarimtReview({
                                  ...ebarimtReview,
                                  items: updated,
                                });
                              }}
                              className="w-20 bg-zinc-950 border border-zinc-800 rounded px-1 py-0.5 text-zinc-200 font-mono text-xs outline-none"
                            />
                            <span className="text-xs text-zinc-500">₮</span>
                          </div>
                        </div>

                        {/* Тоо ширхэгийг засах input */}
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs text-zinc-500">Тоо:</span>
                          <input
                            type="number"
                            value={item.quantity || ""}
                            onChange={(e) => {
                              const newQty = parseFloat(e.target.value) || 0;
                              const updated = [...ebarimtReview.items];
                              updated[idx].quantity = newQty;
                              setEbarimtReview({
                                ...ebarimtReview,
                                items: updated,
                              });
                            }}
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded-lg py-1 text-center text-white font-bold text-xs outline-none focus:border-zinc-700"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Нийт дүн */}
                  <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800 flex justify-between items-center text-xs shrink-0">
                    <span className="text-zinc-400 font-medium">
                      Нийт баримтын дүн:
                    </span>
                    <span className="font-mono font-black text-zinc-200 text-sm">
                      {ebarimtReview.items
                        .reduce((sum, it) => sum + (it.total_cost || 0), 0)
                        .toLocaleString()}{" "}
                      ₮
                    </span>
                  </div>

                  {/*  БАТЛАХ ТОВЧ (ДАРСНЫ ДАРАА САЯ БААЗАД ОРЖ, UNDO БОЛОМЖТОЙ БОЛНО) */}
                  <button
                    type="button"
                    disabled={isAiLoading || ebarimtReview.items.length === 0}
                    onClick={() => {
                      const reviewData = ebarimtReview;
                      const undecided = reviewData.items.find(
                        (it: any) => it.kind !== "ingredient" && it.kind !== "expense",
                      );
                      if (undecided) {
                        notify(`"${undecided.item_name}" мөрийг «Орц» эсвэл «Зардал» гэж сонгоно уу.`);
                        return;
                      }
                      const unmapped = reviewData.items.find(
                        (it: any) => it.kind === "ingredient" && it.ingredient_id !== "__new__" && !receiptMatch(it).id,
                      );
                      if (unmapped) {
                        notify(`"${unmapped.item_name}" мөрийг байгаа орцтой холбох эсвэл «Шинэ орц үүсгэх» сонгоно уу.`);
                        return;
                      }
                      const noUnit = reviewData.items.find(
                        (it: any) => it.kind === "ingredient" && it.ingredient_id === "__new__" && !it.new_unit,
                      );
                      if (noUnit) {
                        notify(`"${noUnit.item_name}" шинэ орцын нэгжийг сонгоно уу.`);
                        return;
                      }

                      setEbarimtReview(null);

                      // 2. ДЭЭД ТАЛД TOAST МЭДЭЭЛЭЛ ШУУД ГАРНА
                      setRecentToast({
                        id: "temp-" + Date.now(),
                        text: `${reviewData.items.length} бараа E-Barimt-аар: хадгалж байна`,
                      });

                          const logsToInsert = reviewData.items.map((it) => {
                            const isFood = (it as any).kind !== "expense";
                            const matchedIng = isFood
                              ? ingredients.find((ing) => ing.id === receiptMatch(it).id)
                              : null;
                            const wantsNew = isFood && (it as any).ingredient_id === "__new__";
                            return {
                              ingredient_id: matchedIng ? matchedIng.id : null,
                              non_food_item: matchedIng ? null : it.item_name,
                              quantity: Math.abs(it.quantity),
                              total_cost: it.total_cost || 0,
                              type: "purchase",
                              payment_method: reviewData.payMethod,
                          image_url: null as string | null,
                              is_ebarimt: true,
                              is_food: isFood,
                              create_ingredient: wantsNew && !matchedIng,
                              new_unit: wantsNew ? (it as any).new_unit || null : null,
                              input_unit: it.unit || null,
                              notes: isFood ? "E-Barimt (хүнс)" : "E-Barimt (хүнсний бус)",
                            };
                          });
                          const aliases = reviewData.items
                            .filter((it: any) => it.kind !== "expense")
                            .map((it) => ({
                              phrase: it.item_name,
                              ingredient_id: receiptMatch(it).id,
                            }))
                            .filter((row) => row.ingredient_id);
                      queueKioskLogs({
                        key: "ebarimt:" + newRowId(),
                        label: `E-Barimt (${logsToInsert.length} бараа)`,
                        logs: logsToInsert,
                        aliases,
                        photo: reviewData.file ? { blob: reviewData.file, folder: "receipts_evidence" } : null,
                        prepare: async () => {
                          const uploadedImgUrl = await uploadEvidencePhoto(reviewData.file, "receipts_evidence");
                          return logsToInsert.map((row) => ({ ...row, image_url: uploadedImgUrl }));
                        },
                        onDone: (savedIds) => {
                          setRecentToast({
                            id: savedIds[0] || "bulk",
                            text: `${logsToInsert.length} бараа E-Barimt-аар орлогод орлоо.`,
                          });
                          refreshTodayLogs();
                        },
                        onFail: () => {
                          setEbarimtReview((prev) => prev || reviewData);
                        },
                      });
                    }}
                    className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3 rounded-2xl text-xs sm:text-sm transition shadow-lg active:scale-95 shrink-0"
                  >
                    {isAiLoading
                      ? "Баазад хадгалж байна..."
                      : " ШАЛГААД БҮГДИЙГ БАТЛАХ"}
                  </button>
                </div>
              </div>
            )}
            {/* ========================================================================= */}
            {/* 5. ЭНД ТАНЫ showAddNewItemModal (ШИНЭ БАРАА ҮҮСГЭХ) ЦОНХ БАЙРЛАНА:       */}
            {/* ========================================================================= */}
            {showAddNewItemModal && (
              <div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                onClick={() => setShowAddNewItemModal(false)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-sm shadow-2xl space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
                    <div>
                      <span className="text-xs font-black uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-200">
                        Шинэ бараа үүсгэх
                      </span>
                      <h3 className="text-base font-black text-white mt-1">
                        {newItemName}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddNewItemModal(false)}
                      className="text-zinc-400 hover:text-white bg-zinc-800 p-1.5 rounded-xl text-xs font-bold"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Нэгж сонгох: мл, гр, ш */}
                  <div>
                    <label className="block text-xs font-bold text-zinc-400 mb-1">
                      Хэмжих нэгж:
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                      {["ш", "мл", "гр"].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setNewItemUnit(u)}
                          className={`py-1.5 rounded-lg text-xs font-bold transition ${
                            newItemUnit === u
                              ? "bg-white text-zinc-950 font-black"
                              : "text-zinc-400"
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Тоо хэмжээ ба Нийт үнэ */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-zinc-400 mb-1">
                        Авсан тоо:
                      </label>
                      <input
                        type="number"
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(e.target.value)}
                        placeholder="Жишээ: 5"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-center text-xs text-white font-bold outline-none focus:border-zinc-700"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-zinc-400 mb-1">
                        Нийт үнэ (₮):
                      </label>
                      <input
                        type="number"
                        value={newItemCost}
                        onChange={(e) => setNewItemCost(e.target.value)}
                        placeholder="Жишээ: 25000"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-center text-xs text-zinc-200 font-mono font-bold outline-none focus:border-zinc-700"
                      />
                    </div>
                  </div>

                  {/* Зураг заавал шаардах хэсэг */}
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-zinc-400">
                      Шинэ барааны зураг (Заавал):
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        id="new-item-cam"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            setNewItemFile(e.target.files[0]);
                        }}
                      />
                      <label
                        htmlFor="new-item-cam"
                        className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2.5 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs font-bold text-zinc-300 transition"
                      >
                        <Camera className="h-4 w-4 text-zinc-200" />
                        <span>Камер</span>
                      </label>

                      <input
                        type="file"
                        accept="image/*"
                        id="new-item-gallery"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            setNewItemFile(e.target.files[0]);
                        }}
                      />
                      <label
                        htmlFor="new-item-gallery"
                        className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2.5 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs font-bold text-zinc-300 transition"
                      >
                        <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Цомог</span>
                      </label>
                    </div>

                    <p
                      className={`text-xs font-bold text-center ${newItemFile ? "text-zinc-200" : "text-zinc-400"}`}
                    >
                      {newItemFile
                        ? `Зураг бэлэн: ${newItemFile.name.substring(0, 15)}...`
                        : (parseFloat(newItemCost) || 0) >= 10000
                          ? "10,000₮-өөс дээш бол зураг хавсаргана уу"
                          : "Зураг хавсаргах нь сайн дурынх"}
                    </p>
                  </div>

                  {/*  ШИНЭ БАРААНЫ УХААЛАГ БАТЛАХ ТОВЧ (Камер автоматаар нээгдэнэ) */}
                  <button
                    type="button"
                    disabled={
                      !newItemQty ||
                      parseFloat(newItemQty) <= 0 ||
                      !newItemCost ||
                      parseFloat(newItemCost) <= 0 ||
                      isAiLoading
                    }
                    onClick={() => {
                      const cost = parseFloat(newItemCost) || 0;

                      // 10,000₮ давсан мөртлөө зураггүй бол ДАРМАГЦ КАМЕР ШУУД НЭЭГДЭНЭ!
                      if (cost >= 10000 && !newItemFile) {
                        document.getElementById("new-item-cam")?.click();
                        return;
                      }

                      // ... (Цаашаа хуучин хадгалах ложик хэвээрээ үргэлжилнэ)
                      const nameToSave = newItemName;
                      const qty = parseFloat(newItemQty);
                      const unitToSave = newItemUnit;
                      const fileToUpload = newItemFile;
                      const unitPrice = qty > 0 ? Math.round(cost / qty) : 0;

                      setShowAddNewItemModal(false);
                      setNewItemName("");
                      setNewItemQty("");
                      setNewItemCost("");
                      setNewItemFile(null);
                      setKioskSearch("");

                      (async () => {
                        try {
                          let uploadedUrl = null;
                          if (fileToUpload) {
                            uploadedUrl = await uploadEvidencePhoto(
                              fileToUpload,
                              "new_items",
                            );
                          }

                          const createPayload = {
                            name: nameToSave,
                            unit: unitToSave,
                            qty,
                            cost,
                            image_url: uploadedUrl,
                          };
                          let saved: any;
                          try {
                            saved = await kioskOps("ingredient.create", createPayload);
                          } catch (createErr: any) {
                            if (createErr?.data?.code !== "similar_name") throw createErr;
                            const ok = await kioskConfirm(`${createErr.message}\n\nШинэ бараа болгон үүсгэх үү?`);
                            if (!ok) throw new Error(`"${createErr.data.similar || ""}" барааг сонгоно уу.`);
                            saved = await kioskOps("ingredient.create", { ...createPayload, confirm_similar: true });
                          }
                          if (saved.logId) {
                            setRecentToast({
                              id: saved.logId,
                              text: `Шинэ бараа: ${nameToSave} (${qty} ${unitToSave})`,
                            });
                            fetchKioskData(tenantClientId);
                          }
                        } catch (err: any) {
                          notify(err.message || "Шинэ бараа хадгалагдсангүй.");
                        }
                      })();
                    }}
                    className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3 rounded-2xl text-[13px] sm:text-xs transition shadow-lg active:scale-95"
                  >
                    {isAiLoading
                      ? "Үүсгэж байна..."
                      : (parseFloat(newItemCost) || 0) >= 10000 && !newItemFile
                        ? "ЗУРАГ ДАРЖ ҮҮСГЭХ"
                        : !newItemFile
                          ? "БАТЛАХ"
                          : "ШИНЭ БАРААГ БАТЛАХ"}
                  </button>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* БАРИМТЫГ УНШИЖ БАЙГААГ МЭДЭГДЭХ ТОМ ХӨДӨЛГӨӨНТ ЦОНХ */}
            {/* ========================================================================= */}
            {isScanningReceipt && (
              <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 select-none">
                <div className="bg-zinc-900 border border-zinc-700 p-8 rounded-3xl max-w-xs w-full text-center shadow-2xl space-y-4">
                  {/* Лугших хөдөлгөөнт лого */}
                  <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                    <div className="absolute inset-0 bg-zinc-800 rounded-full " />
                    <div className="relative bg-zinc-800 p-5 rounded-full border-2 border-zinc-700/40 ">
                      <Camera className="h-8 w-8 text-zinc-200 " />
                    </div>
                  </div>

                  <div>
                    <h3 className="text-base font-black text-white tracking-tight">
                      AI Баримтыг Уншиж Байна...
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      Түр хүлээнэ үү. Бараа, тоо, үнийг ялгаж байна.
                    </p>
                  </div>

                  <div className="w-full bg-zinc-950 h-2 rounded-full overflow-hidden border border-zinc-800">
                    <div className="bg-gradient-to-r from-emerald-500 to-cyan-400 h-full w-2/3  rounded-full" />
                  </div>
                </div>
              </div>
            )}
            {/* ========================================================================= */}
            {/* ӨНӨӨДРИЙН БҮХ БҮРТГЭЛИЙГ ДЭЛГЭРЭНГҮЙ ХАРУУЛАХ ТУХТАЙ ЦОНХ (DRAWER)        */}
            {/* ========================================================================= */}
            {showLogsDrawer && (
              <div
                className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                onClick={() => setShowLogsDrawer(false)}
              >
                <div
                  className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-md shadow-2xl space-y-3 max-h-[85vh] flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center border-b border-zinc-800 pb-2.5">
                    <div>
                      <h3 className="text-base font-black text-white flex items-center gap-2">
                        <span>Өнөөдрийн бүх бүртгэлүүд</span>
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Нийт {todayLogs.length} үйлдэл хийгдсэн байна. Буруу
                        бичсэн бол буцаана уу.
                        {logsRefreshing ? " Шинэчилж байна..." : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowLogsDrawer(false)}
                      className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 p-1.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Хаах
                    </button>
                  </div>

                  {/* ГҮЙДЭГ КАРТУУДЫН ЖАГСААЛТ */}
                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 divide-y divide-slate-800/60">
                    {todayLogs.length === 0 ? (
                      <p className="text-xs text-zinc-500 italic text-center py-8">
                        Өнөөдөр хараахан ямар нэг бүртгэл хийгдээгүй байна.
                      </p>
                    ) : (
                      sortLogsNewestFirst(todayLogs).map((log) => {
                        const kind = String(log.type || "").toLowerCase();
                        const isPurchase = kind === "purchase";
                        const isSpoilage = kind === "spoilage";
                        const isStaffMeal = kind === "staff_meal";
                        const isTesting = kind === "testing";
                        const isCashOut =
                          log.type === "count" &&
                          log.non_food_item?.includes("Касс");

                        const itemName =
                          log.ingredients?.name ||
                          log.non_food_item ||
                          "Тодорхойгүй";
                        const unit = displayUnit(log.ingredients?.unit || "ш");
                        const typeLabel = log.non_food_item?.includes("Касс") ? "Касс" : logTypeLabel(log.type, log.notes);
                        const cost = parseFloat(log.total_cost) || 0;
                        const qty = Math.abs(parseFloat(log.quantity) || 0);
                        const timeStr = log.date ? formatUbTime(log.date) : "";

                        return (
                          <div
                            key={log.id}
                            className="pt-2 flex justify-between items-center gap-2 text-xs"
                          >
                            {/* Зүүн тал: Барааны нэр, төрөл, зураг */}
                            <div className="flex items-center gap-2.5 min-w-0">
                              {log.image_url ? (
                                <SignedImg
                                  stored={log.image_url}
                                  alt="receipt"
                                  deviceToken={
                                    typeof window === "undefined"
                                      ? null
                                      : localStorage.getItem("kiosk_device_token")
                                  }
                                  onClick={(url) => setPreviewLogImage(url)}
                                  className="h-10 w-10 object-cover rounded-xl border border-zinc-700 cursor-pointer shrink-0 hover:scale-105 transition"
                                />
                              ) : (
                      <div className="h-10 w-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-base font-black text-zinc-300 shrink-0">
                                  {typeLabel.charAt(0)}
                                </div>
                              )}

                              <div className="truncate">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-white text-sm truncate">
                                    {itemName}
                                  </span>
                                  <span
                                    className={`text-[11px] font-black px-1.5 py-0.2 rounded uppercase ${
                                      isPurchase
                                        ? "bg-zinc-800/60 text-zinc-200 border border-zinc-700/20"
                                        : isSpoilage
                                          ? "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                                          : isStaffMeal
                                            ? "bg-zinc-800/60 text-zinc-300 border border-zinc-700/20"
                                            : "bg-zinc-800/60 text-zinc-300 border border-zinc-800/20"
                                    }`}
                                  >
                                    {typeLabel}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 text-zinc-400 font-mono text-xs mt-0.5">
                                  <span>
                                    {qty} {unit}
                                  </span>
                                  {cost > 0 && (
                                    <>
                                      <span>•</span>
                                      <span className="text-zinc-200 font-bold">
                                        {cost.toLocaleString()} ₮
                                      </span>
                                    </>
                                  )}
                                  <span>•</span>
                                  <span className="text-zinc-500 font-sans">
                                    {timeStr}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Баруун тал: Буцаах (Устгах) товч */}
                            <button
                              type="button"
                              onClick={async () => {
                                if (
                                  !await confirmUi(
                                    `"${itemName}" бүртгэлийг устгаж буцаах уу?`,
                                  )
                                )
                                  return;
                                setTodayLogs((prev) =>
                                  prev.filter((l) => l.id !== log.id),
                                );
                                try {
                                  await kioskOps("logs.delete", { id: log.id });
                                  await fetchKioskData(tenantClientId);
                                } catch (err: any) {
                                  notify(err.message || "Буцааж чадсангүй.");
                                  fetchKioskData(tenantClientId);
                                }
                              }}
                              className="bg-zinc-900 hover:bg-rose-500/20 hover:text-rose-300 text-zinc-400 border border-zinc-800 hover:border-rose-500/30 px-2.5 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 shrink-0"
                              title="Бүртгэлийг цуцлах"
                            >
                               Буцаах
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Зургийг томоор харах цонх */}
            {previewLogImage && (
              <div
                className="fixed inset-0 z-60 bg-black/90 flex items-center justify-center p-4 cursor-pointer"
                onClick={() => setPreviewLogImage(null)}
              >
                <div className="max-w-md w-full max-h-[80vh] flex flex-col items-center">
                  <img
                    src={previewLogImage}
                    alt="preview"
                    className="max-h-[75vh] w-auto rounded-2xl object-contain shadow-2xl"
                  />
                  <span className="text-xs text-zinc-400 mt-2 font-bold">
                    Дэлгэц дээр дарж хаана
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. AI CHAT INTERFACE */}
        {step === "ai_chat" && (
          <KioskAiChatSection
            selectedWorker={selectedWorker}
            activeShift={activeShift}
            ingredients={ingredients}
            learnedAliases={learnedAliases}
            onBack={() => setStep("menu")}
          />
        )}

        {/* 6. DAILY TASKS */}
        {step === "tasks" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between overflow-hidden">
            <h2 className="text-lg sm:text-xl font-black text-zinc-300 mb-2 flex items-center gap-2 shrink-0">
              <CheckSquare className="h-5 w-5" /> Өнөөдрийн Даалгавар (SOP)
            </h2>

            {tasks.length === 0 ? (
              <p className="text-center text-zinc-400 py-8 text-sm my-auto">
                Өнөөдөр хийх даалгавар байхгүй байна.
              </p>
            ) : (
              <div className="space-y-2 py-2 flex-1 overflow-y-auto overscroll-contain pr-1">
                {tasks.map((t, idx) => (
                  t.task_type === "count" ? (
                    <div key={t.id || idx} className="w-full p-3.5 rounded-xl border border-zinc-800 bg-zinc-950 text-white">
                      <p className="font-bold text-sm">{t.name}</p>
                      <div className="mt-2 space-y-2">
                        {(t.ingredient_ids || []).map((id: string) => {
                          const ing = ingredients.find((row) => row.id === id);
                          return (
                            <label key={id} className="flex flex-col gap-2 text-sm">
                              <span className="text-zinc-300">{ing?.name || "Бараа"}</span>
                              {ing ? (
                                <CountEntryFields
                                  compact
                                  item={ing}
                                  sizes={sizesFromIngredient(ing)}
                                  value={countDraft[`${t.id}:${id}`] || ""}
                                  onChange={(next) => setCountDraft((prev) => ({ ...prev, [`${t.id}:${id}`]: next }))}
                                  disabled={t.done}
                                  inputClassName="w-28 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-right text-white"
                                />
                              ) : (
                              <input
                                type="number"
                                min="0"
                                disabled={t.done}
                                value={countDraft[`${t.id}:${id}`] || ""}
                                onChange={(e) => setCountDraft((prev) => ({ ...prev, [`${t.id}:${id}`]: e.target.value }))}
                                className="w-28 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-right text-white"
                              />
                              )}
                            </label>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        disabled={t.done || isAiLoading}
                        onClick={() => saveCountTask(t)}
                        className="mt-3 w-full bg-white text-zinc-950 font-bold text-xs py-2 rounded-xl disabled:opacity-40"
                      >
                        {t.done ? "Хадгалсан" : "Тооллогыг хадгалах"}
                      </button>
                    </div>
                  ) : (
                  <button
                    key={t.id || idx}
                    disabled={t.done}
                    onClick={() => completeTask(idx)}
                    className={`w-full p-3.5 rounded-xl flex items-center justify-between border transition active:scale-95 ${
                      t.done
                        ? "bg-zinc-800/60 border-zinc-800 text-zinc-200 opacity-60"
                        : "bg-zinc-950 hover:bg-zinc-900 border-zinc-800 text-white"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {t.done ? (
                        <CheckCircle className="h-5 w-5 text-zinc-200 shrink-0" />
                      ) : (
                        <div className="h-5 w-5 rounded-lg border-2 border-zinc-600 shrink-0" />
                      )}
                      <span className="font-bold text-sm text-left">
                        {t.name}
                      </span>
                    </div>
                    {t.done && (
                      <span className="text-xs font-black text-zinc-200 shrink-0">
                        Хийсэн
                      </span>
                    )}
                  </button>
                  )
                ))}
              </div>
            )}

            <button
              onClick={() => setStep("menu")}
              className="w-full mt-2 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-white font-bold py-3 rounded-xl text-xs transition shrink-0 active:scale-95"
            >
              ← Буцах
            </button>
          </div>
        )}

        {/* 7. INCIDENT REPORTING */}
        {step === "incident_report" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col justify-between overflow-hidden">
            <div className="shrink-0 mb-3">
              <h2 className="text-lg font-black text-zinc-300 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" /> Өмнөх Ээлжийн Алдагдал
                Бүртгэх
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Өмнөх ээлжийн ажилтны хаягдал эсвэл гэмтсэн барааг менежерт
                тайлагнана
              </p>
            </div>

            <form
              onSubmit={handleReportIncident}
              className="space-y-3 flex-1 overflow-y-auto pr-1"
            >
              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  1. Өмнөх ээлжинд ажилласан ажилтан
                </label>
                <select
                  value={incidentWorker}
                  onChange={(e) => setIncidentWorker(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs text-white font-bold"
                >
                  <option value="">-- Ажилтан сонгох --</option>
                  {workers
                    .filter((w) => w.id !== selectedWorker?.id)
                    .map((w) => (
                      <option
                        key={w.id}
                        value={w.full_name || w.email.split("@")[0]}
                      >
                        {w.full_name || w.email.split("@")[0]} ({w.role})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  2. Хаягдсан / зарцуулсан түүхий эд
                </label>
                <select
                  required
                  value={incidentItem}
                  onChange={(e) => setIncidentItem(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs text-white font-bold"
                >
                  <option value="">-- Түүхий эд сонгох --</option>
                  {ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  3. Тоо хэмжээ
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={incidentQty}
                  onChange={(e) => setIncidentQty(e.target.value)}
                  placeholder="Тоо оруулна уу (жнь: 2)"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs text-white font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  4. Нотлох зураг
                </label>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  id="incident-camera-input"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.[0]) setIncidentFile(e.target.files[0]);
                  }}
                />
                <label
                  htmlFor="incident-camera-input"
                  className="w-full bg-zinc-950 border border-zinc-800 p-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs font-bold text-zinc-300 hover:border-amber-500 transition"
                >
                  <Camera className="h-4 w-4 text-zinc-300" />
                  <span>
                    {incidentFile
                      ? ` ${incidentFile.name.substring(0, 18)}...`
                      : "Зураг дарах"}
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-400 mb-1">
                  5. Тайлбар
                </label>
                <input
                  type="text"
                  value={incidentNote}
                  onChange={(e) => setIncidentNote(e.target.value)}
                  placeholder="Жишээ: Шөнө хөргөгчний хаалга дутуу хаагдсан..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-xs text-white font-medium"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep("menu")}
                  className="flex-1 bg-zinc-950 border border-zinc-800 py-3 rounded-xl text-xs font-bold text-zinc-300"
                >
                  Буцах
                </button>
                <button
                  type="submit"
                  disabled={isAiLoading}
                  className="flex-1 bg-white hover:bg-zinc-200 text-zinc-950 font-black py-3 rounded-xl text-xs transition"
                >
                  {isAiLoading ? "Хадгалж байна..." : "Бүртгэх"}
                </button>
              </div>
            </form>
          </div>
        )}
        {/* 8. CLOSE SHIFT & POS Z-REPORT */}
        {step === "close_shift" && (
          <div className="w-full h-full bg-zinc-900 p-3 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col overflow-hidden">
            {closePrecheck && !cycleResult && !postponeClose ? (
              <div className="flex-1 min-h-0 flex flex-col gap-3">
                <h2 className="text-lg font-black text-white">Тоолохын өмнөх шалгалт</h2>
                {closePrecheck.missingDays.length > 0 ? (
                  <p className="text-sm text-zinc-200">
                    Борлуулалт ороогүй өдрүүд: {closePrecheck.missingDays.map((d) => d.slice(5)).join(", ")}. Z тайлангаа нэмэх эсвэл «Борлуулалт байгаагүй» гэж тэмдэглэх хэрэгтэй.
                  </p>
                ) : (
                  <p className="text-sm text-zinc-300">Борлуулалт ороогүй өдөр алга.</p>
                )}
                <p className="text-sm text-zinc-200">Оруулаагүй худалдан авалт бий юу? Сүүлийн орлого: {closePrecheck.lastPurchaseDay ? closePrecheck.lastPurchaseDay.slice(5) : "—"}</p>
                <p className="text-xs text-zinc-400">Байвал эхлээд оруулаарай. Тооллогыг зогсоохгүй.</p>
                <button type="button" onClick={() => setClosePrecheck(null)} className="h-14 rounded-2xl bg-white text-zinc-950 font-black">Тооллого руу</button>
                <button type="button" onClick={() => { setClosePrecheck(null); setStep("menu"); }} className="text-sm text-zinc-300">Буцах</button>
              </div>
            ) : !cycleResult && !postponeClose && !skipScheduledCount ? (
              <>
                {isOwner && (
                  <button type="button" onClick={() => setPostponeClose(true)} className="shrink-0 self-end mb-2 bg-zinc-800 border border-zinc-600 text-zinc-100 font-black px-3 py-2 rounded-lg text-xs cursor-pointer">
                    Тоолохгүй хаах
                  </button>
                )}
                <CycleCount
                  {...countListProps}
                  draftKey={activeShift?.id ? countDraftKey(tenantClientId || "cafe", "shift-close:" + activeShift.id) : undefined}
                  title="Ээлж хаах тооллого"
                  planLabel={closePlanLabel}
                  onCancel={() => setStep("menu")}
                  onDone={(result) => setCycleResult(result)}
                />
              </>
            ) : (
              <>
                <div className="shrink-0 mb-2">
                  <h2 className="text-lg font-black text-zinc-200">Z-тайлан ба касс</h2>
                  <p className="text-xs text-zinc-400">{postponeClose ? "Тооллогыг дараа хийнэ. Зураг ба бэлэн мөнгийг оруулна уу." : skipScheduledCount ? (closePlanLabel || "Өнөөдөр тооллого хийхгүй") + ". Зураг ба бэлэн мөнгийг оруулна уу." : "Тооллого дууссан. Зураг ба бэлэн мөнгийг оруулна уу."}</p>
                </div>
                <div className="space-y-2 py-1 flex-1 min-h-0 overflow-y-auto touch-pan-y pr-1">
                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                    <p className="text-xs font-bold text-white mb-1.5">ПОС-ын Z-тайлангийн зураг</p>
                    {posZFile ? (
                      <div className="flex items-center gap-2 mb-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-1.5">
                        {posZPreview && <img src={posZPreview} alt="" className="h-12 w-12 rounded-lg object-cover shrink-0" />}
                        <p className="text-xs font-bold text-emerald-300">Зураг сонгогдлоо</p>
                      </div>
                    ) : null}
                    {zUploadFailed && (
                      <div className="mb-1.5 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2 space-y-1.5">
                        <p className="text-xs font-bold text-amber-300">Z тайлангийн зураг хадгалагдсангүй. Тооллого, касс хэвээр байна.</p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCloseShift()}
                            disabled={isAiLoading}
                            className="flex-1 bg-white text-zinc-950 font-black py-2 rounded-lg text-xs disabled:opacity-40 cursor-pointer"
                          >
                            Дахин оролдох
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCloseShift(false, true)}
                            disabled={isAiLoading}
                            className="flex-1 bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold py-2 rounded-lg text-xs disabled:opacity-40 cursor-pointer"
                          >
                            Зураггүй хаах
                          </button>
                        </div>
                      </div>
                    )}
                    {zRetake && (
                      <div className="mb-1.5 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2 space-y-1.5">
                        <p className="text-xs font-bold text-amber-300">{Z_MSG.retake}</p>
                        <button
                          type="button"
                          onClick={() => void handleCloseShift(true)}
                          disabled={isAiLoading}
                          className="w-full bg-zinc-900 border border-zinc-700 text-zinc-200 font-bold py-2 rounded-lg text-xs disabled:opacity-40 cursor-pointer"
                        >
                          Алгасах
                        </button>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        id="pos-z-camera"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            setPosZFile(e.target.files[0]); setZUploadFailed(false);
                            setZRetake(false);
                          }
                        }}
                      />
                      <label
                        htmlFor="pos-z-camera"
                        className="flex-1 bg-zinc-900 border border-zinc-700 p-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-sm font-bold text-zinc-200"
                      >
                        <Camera className="h-4 w-4" />
                        <span>Камер</span>
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        id="pos-z-gallery"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            setPosZFile(e.target.files[0]); setZUploadFailed(false);
                            setZRetake(false);
                          }
                        }}
                      />
                      <label
                        htmlFor="pos-z-gallery"
                        className="flex-1 bg-zinc-900 border border-zinc-700 p-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-sm font-bold text-zinc-200"
                      >
                        <ImageIcon className="h-4 w-4" />
                        <span>Цомог</span>
                      </label>
                    </div>
                  </div>
                  {lateClose?.hours?.ask && (
                    <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                      <p className="text-xs font-bold text-white mb-1.5">{lateClose.hours.question}</p>
                      <input
                        type="time"
                        value={endTimeAnswer}
                        onChange={(e) => setEndTimeAnswer(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-3 text-sm text-zinc-200 font-mono font-black outline-none"
                      />
                    </div>
                  )}
                  <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                    <p className="text-xs font-bold text-white mb-1.5">Кассанд байгаа бэлэн мөнгө</p>
                    <input
                      type="number"
                      value={actualCashDrawer}
                      onChange={(e) => setActualCashDrawer(e.target.value)}
                      placeholder="Байхгүй бол 0"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-3 text-sm text-zinc-200 font-mono font-black outline-none"
                    />
                  </div>
                </div>
                <div className="flex gap-2.5 mt-2.5 shrink-0">
                  <button type="button" onClick={() => { if (postponeClose) { setPostponeClose(false); setStep("menu"); } else setCycleResult(null); }} className="flex-1 bg-zinc-950 border border-zinc-800 text-zinc-300 font-bold py-3 rounded-xl text-xs">
                    {postponeClose ? "Буцах" : "Тооллого руу буцах"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCloseShift()}
                    disabled={isAiLoading || !posZFile || actualCashDrawer.trim() === ""}
                    className="flex-1 bg-white text-zinc-950 font-black py-3 rounded-xl text-xs disabled:opacity-40 flex items-center justify-center gap-2"
                  >
                    {isAiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {isAiLoading ? "Хааж байна..." : "Хаах"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {step === "pending_count" && pendingCountAsk && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col overflow-hidden">
            {pendingCounting ? (
              <CycleCount
                {...countListProps}
                title="Хойшлуулсан тооллого"
                onCancel={() => setPendingCounting(false)}
                onDone={async (result) => {
                  try {
                    await kioskOps("count.beforeOpen", {
                      counts: result.counts.map((item) => ({ ingredient_id: item.ingredientId, name: item.name, quantity: item.quantity, count_method: item.countMethod, count_detail: item.countDetail ?? {} })),
                      waste: result.waste,
                    });
                    setMsg("");
                    setPendingCountAsk(false);
                    setStep("shift_handover");
                  } catch (err: any) {
                    setMsgTone("error");
                    setMsg(err?.message || "Тооллого хадгалагдсангүй.");
                    throw err; // CycleCount дахин илгээх боломжийг нээнэ.
                  }
                }}
              />
            ) : (
              <div className="my-auto space-y-3 text-center">
                <p className="text-base font-black text-white">Хойшлуулсан тооллого байна.</p>
                <p className="text-sm text-zinc-300">Одоо тоолох уу?</p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const plan = await kioskOps("cycle.plan", { activeShiftId: null });
                      if (!applyClosePlan(plan)) {
                        setMsg("Тоолох бараа алга.");
                        return;
                      }
                      setPendingCounting(true);
                    } catch (err: any) {
                      setMsg(err?.message || "Тооллогын жагсаалт гарсангүй.");
                    }
                  }}
                  className="w-full bg-white text-zinc-950 font-black py-3 rounded-xl text-sm"
                >
                  Одоо тоолох
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await kioskOps("count.postponed", {});
                    } catch {
                      // хойшлуулалт бүртгэгдээгүй ч ээлж нээхийг зогсоохгүй
                    }
                    setPendingCountAsk(false);
                    setStep("shift_handover");
                  }}
                  className="w-full bg-zinc-800 border border-zinc-600 text-zinc-100 font-black py-3 rounded-xl text-sm"
                >
                  Дараа тоолъё
                </button>
              </div>
            )}
          </div>
        )}
        {step === "opening_recount" && (
          <div className="w-full h-full bg-zinc-900 p-4 sm:p-5 rounded-3xl border border-zinc-800 shadow-xl flex flex-col overflow-hidden">
            <CycleCount
              items={openingItems}
              title="Нээлтийн тооллого"
              showNight
              allowCancel={false}
              openerName={selectedWorker ? `${selectedWorker.role || "Ажилтан"} (${selectedWorker.full_name || selectedWorker.email?.split("@")[0] || "Ажилтан"})` : ""}
              onCancel={() => setStep("menu")}
              onDone={saveOpeningCount}
            />
          </div>
        )}
        {/* ========================================================================= */}
        {/* ХӨВӨГЧ САГСНЫ ТОВЧЛУУР (Бараа нэмэгдсэн үед л гарч ирнэ) */}
        {/* ========================================================================= */}
        {purchaseCart.length > 0 && !showCartModal && !quickItemModal && (
          <div
            onClick={() => setShowCartModal(true)}
            className="absolute bottom-20 left-4 right-4 z-40 bg-white hover:bg-zinc-200 text-zinc-950 p-3.5 rounded-2xl  flex justify-between items-center border border-zinc-700 cursor-pointer  transition-all active:scale-95"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 bg-zinc-900 rounded-xl">
                <ShoppingCart className="h-5 w-5 text-zinc-200" />
              </div>
              <div>
                <p className="text-sm font-bold text-zinc-900">
                  {purchaseCart.length} бараа сагсанд байна
                </p>
                <p className="text-xs text-blue-200 font-mono font-bold">
                  Нийт:{" "}
                  {purchaseCart
                    .reduce((s, i) => s + i.cost, 0)
                    .toLocaleString()}{" "}
                  ₮
                </p>
              </div>
            </div>
            <span className="bg-zinc-950/40 px-3.5 py-2 rounded-xl text-xs font-black uppercase">
              Батлах ➔
            </span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* САГСНЫ ДЭЛГЭРЭНГҮЙ ЦОНХ (Бөөнд нь зураг дарж батлах) */}
        {/* ========================================================================= */}
        {showCartModal && (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
            <div className="bg-zinc-900 border border-zinc-700 rounded-3xl p-4 w-full max-w-md shadow-2xl flex flex-col max-h-[85vh]">
              <div className="flex justify-between items-center border-b border-zinc-800 pb-3 shrink-0">
                <div>
                  <h3 className="text-base font-black text-white flex items-center gap-2">
                    <ShoppingCart className="h-4 w-4 text-zinc-400" />
                    <span>Олон барааны сагс</span>
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Гаднаас бөөндөж авсан барааг 1 зургаар батлах
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCartModal(false)}
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 p-2 rounded-xl text-xs font-bold"
                >
                  Хаах
                </button>
              </div>

              {/* Сагсан дахь бараанууд */}
              <div className="flex-1 overflow-y-auto space-y-2 py-3 pr-1 divide-y divide-slate-800/50">
                {purchaseCart.map((item, idx) => (
                  <div
                    key={idx}
                    className="pt-2 flex justify-between items-center text-sm"
                  >
                    <div>
                      <p className="font-bold text-zinc-200">{item.name}</p>
                      <p className="text-xs text-zinc-500 font-mono">
                        {item.qty} {item.unit}
                      </p>
                      <div className="mt-1 flex gap-1">
                        {(["ingredient", "expense"] as PurchaseKind[]).map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() =>
                              setPurchaseCart((prev) => prev.map((row, i) => (i === idx ? { ...row, kind: k } : row)))
                            }
                            className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                              (item.kind || "ingredient") === k
                                ? "bg-white text-zinc-950 border-white"
                                : "bg-zinc-950 text-zinc-300 border-zinc-700"
                            }`}
                          >
                            {k === "ingredient" ? "Орц" : "Зардал"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-zinc-200 font-black font-mono">
                        {item.cost.toLocaleString()} ₮
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPurchaseCart((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="text-rose-400 hover:text-rose-300 bg-rose-500/10 h-7 w-7 rounded-lg font-bold flex items-center justify-center"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Нийт дүн ба Зураг дарах хэсэг */}
              {(() => {
                const totalCartCost = purchaseCart.reduce(
                  (s, i) => s + i.cost,
                  0,
                );
                return (
                  <div className="shrink-0 space-y-3 pt-3 border-t border-zinc-800">
                    <div className="flex justify-between items-center bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                      <span className="text-zinc-400 font-bold text-xs uppercase tracking-wider">
                        Нийт төлсөн дүн:
                      </span>
                      <span className="font-mono font-black text-zinc-200 text-lg">
                        {totalCartCost.toLocaleString()} ₮
                      </span>
                    </div>

                    {/* Зураг дарах (10,000₮-өөс дээш бол заавал) */}
                    <div className="flex gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        id="cart-cam"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            setCartFile(e.target.files[0]);
                        }}
                      />
                      <label
                        htmlFor="cart-cam"
                        className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs font-bold text-zinc-300 transition"
                      >
                        <Camera className="h-4 w-4 text-zinc-300" />
                        <span>Камер</span>
                      </label>

                      <input
                        type="file"
                        accept="image/*"
                        id="cart-gallery"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            setCartFile(e.target.files[0]);
                        }}
                      />
                      <label
                        htmlFor="cart-gallery"
                        className="flex-1 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 p-2.5 rounded-xl flex items-center justify-center gap-2 cursor-pointer text-xs font-bold text-zinc-300 transition"
                      >
                        <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Цомог</span>
                      </label>
                    </div>

                    <p
                      className={`text-xs font-bold text-center ${cartFile ? "text-zinc-200" : totalCartCost >= 10000 ? "text-rose-400 " : "text-zinc-500"}`}
                    >
                      {cartFile
                        ? `Зураг бэлэн: ${cartFile.name.substring(0, 15)}...`
                        : totalCartCost >= 10000
                          ? "Баримт эсвэл барааны зураг хавсаргана уу"
                          : "Зураг хавсаргах нь сайн дурынх"}
                    </p>

                    <button
                      type="button"
                      //  1. ЗӨВХӨН УНШИЖ БАЙХАД Л ТҮГЖИНЭ (Камер нээгдэхэд саад болохгүй)
                      disabled={purchaseCart.length === 0 || isAiLoading}
                      onClick={() => {
                        // 2. 10,000₮ давсан мөртлөө зураггүй бол ДАРМАГЦ КАМЕР ШУУД НЭЭГДЭНЭ!
                        if (totalCartCost >= 10000 && !cartFile) {
                          document.getElementById("cart-cam")?.click();
                          return;
                        }

                        if (quickSavingRef.current || isAiLoading) return;
                        const itemsToProcess = [...purchaseCart];
                        const fileToUpload = cartFile;
const rows = itemsToProcess.map((it) => ({
                                ingredient_id: it.kind === "expense" ? null : it.ing_id,
                                ...(it.kind === "expense" ? { non_food_item: it.name, is_food: false } : {}),
                                quantity: Math.abs(it.qty),
                                total_cost: it.cost,
                                type: "purchase",
                                payment_method: purchasePayMethod,
  image_url: null as string | null,
                                is_ebarimt: false,
                                input_unit: it.unit,
                                notes: "Бөөний сагсаар",
}));
queueKioskLogs({
  key: "cart:" + newRowId(),
  label: `Сагс (${itemsToProcess.length} бараа)`,
  logs: rows,
  photo: fileToUpload ? { blob: fileToUpload, folder: "purchases_proofs" } : null,
  prepare: fileToUpload
    ? async () => {
        const uploadedUrl = await uploadEvidencePhoto(fileToUpload, "purchases_proofs");
        return rows.map((row) => ({ ...row, image_url: uploadedUrl }));
      }
    : undefined,
  onDone: (savedIds) => {
    setRecentToast({ id: savedIds[0], text: `Сагсан дахь ${itemsToProcess.length} бараа бүртгэгдлээ.` });
    refreshTodayLogs();
  },
  onFail: () => {
    setPurchaseCart((prev) => (prev.length ? prev : itemsToProcess));
    if (fileToUpload) setCartFile((prev) => prev || fileToUpload);
  },
});
                            setShowCartModal(false);
                            setPurchaseCart([]);
                            setCartFile(null);
                      }}
                      className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3.5 rounded-2xl text-[13px] sm:text-sm transition shadow-lg active:scale-95"
                    >
                      {isAiLoading
                        ? "Хадгалж байна..."
                        : totalCartCost >= 10000 && !cartFile
                          ? "ЗУРАГ ДАРЖ БАТЛАХ"
                          : `САГСЫГ БАТЛАХ (${totalCartCost.toLocaleString()}₮)`}
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
       
       )}

       
              </>
            )}
      </main>
      {showHelp && <HelpPanel items={KIOSK_HELP} onClose={() => setShowHelp(false)} />}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[88] w-[min(36rem,calc(100%-1.5rem))]">
        {shiftStarting && <p className="text-xs font-bold text-zinc-300 text-center mb-1">Ээлж эхэлж байна</p>}
        <SaveQueueStatus />
      </div>
      {recentToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] w-[min(36rem,calc(100%-1.5rem))] bg-white text-zinc-950 px-4 py-3 rounded-2xl font-black text-sm shadow-[0_8px_30px_rgba(0,0,0,0.65)] flex items-center justify-between border-2 border-zinc-900">
          <div className="flex flex-wrap items-center gap-1.5 pr-2 flex-1 min-w-0">
            <span className="bg-zinc-950 text-white px-2 py-0.5 rounded-lg text-xs font-mono shrink-0">
              Бүртгэгдсэн:
            </span>
            <span className="font-black text-sm leading-snug whitespace-normal break-words">
              {recentToast.text}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const idToUndo = recentToast.id;
                setRecentToast(null);
                try {
                  // Хадгалалт дуусахыг хүлээгээд буцаана.
                  await waitForInsert(idToUndo);
                  await kioskOps("logs.delete", { id: idToUndo });
                  await fetchKioskData(tenantClientId);
                  setMsg("Бүртгэл цуцлагдлаа.");
                } catch (err: any) {
                  setMsg(err.message || "Буцааж чадсангүй.");
                }
                setTimeout(() => setMsg(""), 3000);
              }}
              className="bg-zinc-950 text-white hover:bg-zinc-800 px-2.5 py-1.5 rounded-xl text-xs font-black transition active:scale-95 shadow cursor-pointer shrink-0"
            >
              Буцаах
            </button>
            <button
              type="button"
              onClick={() => setRecentToast(null)}
              className="text-zinc-900 hover:text-black font-bold p-1 text-sm"
            >
              Хаах
            </button>
          </div>
        </div>
      )}

      {noteText && (
        <div className="fixed inset-0 z-[80] bg-black/80 flex items-end sm:items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-md space-y-4">
            <p className="text-sm text-zinc-100 whitespace-pre-wrap">{noteText}</p>
            {looksLikeError(noteText) && <ErrorActions text={noteText} className="text-rose-300" />}
            <button type="button" onClick={() => setNoteText(null)} className="w-full h-12 rounded-2xl bg-white text-zinc-950 font-black">
              Ойлголоо
            </button>
          </div>
        </div>
      )}
      {askText && (
        <div className="fixed inset-0 z-[80] bg-black/80 flex items-end sm:items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-md space-y-4">
            <p className="text-sm text-zinc-100 whitespace-pre-wrap">{askText}</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setAskText(null);
                  confirmRef.current(false);
                }}
                className="h-12 rounded-2xl border border-zinc-700 text-zinc-200 font-bold"
              >
                Үгүй
              </button>
              <button
                type="button"
                onClick={() => {
                  setAskText(null);
                  confirmRef.current(true);
                }}
                className="h-12 rounded-2xl bg-white text-zinc-950 font-black"
              >
                Тийм
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return <KioskPage />;
}
