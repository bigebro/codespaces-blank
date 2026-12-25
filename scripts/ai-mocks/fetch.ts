import { state } from "./state";
function val(s: string) { try { return decodeURIComponent(s); } catch { return s; } }
function cmp(a: any, b: any) {
  const ta = typeof a === "string" && /^\d{4}-\d{2}-\d{2}/.test(a) ? Date.parse(a) : NaN;
  const tb = typeof b === "string" && /^\d{4}-\d{2}-\d{2}/.test(b) ? Date.parse(b) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
  const na = Number(a), nb = Number(b);
  if (typeof a !== "string" && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a) > String(b) ? 1 : String(a) < String(b) ? -1 : 0;
}
const RESERVED = new Set(["select", "order", "limit", "offset", "or", "and", "on_conflict", "columns"]);
export function installFetch() {
  (globalThis as any).fetch = async (input: any, init: any = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url || String(input));
    if (/generativelanguage|googleapis/.test(url.host)) return modelFetch(url, init, input);
    const method = String(init.method || (typeof input !== "string" && input.method) || "GET").toUpperCase();
    const m = url.pathname.match(/\/rest\/v1\/([^/]+)/);
    if (!m) { state.blocked = (state.blocked || 0) + 1; throw new Error("network blocked in check: " + url.pathname); }
    const table = m[1];
    if (method !== "GET" && method !== "HEAD") {
      state.writes = (state.writes || 0) + 1;
      return new Response("[]", { status: 201, headers: { "content-type": "application/json" } });
    }
    let rows = [...(state.tables[table] || [])];
    const log: any = { table, filters: [] };
    state.queries.push(log);
    for (const [key, raw] of url.searchParams.entries()) {
      if (RESERVED.has(key)) continue;
      const dot = raw.indexOf(".");
      const op = raw.slice(0, dot);
      const v = val(raw.slice(dot + 1));
      log.filters.push([op, key, v]);
      if (op === "eq") rows = rows.filter((r) => String(r[key]) === v || r[key] === (v === "true" ? true : v === "false" ? false : v));
      else if (op === "neq") rows = rows.filter((r) => String(r[key]) !== v);
      else if (op === "gte") rows = rows.filter((r) => r[key] != null && cmp(r[key], v) >= 0);
      else if (op === "lte") rows = rows.filter((r) => r[key] != null && cmp(r[key], v) <= 0);
      else if (op === "gt") rows = rows.filter((r) => r[key] != null && cmp(r[key], v) > 0);
      else if (op === "lt") rows = rows.filter((r) => r[key] != null && cmp(r[key], v) < 0);
      else if (op === "is") rows = rows.filter((r) => (v === "null" ? r[key] == null : String(r[key]) === v));
      else if (op === "in") { const list = v.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")); rows = rows.filter((r) => list.includes(String(r[key]))); }
    }
    const order = url.searchParams.get("order");
    if (order) {
      const specs = order.split(",").map((s) => s.split("."));
      rows.sort((a, b) => { for (const [c, dir] of specs) { const d = cmp(a[c], b[c]); if (d) return dir === "desc" ? -d : d; } return 0; });
    }
    const offset = Number(url.searchParams.get("offset") || 0);
    const limit = url.searchParams.get("limit");
    rows = rows.slice(offset, limit ? offset + Number(limit) : undefined);
    const headers: Record<string, string> = {};
    if (typeof input !== "string" && input.headers) input.headers.forEach((v: string, k: string) => { headers[k.toLowerCase()] = v; });
    for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = String(v);
    const range = headers["range"];
    if (range) { const [a, b] = range.split("-").map(Number); rows = rows.slice(a, Number.isFinite(b) ? b + 1 : undefined); }
    const accept = headers["accept"] || "";
    const single = accept.includes("vnd.pgrst.object");
    const body = single ? (rows[0] ? JSON.stringify(rows[0]) : JSON.stringify({ code: "PGRST116", message: "0 rows" })) : JSON.stringify(rows);
    return new Response(body, { status: single && !rows[0] ? 406 : 200, headers: { "content-type": "application/json" } });
  };
}

async function modelFetch(url: URL, init: any, input: any) {
  let raw = init.body;
  if (raw == null && typeof input !== "string" && typeof input.clone === "function") raw = await input.clone().text();
  const body = raw ? JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8")) : {};
  const streaming = url.pathname.includes("streamGenerateContent");
  if (!streaming) {
    state.classifyCalls += 1;
    return json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ route: state.classifyAs || "GENERAL" }) }] }, finishReason: "STOP" }] });
  }
  state.modelCalls.push({ contents: body.contents, config: { tools: body.tools, systemInstruction: sysText(body.systemInstruction) } });
  const next = state.script.shift();
  const mk = (parts: any[], finish = "STOP") => ({ candidates: [{ content: { role: "model", parts }, finishReason: finish }] });
  let items: any[];
  let fail = false;
  if (!next) items = [mk([{ text: "stub answer" }])];
  else if (next.throwAfter) { items = [mk([{ text: next.throwAfter }], "")]; fail = true; }
  else if (next.call) items = [mk([{ functionCall: { name: next.call, args: next.args || {} } }])];
  else items = [mk([{ text: next.text }])];
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode("data: " + JSON.stringify(items[0]) + "\r\n\r\n"));
      if (!fail) c.close();
    },
    pull(c) {
      // The first chunk is delivered before the stream breaks.
      if (fail) return new Promise((r) => setTimeout(() => { c.error(new Error("stream broke")); r(undefined); }, 20));
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}
function json(o: any) { return new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } }); }
function sysText(s: any) { if (!s) return ""; if (typeof s === "string") return s; return (s.parts || []).map((p: any) => p.text || "").join(""); }
