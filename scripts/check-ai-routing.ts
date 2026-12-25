// Run: JITI_ALIAS="{\"next/server\":\"$PWD/scripts/ai-mocks/next-server.ts\",\"@\":\"$PWD/src\"}" npx jiti scripts/check-ai-routing.ts
// Model, database and next/server `after` are mocked. No network.
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://stub.local";
process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
process.env.GEMINI_API_KEY = "stub-key";
const MOCKS = path.join(process.cwd(), "scripts/ai-mocks");
const origResolve = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (request: string, ...rest: any[]) {
  if (request === "next/server") return path.join(MOCKS, "next-server.ts");
  return origResolve.call(this, request, ...rest);
};

const RealDate = Date;
const NOW = new RealDate("2026-12-25T10:00:00+08:00").getTime();
class FakeDate extends RealDate {
  constructor(...args: any[]) {
    if (args.length === 0) super(NOW);
    else super(...(args as [any]));
  }
  static now() { return NOW; }
}
(globalThis as any).Date = FakeDate;

let failures = 0;
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log("ok   " + name); }
  catch (err) { failures += 1; console.log("FAIL " + name + ": " + (err instanceof Error ? err.message.split("\n").slice(0, 3).join(" | ") : String(err))); }
}

async function readAll(stream: ReadableStream) {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) { const { done, value } = await reader.read(); if (done) break; out += dec.decode(value, { stream: true }); }
  return out + dec.decode();
}

const ubDay = (iso: string) => new RealDate(new RealDate(iso).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);

async function main() {
  const { state } = await import(path.join(MOCKS, "state.ts"));
  const { installFetch } = await import(path.join(MOCKS, "fetch.ts"));
  installFetch();
  const router = await import("../src/ai/agents/router.agent");
  const loop = await import("../src/ai/runtime/agentLoop");
  const facts = await import("../src/lib/dashboardFactsBlock");
  const opex = await import("../src/lib/opexAnswer");
  const skills = await import("../src/ai/tools/skills.network");
  const allTools = skills.ALL_SKILLS.map((t: any) => t.name);

  const set = JSON.parse(readFileSync(path.join(process.cwd(), "scripts/ai-owner-questions.json"), "utf8"));
  const CID = "stub-cafe";
  const baseTables = () => ({
    profiles: [{ id: "p1", client_id: CID, full_name: "Болд", email: "bold@x.mn", role: "staff", salary_type: "hourly", base_rate: 6500 }],
    client_settings: [{ client_id: CID, initial_cash: 0, initial_bank: 0 }],
    ai_chat_messages: [] as any[],
  });
  const ctx = () => ({ clientId: CID, userId: "u1", userRole: "owner", workerName: "Owner", activeStartDate: set.dashboard.start, activeEndDate: set.dashboard.end });

  async function ask(text: string, script: any[], history: any[] = []) {
    state.tables = { ...baseTables(), ai_chat_messages: history };
    state.queries = [];
    state.modelCalls = [];
    state.classifyCalls = 0;
    state.script = [...script];
    const out = await readAll(await router.routeAiRequest(ctx() as any, { text }));
    return out;
  }

  console.log("# 28 owner questions");
  for (const item of set.questions) {
    await check(`${item.id} ${item.question}`, async () => {
      const history = item.previous
        ? [
            { client_id: CID, role: "owner", content: item.previous, created_at: "2026-12-25T01:00:00Z" },
            { client_id: CID, role: "ai", content: "2026-12-21: борлуулалт 20,000 ₮", created_at: "2026-12-25T01:00:01Z" },
          ]
        : [];
      const script = item.expectedTool ? [{ call: item.expectedTool, args: {} }, { text: "stub answer" }] : [];
      const out = await ask(item.question, script, history);
      const want = String(item.expectedRoute);
      if (want.startsWith("direct:")) {
        assert.equal(state.modelCalls.length, 0, "direct answer should not call the model");
        if (want.includes("OPEX")) assert.match(out, /OPEX/);
        if (want.includes("finance summary")) assert.match(out, /Цэвэр ашиг|ашиг/);
      } else {
        assert.ok(state.modelCalls.length >= 1, "owner agent was not called (general branch?)");
        const req = state.modelCalls[0];
        const offered: string[] = (req.config?.tools?.[0]?.functionDeclarations || []).map((t: any) => t.name);
        for (const name of allTools) assert.ok(offered.includes(name), `tool ${name} not offered`);
        if (item.expectedTool) assert.ok(offered.includes(item.expectedTool), `${item.expectedTool} not offered`);
        assert.match(String(req.config?.systemInstruction || ""), /one assistant for finance/, "not the single owner prompt");
        if (item.expectedTool) {
          // Resolved dates: the dates the tool reports back to the model (startDay/endDay in its result).
          const next = state.modelCalls[1];
          const responses = (next?.contents || []).flatMap((c: any) => c.parts || []).map((p: any) => p.functionResponse).filter(Boolean);
          const result = responses.find((r: any) => r.name === item.expectedTool)?.response?.result;
          assert.ok(result, `${item.expectedTool} result not returned to the model`);
          if (item.expectedDates) {
            // Tools that do not report dates: read them from their database queries.
            const asked = state.queries.map((q: any) => ["gte", "lte"].map((op) => q.filters.find((f: any) => f[0] === op)?.[2]));
            const got = result.startDay
              ? [result.startDay, result.endDay ?? "none"]
              : asked.filter(([a, b]: any) => a && b).map(([a, b]: any) => [ubDay(a), ubDay(b)]).find((d: any) => String(d) === String(item.expectedDates)) || ["none", "none"];
            assert.deepEqual(got, item.expectedDates, `dates ${got.join("..")}`);
          } else if (item.expectedTool === "skill_review_shift_handovers") {
            assert.ok(!result.startDay && !result.endDay, `shift lookup without a named day got ${result.startDay}..${result.endDay} (mode ${result.mode})`);
          }
        }
      }
      // Route hint: deterministic route, reported only.
      const fast = router.fastRoute(item.question);
      console.log(`     route hint: ${want.startsWith("direct:") ? want : fast ?? "classifier"}${state.classifyCalls ? " (classifier called)" : ""}`);
    });
  }

  console.log("# extra checks");
  await check("«Ажилчдын цалин хэр байна?» is not OPEX", async () => {
    assert.equal(opex.isOpexQuestion("Ажилчдын цалин хэр байна?"), false);
    const out = await ask("Ажилчдын цалин хэр байна?", [{ call: "skill_analyze_staff_performance", args: {} }, { text: "Цалин" }]);
    assert.ok(state.modelCalls.length >= 1, "went to a direct answer instead of the agent");
    assert.doesNotMatch(out, /^.*OPEX/);
    const offered = (state.modelCalls[0].config?.tools?.[0]?.functionDeclarations || []).map((t: any) => t.name);
    assert.ok(offered.includes("skill_analyze_staff_performance"));
  });

  await check("named ingredient keeps tools and history", async () => {
    await ask("Сүүний хаягдал яаж байна?", [{ text: "stub" }], [
      { client_id: CID, role: "owner", content: "өмнөх асуулт", created_at: "2026-12-25T01:00:00Z" },
      { client_id: CID, role: "ai", content: "өмнөх хариулт", created_at: "2026-12-25T01:00:01Z" },
    ]);
    assert.ok(state.modelCalls.length >= 1);
    const req = state.modelCalls[0];
    const offered = (req.config?.tools?.[0]?.functionDeclarations || []).map((t: any) => t.name);
    assert.ok(offered.length > 0, "tools disabled for a named ingredient");
    const contents = JSON.stringify(req.contents);
    assert.ok(contents.includes("өмнөх асуулт"), "history dropped for a named ingredient");
  });

  await check("only a plain greeting skips the owner agent", () => {
    for (const t of ["сайн уу", "Сайн байна уу?", "hi", "баярлалаа!"]) assert.equal(router.fastRoute(t), "GENERAL", t);
    for (const t of ["сайн уу өчигдөр?", "hi 12.21?"]) assert.notEqual(router.fastRoute(t), "GENERAL", t);
  });

  await check("correct lines survive stripInternalContextLeak", () => {
    const official = "Самбарын тоо\nЦэвэр ашиг: 1,200,000 ₮\nБорлуулалт: 3,000,000 ₮";
    const text = "Цэвэр ашиг: 1,200,000 ₮\nБорлуулалт: 3,000,000 ₮";
    assert.equal(facts.stripInternalContextLeak(text, official), text);
  });

  await check("internal headings do not survive stripInternalContextLeak", () => {
    const text = "[INTERNAL DASHBOARD CONTEXT]:\nСамбарын тоо\nOVERVIEW PERIOD: 12 сар\nTEMPORAL CONTEXT\nFINANCIAL VITALS\nЦэвэр ашиг: 1,200,000 ₮";
    const out = facts.stripInternalContextLeak(text, "");
    for (const m of ["INTERNAL DASHBOARD CONTEXT", "Самбарын тоо", "OVERVIEW PERIOD", "TEMPORAL CONTEXT", "FINANCIAL VITALS"]) assert.ok(!out.includes(m), m + " leaked");
    assert.ok(out.includes("Цэвэр ашиг: 1,200,000 ₮"));
  });

  await check("no retry after partial text", async () => {
    state.tables = baseTables();
    state.modelCalls = [];
    state.script = [{ throwAfter: "Эхний хэсэг" }, { text: "Эхний хэсэг давхар" }];
    const out = await readAll(await loop.runToolAgent({ context: ctx() as any, userMessage: "тест", systemInstruction: "s", tools: [] }));
    assert.equal(state.modelCalls.length, 1, `model called ${state.modelCalls.length} times`);
assert.equal(out.split("Эхний").length - 1, 1, "partial text repeated: " + out);
    assert.match(out, /\n\nХариулт боловсруулахад/);
  });

  console.log(`\n${passed} passed, ${failures} failed`);
  if (failures) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
