import { after } from "next/server";
import { AgentContext } from "@/types/agent.types";
import { namedGradeForQuestion, runOwnerAgent } from "./cfo.agent";
import { geminiApiKey, getGenAI } from "@/lib/ai/genai";
import { MODELS } from "@/lib/ai/models";
import { subscriptionBlockMessage } from "@/lib/subscription";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { recordChatMessage } from "@/ai/memory/thread.manager";
import { isOverviewQuestion } from "./overview";
import { isPeriodOnlyMessage, resolveOverviewPeriod } from "@/lib/overviewPeriod";
import { buildOpexAnswer, isOpexAnswer, isOpexDetailRequest, isOpexQuestion, periodFromOpexAnswer } from "@/lib/opexAnswer";
import { buildGapAnswer, isUnexplainedGapQuestion } from "@/lib/gapAnswer";
import { buildFinanceSummaryAnswer, isFinanceSummaryAnswer, isFinanceSummaryQuestion } from "@/lib/financeSummaryAnswer";
import type { OverviewPeriod } from "@/lib/overviewPeriod";
import { isGradeStatusQuestion } from "@/lib/dashboardFactsBlock";
import { isShiftLookupQuestion, isStaffPayQuestion } from "@/lib/aiQuestionKind";
import { MN_BUSINESS_SPELLING_NOTE, createSpellingFixer } from "@/ai/runtime/mnSpelling";

interface RouterDecision {
  route: "CFO" | "COO" | "HR" | "GENERAL";
}

const ROUTER_PROMPT = `
You are the Operlink AI Intent Router for a restaurant system.
Classify the user's message into EXACTLY one of four specialist categories:

1. 'CFO': Questions about revenue, P&L, profit, margins, cash/bank balance, pricing, or taxes.
2. 'COO': Questions about waste, missing items, inventory stock, procurement, recipes, prep, or menu engineering.
3. 'HR': Questions about staff hours, payroll, NDSH, shift plans, or worker incidents.
4. 'GENERAL': Greetings, small talk, or ambiguous requests that are not clearly CFO, COO, or HR.

Return STRICTLY a JSON object:
{ "route": "CFO" | "COO" | "HR" | "GENERAL" }
`.trim();

const CFO_WORDS = ["орлого", "ашиг", "үнийн", "үнэ", "касс", "банк", "татвар", "маржин", "мөнгө", "санхүү", "revenue", "profit", "cash", "price", "pricing", "борлуулалт", "худалдан авалт", "худалдаж ав", "татан авалт"];
const COO_WORDS = ["хаягдал", "нөөц", "жор", "цэс", "захиалга", "бэлтгэл", "хулгай", "stock", "inventory", "waste", "recipe", "menu", "орц", "тооллого", "тоолсон", "count", "үлдэгдэл"];
const HR_WORDS = ["цалин", "ээлж", "ндш", "ажилтан", "payroll", "shift", "staff", "цагийн"];

const COUNT_WORDS = ["тооллого", "тоолсон", "count", "үлдэгдэл"];
const DEPARTMENT_ONLY: Record<string, RouterDecision["route"]> = {
  "нөөц": "COO",
  coo: "COO",
  inventory: "COO",
  stock: "COO",
  "санхүү": "CFO",
  cfo: "CFO",
  finance: "CFO",
  "цалин": "HR",
  hr: "HR",
  payroll: "HR",
};

const ITEM_STATUS_ASK = /хаягдал|муудсан|асгарсан|алдаа|туршилт|тайлбаргүй|зөрүү|яаж байна|хэр байна|ямар байна|байдал|хэд вэ|хэд байна/;

function wordHits(text: string, words: string[]) {
  return words.reduce((n, word) => n + (text.includes(word) ? 1 : 0), 0);
}

function routeScores(text: string) {
  return {
    CFO: wordHits(text, CFO_WORDS),
    COO: wordHits(text, COO_WORDS),
    HR: wordHits(text, HR_WORDS),
  };
}

/** Count questions and shift closes stay with the COO even if a payroll word is also present. */
function forcesCoo(text: string) {
  return COUNT_WORDS.some((word) => text.includes(word)) || (text.includes("ээлж") && text.includes("хаалт"));
}

function departmentOnly(text: string): RouterDecision["route"] | null {
  return DEPARTMENT_ONLY[text.trim().toLowerCase()] || null;
}

/** Skip a model call when one department is clearly named. */
export function fastRoute(userText: string): RouterDecision["route"] | null {
  const text = userText.trim().toLowerCase();
  if (!text) return "GENERAL";
  if (/^(hi|hello|hey|thanks|thank you|сайн уу|сайн байна уу|сайн байцгаана уу|баярлалаа|sain uu|sain baina uu|bayarlalaa)[\s!.,?]*$/.test(text)) {
    return "GENERAL";
  }
  // Ажилчдын цалингийн асуулт тойм биш («Ажилчдын цалин хэр байна?»): цалингийн хэрэгсэлтэй зам руу.
  if (isStaffPayQuestion(text)) return "HR";
  if (isOverviewQuestion(text) || isGradeStatusQuestion(text)) return "CFO";
  if (forcesCoo(text)) return "COO";
  const scores = routeScores(text);
  const ranked = (Object.entries(scores) as [RouterDecision["route"], number][]).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] > 0 && ranked[0][1] > ranked[1][1]) return ranked[0][0];
  // Ерөнхий «бизнес ямар байна» асуулт: өгөгдөл унших CFO руу явуулна (GENERAL биш).
  if (ranked[0][1] === 0 && isOverviewQuestion(text)) return "CFO";
  return null;
}

/** Classifier failed: most keyword hits, otherwise COO. Never a dead-end error. */
export function keywordFallback(userText: string): RouterDecision["route"] {
  const text = userText.trim().toLowerCase();
  if (forcesCoo(text)) return "COO";
  const only = departmentOnly(text);
  if (only) return only;
  const scores = routeScores(text);
  const best = Math.max(scores.CFO, scores.COO, scores.HR);
  if (best === 0) return "COO";
  if (scores.COO === best) return "COO";
  if (scores.HR === best) return "HR";
  return "CFO";
}

async function withPreviousQuestion(clientId: string, text: string) {
  if (!departmentOnly(text)) return text;
  const { data } = await supabaseAdmin
    .from("ai_chat_messages")
    .select("content")
    .eq("client_id", clientId)
    .eq("role", "owner")
    .order("created_at", { ascending: false })
    .limit(8);
  const previous = (data || [])
    .map((row) => String(row.content || "").trim())
    .find((content) => content && !departmentOnly(content));
  if (!previous) return text.trim();
  return `${previous}\n${text.trim()}`;
}

function textStream(text: string): ReadableStream {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(text));
      controller.close();
    },
  });
}

async function classifyIntent(userText: string): Promise<RouterDecision["route"] | null> {
  if (!geminiApiKey()) return null;
  const ai = getGenAI();
  const response = await ai.models.generateContent({
    model: MODELS.flash,
    contents: userText,
    config: {
      systemInstruction: ROUTER_PROMPT,
      temperature: 0,
      responseMimeType: "application/json",
      maxOutputTokens: 32,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });
  const parsed = JSON.parse((response.text || "").trim()) as RouterDecision;
  if (["CFO", "COO", "HR", "GENERAL"].includes(parsed.route)) return parsed.route;
  return null;
}

async function runGeneralBranch(userText: string): Promise<ReadableStream> {
  if (!geminiApiKey()) {
    return textStream("AI тохиргоо дутуу байна. GEMINI_API_KEY шалгана уу.");
  }
  const ai = getGenAI();
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        const stream = await ai.models.generateContentStream({
          model: MODELS.flash,
          contents: userText,
          config: {
            systemInstruction: `
You are Operlink, a restaurant operating assistant. Answer in Mongolian.
If the user is greeting you, greet them back in one sentence and ask what they want to look at: санхүү, нөөц, эсвэл цалин.
If the request is unclear, do not guess a department. Ask one clarifying question.
No emojis.
${MN_BUSINESS_SPELLING_NOTE}
`.trim(),
            temperature: 0.2,
            thinkingConfig: { thinkingBudget: 0 },
          },
        });
        let wrote = false;
        const spelling = createSpellingFixer();
        for await (const chunk of stream) {
          if (!chunk.text) continue;
          wrote = true;
          const fixed = spelling.push(chunk.text);
          if (fixed) controller.enqueue(encoder.encode(fixed));
        }
        const tail = spelling.flush();
        if (tail) controller.enqueue(encoder.encode(tail));
        if (!wrote) {
          controller.enqueue(encoder.encode("Юу гэж туслах вэ: санхүү, нөөц, эсвэл цалин?"));
        }
      } catch (err) {
        console.error("[general]", err);
        controller.enqueue(encoder.encode("Хариулт боловсруулахад түр саатал гарлаа. Та асуултаа дахин илгээнэ үү."));
      } finally {
        controller.close();
      }
    },
  });
}


/** OPEX асуулт, OPEX хариултын дараах дэлгэрэнгүй асуулт, эсвэл зөвхөн хугацааны залруулга («үгүй, 11 сар»). */
async function opexTurn(
  clientId: string,
  text: string,
): Promise<{ detail: boolean; prevPeriod: OverviewPeriod | null } | null> {
  const explicit = isOpexQuestion(text);
  const periodOnly = isPeriodOnlyMessage(text);
  const detailAsk = isOpexDetailRequest(text);
  if (!explicit && !periodOnly && !detailAsk) return null;
  if (explicit && !detailAsk) return { detail: false, prevPeriod: null };
  const { data } = await supabaseAdmin
    .from("ai_chat_messages")
    .select("role, content")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(8);
  const rows = (data || []).map((row) => ({ role: String(row.role), content: String(row.content || "").trim() }));
  const lastAi = rows.find((row) => row.role === "ai")?.content || "";
  if (explicit || (detailAsk && isOpexAnswer(lastAi))) {
    return { detail: detailAsk, prevPeriod: explicit ? null : periodFromOpexAnswer(lastAi) };
  }
  if (!periodOnly) return null;
  const previous = rows.find((row) => row.role === "owner" && row.content && !isPeriodOnlyMessage(row.content));
  return previous && isOpexQuestion(previous.content) ? { detail: false, prevPeriod: null } : null;
}

/** Санхүүгийн хураангуй асуулт, эсвэл түүний дараах зөвхөн хугацааны залруулга («үгүй, 12 сар»). */
async function isFinanceSummaryTurn(clientId: string, text: string): Promise<boolean> {
  if (isFinanceSummaryQuestion(text)) return true;
  if (!isPeriodOnlyMessage(text)) return false;
  const { data } = await supabaseAdmin
    .from("ai_chat_messages")
    .select("role, content")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(8);
  const rows = (data || []).map((row) => ({ role: String(row.role), content: String(row.content || "").trim() }));
  const lastAi = rows.find((row) => row.role === "ai")?.content || "";
  if (isFinanceSummaryAnswer(lastAi)) return true;
  const previous = rows.find((row) => row.role === "owner" && row.content && !isPeriodOnlyMessage(row.content));
  return previous ? isFinanceSummaryQuestion(previous.content) : false;
}

export async function routeAiRequest(
  context: AgentContext,
  payload: { text: string }
): Promise<ReadableStream> {
  if (context.userRole !== "owner" && context.userRole !== "manager") {
    throw new Error("Worker Kiosk routing handled by fast transaction parser");
  }

  const blocked = await subscriptionBlockMessage(context.clientId);
  if (blocked) return textStream(blocked);

  if (!departmentOnly(payload.text)) {
    after(() => recordChatMessage(context.clientId, "owner", payload.text).catch(console.error));
  }

  // OPEX асуулт ба түүний дэлгэрэнгүй асуулт: самбарын бодит мөрүүдээс шууд хариулна (LLM-д тоо зохиолгохгүй).
  const opex = await opexTurn(context.clientId, payload.text);
  if (opex) {
    const named = resolveOverviewPeriod(payload.text, context.activeStartDate, context.activeEndDate, new Date());
    const period = opex.prevPeriod && named.source !== "named" ? opex.prevPeriod : named;
    const answer = await buildOpexAnswer(context.clientId, period, opex.detail);
    after(() => recordChatMessage(context.clientId, "ai", answer).catch(console.error));
    return textStream(answer);
  }

  // «Тайлбаргүй зөрүү» ерөнхий асуулт: самбарын хоёр эх сурвалжаас шууд хариулна (0 ₮ гэж таамаглахгүй).
  if (isUnexplainedGapQuestion(payload.text)) {
    const period = resolveOverviewPeriod(payload.text, context.activeStartDate, context.activeEndDate, new Date());
    const answer = await buildGapAnswer(context.clientId, period, payload.text);
    if (answer) {
      after(() => recordChatMessage(context.clientId, "ai", answer).catch(console.error));
      return textStream(answer);
    }
  }

  // Санхүүгийн хураангуй: самбарын financial_ladder-аас шууд хариулна (тоймын замаар «Цэвэр ашиг: —» гэж бичихгүй).
  if (await isFinanceSummaryTurn(context.clientId, payload.text)) {
    const period = resolveOverviewPeriod(payload.text, context.activeStartDate, context.activeEndDate, new Date());
    const answer = await buildFinanceSummaryAnswer(context.clientId, period);
    after(() => recordChatMessage(context.clientId, "ai", answer).catch(console.error));
    return textStream(answer);
  }

  // Зөвхөн хугацаа залруулсан мессеж («үгүй, 11 сар»): санхүүгийн өмнөх сэдвийг үргэлжлүүлэх CFO руу.
  let route: RouterDecision["route"] | null = isPeriodOnlyMessage(payload.text) ? "CFO" : fastRoute(payload.text);
  if (!route) {
    try {
      route = await classifyIntent(payload.text);
    } catch (err) {
      console.error("Intent router failed:", err);
      route = null;
    }
    if (!route) route = keywordFallback(payload.text);
  }

  // Барааны нэр + төлөв/хаягдлын асуулт: самбарын картын тоогоор CFO хариулна (COO-ийн хэрэгсэл өөр тоо гаргаж болно).
  if (route !== "HR" && route !== "CFO" && !forcesCoo(payload.text.toLowerCase()) && ITEM_STATUS_ASK.test(payload.text.toLowerCase())) {
    const found = await namedGradeForQuestion(context, payload.text);
    if (found.named) route = "CFO";
  }

  const agentText = await withPreviousQuestion(context.clientId, payload.text);
  console.log(`[ROUTER] Intent classified as: '${route}'`);

  // Ерөнхий хариултад хэрэгсэл, өмнөх яриа байхгүй: зөвхөн мэндчилгээ тийшээ явна («тэгвэл өчигдөр?» явахгүй).
  if (route === "GENERAL" && fastRoute(payload.text) !== "GENERAL") {
    route = isShiftLookupQuestion(payload.text) ? "HR" : "CFO";
  }

  // Нэг эзний агент бүх унших хэрэгсэлтэй: CFO/COO/HR хуваалт асуултыг хэрэгсэлгүй үлдээхгүй.
  if (route === "GENERAL") return runGeneralBranch(agentText);
  return runOwnerAgent(context, agentText, route === "COO" || route === "HR" ? route : "CFO");
}
