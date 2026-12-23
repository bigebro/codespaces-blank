// src/features/settings/GeneralSettings.tsx
"use client";
import React, { useState, useEffect, useCallback } from "react";
import { Pagination, usePagination } from "@/components/shared/ListSearch";

const SETTINGS_PAGE = 10;
import {
  Coffee,
  CupSoda,
  Utensils,
  Croissant,
  Package,
  Archive,
  Smartphone,
  Trash2,
  Copy,
  Check,
  Clock,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ubDay } from "@/lib/ubDate";
import Phase4Settings from "./Phase4Settings";
import { ContactLinks } from "@/components/shared/ContactLinks";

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

const DEFAULT_GLOBAL_MARGINS: Record<string, number> = {
  HOT_BEVERAGE: 65,
  COLD_BEVERAGE: 78,
  FOOD_PREP: 68,
  BAKERY_DESSERT: 75,
  RETAIL_FMCG: 50,
  GENERAL: 70,
};

export default function GeneralSettings({
  activeClient,
}: {
  activeClient: string;
}) {
  const [initialCash, setInitialCash] = useState("0");
  const [initialBank, setInitialBank] = useState("0");
  const [taxMode, setTaxMode] = useState("auto");
  const [kioskLogoUrl, setKioskLogoUrl] = useState<string | null>(null);
  const [categoryMargins, setCategoryMargins] = useState<
    Record<string, number>
  >(DEFAULT_GLOBAL_MARGINS);
  const [fixedAssets, setFixedAssets] = useState<any[]>([]);
  const [fixedOpexList, setFixedOpexList] = useState<any[]>([]);
  const opexPager = usePagination(fixedOpexList, SETTINGS_PAGE);
  const assetPager = usePagination(fixedAssets, SETTINGS_PAGE);
  const [loading, setLoading] = useState(false);
  // OPEX-ын төлөвүүд
  const [newOpexName, setNewOpexName] = useState("");
  const [newOpexCost, setNewOpexCost] = useState("");
  const newOpexCategory = "Байр, ашиглалт";
  // Үндсэн хөрөнгийн форм-ын төлөвүүд
  const [newAssetName, setNewAssetName] = useState("");
  const [newAssetCost, setNewAssetCost] = useState("");
  const [newAssetMonths, setNewAssetMonths] = useState("60");
  const [newAssetDate, setNewAssetDate] = useState(() => ubDay(new Date()));
  // KIOSK ТӨХӨӨРӨМЖ УДИРДАХ
  const [kioskDevices, setKioskDevices] = useState<any[]>([]);
  const devicePager = usePagination(kioskDevices, SETTINGS_PAGE);
  const [activePairingCode, setActivePairingCode] = useState<string | null>(null);
   const [copiedId, setCopiedId] = useState<string | null>(null);
  // 1. Fetch devices (retrieves both active devices and pending codes)
  const fetchKioskDevices = useCallback(async () => {
    if (!activeClient) return;
    const { data } = await supabase
      .from("kiosk_devices")
      .select("id, device_name, is_active, last_seen_at, created_at, pairing_code")
      .eq("client_id", activeClient.trim())
      .order("created_at", { ascending: false });
    if (data) setKioskDevices(data);
  }, [activeClient]);

  // 2. Realtime live listener + Broadcast
  useEffect(() => {
    if (!activeClient) return;
    fetchKioskDevices();

    const channel = supabase
      .channel(`kiosk_events_${activeClient.trim().replace(/\s+/g, "_")}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "kiosk_devices" },
        () => fetchKioskDevices()
      )
      .on("broadcast", { event: "device_paired" }, () => {
        fetchKioskDevices();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeClient, fetchKioskDevices]);

  // 3. Background poller: if ANY pending code exists, refresh every 2s until connected
  useEffect(() => {
    const hasPending = kioskDevices.some((d) => d.pairing_code);
    if (!hasPending) return;

    const interval = setInterval(() => {
      fetchKioskDevices();
    }, 2500);

    return () => clearInterval(interval);
  }, [kioskDevices, fetchKioskDevices]);

  // 4. Generate a new pending device slot
  const handleGeneratePairingCode = async () => {
    // Safety guardrail: don't allow more than 3 pending codes at once
    const pendingCount = kioskDevices.filter((d) => d.pairing_code).length;
    if (pendingCount >= 3) {
      alert("Одоогоор 3 төхөөрөмж холболт хүлээж байна. Эхлээд тэдгээрийг холбоно уу эсвэл устгана уу.");
      return;
    }

    setLoading(true);
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const deviceToken = "kiosk_" + crypto.randomUUID().replace(/-/g, "");
      // 15 MINUTES EXPIRATION (Industry standard for 6-digit codes)
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const { error } = await supabase.from("kiosk_devices").insert([
      {
        client_id: activeClient,
        device_name: "Шинэ төхөөрөмж",
        device_token: deviceToken,
        pairing_code: code,
        pairing_expires_at: expiresAt,
        is_active: true,
      },
    ]);

    if (error) {
      alert("Код үүсгэхэд алдаа: " + error.message);
    } else {
      fetchKioskDevices();
    }
    setLoading(false);
  };

  // 5. 1-Click copy code handler
  const handleCopy = (code: string, id: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // 6. Delete/Revoke device
  const handleRevokeDevice = async (id: string, name: string) => {
    if (!confirm(`"${name}" төхөөрөмжийн эрхийг устгах уу?`)) return;
    await supabase.from("kiosk_devices").delete().eq("id", id);
    fetchKioskDevices();
  };

  const formatLocalTime = (isoString?: string) => {
    if (!isoString) return "-";
    return new Date(isoString).toLocaleString("en-CA", {
      timeZone: "Asia/Ulaanbaatar",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      hourCycle: "h23",
    });
  };

  const isDeviceLive = (lastSeen?: string) => {
    if (!lastSeen) return false;
    return Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000;
  };
  // 1. Дата татах
  const fetchData = useCallback(async () => {
    if (!activeClient) return;
    setLoading(true);
 fetchKioskDevices();
    const [{ data: faData }, { data: opData }, { data: settData }] =
      await Promise.all([
        supabase
          .from("fixed_assets")
          .select("*")
          .eq("client_id", activeClient),
        supabase
          .from("fixed_opex")
          .select("*")
          .eq("client_id", activeClient)
          .eq("is_active", true),
        supabase
          .from("client_settings")
          .select("*")
          .eq("client_id", activeClient)
          .maybeSingle(),
      ]);

    if (faData) setFixedAssets(faData);
    if (opData) setFixedOpexList(opData);
    if (settData) {
      setInitialCash(settData.initial_cash?.toString() || "0");
      setInitialBank(settData.initial_bank?.toString() || "0");
      setTaxMode(settData.tax_mode || "auto");
      if (settData.logo_url && !String(settData.logo_url).startsWith("http")) {
        const { data: signed } = await supabase.storage
          .from("brand_assets")
          .createSignedUrl(settData.logo_url, 60 * 60);
        setKioskLogoUrl(signed?.signedUrl || null);
      } else {
        setKioskLogoUrl(settData.logo_url || null);
      }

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
    setLoading(false);
  }, [activeClient]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  //  Маржингийн бодлого хадгалах
  const handleSaveCategoryMargins = async () => {
    setLoading(true);
    const { error } = await supabase.from("client_settings").upsert(
      {
        client_id: activeClient,
        category_margins: categoryMargins,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "client_id" },
    );
    setLoading(false);
    if (error) alert("Алдаа: " + error.message);
    else
      alert(
        "Ангилал тус бүрийн ашгийн маржингийн бодлого амжилттай хадгалагдлаа!",
      );
  };

  return (
    <div className="space-y-8">
      <Phase4Settings activeClient={activeClient} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
     <div id="tablet-pairing" className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 shadow-xl">
        {/* Header */}
        <div className="flex justify-between items-center mb-4 pb-3 border-b border-zinc-800">
          <div>
            <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-zinc-400" />
              Төхөөрөмжийн Удирдлага
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Холбогдсон болон холболт хүлээж буй бүх төхөөрөмжүүд
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGeneratePairingCode}
            className="bg-white hover:bg-zinc-200 text-zinc-950 font-black px-4 py-2 rounded-xl text-xs transition shadow-lg active:scale-95 cursor-pointer shrink-0"
          >
            + Шинэ төхөөрөмж нэмэх
          </button>
        </div>

        {/* Devices list */}
        <div className="space-y-3">
          {kioskDevices.length === 0 ? (
            <div className="text-center text-zinc-500 text-xs py-8 border border-zinc-800/80 rounded-2xl italic">
              Одоогоор холбогдсон болон хүлээгдэж буй төхөөрөмж байхгүй байна.
            </div>
          ) : (
            devicePager.pageItems.map((dev) => {
              const isPending = Boolean(dev.pairing_code);
              const live = !isPending && isDeviceLive(dev.last_seen_at);

              return (
                <div
                  key={dev.id}
                  className={`p-4 rounded-2xl border transition flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 ${
                    isPending
                      ? "bg-zinc-950 border-dashed border-zinc-700 shadow-inner"
                      : "bg-zinc-950 border-zinc-800 hover:border-zinc-700 shadow-sm"
                  }`}
                >
                  {/* Left: Device status & details */}
                  <div className="flex items-start gap-3 min-w-0">
                    {/* Status dot */}
                    <span
                      className={`h-2.5 w-2.5 rounded-full mt-1.5 shrink-0 ${
                        isPending
                          ? "bg-zinc-400 animate-pulse"
                          : live
                            ? "bg-zinc-200 animate-pulse"
                            : "bg-zinc-600"
                      }`}
                    />

                    <div className="min-w-0">
                      {isPending ? (
                        /* PENDING STATE CARD */
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-zinc-400 uppercase tracking-wider">
                              Холболт хүлээж байна
                            </span>
                            <span className="text-xs text-zinc-500 font-mono">
                              ({formatLocalTime(dev.created_at)})
                            </span>
                          </div>

                          {/* THE 6-DIGIT CODE DISPLAYED RIGHT INSIDE THE CARD */}
                          <div className="flex items-center gap-2.5 mt-2">
                            <div className="bg-zinc-900 border border-zinc-700 px-3 py-1.5 rounded-xl font-mono text-xl sm:text-2xl font-black text-white tracking-[0.2em]">
                              {dev.pairing_code}
                            </div>

                            {/* 1-Click Copy */}
                            <button
                              type="button"
                              onClick={() => handleCopy(dev.pairing_code, dev.id)}
                              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 active:scale-95 cursor-pointer"
                            >
                              {copiedId === dev.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                                  <span className="text-emerald-400 text-xs">Хуулагдлаа</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5 text-zinc-400" />
                                  <span className="text-xs">Хуулах</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* CONNECTED PAIR DEVICE */
                        <div>
                          <p className="text-sm font-bold text-white leading-snug break-words">
                            {dev.device_name}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono mt-1">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3 text-zinc-500" />
                              Холбогдсон: {formatLocalTime(dev.created_at)}
                            </span>
                            <span>•</span>
                            <span className={live ? "text-zinc-200 font-bold" : "text-zinc-500"}>
                              {live ? " Онлайн" : `Сүүлд: ${formatLocalTime(dev.last_seen_at)}`}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Delete Button */}
                  <button
                    type="button"
                    onClick={() => handleRevokeDevice(dev.id, dev.device_name || "төхөөрөмж")}
                    className="self-end sm:self-center text-zinc-500 hover:text-rose-400 p-2 transition bg-zinc-900 rounded-xl border border-zinc-800 hover:border-rose-500/30 cursor-pointer"
                    title="Устгах / Салгах"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="mt-3">
          <Pagination page={devicePager.page} totalPages={devicePager.totalPages} total={devicePager.total} onPage={devicePager.setPage} unit="төхөөрөмж" />
        </div>
      </div>
    
   

        
        {/* 1. КАСС, БАНК БА ТАТВАРЫН ЭХНИЙ ТОХИРГОО */}
        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
          <h3 className="text-base font-bold mb-4 text-zinc-200 flex items-center gap-2">
              Мөнгөн данс ба татварын горим
          </h3>

          {/* KIOSK ТӨХӨӨРӨМЖИЙН ЛОГО (Авсаархан, дизайн эвдэхгүй) */}
          <div className="mb-4">
            <label className="block text-xs font-bold text-zinc-400 mb-1.5 uppercase tracking-wider">
              Таблетын лого
            </label>
            <div className="flex items-center gap-3 bg-zinc-950 p-2 rounded-xl border border-zinc-800 mb-1.5">
              {kioskLogoUrl ? (
                <img
                  src={kioskLogoUrl}
                  alt="Таблетын лого"
                  className="h-10 w-10 rounded-xl object-cover border border-zinc-700 shrink-0"
                />
              ) : (
                <div className="h-10 w-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-200 shrink-0">
                  <Coffee className="h-5 w-5" />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <input
                  type="file"
                  accept="image/*"
                  id="kiosk-logo-upload"
                  className="hidden"
                  onChange={async (e) => {
                    if (!e.target.files?.[0]) return;
                    const file = e.target.files[0];
                    const fileExt = file.name.split(".").pop();
                    const fileName = `${activeClient}/logos/${Date.now()}.${fileExt}`;

                    const { error: upErr } = await supabase.storage
                      .from("brand_assets")
                      .upload(fileName, file, { upsert: true });

                    if (upErr) {
                      alert("Зураг оруулахад алдаа: " + upErr.message);
                      return;
                    }

                    const { data: signed } = await supabase.storage
                      .from("brand_assets")
                      .createSignedUrl(fileName, 60 * 60 * 24 * 7);

                    const newLogoUrl = signed?.signedUrl || "";
                    const { error: dbErr } = await supabase
                      .from("client_settings")
                      .update({
                        logo_url: fileName,
                        updated_at: new Date().toISOString(),
                      })
                      .eq("client_id", activeClient);

                    if (dbErr) {
                      alert("Баазад хадгалахад алдаа гарлаа: " + dbErr.message);
                    } else {
                      setKioskLogoUrl(newLogoUrl); // Дэлгэц дээрх зургийг тэр дор нь солих
                      alert(
                        "Лого амжилттай солигдлоо! Таблет дээр шууд харагдана.",
                      );
                      fetchData();
                    }
                  }}
                />
                <label
                  htmlFor="kiosk-logo-upload"
                  className="inline-block bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold py-1 px-2.5 rounded-lg cursor-pointer transition border border-zinc-700"
                >
                  Зураг солих
                </label>
                <p className="text-xs text-zinc-500 mt-0.5 truncate">
                  Зөвхөн таблет дээр харагдана
                </p>
              </div>
            </div>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLoading(true);
              const { error } = await supabase.from("client_settings").upsert({
                client_id: activeClient,
                initial_cash: parseFloat(initialCash) || 0,
                initial_bank: parseFloat(initialBank) || 0,
                tax_mode: taxMode,
                updated_at: new Date().toISOString(),
              });
              if (error) alert(`Алдаа: ${error.message}`);
              else alert("Салбарын эхний үлдэгдэл амжилттай хадгалагдлаа!");
              await fetchData();
              setLoading(false);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-bold text-zinc-400 mb-1">
                Кассын эхний бэлэн мөнгө (₮)
              </label>
              <input
                type="number"
                value={initialCash}
                onChange={(e) => setInitialCash(e.target.value)}
                placeholder="Жнь: 200000"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-zinc-400 mb-1">
                Банкны дансны эхний үлдэгдэл (₮)
              </label>
              <input
                type="number"
                value={initialBank}
                onChange={(e) => setInitialBank(e.target.value)}
                placeholder="Жнь: 5000000"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-zinc-400 mb-1">
                Татварын тооцоолох горим
              </label>
              <select
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-zinc-200 text-sm font-bold"
              >
                <option value="auto">
                  Автомат (НӨАТ хасаад 1%, 300 саяас дээш 10%)
                </option>
                <option value="simplified_1pct">
                  Хялбаршуулсан 1% (НӨАТ-гүй, орлогоос 1%)
                </option>
                <option value="simplified_1pct_vat">
                  Хялбаршуулсан 1% + НӨАТ 10%
                </option>
                <option value="standard_10pct">
                  Энгийн 10% (цэвэр ашгаас 10% + НӨАТ 10%)
                </option>
                <option value="none">
                  Татвар тооцоогүй (0%)
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-3 rounded-xl transition text-sm"
            >
              Үлдэгдэл Хадгалах
            </button>
          </form>
        </div>

     
      </div>
         {/* 2. ТОГТМОЛ ЗАРДАЛ (OPEX) НЭМЭХ/УСТГАХ */}
        <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 lg:col-span-2">
          <h3 className="text-base font-bold mb-4 text-zinc-300 flex items-center gap-2">
             Сар бүрийн Тогтмол Зардал (Түрээс, Тог, Агааржуулалт, Хий)
          </h3>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newOpexName.trim() || !newOpexCost) return;
              setLoading(true);
              await supabase.from("fixed_opex").insert([
                {
                  client_id: activeClient,
                  name: newOpexName.trim(),
                  category: newOpexCategory,
                  monthly_cost: parseFloat(newOpexCost) || 0,
                  is_active: true,
                },
              ]);
              setNewOpexName("");
              setNewOpexCost("");
              await fetchData();
              setLoading(false);
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-4"
          >
            <input
              type="text"
              required
              value={newOpexName}
              onChange={(e) => setNewOpexName(e.target.value)}
              placeholder="Зардлын нэр (Жнь: Түрээс, Хий/Газ)"
              className="sm:col-span-2 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white font-bold"
            />
            <input
              type="number"
              required
              value={newOpexCost}
              onChange={(e) => setNewOpexCost(e.target.value)}
              placeholder="Сарын дүн (₮)"
              className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white font-bold"
            />
            <button
              type="submit"
              className="bg-zinc-200 hover:bg-blue-400 text-zinc-950 font-bold py-2 rounded-xl text-sm"
            >
              + Зардал Нэмэх
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-zinc-400 border-b border-zinc-800">
                  <th className="pb-2">Зардлын нэр</th>
                  <th className="pb-2 text-right">Сарын дүн (₮)</th>
                  <th className="pb-2 text-right">Үйлдэл</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {fixedOpexList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={3}
                      className="py-4 text-center text-zinc-500 italic"
                    >
                      Тогтмол зардал оруулаагүй байна (Түрээс, тог г.м нэмнэ
                      үү).
                    </td>
                  </tr>
                ) : (
                  opexPager.pageItems.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 font-bold text-zinc-200">
                        {item.name}
                      </td>
                      <td className="py-2.5 text-right font-black text-zinc-100">
                        {parseFloat(item.monthly_cost).toLocaleString()} ₮
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={async () => {
                            await supabase
                              .from("fixed_opex")
                              .delete()
                              .eq("id", item.id);
                            fetchData();
                          }}
                          className="text-rose-400 hover:text-rose-300 font-bold text-sm"
                        >
                          Устгах
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-3">
            <Pagination page={opexPager.page} totalPages={opexPager.totalPages} total={opexPager.total} onPage={opexPager.setPage} unit="зардал" />
          </div>
        </div>
      {/* 3. ҮНДСЭН ХӨРӨНГӨ (ТОНОГ ТӨХӨӨРӨМЖ, ШАРАХ ШҮҮГЭЭ, КОФЕ МАШИН) */}
      <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800">
        <h3 className="text-base font-bold mb-4 text-zinc-300 flex items-center gap-2">
          Үндсэн Хөрөнгө & Тоног Төхөөрөмжийн Бүртгэл (Элэгдэл тооцоо)
        </h3>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAssetName.trim() || !newAssetCost) return;
            setLoading(true);
            await supabase.from("fixed_assets").insert([
              {
                client_id: activeClient,
                name: newAssetName.trim(),
                initial_cost: parseFloat(newAssetCost) || 0,
                useful_months: parseInt(newAssetMonths) || 60,
                purchase_date: newAssetDate || ubDay(new Date()),
              },
            ]);
            setNewAssetName("");
            setNewAssetDate(ubDay(new Date()));
            setNewAssetCost("");
            fetchData();
            setLoading(false);
          }}
          className="grid grid-cols-1 sm:grid-cols-6 gap-2 mb-6"
        >
          <input
            type="text"
            required
            value={newAssetName}
            onChange={(e) => setNewAssetName(e.target.value)}
            placeholder="Хөрөнгийн нэр (Жнь: Rational зуух, Плитка, Хөргүүр)"
            className="sm:col-span-2 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white font-bold"
          />
          <input
            type="number"
            required
            value={newAssetCost}
            onChange={(e) => setNewAssetCost(e.target.value)}
            placeholder="Анхны өртөг (₮)"
            className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white font-bold"
          />
          <input
            type="number"
            value={newAssetMonths}
            onChange={(e) => setNewAssetMonths(e.target.value)}
            placeholder="Ашиглах сар (Жнь: 60)"
            className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 text-sm text-white font-bold"
          />
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Худалдаж авсан огноо
            <input
              type="date"
              required
              value={newAssetDate}
              max={ubDay(new Date())}
              onChange={(e) => setNewAssetDate(e.target.value)}
              className="bg-zinc-950 border border-zinc-800 rounded-xl p-2 text-sm text-white font-bold"
            />
          </label>
          <button
            type="submit"
            className="bg-white hover:bg-zinc-200 text-zinc-950 font-bold py-2 rounded-xl text-sm"
          >
            + Хөрөнгө Нэмэх
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-zinc-400 border-b border-zinc-800">
                <th className="pb-2">Хөрөнгийн нэр</th>
                <th className="pb-2 text-right">Анхны өртөг</th>
                <th className="pb-2 text-center">Худалдаж авсан огноо</th>
                <th className="pb-2 text-center">Ашиглах сар</th>
                <th className="pb-2 text-right">Сарын элэгдэл</th>
                <th className="pb-2 text-right">Үйлдэл</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {fixedAssets.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-6 text-center text-zinc-500 italic"
                  >
                    Бүртгэлтэй үндсэн хөрөнгө байхгүй байна.
                  </td>
                </tr>
              ) : (
                assetPager.pageItems.map((fa) => {
                  const cost = parseFloat(fa.initial_cost) || 0;
                  const months = parseInt(fa.useful_months) || 60;
                  const monthly = months > 0 ? Math.round(cost / months) : 0;
                  return (
                    <tr key={fa.id}>
                      <td className="py-2.5 font-bold text-zinc-200">
                        {fa.name}
                      </td>
                      <td className="py-2.5 text-right text-zinc-300">
                        {cost.toLocaleString()} ₮
                      </td>
                      <td className="py-2.5 text-center text-zinc-400 font-mono">
                        {fa.purchase_date ? String(fa.purchase_date).slice(0, 10) : "—"}
                      </td>
                      <td className="py-2.5 text-center text-zinc-400">
                        {months} сар ({(months / 12).toFixed(1)} жил)
                      </td>
                      <td className="py-2.5 text-right font-black text-zinc-300">
                        {monthly.toLocaleString()} ₮/сар
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          onClick={async () => {
                            await supabase
                              .from("fixed_assets")
                              .delete()
                              .eq("id", fa.id);
                            fetchData();
                          }}
                          className="text-rose-400 hover:text-rose-300 font-bold"
                        >
                          Устгах
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3">
          <Pagination page={assetPager.page} totalPages={assetPager.totalPages} total={assetPager.total} onPage={assetPager.setPage} unit="хөрөнгө" />
        </div>
      </div>

      {/* 4. АНГИЛЛЫН АШГИЙН МАРЖИНГИЙН БОДЛОГО (TARGET MARGINS) */}
      <div className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 shadow-xl mt-8">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-zinc-800">
          <div>
            <h3 className="text-base font-black text-zinc-300 flex items-center gap-2">
              <span>
                 Ангиллын Ашгийн Маржингийн Бодлого
              </span>
            </h3>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Ангилал тус бүрийн хүрэх ёстой зорилтот бохир ашгийн хувь.
              Түүхий эд өсөхөд систем энэ хувиар автоматаар зөвлөх
              зарах үнийг бодно.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleSaveCategoryMargins}
            className="bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black px-4 py-2.5 rounded-xl text-xs transition active:scale-95 shadow cursor-pointer shrink-0"
          >
            Маржингийн Бодлого Хадгалах
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4">
          {UNIVERSAL_CATEGORIES.map((cat) => {
            const currentVal =
              categoryMargins[cat.id] ?? DEFAULT_GLOBAL_MARGINS[cat.id] ?? 70;
            const isCustomized =
              categoryMargins[cat.id] !== undefined &&
              categoryMargins[cat.id] !== DEFAULT_GLOBAL_MARGINS[cat.id];

            return (
              <div
                key={cat.id}
                className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 space-y-2"
              >
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <span>{cat.icon}</span>
                    <span>{cat.name}</span>
                  </span>
                  <span className="text-xs text-zinc-500 font-mono">
                    Стандарт: {DEFAULT_GLOBAL_MARGINS[cat.id]}%
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min={20}
                      max={95}
                      value={currentVal}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCategoryMargins((prev) => ({
                          ...prev,
                          [cat.id]: val,
                        }));
                      }}
                      className="w-full bg-zinc-950 border border-zinc-700 focus:border-amber-400 rounded-xl px-3 py-2 text-sm text-white font-mono font-black outline-none"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-zinc-300 font-mono">
                      %
                    </span>
                  </div>

                  {isCustomized && (
                    <button
                      type="button"
                      onClick={() =>
                        setCategoryMargins((prev) => ({
                          ...prev,
                          [cat.id]: DEFAULT_GLOBAL_MARGINS[cat.id],
                        }))
                      }
                      className="text-xs text-zinc-400 hover:text-white bg-zinc-800 px-2 py-2 rounded-xl border border-zinc-700"
                      title="Стандарт руу буцаах"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <p className="text-xs text-zinc-500 font-mono">
                  Зорилтот өртөг:{" "}
                  <strong>{(100 - currentVal).toFixed(0)}%</strong>
                </p>
              </div>
            );
          })}
        </div>
      </div>
      <ContactLinks layout="card" />
    </div>
  );
}
