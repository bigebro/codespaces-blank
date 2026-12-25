import { FunctionDeclaration } from "@/lib/ai/genai";
import { financeDefs } from "./domains/finance.tools";
import { operationsDefs } from "./domains/operations.tools";
import { hrDefs } from "./domains/hr.tools";
import { memoryDefs } from "./domains/memory.tools";

// Deduplicate helper based on tool name
function deduplicateTools(...toolArrays: FunctionDeclaration[][]): FunctionDeclaration[] {
  const map = new Map<string, FunctionDeclaration>();
  toolArrays.forEach((arr) => {
    arr.forEach((tool) => {
      if (!map.has(tool.name)) {
        map.set(tool.name, tool);
      }
    });
  });
  return Array.from(map.values());
}

/**
 * THE SUBCONSCIOUS: The master repository of all skills in the platform.
 */
export const ALL_SKILLS: FunctionDeclaration[] = deduplicateTools(
  financeDefs,
  operationsDefs,
  hrDefs,
  memoryDefs
);

/**
 * CONSCIOUS AGENT SUBSETS:
 * Agent-specific slices preventing context window bloat and routing hallucinations.
 */

// Борлуулалт, ээлжийн хэрэгсэл эзний бүх агентад (CFO, COO, HR) хүрнэ.
const salesLookupDefs = financeDefs.filter((tool) => tool.name === "action_get_sales");
const shiftLookupDefs = operationsDefs.filter((tool) => tool.name === "skill_review_shift_handovers");

// CFO: Finance domain + Memory capabilities
export const cfoSkills: FunctionDeclaration[] = deduplicateTools(
  financeDefs,
  shiftLookupDefs,
  memoryDefs
);

// COO: Operations domain + Memory capabilities
export const cooSkills: FunctionDeclaration[] = deduplicateTools(
  operationsDefs,
  salesLookupDefs,
  memoryDefs
);

// HR: HR domain + Memory capabilities
export const hrSkills: FunctionDeclaration[] = deduplicateTools(
  hrDefs,
  salesLookupDefs,
  shiftLookupDefs,
  memoryDefs
);