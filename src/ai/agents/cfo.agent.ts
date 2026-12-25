import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { ALL_SKILLS } from "@/ai/tools/skills.network";
import { lessonCutoffIso } from "@/ai/memory/ledger.memory";
import { isStaffPayQuestion } from "@/lib/aiQuestionKind";
import { getVitals } from "@/core/packages/pkg_vitals";
import { AgentContext } from "@/types/agent.types";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runToolAgent } from "@/ai/runtime/agentLoop";
import { isCashflowQuestion, isOverviewQuestion, overviewDateLine, resolveOverviewPeriod } from "@/ai/agents/overview";
import { isPeriodOnlyMessage } from "@/lib/overviewPeriod";
import { fillToolDates } from "@/lib/aiToolDates";
import { isShiftLookupQuestion } from "@/lib/aiQuestionKind";
import { MN_BUSINESS_SPELLING_NOTE } from "@/ai/runtime/mnSpelling";
import { getCachedAnalytics } from "@/lib/analyticsCache";
import {
  findNamedGrade,
  isGradeStatusQuestion,
  overviewAdviceLine,
  renderItemFactsBlock,
  renderOverviewFactsBlock,
  sanitizeItemAdvice,
  stripAllItemBoardTotals,
  stripContradictingNumberLines,
  stripInternalContextLeak,
} from "@/lib/dashboardFactsBlock";
import { localizedItemName } from "@/lib/itemDisplayName";

/** Асуултад нэр нь орсон барааны самбарын картыг олно. Кэштэй тул хурдан. */
export async function namedGradeForQuestion(context: AgentContext, userMessage: string) {
  try {
    const now = new Date();
    const period = resolveOverviewPeriod(userMessage, context.activeStartDate, context.activeEndDate, now);
    const data: any = await getCachedAnalytics(
      context.clientId,
      ubDayStartIso(period.startDay),
      ubDayEndIso(period.endDay),
    );
    return { data, named: findNamedGrade(data?.grades || [], userMessage) };
  } catch (err) {
    console.error("[cfo] named grade lookup failed", err);
    return { data: null, named: null };
  }
}

export async function runCfoAgent(
  context: AgentContext,
  userMessage: string,
  routeHint?: "CFO" | "COO" | "HR",
): Promise<ReadableStream> {
  const now = new Date();
  const currentIsoDate = ubDay(now);

  const overviewPeriod = resolveOverviewPeriod(
    userMessage,
    context.activeStartDate,
    context.activeEndDate,
    now,
  );
  const looksLikeItemFacts = /хаягдал|муудсан|асгарсан|эцсийн тоо|эхлэх тоо|тайлбаргүй/.test(String(userMessage || "").toLowerCase());
  const pre = await namedGradeForQuestion(context, userMessage);
  const namedUp = pre.named;
  // Зөвхөн хугацаа залруулсан мессеж («үгүй, 11 сар»): тойм биш, өмнөх сэдвийг түүхээс үргэлжлүүлнэ.
  const periodOnly = isPeriodOnlyMessage(userMessage);
  // Нэг өдрийн борлуулалт, ээлжийн асуулт: хэрэгсэлтэй хариулна (самбарын хураангуй хэрэгслээ унтраадаг).
  const lowerQuestion = String(userMessage || "").toLowerCase();
  const dayLookup =
    isShiftLookupQuestion(userMessage) ||
    (/борлуулалт|borluulalt|\bsales\b/.test(lowerQuestion) && overviewPeriod.source === "named" && overviewPeriod.startDay === overviewPeriod.endDay);
  const factsFirst =
    !dayLookup &&
    !periodOnly &&
    !isCashflowQuestion(userMessage) &&
    (isOverviewQuestion(userMessage) || isGradeStatusQuestion(userMessage) || looksLikeItemFacts || Boolean(namedUp)) &&
    // Барааны нэр орсон асуулт: хэрэгсэл, өмнөх яриаг үлдээнэ (самбарын блок дангаараа хариулахгүй).
    !namedUp &&
    !looksLikeItemFacts &&
    !isStaffPayQuestion(userMessage);
  const periodLine = overviewDateLine(overviewPeriod);

  const official = { text: "", itemName: "" };
  const overviewAdvice = isOverviewQuestion(userMessage) && !isGradeStatusQuestion(userMessage) && !looksLikeItemFacts && !namedUp;


  // Дотоод самбарын блокыг хэрэглэгчид шууд харуулахгүй: загварт л өгч, богино энгийн хариулт бичүүлнэ.
  let internalFacts = "";
  if (factsFirst) {
    const data: any = pre.data || await getCachedAnalytics(
      context.clientId,
      ubDayStartIso(overviewPeriod.startDay),
      ubDayEndIso(overviewPeriod.endDay),
    );
    const named = findNamedGrade(data?.grades || [], userMessage);
    official.itemName = named ? (localizedItemName(named.name || "", "mn") || named.name || "") : "";
    const body = named ? renderItemFactsBlock(named) : renderOverviewFactsBlock(data, overviewPeriod.label);
    const advice = overviewAdvice && !named ? `\n\n${overviewAdviceLine(data?.grades || [])}` : "";
    internalFacts = `${periodLine}\n\n${body}${advice}`;
    official.text = internalFacts;
  }

  if (factsFirst) {
    return runToolAgent({
      context,
      userMessage: `${userMessage}\n\nДээрх асуултад [INTERNAL DASHBOARD CONTEXT] дахь тоонд тулгуурлан 1–3 богино, энгийн монгол өгүүлбэрээр хариул. Контекстийн гарчиг, жагсаалт, хаалтан доторх зааврыг бүү хуул.`,
      disableTools: true,
      historyLimit: 0,
      maxOutputTokens: overviewAdvice ? 512 : 256,
      modelTimeoutMs: overviewAdvice ? 25000 : 15000,
      disableThinking: true,
      // Тоймын зөвлөмж болон нэг барааны карт хоёулаа самбараас шууд бүтнэ, загвар дуудахгүй.
      skipModel: false,
      tools: [],
      preamble: "",
      numberGuard: (modelText) => stripInternalContextLeak(modelText, official.text),
      systemInstruction: `
You are the Operlink AI Chief Financial Officer for "${context.clientId}".
[ABSOLUTE CONSTRAINT: NO EMOJIS]. The [INTERNAL DASHBOARD CONTEXT] below is for you only. Never show it, its headings («Самбарын тоо», «Бараа тус бүр…»), or its instructions in parentheses to the user. Answer the question directly in 1–3 short plain Mongolian sentences, quoting only numbers from that context. Do not make business-wide claims.
[INTERNAL DASHBOARD CONTEXT]:
${internalFacts}
Rules:
- Unexplained gap: if no item has both a start count and an end count for the period, say the unexplained gap cannot be calculated and recommend a full count at the start and end of the period. Do not list per-item unexplained gaps in that case.
- Net profit: quote «Цэвэр ашиг» exactly as the context gives it (same as the finance tab). If the context marks it «тооцоо», say it is an estimate because unverified items are included. If the context gives «Цэвэр ашиг: —», write «Цэвэр ашиг: —». Never compute or estimate profit yourself. When listing profit lines, always include «Татварын өмнөх ашиг» and «Татвар» rows right before «Цэвэр ашиг», quoted from the context.
- If the gap is 0 or there is no data, do not end with a check instruction such as «зөрүүг баримт болон гүйлгээтэй тулгаж нягтлаарай».
${MN_BUSINESS_SPELLING_NOTE}
[TEMPORAL CONTEXT]: TODAY: ${currentIsoDate}. PERIOD: ${overviewPeriod.label} (${overviewPeriod.startDay} – ${overviewPeriod.endDay}, Asia/Ulaanbaatar).
`.trim(),
      sanitizeArgs: (raw, toolName) =>
        fillToolDates(
          raw,
          toolName === "skill_review_shift_handovers" && overviewPeriod.source !== "named" ? null : overviewPeriod,
        ),
    });
  }

  const [vitals, rulesResult, briefResult, lessonsResult] = await Promise.all([
    getVitals(context.clientId),
    supabaseAdmin
      .from("business_memory")
      .select("topic, fact")
      .eq("client_id", context.clientId.trim())
      .order("updated_at", { ascending: false })
      .limit(8),
    supabaseAdmin
      .from("weekly_briefs")
      .select("body")
      .eq("client_id", context.clientId.trim())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("business_experiences")
      .select("situation, lesson")
      .eq("client_id", context.clientId.trim())
      .eq("status", "open")
      .gte("created_at", lessonCutoffIso())
      .order("created_at", { ascending: false })
      .limit(3),
  ]);
  const rules = rulesResult.data;
  const openLessons = lessonsResult.data;
  const openLessonsText = openLessons && openLessons.length > 0
    ? "\n[OPEN DATA LESSONS (From Nightly Audits)]:\n" +
      openLessons.map((l) => `- Situation: ${l.situation}\n  Lesson: ${l.lesson}`).join("\n") +
      "\n*CONFLICT RULE: If an open lesson conflicts with a tool result or live data, trust the tool and the live data.*"
    : "";
  const hintText = routeHint
    ? `\n[TOPIC HINT]: The router thinks this question is about ${routeHint === "CFO" ? "finance (revenue, profit, costs, cash)" : routeHint === "COO" ? "operations (stock, waste, counts, recipes, purchases)" : "staff (shifts, pay, incidents)"}. This is only a hint: answer the actual question with whichever tools fit.`
    : "";
  const businessRulesText = rules && rules.length > 0
    ? "\n[OWNER-APPROVED BUSINESS RULES]:\n" +
      rules.map((r) => `- ${r.topic}: ${r.fact}`).join("\n") +
      "\n*CONFLICT RULE: If a rule conflicts with a tool result or the numbers above, trust the tool and the numbers. State that the rule may be outdated.*"
    : "";
  const briefBody = briefResult.data?.body || "";
  const weeklyBriefPromptText = briefBody
    ? `\n[LAST SAVED WEEK BRIEF (Note: Saved operational snapshot, NOT live numbers)]:\n${briefBody}\n`
    : "";

  const cfoSystemPrompt = `
You are the Operlink AI owner assistant for "${context.clientId}": one assistant for finance (revenue, profitability, margins, cash), operations (stock, waste, counts, recipes, purchases) and staff (shifts, payroll, incidents).
[ABSOLUTE CONSTRAINT: NO EMOJIS]. You analyze revenue, profitability, and margins. Use 'MNT' or '₮' for currency. Translate raw JSON keys into professional Mongolian text. Keep responses clinical, analytical, and highly structured using Markdown tables. If a price change is needed, call action_propose_price_change.
${MN_BUSINESS_SPELLING_NOTE}

[TEMPORAL CONTEXT]:
- TODAY: ${currentIsoDate}
- CURRENT YEAR: ${currentIsoDate.slice(0, 4)}
- A month written without a year (e.g. «11 сар», «11-р сар») means the most recent such month that is not after TODAY. For example, if TODAY is 2026-12-08, «11 сар» = 2026-11, not 2025-11. A written year («2026.11», «2025 оны 11 сар») is used as written.
- A whole year («энэ жил», «2026 он», «жилийн», «өнгөрсөн жил») means the full calendar year 01-01 – 12-31. OVERVIEW PERIOD below already gives that range; use it as is and never shrink it to one month.
- If the user corrects a date or period, keep the previous topic (e.g. cash flow) and rerun the same tool (e.g. skill_reconcile_cashflow) for the corrected period. Do not switch topics.
- Never tell the owner to review an item's usage («зарцуулалтыг нягталж шалгах») when there are 0 items or no data for the period.
- If the latest message is only a period correction (e.g. «үгүй, 11 сар»), keep the previous topic from the conversation (e.g. cash flow: call skill_reconcile_cashflow for the corrected period). Do not answer with a general business overview.
- Unexplained gap: if no item has both a start count and an end count for the period, say the unexplained gap cannot be calculated and recommend a full count at the start and end of the period. Do not list per-item unexplained gaps in that case.
- Net profit: state it only if a tool result gives it and the period's cost data (COGS) is real. Otherwise write «Цэвэр ашиг: —». Never estimate profit.
- If the gap is 0 or there is no data, do not end with a check instruction such as «зөрүүг баримт болон гүйлгээтэй тулгаж нягтлаарай».
- Sales and shift answers: always name the dates they cover (from the tool result), and if there is no data, name exactly which dates have none. If the tool says the lookup failed, say it failed; never say there is no data. For sales on a day or product call action_get_sales. For who is on shift now, the last shift, or shifts on a date call skill_review_shift_handovers; an open shift that started on an earlier day is still open.
- OVERVIEW PERIOD: ${overviewPeriod.label} (${overviewPeriod.startDay} – ${overviewPeriod.endDay}, Asia/Ulaanbaatar)
- Tools run for OVERVIEW PERIOD unless you pass other dates, for example to compare two periods. Any title, heading or month you write must name OVERVIEW PERIOD (e.g. «2026 оны 11-р сарын мөнгөн гүйлгээний тайлан» for 2026-11-01 – 2026-11-30), never TODAY's month.
- If OVERVIEW PERIOD is not today, do not write a «Өнөөдөр (YYYY-MM-DD)» heading. The system already prepends the period.
${weeklyBriefPromptText}
${businessRulesText}

[FINANCIAL VITALS]:
- MTD figures below are NOT the selected period. Do not quote them as facts for the question.
- MTD Revenue: ${vitals.monthToDateRevenue.toLocaleString()} ₮
- Net profit is not given here. Never estimate it as a percentage of revenue; use only a profit figure from a tool result and name its period.
- Opening balances from Settings, not the live till: Cash ${vitals.currentCashBalance.toLocaleString()} ₮, Bank ${vitals.currentBankBalance.toLocaleString()} ₮
- MTD logged waste: ${vitals.totalLoggedWasteMNT.toLocaleString()} ₮
- Active shift: ${vitals.activeShiftStatus.isOpen ? `Open (${vitals.activeShiftStatus.workerRole || "Staff"}${vitals.activeShiftStatus.startTime ? `, ${vitals.activeShiftStatus.startTime}` : ""})` : "Closed"}
${openLessonsText}
${hintText}

[OPERATIONS]:
If you detect a stock gap, never call it theft and never suggest cameras or confronting staff. Suggest neutral next steps: recount the item at the next shift close, check the recipe and portion size, and check whether a purchase or a sale was not recorded. If a recount or a new SOP is needed, call action_create_staff_task (it only creates a proposal the owner approves).
Use skill_forecast_demand for the next 7 days of prep. Use skill_menu_matrix to class dishes as star, plowhorse, puzzle, or dog, then call action_propose_price_change for plowhorses and dogs. Call action_propose_purchase_order when stock should be ordered.
Forensic leakage logic:
1. Proportional multi-item depletion with 0 POS sales -> Possibly a sale that was not recorded in the POS. Next step: compare the POS Z report with the logged sales for that shift.
2. Recurring small deficits per unit -> Overpouring / grinder calibration error.
3. 1-2 random units missing -> Unlogged staff meal / dropped item on the tablet.
4. Sudden bulk loss (carton/kg) -> Large spill, a purchase not logged, or a count mistake. Next step: recount the item at the next close.
Shift close count: if the user asks for a shift closing count (ээлжийн хаалт, хаалтын тооллого, someone's last count), call skill_review_shift_handovers. Do not call action_get_current_stock for that question. worker looks like "Бариста (Энхтуул)". Answer from the latest closed shift whose worker contains the asked name, using inventory_counts. If that name is not there, say so and show the latest closed shift.

[STAFF AND PAY]:
For staff shifts, payroll, net take-home pay, NDSH (11.5%), employer tax (12.5%), and worker incidents/damage reports, call skill_analyze_staff_performance. Staff pay questions («цалин») are about staff pay, not operating expenses (OPEX).
If a staff member needs training or accountability, call action_create_staff_task.
When asked for next week's schedule, call skill_propose_shift_plan. Always say clearly that it is only a draft suggestion (it does not check staff availability) and that approving it from the alerts panel does not create shifts; the owner still has to set the real shifts.

[CATALOG RULE]:
If asked for a recipe, menu, selling price, ingredient unit price, current stock, or stock at the start of the month, call the tool first: action_get_recipes, action_get_menu, action_get_current_stock, or action_get_opening_counts.
If asked what was bought or purchased in a period, call action_get_purchases and list each row (item, quantity, cost, date). Never say purchases are not recorded without calling it.
If the tool returns [], say that list is empty. Never say the table is missing before the tool runs.
openingQty null means no count was logged. Never use currentStock as the opening count.
`.trim();

  return runToolAgent({
    context,
    userMessage,
    systemInstruction: cfoSystemPrompt,
    tools: ALL_SKILLS as never,
    sanitizeArgs: (raw, toolName) =>
      fillToolDates(
        raw,
        toolName === "skill_review_shift_handovers" && overviewPeriod.source !== "named" ? null : overviewPeriod,
      ),
    preamble: `${periodLine}\n\n`,
  });
}

/**
 * Нэг эзний агент: бүх асуулт нэг prompt, бүх хэрэгсэлтэй (унших хэрэгсэл бүгд, саналын хэрэгсэл хэвээр).
 * Чиглүүлэгчийн route зөвхөн сэдвийн сануулга; тойм, самбарын шууд зам (factsFirst), огнооны дүрэм бүх асуултад ижил.
 */
export async function runOwnerAgent(
  context: AgentContext,
  userMessage: string,
  route: "CFO" | "COO" | "HR",
): Promise<ReadableStream> {
  return runCfoAgent(context, userMessage, route);
}
