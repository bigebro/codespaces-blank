import { ubDayStartIso, ubDayEndIso, ubMonthStartIso } from "@/lib/ubDate";
import { AgentContext } from "@/types/agent.types";
import { getProfitabilityPackage, getCashflowPackage } from "@/core/packages/pkg_finance";
import { getPricingStrategyPackage, getProcurementForecastPackage } from "@/core/packages/pkg_inventory";
import {
  getFraudAndLeakagePackage,
  getStaffPerformancePackage,
  getShiftHandoversPackage,
  getIngredientStock,
  getRecipes,
  getMenu,
  getOpeningCounts,
  getPurchases,
} from "@/core/packages/pkg_operations";
import { createEmbedding } from "@/ai/memory/memory.service";
import { isLessonFresh } from "@/ai/memory/ledger.memory";
import { TaskType } from "@/lib/ai/genai";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { AI_LOOKUP_FAILED } from "@/lib/aiReadAll";
import { createAlert } from "@/lib/alerts";
import { parseToolArgs } from "@/types/tool.schemas";
import { getSalesLookup } from "@/lib/aiSalesLookup";
import { getShiftLookup } from "@/lib/aiShiftLookup";
import { ubDay } from "@/lib/ubDate";
import {
  forecastDemand,
  menuMatrix,
  proposeShiftPlan,
  buildPurchaseProposal,
} from "@/ai/skills/restaurantSkills";

// Модель YYYY-MM-DD өгдөг. Үүнийг timestamp багананд шууд өгвөл өдрийн дунд (UTC 00:00) болж,
// «өнөөдөр» гэх мэт нэг өдрийн хүрээ хоосон гарна. Улаанбаатарын өдрийн эхлэл, төгсгөл болгоно.
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function dayStart(value: unknown) {
  return typeof value === "string" && DAY_ONLY.test(value) ? ubDayStartIso(value) : (value as string | undefined);
}
function dayEnd(value: unknown) {
  return typeof value === "string" && DAY_ONLY.test(value) ? ubDayEndIso(value) : (value as string | undefined);
}


// Хэрэгсэл бүрийн үр дүнд хамрах огноог (Улаанбаатарын өдрөөр) нэмнэ. Өгөгдөлгүй бол тэр огноог нэрлэсэн мессеж өгнө.
function spanOf(startIso: string, endIso: string) {
  const startDay = ubDay(startIso);
  const endDay = ubDay(endIso);
  return { startDay, endDay, coveredPeriod: startDay === endDay ? startDay : `${startDay} – ${endDay}` };
}
function monthRange(safe: Record<string, any>) {
  const now = new Date();
  return spanOf(dayStart(safe.startDate) || ubMonthStartIso(now), dayEnd(safe.endDate) || now.toISOString());
}
function rollingRange(days: number) {
  const now = Date.now();
  return spanOf(new Date(now - days * 86400000).toISOString(), new Date(now).toISOString());
}
function withDates<T>(data: T, span: { startDay: string | null; endDay: string | null; coveredPeriod: string }, empty: boolean, emptyText: string) {
  const body: Record<string, unknown> = Array.isArray(data) ? { items: data } : { ...(data as Record<string, unknown>) };
  const base = typeof body.message === "string" ? body.message + " " : "";
  return {
    ...body,
    ...span,
    message: base + (empty ? `${span.coveredPeriod}: ${emptyText}` : `${span.coveredPeriod}-ны мэдээлэл.`),
  };
}
const SNAPSHOT = () => {
  const today = ubDay(new Date());
  return { startDay: today, endDay: today, coveredPeriod: `одоогийн байдал (${today})` };
};
const ALL_TIME = () => {
  const today = ubDay(new Date());
  return { startDay: null, endDay: today, coveredPeriod: `бүх бүртгэл (${today}-ны байдлаар)` };
};

export async function executeAiTool(
  context: AgentContext,
  toolName: string,
  args: any
) {
  const parsed = parseToolArgs(toolName, args);
  if (!parsed.ok) {
    return { success: false, error: parsed.error };
  }
  const safe = parsed.data as Record<string, any>;

  try {
    switch (toolName) {
      case "skill_analyze_profitability": {
        const data = await getProfitabilityPackage(context.clientId, dayStart(safe.startDate), dayEnd(safe.endDate));
        const empty = !(data.menu_performance || []).length;
        return { success: true, data: withDates(data, monthRange(safe), empty, "борлуулалт бүртгэгдээгүй.") };
      }

      case "skill_evaluate_pricing_strategy": {
        const data = await getPricingStrategyPackage(context.clientId);
        return { success: true, data: withDates(data, ALL_TIME(), !(data.menuPerformance || []).length, "цэс бүртгэгдээгүй.") };
      }

      case "skill_reconcile_cashflow": {
        const data = await getCashflowPackage(context.clientId, dayStart(safe.startDate), dayEnd(safe.endDate));
        const empty = !(Number(data.totalRevenue) || 0) && !(Number(data.purchasesCashPaid) || 0) && !(Number(data.purchasesBankPaid) || 0);
        return { success: true, data: withDates(data, monthRange(safe), empty, "борлуулалт, худалдан авалт бүртгэгдээгүй.") };
      }

      case "action_propose_price_change": {
        const payload = {
          productName: safe.productName,
          currentPrice: Number(safe.currentPrice) || 0,
          proposedPrice: Number(safe.proposedPrice),
          reason: safe.reason,
          marginImpact: safe.marginImpact || "",
        };
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "price_change",
          title: `Үнэ: ${payload.productName}`,
          body: payload.reason,
          payload,
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "UPDATE_MENU_PRICE",
            status: "pending_human_approval",
            payload,
          },
        };
      }

      case "skill_detect_fraud_and_leakage": {
        const data = await getFraudAndLeakagePackage(context.clientId, dayStart(safe.startDate), dayEnd(safe.endDate));
        const empty = !(data.logged_spoilage_items || []).length && !(data.waste_act_items || []).length && !(Number(data.totalLoggedWaste) || 0);
        return { success: true, data: withDates(data, monthRange(safe), empty, "бүртгэгдсэн хаягдал, зөрүү алга.") };
      }

      case "skill_forecast_procurement": {
        const data = await getProcurementForecastPackage(context.clientId);
        return { success: true, data: withDates(data, rollingRange(30), !(data.inventoryList || []).length, "орц бүртгэгдээгүй.") };
      }

      case "skill_review_shift_handovers": {
        const lookup = await getShiftLookup(context.clientId, safe, { today: ubDay(new Date()) });
        if (!lookup.ok) return { success: false, error: `${AI_LOOKUP_FAILED} (${lookup.error})` };
        // Огноогүй үед хаалтын тооллогын хуучин жагсаалтыг хамт өгнө (ээлж хүлээлцэлт шалгах асуулт).
        if (lookup.mode === "current") {
          const recentHandovers = await getShiftHandoversPackage(context.clientId, safe.limit || 5);
          return { success: true, data: { ...lookup, recentHandovers } };
        }
        return { success: true, data: lookup };
      }

      case "action_get_sales": {
        const today = ubDay(new Date());
        const data = await getSalesLookup(context.clientId, safe, { startDay: today, endDay: today });
        if (!data.ok) return { success: false, error: `${AI_LOOKUP_FAILED} (${data.error})` };
        return { success: true, data };
      }

      case "action_create_staff_task": {
        const payload = {
          role: safe.role,
          taskName: safe.taskName,
          weight: Number(safe.weight) || 10,
          reason: safe.reason,
        };
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "staff_task",
          title: payload.taskName,
          body: payload.reason,
          payload,
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "CREATE_STAFF_TASK",
            status: "pending_human_approval",
            payload,
          },
        };
      }

      case "skill_analyze_staff_performance": {
        const data = await getStaffPerformancePackage(context.clientId, dayStart(safe.startDate), dayEnd(safe.endDate));
        return { success: true, data: withDates(data, monthRange(safe), !(data.payroll || []).length, "ээлж, цалингийн мэдээлэл бүртгэгдээгүй.") };
      }

      case "skill_search_business_memory": {
        // memory.service нь алдааг хоосон жагсаалт болгодог тул энд шууд уншиж алдааг шалгана.
        const embedding = await createEmbedding(safe.query, TaskType.RETRIEVAL_QUERY);
        const { data: rows, error } = await supabaseAdmin.rpc("match_ai_memory", {
          p_client_id: context.clientId,
          p_query_embedding: embedding,
          p_match_count: safe.matchCount || 5,
          p_match_threshold: 0.3,
        });
        if (error) throw new Error(`${AI_LOOKUP_FAILED} (${error.message})`);
        const data = ((rows || []) as any[]).filter(
          (row: any) => row.memory_type !== "experience" || isLessonFresh(row.created_at),
        );
        return { success: true, data: data as any };
      }

      case "action_save_business_rule": {
        const payload = { topic: safe.topic, fact: safe.fact };
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "memory_rule",
          title: `Дүрэм: ${safe.topic}`,
          body: safe.fact,
          payload,
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "SAVE_BUSINESS_RULE",
            status: "pending_human_approval",
            payload,
          },
        };
      }

      case "action_record_business_lesson": {
        const payload = {
          situation: safe.situation,
          actionTaken: safe.actionTaken,
          outcome: safe.outcome,
          lesson: safe.lesson,
          prediction: safe.prediction,
          confidence: safe.confidence,
          evidenceLogIds: safe.evidenceLogIds || [],
        };
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "memory_lesson",
          title: "Сургамж батлах",
          body: safe.lesson || safe.situation,
          payload,
          evidence: payload.evidenceLogIds,
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "RECORD_BUSINESS_LESSON",
            status: "pending_human_approval",
            payload,
          },
        };
      }

      case "action_get_current_stock": {
        const data = await getIngredientStock(context.clientId);
        return { success: true, data: withDates(data, SNAPSHOT(), !data.length, "орц бүртгэгдээгүй.") };
      }

      case "action_get_recipes": {
        const data = await getRecipes(context.clientId);
        return { success: true, data: withDates(data, SNAPSHOT(), !data.length, "жор бүртгэгдээгүй.") };
      }

      case "action_get_menu": {
        const data = await getMenu(context.clientId);
        return { success: true, data: withDates(data, SNAPSHOT(), !data.length, "цэс бүртгэгдээгүй.") };
      }

      case "action_get_purchases": {
        const data = await getPurchases(context.clientId, dayStart(safe.startDate), dayEnd(safe.endDate));
        const span = safe.startDate || safe.endDate ? monthRange(safe) : ALL_TIME();
        return { success: true, data: withDates(data, span, !data.lines.length, "худалдан авалт бүртгэгдээгүй.") };
      }

      case "action_get_opening_counts": {
        const data = await getOpeningCounts(context.clientId, safe.asOfDate);
        const day = typeof safe.asOfDate === "string" && DAY_ONLY.test(safe.asOfDate) ? safe.asOfDate : ubMonthStartIso(new Date()).slice(0, 10);
        const span = { startDay: day, endDay: day, coveredPeriod: `${day}-ны эхэнд` };
        return { success: true, data: withDates(data, span, !data.length, "орц бүртгэгдээгүй.") };
      }

      case "skill_forecast_demand": {
        const data = await forecastDemand(context.clientId);
        return { success: true, data: withDates(data, rollingRange(56), !(data.byProduct || []).length, "борлуулалт бүртгэгдээгүй тул таамаг гаргах боломжгүй.") };
      }

      case "skill_menu_matrix": {
        const data = await menuMatrix(context.clientId);
        return { success: true, data: withDates(data, rollingRange(30), !(data.matrix || []).length, "цэс бүртгэгдээгүй.") };
      }

      case "skill_propose_shift_plan": {
        const plan = await proposeShiftPlan(context.clientId, safe.laborTarget);
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "shift_plan",
          title: "Дараа долоо хоногийн ээлжийн ноорог санал",
          body: `Энэ бол ноорог санал, бодит хуваарь биш. Батлахад ээлж үүсэхгүй, зөвхөн «Ээлжийн хуваарийн ноорог шалгах» даалгавар нэмэгдэнэ. Хөдөлмөрийн зардал ${plan.estimatedLaborCost.toLocaleString()}₮ / төсөв ${plan.laborBudget.toLocaleString()}₮`,
          payload: { ...plan, taskName: "Ээлжийн хуваарийн ноорог шалгах (ээлж үүсээгүй)", role: "Бүх ажилтан" },
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "SHIFT_PLAN",
            status: "pending_human_approval",
            payload: withDates(plan, rollingRange(28), !(Number(plan.weekRevenue) || 0), "борлуулалт бүртгэгдээгүй."),
          },
        };
      }

      case "action_propose_purchase_order": {
        const proposal = await buildPurchaseProposal(context.clientId, safe.supplierId);
        const alertRow = await createAlert({
          clientId: context.clientId,
          kind: "purchase_order",
          title: "Худалдан авалтын санал",
          body: `${proposal.lines.length} мөр, нийт ${proposal.totalCost.toLocaleString()}₮`,
          payload: {
            supplierId: proposal.supplier?.id || safe.supplierId || null,
            lines: proposal.lines,
            totalCost: proposal.totalCost,
            note: safe.note || "",
          },
        });
        return {
          success: true,
          data: {
            type: "PROPOSAL",
            alertId: alertRow?.id || null,
            actionType: "PURCHASE_ORDER",
            status: "pending_human_approval",
            payload: withDates(proposal, rollingRange(30), !proposal.lines.length, "захиалах саналтай орц алга."),
          },
        };
      }

      default:
        return { success: false, error: `Tool '${toolName}' is not recognized in the switchboard.` };
    }
  } catch (err: any) {
    console.error(`[EXECUTION SWITCHBOARD ERROR] Tool '${toolName}':`, err);
    const msg = String(err?.message || "Internal execution error");
    return { success: false, error: msg.includes(AI_LOOKUP_FAILED) ? msg : `${AI_LOOKUP_FAILED} (${msg})` };
  }
}
