import { ubDay, ubDayEndIso, ubDayStartIso } from "@/lib/ubDate";
import { resolveOverviewPeriod, wholeYearFromMessage } from "@/lib/overviewPeriod";
import { fillToolDates } from "@/lib/aiToolDates";
import { hrSkills } from "@/ai/tools/skills.network";
import { AgentContext } from "@/types/agent.types";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runToolAgent } from "@/ai/runtime/agentLoop";

function sanitizeDateWithYear(dateStr: string | undefined, fallbackDate: string, targetYear: string): string {
  if (!dateStr || typeof dateStr !== "string") return fallbackDate;
  const match = dateStr.match(/^(\d{4})(-\d{2}-\d{2}.*)$/);
  if (match && match[1] !== targetYear) return `${targetYear}${match[2]}`;
  return dateStr;
}

export async function runHrAgent(context: AgentContext, userMessage: string): Promise<ReadableStream> {
  const now = new Date();
  const currentIsoDate = ubDay(now); // Asia/Ulaanbaatar өдөр, UTC биш
  const wholeYear = wholeYearFromMessage(userMessage, now);
  const targetYear = context.activeStartDate
    ? context.activeStartDate.split("-")[0]
    : String(currentIsoDate.slice(0, 4));

  const { data: rules } = await supabaseAdmin
    .from("business_memory")
    .select("topic, fact")
    .eq("client_id", context.clientId.trim())
    .order("updated_at", { ascending: false })
    .limit(8);

  const businessRulesText = rules && rules.length > 0
    ? "\n[OWNER-APPROVED BUSINESS RULES]:\n" +
      rules.map((r) => `- ${r.topic}: ${r.fact}`).join("\n") +
      "\n*CONFLICT RULE: If a rule conflicts with a tool result or the numbers above, trust the tool and the numbers. State that the rule may be outdated.*"
    : "";

  const hrSystemPrompt = `
You are the Operlink AI Human Resources & Payroll Specialist for "${context.clientId}".
[ABSOLUTE CONSTRAINT: NO EMOJIS]. You analyze staff shifts, payroll, net take-home pay, NDSH (11.5%), employer tax (12.5%), and evaluate worker incidents/damage reports.
If a staff member needs training or accountability, call action_create_staff_task.
When asked for next week's schedule, call skill_propose_shift_plan. Always say clearly that it is only a draft suggestion (it does not check staff availability) and that approving it from the alerts panel does not create shifts; the owner still has to set the real shifts.
Answer in professional Mongolian.

- Sales and shift answers: always name the dates they cover (from the tool result), and if there is no data, name exactly which dates have none. If the tool says the lookup failed, say it failed; never say there is no data. For sales on a day or product call action_get_sales. For who is on shift now, the last shift, or shifts on a date call skill_review_shift_handovers; an open shift that started on an earlier day is still open.
[CONTEXT]:
- TODAY: ${currentIsoDate}
- CURRENT YEAR: ${targetYear}
${wholeYear ? `- REQUESTED PERIOD: ${wholeYear.label}. The owner asked for the whole calendar year; every tool runs for this full year.` : ""}
${businessRulesText}
`.trim();

  return runToolAgent({
    context,
    userMessage,
    systemInstruction: hrSystemPrompt,
    tools: hrSkills as never,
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
