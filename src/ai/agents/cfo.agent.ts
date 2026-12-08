import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { cfoSkills } from "@/ai/tools/skills.network";
import { getVitals } from "@/core/packages/pkg_vitals";
import { AgentContext } from "@/types/agent.types";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runToolAgent } from "@/ai/runtime/agentLoop";
import { isOverviewQuestion, overviewDateLine, resolveOverviewPeriod } from "@/ai/agents/overview";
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

export async function runCfoAgent(context: AgentContext, userMessage: string): Promise<ReadableStream> {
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
  const factsFirst = isOverviewQuestion(userMessage) || isGradeStatusQuestion(userMessage) || looksLikeItemFacts || Boolean(namedUp);
  const periodLine = overviewDateLine(overviewPeriod);

  const official = { text: "", itemName: "" };
  const overviewAdvice = isOverviewQuestion(userMessage) && !isGradeStatusQuestion(userMessage) && !looksLikeItemFacts && !namedUp;


  if (factsFirst) {
    return runToolAgent({
      context,
      userMessage: overviewAdvice
        ? `${userMessage}\n\nСамбарын тоо хэрэглэгчид аль хэдийн харагдана. Тоо бүү давта. Хамгийн ихдээ хоёр богино зөвлөмж бич.`
        : `${userMessage}\n\nСамбарын карт дээрх мөр, зөвлөмж хэрэглэгчид аль хэдийн харагдана. Тоо, бизнесийн өргөн мэдэгдэл бүү бич. Нэг богино өгүүлбэр, эсвэл хоосон.`,
      disableTools: true,
      historyLimit: 0,
      maxOutputTokens: overviewAdvice ? 512 : 256,
      modelTimeoutMs: overviewAdvice ? 25000 : 15000,
      disableThinking: true,
      // Тоймын зөвлөмж болон нэг барааны карт хоёулаа самбараас шууд бүтнэ, загвар дуудахгүй.
      skipModel: overviewAdvice || Boolean(namedUp),
      tools: [],
      preamble: "",
      numberGuard: (modelText) => {
        let cleaned = stripContradictingNumberLines(modelText, official.text, official.itemName);
        if (official.itemName) {
          cleaned = stripAllItemBoardTotals(cleaned);
          cleaned = sanitizeItemAdvice(cleaned);
        }
        return cleaned;
      },
      prepareLeadingText: async () => {
        const data: any = pre.data || await getCachedAnalytics(
          context.clientId,
          ubDayStartIso(overviewPeriod.startDay),
          ubDayEndIso(overviewPeriod.endDay),
        );
        const named = findNamedGrade(data?.grades || [], userMessage);
        official.itemName = named ? (localizedItemName(named.name || "", "mn") || named.name || "") : "";
        const body = named
          ? renderItemFactsBlock(named)
          : renderOverviewFactsBlock(data, overviewPeriod.label);
        official.text = `${periodLine}\n\n${body}`;
        if (overviewAdvice && !named) return `${official.text}\n\n${overviewAdviceLine(data?.grades || [])}`;
        return official.text;
      },
      systemInstruction: `
You are the Operlink AI Chief Financial Officer for "${context.clientId}".
[ABSOLUTE CONSTRAINT: NO EMOJIS]. The user already sees the period's dashboard numbers and (for a single item) the card's date line, purchase line, facts and hint steps above your reply. Do not repeat any figure, table, quantity, percent, money amount, date line, purchase line, or hint bullet. Do not make business-wide claims. For a single item, write at most one short Mongolian sentence with no numbers, or write nothing. For a business overview, write at most two short Mongolian advice sentences with no invented numbers. If you have nothing to add, write nothing.
${MN_BUSINESS_SPELLING_NOTE}
[TEMPORAL CONTEXT]: TODAY: ${currentIsoDate}. PERIOD: ${overviewPeriod.label} (${overviewPeriod.startDay} – ${overviewPeriod.endDay}, Asia/Ulaanbaatar).
`.trim(),
      sanitizeArgs: (raw) => ({
        ...raw,
        startDate: ubDayStartIso(overviewPeriod.startDay),
        endDate: ubDayEndIso(overviewPeriod.endDay),
      }),
    });
  }

  const [vitals, rulesResult, briefResult] = await Promise.all([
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
  ]);
  const rules = rulesResult.data;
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
You are the Operlink AI Chief Financial Officer for "${context.clientId}".
[ABSOLUTE CONSTRAINT: NO EMOJIS]. You analyze revenue, profitability, and margins. Use 'MNT' or '₮' for currency. Translate raw JSON keys into professional Mongolian text. Keep responses clinical, analytical, and highly structured using Markdown tables. If a price change is needed, call action_propose_price_change.
${MN_BUSINESS_SPELLING_NOTE}

[TEMPORAL CONTEXT]:
- TODAY: ${currentIsoDate}
- CURRENT YEAR: ${currentIsoDate.slice(0, 4)}
- A month written without a year (e.g. «11 сар», «11-р сар») means the most recent such month that is not after TODAY. For example, if TODAY is 2026-12-08, «11 сар» = 2026-11, not 2025-11. A written year («2026.11», «2025 оны 11 сар») is used as written.
- If the user corrects a date or period, keep the previous topic (e.g. cash flow) and rerun the same tool (e.g. skill_reconcile_cashflow) for the corrected period. Do not switch topics.
- Never tell the owner to review an item's usage («зарцуулалтыг нягталж шалгах») when there are 0 items or no data for the period.
- OVERVIEW PERIOD: ${overviewPeriod.label} (${overviewPeriod.startDay} – ${overviewPeriod.endDay}, Asia/Ulaanbaatar)
- If OVERVIEW PERIOD is not today, do not write a «Өнөөдөр (YYYY-MM-DD)» heading. The system already prepends the period.
${weeklyBriefPromptText}
${businessRulesText}

[FINANCIAL VITALS]:
- MTD figures below are NOT the selected period. Do not quote them as facts for the question.
- MTD Revenue: ${vitals.monthToDateRevenue.toLocaleString()} ₮
- Net profit is not given here. Never estimate it as a percentage of revenue; use only a profit figure from a tool result and name its period.
- Opening balances from Settings, not the live till: Cash ${vitals.currentCashBalance.toLocaleString()} ₮, Bank ${vitals.currentBankBalance.toLocaleString()} ₮

[CATALOG RULE]:
If asked for a recipe, menu, selling price, ingredient unit price, current stock, or stock at the start of the month, call the tool first: action_get_recipes, action_get_menu, action_get_current_stock, or action_get_opening_counts.
If the tool returns [], say that list is empty. Never say the table is missing before the tool runs.
openingQty null means no count was logged. Never use currentStock as the opening count.
`.trim();

  return runToolAgent({
    context,
    userMessage,
    systemInstruction: cfoSystemPrompt,
    tools: cfoSkills as never,
    sanitizeArgs: (raw) => ({
      ...raw,
      startDate: ubDayStartIso(overviewPeriod.startDay),
      endDate: ubDayEndIso(overviewPeriod.endDay),
    }),
    preamble: `${periodLine}\n\n`,
  });
}
