// src/features/settings/SettingsTab.tsx
"use client";
import React, { useEffect, useRef, useState, startTransition } from "react";
import {
  Coffee,
  BookOpen,
  CupSoda,
  Utensils,
  Croissant,
  Package,
  Archive,
  Database,
  Save,
  AlertTriangle,
  Layers3,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import SearchableSelect from "@/components/shared/SearchableSelect";
import { AutoPilotChange } from "@/types/dashboard";
import RecipeEditor from "../recipes/RecipeEditor";
import GeneralSettings from "./GeneralSettings";
import StaffInvitePanel from "./StaffInvitePanel";
import IngredientsPanel from "../ingredients/IngredientsPanel";
import ProductsPanel from "../products/ProductsPanel";
import StarterTemplateModal from "../onboarding/StarterTemplateModal";
import { useIngredients } from "../ingredients/useIngredients";
import { useProducts } from "../products/useProducts";
import { useRecipes } from "../recipes/useRecipes";
function cleanString(str: string) {
  return String(str || "")
    .replace(/[\u00a0\s]+/g, " ")
    .trim();
}

interface SettingsTabProps {
  startDate: string;
  endDate: string;
  activeClient: string;
  user: any;

  salesLogs?: any[];
  missingRecipeNames?: string[];
  learnedMenus?: any[];
  fixedAssets: any[];
  fixedOpexList: any[];
  initialCash: string;
  setInitialCash: (s: string) => void;
  initialBank: string;
  setInitialBank: (s: string) => void;
  taxMode: string;
  setTaxMode: (s: string) => void;
  kioskLogoUrl: string | null;
  setKioskLogoUrl: (s: string | null) => void;
  categoryMargins: Record<string, number>;
  setCategoryMargins: React.Dispatch<
    React.SetStateAction<Record<string, number>>
  >;
  loading: boolean;
  setLoading: (l: boolean) => void;
  fetchDatabaseData: (
    client?: string,
    start?: string,
    end?: string,
    includeAnalytics?: boolean,
    targetTab?: string,
  ) => Promise<void>;
  productRecipeStatus: Map<string, { count: number }>;
  unmappedSales: any[];
  handleExportRecipeBackup: () => void;
  handleExportToExcel: () => void;
  handleJsonFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  pendingCategoryReview: any;
  updatePendingReview: (val: any) => void;
  commitFinalSales: (
    sales: any[],
    newProductsList?: any[],
    updates?: any[],
    existingChanges?: any[],
  ) => Promise<void>;
  catalogTab?: "ingredients" | "products" | "recipes";
  setCatalogTab?: (tab: "ingredients" | "products" | "recipes") => void;
  openAddNonce?: number;
  openRecipeNonce?: number;
  focusTablet?: boolean;
  onTabletFocused?: () => void;
  visible?: boolean;
  isOwner?: boolean;
}

// Хоосон каталогийг «(0)» биш «хоосон» гэж харуулна.
function catalogCount(n: number) {
  return n > 0 ? `(${n})` : "(хоосон)";
}

export default function SettingsTab({
  missingRecipeNames = [],
  startDate,
  endDate,
  activeClient,
  user,
  salesLogs = [],
  learnedMenus = [],

  fixedAssets,
  fixedOpexList,
  initialCash,
  setInitialCash,
  initialBank,
  setInitialBank,
  taxMode,
  setTaxMode,
  kioskLogoUrl,
  setKioskLogoUrl,
  categoryMargins,
  setCategoryMargins,
  loading,
  setLoading,
  fetchDatabaseData,
  productRecipeStatus,
  unmappedSales,
  handleExportRecipeBackup,
  handleExportToExcel,
  handleJsonFileSelect,
  pendingCategoryReview,
  updatePendingReview,
  commitFinalSales,
  catalogTab: catalogTabProp,
  setCatalogTab: setCatalogTabProp,
  openAddNonce = 0,
  openRecipeNonce = 0,
  focusTablet = false,
  onTabletFocused,
  visible = true,
  isOwner = false,
}: SettingsTabProps) {
  const [localCatalogTab, setLocalCatalogTab] = useState<
    "ingredients" | "products" | "recipes"
  >("ingredients");
  const catalogTab = catalogTabProp ?? localCatalogTab;
  const setCatalogTab = setCatalogTabProp ?? setLocalCatalogTab;
  const [localAddNonce, setLocalAddNonce] = useState(0);
  const ingredientNonce = openAddNonce + localAddNonce;
  const onTabletFocusedRef = useRef(onTabletFocused);
  onTabletFocusedRef.current = onTabletFocused;

  // Дэд таб нэг удаа нээгдсэний дараа DOM-д үлдэж нуугдана: таб солиод буцахад бичсэн зүйл хэвээр байна.
  const [visitedCatalog, setVisitedCatalog] = useState<string[]>([]);
  if (!visitedCatalog.includes(catalogTab)) setVisitedCatalog([...visitedCatalog, catalogTab]);
  // Sidebar таб бүр дата татахдаа loading-ийг асаадаг. Нэг удаа ачаалсны дараа каталогийг spinner-ээр сольж устгахгүй.
  const [catalogLoaded, setCatalogLoaded] = useState(!loading);
  const [showStarterTemplate, setShowStarterTemplate] = useState(false);
  const [starterNotice, setStarterNotice] = useState("");
  if (!loading && !catalogLoaded) setCatalogLoaded(true);

  useEffect(() => {
    if (!focusTablet) return;
    const timer = window.setTimeout(() => {
      document.getElementById("tablet-pairing")?.scrollIntoView({ block: "start" });
      onTabletFocusedRef.current?.();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusTablet]);

  useEffect(() => {
    if (!openAddNonce && !openRecipeNonce) return;
    const timer = window.setTimeout(() => {
      document.getElementById("master-catalog")?.scrollIntoView({ block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [openAddNonce, openRecipeNonce]);
  //  Мастер Каталог: Checkbox олноор сонгох & Шинээр нэмэх State-үүд

  const { ingredients, setIngredients, fetchIngredients } = useIngredients(activeClient);
  const { productsList, setProductsList, fetchProducts } = useProducts(activeClient);
  const { recipes, setRecipes, fetchRecipes } = useRecipes(activeClient, ingredients);
  // Тохиргоо DOM-д үлддэг тул дахин нээх бүрд каталогийг шинэчилнэ (өмнө нь дахин mount хийхэд татдаг байсан). Бичсэн ноорог хэвээр үлдэнэ.
  const wasVisibleRef = useRef(visible);
  useEffect(() => {
    const becameVisible = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!becameVisible) return;
    void fetchIngredients();
    void fetchProducts();
    void fetchRecipes();
  }, [visible, fetchIngredients, fetchProducts, fetchRecipes]);
  const [targetRecipeDraft, setTargetRecipeDraft] = useState<{
    name: string;
    price: string;
  } | null>(null);

  // Шинэ жор инлайнаар үүсгэх төлөвүүд
  const [isCreatingRecipeCard, setIsCreatingRecipeCard] = useState(false);
  const [newRecipeNameDraft, setNewRecipeNameDraft] = useState("");
  const [newRecipePriceDraft, setNewRecipePriceDraft] = useState("");
  const [newRecipeItemsDraft, setNewRecipeItemsDraft] = useState<
    Array<{ ingredient_id: string; amount: string }>
  >([]);
  const [draftRecipeIngId, setDraftRecipeIngId] = useState("");
  const [draftRecipeIngAmt, setDraftRecipeIngAmt] = useState("");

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

  const aliasMap: Record<string, string> = {};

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
      alert("Маржин хадгалахад алдаа гарлаа: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="space-y-8">
        <StaffInvitePanel clientId={activeClient} />
        {/* ========================================================================= */}
        {/* МАСТЕР КАТАЛОГ (ЦОНХГҮЙ, ХҮСНЭГТ ДОТРОО ШУУД НЭМЭХ БА ЗАСАХ)            */}
        {/* ========================================================================= */}
        <div id="master-catalog" className="col-span-1 md:col-span-2 bg-zinc-900/60 p-6 rounded-3xl border border-zinc-800 shadow-2xl mt-8">
          {/* ТОЛГОЙ БА 3 ТАБ СОЛИГЧ */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-zinc-800">
            <div>
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <span>Мастер Каталог & Нарийн Тохиргоо</span>
              </h3>
              <p className="text-sm text-zinc-400 mt-0.5">
                Хүснэгт дотроо шууд мөрөөр нэмэх, засах, баталгаажуулах
              </p>
            </div>

            <div className="flex bg-zinc-950 p-1.5 rounded-2xl border border-zinc-800 gap-1 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  startTransition(() => {
                    setCatalogTab("ingredients");
                  });
                }}
                className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-sm font-black transition cursor-pointer ${
                  catalogTab === "ingredients"
                    ? "bg-white text-zinc-950 shadow-md"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Package className="h-4 w-4" /> Түүхий эд{" "}
                  {catalogCount(ingredients.length)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  startTransition(() => {
                    setCatalogTab("products");
                  });
                }}
                className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-sm font-black transition cursor-pointer ${
                  catalogTab === "products"
                    ? "bg-white text-zinc-950 shadow-md"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Coffee className="h-4 w-4" /> Менюний үнэ{" "}
                  {catalogCount(productsList.length)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  startTransition(() => {
                    setCatalogTab("recipes");
                  });
                }}
                className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-sm font-black transition cursor-pointer ${
                  catalogTab === "recipes"
                    ? "bg-white text-zinc-950 shadow-md" 
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4" /> Жорууд{" "}
                  {catalogCount(
                    Array.from(new Set(recipes.map((r: any) => r.product_name)))
                      .length,
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* ТОЛГОЙ БА 3 ТАБ СОЛИГЧ-ийн яг доор */}
          {loading && !catalogLoaded ? (
            <div className="flex justify-center items-center py-20">
              <div className="h-8 w-8 border-2 border-zinc-700 border-t-transparent rounded-full animate-spin shadow-[0_0_10px_rgba(16,185,129,0.3)]" />
            </div>
          ) : (
            <>
              {/* ========================================================================= */}
              {/* 1.  ТҮҮХИЙ ЭД (ХҮСНЭГТ ДОТРОО ШУУД НЭМЭХ & ШУУД ЗАСАХ)                   */}
              {/* ========================================================================= */}
              {visitedCatalog.includes("ingredients") && (
                <div className={catalogTab === "ingredients" ? undefined : "hidden"}>
                <IngredientsPanel
                  activeClient={activeClient}
                  ingredients={ingredients}
                  setIngredients={setIngredients}
                  openAddNonce={ingredientNonce}
                  isOwner={isOwner}
                  onMerged={() => {
                    fetchRecipes();
                    void fetchDatabaseData(activeClient, startDate, endDate, true);
                  }}
                />
                </div>
              )}

              {/* ========================================================================= */}
              {/* 2.  МЕНЮ & ЗАРАХ ҮНЭ (ХҮСНЭГТ ДОТРОО ШУУД НЭМЭХ & ШУУД ЗАСАХ)            */}
              {/* ========================================================================= */}
              {visitedCatalog.includes("products") && (
                <div className={catalogTab === "products" ? "space-y-3" : "hidden"}>
                {isOwner && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white">Стандарт кафе цэс (S / M / L)</p>
                      <p className="text-xs text-zinc-400">Түгээмэл кофе, цайны цэс, жор болон түүхий эдийг бэлэн загвараас ачаалаад өөрөө засаж болно.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStarterNotice("");
                        setShowStarterTemplate((v) => !v);
                      }}
                      className="rounded-xl border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 px-3.5 py-2 text-xs font-black text-emerald-200 transition shrink-0"
                    >
                      {showStarterTemplate ? "Хаах" : "Стандарт кафе цэс ачаалах"}
                    </button>
                  </div>
                )}
                {starterNotice && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-200 flex items-center justify-between gap-2">
                    <span>{starterNotice}</span>
                    <button type="button" onClick={() => setStarterNotice("")} className="text-emerald-300 hover:text-white shrink-0">Хаах</button>
                  </div>
                )}
                {isOwner && showStarterTemplate && (
                  <StarterTemplateModal
                    onClose={() => setShowStarterTemplate(false)}
                    onLoaded={(summary) => {
                      setShowStarterTemplate(false);
                      setStarterNotice(summary);
                      fetchIngredients();
                      fetchProducts();
                      fetchRecipes();
                      void fetchDatabaseData(activeClient, startDate, endDate, true);
                    }}
                  />
                )}
                <ProductsPanel
                  activeClient={activeClient}
                  recipes={recipes}
                  salesLogs={salesLogs}
                  learnedMenus={learnedMenus}
                  onStartRecipe={(name: string, price: string) => {
                    setTargetRecipeDraft({ name, price });
                    setCatalogTab("recipes");
                  }}
                  productsList={productsList}
                  setProductsList={setProductsList}
                />
                </div>
              )}

              {/* ========================================================================= */}
              {/* 3.  ЖОР (САДААГҮЙ, САНАМСАРГҮЙ ЗАСАГДАХААС ХАМГААЛАГДСАН ШУУД ӨӨРЧЛӨЛТ) */}
              {/* ========================================================================= */}
              {visitedCatalog.includes("recipes") && (
                <div className={catalogTab === "recipes" ? undefined : "hidden"}>
                {(() => {
                  return (
                    <RecipeEditor
                      setRecipes={setRecipes}
                      recipes={recipes}
                      activeClient={activeClient}
                      ingredients={ingredients}
                      setIngredients={setIngredients}
                      productsList={productsList}
                      initialDraft={targetRecipeDraft}
                      onDraftCleared={() => setTargetRecipeDraft(null)}
                      setProductsList={setProductsList}
                      openCreateNonce={openRecipeNonce}
                      missingRecipeNames={missingRecipeNames}
                      onAddIngredient={() => {
                        setCatalogTab("ingredients");
                        setLocalAddNonce((n) => n + 1);
                      }}
                    />
                  );
                })()}
                </div>
              )}
            </>
          )}
        </div>

        {/* ========================================================================= */}
        {/*  ШИНЭ ЦЭСНИЙ АНГИЛАЛЫГ ХҮНЭЭР БАТЛУУЛАХ ЦОНХ (HUMAN-IN-THE-LOOP)        */}
        {/* ========================================================================= */}

        {pendingCategoryReview && catalogTab === "products" && (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 animate-in fade-in duration-150">
            <div className="bg-zinc-900 border border-zinc-700 rounded-3xl p-5 w-full max-w-2xl shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
              {/* Толгой хэсэг */}
              <div className="flex justify-between items-start border-b border-zinc-800 pb-3">
                <div>
                  <h3 className="text-base font-black text-white flex items-center gap-2">
                    <span>Шинэ цэсүүдийг ангилах</span>
                  </h3>
                  <p className="text-xs text-zinc-300 font-bold mt-1 leading-relaxed bg-zinc-800/60 border border-zinc-700 p-2.5 rounded-xl">
                    ℹ Шинээр орж ирсэн{" "}
                    {pendingCategoryReview.productsToReview.length} цэсийн
                    ангиллыг шалгаад баталгаажуулна уу.
                  </p>
                </div>
                {/* 1. ЦУЦЛАХ ТОВЧ (SessionStorage-оос устгаж цонхыг хаана): */}
                <button
                  type="button"
                  onClick={() => updatePendingReview(null)}
                  className="bg-zinc-800 hover:bg-zinc-700 p-2 rounded-xl text-xs font-bold text-zinc-300 cursor-pointer"
                  title="Цуцлах"
                >
                  ✕ Цуцлах
                </button>
              </div>

              {/* Жагсаалт */}
              <div className="flex-1 overflow-y-auto pr-1">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase font-bold sticky top-0 border-b border-zinc-800 z-10 text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Шинэ Цэсний Нэр</th>
                      <th className="py-2.5 px-3">Ухаалаг Ангилал</th>
                      <th className="py-2.5 px-3 text-right">
                        Яаж таньсан бэ?
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 bg-zinc-950/40">
                    {pendingCategoryReview.productsToReview.map(
                      (item: any, idx: number) => (
                        <tr key={idx} className="hover:bg-zinc-900/40">
                          <td className="py-3 px-3 font-bold text-white text-sm">
                            {item.name}
                            <span className="block text-[10px] text-zinc-500 font-mono mt-0.5">
                              Үнэ: {item.price.toLocaleString()}₮
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <select
                              value={item.category}
                              disabled={pendingCategoryReview.isProcessing}
                              onChange={(e) => {
                                const updated = [
                                  ...pendingCategoryReview.productsToReview,
                                ];
                                updated[idx].category = e.target.value;
                                updated[idx].method = "Гараар зассан";
                                updatePendingReview({
                                  ...pendingCategoryReview,
                                  productsToReview: updated,
                                });
                              }}
                              className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-bold text-zinc-200 outline-none cursor-pointer w-full max-w-[160px]"
                            >
                              {UNIVERSAL_CATEGORIES.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                                item.method.includes("Толь бичиг")
                                  ? "bg-zinc-800/60 text-zinc-300 border-zinc-800"
                                  : item.method.includes("AI") &&
                                      !item.isUnknown
                                    ? "bg-zinc-800/60 text-zinc-300 border-zinc-800/30"
                                    : item.method.includes("Гараар")
                                      ? "bg-zinc-800/60 text-zinc-200 border-zinc-800"
                                      : "bg-zinc-800/60 text-zinc-300 border-zinc-700 "
                              }`}
                            >
                              {item.method}
                            </span>
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>

              {/*  2. БАТЛАХ ТОВЧ (Баазад хадгалж, learned_categories-ийг дүүргэнэ): */}
              <button
                type="button"
                disabled={pendingCategoryReview.isProcessing}
                onClick={async () => {
                  updatePendingReview({
                    ...pendingCategoryReview,
                    isProcessing: true,
                  });
                  await commitFinalSales(
                    [], // Борлуулалт аль хэдийнэ хадгалагдсан тул хоосон
                    pendingCategoryReview.productsToReview, // Шинэ цэс ба ангилал хадгалагдана
                    [],
                    [],
                  );
                }}
                className="w-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-black py-3.5 rounded-2xl text-xs transition shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2"
              >
                {pendingCategoryReview.isProcessing ? (
                  <>
                    <span className="animate-spin"></span>
                    <span>Баазад хадгалж байна...</span>
                  </>
                ) : (
                  "БҮГД ЗӨВ, БАТЛАХ & ХАДГАЛАХ"
                )}
              </button>
            </div>
          </div>
        )}

        <GeneralSettings activeClient={activeClient} />
      </div>
    </>
  );
}
