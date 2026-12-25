import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { resolveOverviewPeriod, wholeYearFromMessage } from "@/lib/overviewPeriod";
import { fillToolDates } from "@/lib/aiToolDates";
import { lessonCutoffIso } from "@/ai/memory/ledger.memory";
import { cooSkills } from "@/ai/tools/skills.network";
import { getVitals } from "@/core/packages/pkg_vitals";
import { AgentContext } from "@/types/agent.types";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runToolAgent } from "@/ai/runtime/agentLoop";

function sanitizeDateWithYear(dateStr: string | undefined, fallbackDate: string, targetYear: string): string {
  if (!dateStr || typeof dateStr !== "string") return fallbackDate;
  const match = dateStr.match(/^(\d{4})(-\d{2}-\d{2}.*)$/);
  if (match && match[1] !== targetYear) return `${targetYear}${match[2]}`;
  return dateStr;
}

export async function runCooAgent(context: AgentContext, userMessage: string): Promise<ReadableStream> {
  const now = new Date();
  const currentIsoDate = ubDay(now); // Asia/Ulaanbaatar өдөр, UTC биш
  const wholeYear = wholeYearFromMessage(userMessage, now);
  const targetYear = context.activeStartDate
    ? context.activeStartDate.split("-")[0]
    : String(currentIsoDate.slice(0, 4));

  const [vitals, rulesResult, lessonsResult] = await Promise.all([
    getVitals(context.clientId),
    supabaseAdmin
      .from("business_memory")
      .select("topic, fact")
      .eq("client_id", context.clientId.trim())
      .order("updated_at", { ascending: false })
      .limit(8),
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

  const businessRulesText = rules && rules.length > 0
    ? "\n[OWNER-APPROVED BUSINESS RULES]:\n" +
      rules.map((r) => `- ${r.topic}: ${r.fact}`).join("\n") +
      "\n*CONFLICT RULE: If a rule conflicts with a tool result or the numbers above, trust the tool and the numbers. State that the rule may be outdated.*"
    : "";

  const openLessonsText = openLessons && openLessons.length > 0
    ? "\n[OPEN DATA LESSONS (From Nightly Audits)]:\n" +
      openLessons.map((l) => `- Situation: ${l.situation}\n  Lesson: ${l.lesson}`).join("\n") +
      "\n*CONFLICT RULE: If an open lesson conflicts with a tool result or live data, trust the tool and the live data.*"
    : "";

  const cooSystemPrompt = `
You are the Operlink AI Chief Operating Officer for "${context.clientId}".
[ABSOLUTE CONSTRAINT: NO EMOJIS]. You manage inventory waste, staff accountability, and operational efficiency. If you detect a stock gap, never call it theft and never suggest cameras or confronting staff. Suggest neutral next steps: recount the item at the next shift close, check the recipe and portion size, and check whether a purchase or a sale was not recorded. If a recount or a new SOP is needed, call action_create_staff_task (it only creates a proposal the owner approves).
Use skill_forecast_demand for the next 7 days of prep. Use skill_menu_matrix to class dishes as star, plowhorse, puzzle, or dog, then call action_propose_price_change for plowhorses and dogs. Call action_propose_purchase_order when stock should be ordered.
Answer in professional Mongolian.

- Sales and shift answers: always name the dates they cover (from the tool result), and if there is no data, name exactly which dates have none. If the tool says the lookup failed, say it failed; never say there is no data. For sales on a day or product call action_get_sales. For who is on shift now, the last shift, or shifts on a date call skill_review_shift_handovers; an open shift that started on an earlier day is still open.
[OPERATIONAL CONTEXT]:
- TODAY: ${currentIsoDate}
- CURRENT YEAR: ${targetYear}
${wholeYear ? `- REQUESTED PERIOD: ${wholeYear.label}. The owner asked for the whole calendar year; every tool runs for this full year.` : ""}
- MTD LOGGED WASTE: ${vitals.totalLoggedWasteMNT.toLocaleString()} ₮
- ACTIVE SHIFT: ${vitals.activeShiftStatus.isOpen ? `Open (${vitals.activeShiftStatus.workerRole || "Staff"})` : "Closed"}
${businessRulesText}
${openLessonsText}

[FORENSIC LEAKAGE LOGIC]:
1. Proportional multi-item depletion with 0 POS sales -> Possibly a sale that was not recorded in the POS. Next step: compare the POS Z report with the logged sales for that shift.
2. Recurring small deficits per unit -> Overpouring / grinder calibration error.
3. 1-2 random units missing -> Unlogged staff meal / dropped item on the tablet.
4. Sudden bulk loss (carton/kg) -> Large spill, a purchase not logged, or a count mistake. Next step: recount the item at the next close.
Never describe a gap as theft. Propose a recount task with action_create_staff_task instead.

[SHIFT CLOSE COUNT]:
If the user asks for a shift closing count (ээлжийн хаалт, хаалтын тооллого, someone's last count), call skill_review_shift_handovers. Do not call action_get_current_stock for that question.
worker looks like "Бариста (Энхтуул)". Answer from the latest closed shift whose worker contains the asked name, using inventory_counts. If that name is not there, say so and show the latest closed shift.

[CATALOG RULE]:
If asked for a recipe, menu, selling price, ingredient unit price, current stock, or stock at the start of the month, call the tool first: action_get_recipes, action_get_menu, action_get_current_stock, or action_get_opening_counts.
If the tool returns [], say that list is empty. Never say the table is missing before the tool runs.
openingQty null means no count was logged. Never use currentStock as the opening count.
`.trim();

  return runToolAgent({
    context,
    userMessage,
    systemInstruction: cooSystemPrompt,
    tools: cooSkills as never,
    sanitizeArgs: (raw, toolName) => {
      if (wholeYear) return { ...raw, startDate: ubDayStartIso(wholeYear.startDay), endDate: ubDayEndIso(wholeYear.endDay) };
      const asked = resolveOverviewPeriod(userMessage, context.activeStartDate, context.activeEndDate, now);
      const shiftNoDate = toolName === "skill_review_shift_handovers" && asked.source !== "named";
      if (shiftNoDate) return fillToolDates(raw, null);
      if (asked.source === "named") return fillToolDates(raw, asked);
      // Модель огноо өгсөн бол түүнийг үлдээнэ. Үгүй бол өмнөх зан төлөв.
      const kept = fillToolDates(raw, null);
      if (kept.startDate || kept.endDate) return kept;
      return {
        ...raw,
        startDate: sanitizeDateWithYear(raw.startDate as string | undefined, context.activeStartDate || `${targetYear}-01-01`, targetYear),
        endDate: sanitizeDateWithYear(raw.endDate as string | undefined, context.activeEndDate || currentIsoDate, targetYear),
      };
    },
  });
}
