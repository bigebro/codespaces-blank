// Run: JITI_ALIAS={"@":"$PWD/src"} jiti scripts/z-approve-check.ts
// Z «Батлах»: давхар даралт, зэрэг хүсэлт, sidecar алдааны дараах дахин оролдлого, дараалал, дундах алдаа, хоёр төхөөрөмж, бөөн дараа нэг.
import assert from "node:assert/strict";

type Row = Record<string, any>;
const db: { sales: Row[]; products: Row[]; learned: Row[]; shifts: Row[]; files: Map<string, string>; failUpload: number; log: string[] } = {
  sales: [],
  products: [],
  learned: [],
  shifts: [],
  files: new Map(),
  failUpload: 0,
  log: [],
};
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log("ok  " + name);
}

function fakeFrom(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  let payload: Row[] = [];
  let opts: any = {};
  let patch: Row = {};
  const rows = () => (table === "sales_logs" ? db.sales : table === "products" ? db.products : table === "learned_menus" ? db.learned : table === "shifts" ? db.shifts : []);
  const run = () => {
    if (op === "insert" || op === "upsert") {
      const out: Row[] = [];
      for (const p of payload) {
        if (table === "sales_logs") {
          const id = p.id || "rnd-" + Math.random().toString(36).slice(2);
          if (db.sales.some((r) => r.id === id)) {
            if (op === "upsert" && opts.ignoreDuplicates) continue;
            return { data: null, error: { message: "duplicate key" } };
          }
          const row = { ...p, id };
          db.sales.push(row);
          out.push(row);
        } else if (table === "learned_menus") {
          db.learned.push({ ...p });
        } else if (table === "products") {
          const row = { id: "p" + (db.products.length + 1), ...p };
          db.products.push(row);
          out.push(row);
        }
      }
      return { data: out, error: null };
    }
    const hit = rows().filter((r) => filters.every((f) => f(r)));
    if (op === "update") for (const r of hit) Object.assign(r, patch);
    if (op === "delete") {
      const keep = rows().filter((r) => !hit.includes(r));
      if (table === "sales_logs") db.sales = keep;
    }
    return { data: hit.map((r) => ({ ...r })), error: null };
  };
  const q: any = {
    select: () => q,
    insert: (p: any) => ((op = "insert"), (payload = Array.isArray(p) ? p : [p]), q),
    upsert: (p: any, o: any) => ((op = "upsert"), (payload = Array.isArray(p) ? p : [p]), (opts = o || {}), q),
    update: (p: Row) => ((op = "update"), (patch = p), q),
    delete: () => ((op = "delete"), q),
    eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q),
    neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), q),
    in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), q),
    gte: () => q,
    lte: () => q,
    not: () => q,
    order: () => q,
    limit: () => q,
    range: () => q,
    maybeSingle: async () => {
      const r = run();
      return { data: (r.data as Row[])?.[0] ?? null, error: r.error };
    },
    single: async () => q.maybeSingle(),
    then: (ok: any, bad: any) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}

const storage = {
  from: () => ({
    download: async (path: string) => {
      const t = db.files.get(path);
      return t === undefined ? { data: null, error: { message: "not found" } } : { data: { text: async () => t }, error: null };
    },
    upload: async (path: string, body: Buffer) => {
      if (db.failUpload > 0) {
        db.failUpload -= 1;
        return { data: null, error: { message: "upload failed" } };
      }
      db.files.set(path, Buffer.from(body).toString());
      return { data: { path }, error: null };
    },
  }),
};

const CLIENT = "cafe1";
const IMG = CLIENT + "/pos_z_reports/s1.jpg";
const SIDE = CLIENT + "/pos_z_reports/s1.z.json";
const side = () => JSON.parse(db.files.get(SIDE) || "null");
const setSide = (s: Row) => db.files.set(SIDE, JSON.stringify(s));

function reset(uncertain: Row[], status = "partial", extra: Row = {}) {
  db.sales = [];
  db.products = [
    { id: "p1", client_id: CLIENT, name: "Latte", selling_price: 9000 },
    { id: "p2", client_id: CLIENT, name: "Americano", selling_price: 7000 },
    { id: "p3", client_id: CLIENT, name: "Mocha", selling_price: 10000 },
  ];
  db.learned = [];
  db.shifts = [{ id: "s1", client_id: CLIENT, start_time: "2026-12-21T02:00:00Z", pos_z_image_url: IMG }];
  db.files = new Map();
  db.failUpload = 0;
  setSide({ status, uncertain, picked: [], skipped: [], saved_ids: [], saved: [], ...extra });
}

const line = (key: string, zName: string, qty = 1, amount = 9000) => ({ key, zName, qty, amount, unitPrice: amount / qty, suggestion: zName, menuPrice: null, reasons: ["Цэсний үнээс өөр"] });

async function main() {
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  (supabaseAdmin as any).storage = storage;
  (supabaseAdmin as any).auth = { getUser: async () => ({ data: { user: { id: "owner" } } }) };
  const origFrom = fakeFrom;
  (supabaseAdmin as any).from = (t: string) => {
    if (t === "profiles") {
      const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: "owner", client_id: CLIENT, role: "owner" } }) };
      return q;
    }
    return origFrom(t);
  };
  const { POST } = await import("../src/app/api/dashboard/z-report/route");
  const { zSaleId } = await import("../src/lib/zReportServer");

  const call = async (body: Row) => {
    const res = await POST(new Request("http://t/api", { method: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify({ shiftId: "s1", ...body }) }));
    return { http: res.status, ...(await res.json()) };
  };
  const approve = (key: string, productName: string, qty = 1, revenue = 9000) =>
    call({ picks: [{ zName: productName, productName, qty, revenue }], skipped: [], resolvedKeys: [key] });

  await check("deterministic id is a v5-shaped uuid and stable", () => {
    const a = zSaleId(CLIENT, IMG, "a0");
    assert.equal(a, zSaleId(CLIENT, IMG, "a0"));
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(a, zSaleId(CLIENT, IMG, "a1"));
    assert.notEqual(a, zSaleId(CLIENT, IMG, "a0", 1));
  });

  await check("single approve saves one sale and resolves the line", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000)]);
    const r = await approve("a0", "Latte");
    assert.equal(r.ok, true);
    assert.equal(db.sales.length, 1);
    assert.equal(db.sales[0].id, zSaleId(CLIENT, IMG, "a0"));
    assert.deepEqual(side().uncertain.map((u: Row) => u.key), ["a1"]);
    assert.equal(side().status, "partial");
  });

  await check("double tap / retry after success answers success and adds nothing", async () => {
    const r = await approve("a0", "Latte");
    assert.equal(r.http, 200);
    assert.equal(r.ok, true);
    assert.equal(db.sales.length, 1);
    assert.equal(side().picked.length, 1);
  });

  await check("parallel requests for the same line add the sale once", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000)]);
    const [a, b] = await Promise.all([approve("a0", "Latte"), approve("a0", "Latte")]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(db.sales.length, 1);
    assert.equal(side().picked.length, 1);
    assert.deepEqual(side().uncertain.map((u: Row) => u.key), ["a1"]);
  });

  await check("retry after sidecar write failure does not add the sale twice", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000)]);
    db.failUpload = 1;
    const r1 = await approve("a0", "Latte");
    assert.equal(r1.http, 500);
    assert.equal(db.sales.length, 1);
    assert.equal(side().uncertain.length, 2);
    const r2 = await approve("a0", "Latte");
    assert.equal(r2.ok, true);
    assert.equal(db.sales.length, 1);
    assert.deepEqual(side().uncertain.map((u: Row) => u.key), ["a1"]);
    assert.equal(side().saved_ids.length, 1);
  });

  await check("skip is recorded once on repeat", async () => {
    reset([line("a0", "Latte")]);
    const s1 = await call({ picks: [], skipped: ["Latte"], resolvedKeys: ["a0"] });
    assert.equal(s1.ok, true);
    const s2 = await call({ picks: [], skipped: ["Latte"], resolvedKeys: ["a0"] });
    assert.equal(s2.ok, true);
    assert.equal(db.sales.length, 0);
    assert.deepEqual(side().skipped, ["Latte"]);
    assert.equal(side().status, "saved");
  });

  await check("second device approving another line keeps both decisions", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000), line("a2", "Mocha", 1, 10000)]);
    const [a, b] = await Promise.all([approve("a0", "Latte"), approve("a1", "Americano", 1, 7000)]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(db.sales.length, 2);
    const s = side();
    assert.deepEqual(s.uncertain.map((u: Row) => u.key), ["a2"]);
    assert.equal(s.picked.length, 2);
    assert.equal(s.saved_ids.length, 2);
  });

  await check("second device's earlier approval is not treated as a foreign sale (duplicate)", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000)]);
    db.failUpload = 1;
    await approve("a0", "Latte"); // sale saved, sidecar not written
    const r = await approve("a1", "Americano", 1, 7000);
    assert.equal(r.status, "saved");
    assert.equal(db.sales.length, 2);
  });

  await check("a foreign sale on the day still blocks (duplicate) as before", async () => {
    reset([line("a0", "Latte")]);
    db.sales.push({ id: "manual-1", client_id: CLIENT, product_name: "Latte", quantity_sold: 1, total_revenue: 9000, date: "2026-12-21T04:00:00.000Z" });
    const r = await approve("a0", "Latte");
    assert.equal(r.status, "duplicate");
    assert.equal(db.sales.length, 1);
  });

  await check("bulk then single: bulk saves its lines, single saves the rest", async () => {
    reset([line("a0", "Latte"), line("a1", "Americano", 1, 7000), line("a2", "Mocha", 1, 10000, )]);
    side();
    const s = side();
    s.uncertain[2].reasons = ["Цэснээс олдсонгүй"];
    setSide(s);
    const b = await call({ action: "bulk_approve", keys: ["a0", "a1"], updatePrices: false });
    assert.equal(b.ok, true);
    assert.equal(db.sales.length, 2);
    const again = await call({ action: "bulk_approve", keys: ["a0", "a1"], updatePrices: false });
    assert.equal(again.ok, true);
    assert.equal(db.sales.length, 2);
    const one = await approve("a2", "Mocha", 1, 10000);
    assert.equal(one.ok, true);
    assert.equal(db.sales.length, 3);
    assert.equal(side().status, "saved");
  });

  await check("reread keys reused after sales were removed still save", async () => {
    reset([line("a0", "Latte")], "partial", { resolved_keys: ["a0"] });
    const r = await approve("a0", "Latte");
    assert.equal(r.ok, true);
    assert.equal(db.sales.length, 1);
    assert.equal(side().picked.length, 1);
  });

  // ===== Client queue =====
  const q = await import("../src/features/tasks/zApproveQueue");
  const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

  await check("queue keeps order within a shift, different shifts run side by side", async () => {
    const events: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    q.setZSender(async (shiftId, body) => {
      const k = String((body.resolvedKeys as string[])[0]);
      events.push("start " + shiftId + ":" + k);
      if (k === "a0") await gate;
      await tick();
      events.push("end " + shiftId + ":" + k);
      return { ok: true, status: "saved" };
    });
    const job = (shiftId: string, k: string) => q.enqueueZResolve({ shiftId, keys: [k], body: { resolvedKeys: [k] }, choices: {} });
    const p1 = job("A", "a0");
    const p2 = job("A", "a1");
    const p3 = job("B", "b0");
    void q.enqueueZResolve({ shiftId: "A", keys: ["a0"], body: { resolvedKeys: ["a0"] }, choices: {} }); // double tap ignored
    await tick(20);
    assert.ok(events.includes("start B:b0"));
    assert.ok(!events.includes("start A:a1"));
    assert.equal(q.zShiftQueue("A").pending, 2);
    release();
    await Promise.all([p1, p2, p3]);
    await tick(20);
    assert.deepEqual(events.filter((e) => e.startsWith("start A")), ["start A:a0", "start A:a1"]);
    assert.ok(events.indexOf("end A:a0") < events.indexOf("start A:a1"));
    assert.equal(q.zQueuePendingTotal(), 0);
  });

  await check("failure in the middle brings that row back, later rows still save, retry works", async () => {
    const sent: string[] = [];
    let failOnce = true;
    let refreshes = 0;
    q.registerZRefresh("C", async () => {
      refreshes += 1;
    });
    q.setZSender(async (_s, body) => {
      const k = String((body.resolvedKeys as string[])[0]);
      sent.push(k);
      await tick();
      if (k === "c1" && failOnce) {
        failOnce = false;
        throw new Error("Хадгалж чадсангүй.");
      }
      return { ok: true, status: "saved" };
    });
    const job = (k: string) => q.enqueueZResolve({ shiftId: "C", keys: [k], body: { resolvedKeys: [k] }, choices: { [k]: { product: "Latte", qty: "2" } } });
    await Promise.all([job("c0"), job("c1"), job("c2")]);
    await tick(30);
    assert.deepEqual(sent, ["c0", "c1", "c2"]);
    const s = q.zShiftQueue("C");
    assert.ok(s.failed.c1);
    assert.equal(s.failed.c1.job.choices.c1.product, "Latte");
    assert.ok(!s.hidden.includes("c1"));
    assert.ok(s.hidden.includes("c0") === false || refreshes > 0);
    assert.equal(refreshes, 1);
    await q.retryZFailed("C", "c1");
    await tick(30);
    assert.deepEqual(sent, ["c0", "c1", "c2", "c1"]);
    assert.equal(q.zShiftQueue("C").failed.c1, undefined);
    assert.equal(refreshes, 2);
  });

  await check("bulk then single on the client run in order", async () => {
    const sent: string[] = [];
    q.setZSender(async (_s, body) => {
      sent.push(body.action === "bulk_approve" ? "bulk" : String((body.resolvedKeys as string[])[0]));
      await tick();
      return { ok: true, status: "saved" };
    });
    const b = q.enqueueZBulk({ shiftId: "D", keys: ["d0", "d1"], body: { action: "bulk_approve", keys: ["d0", "d1"] }, choices: {}, bulkPrices: false });
    const s = q.enqueueZResolve({ shiftId: "D", keys: ["d2"], body: { resolvedKeys: ["d2"] }, choices: {} });
    await Promise.all([b, s]);
    await tick(20);
    assert.deepEqual(sent, ["bulk", "d2"]);
  });

  console.log("\n" + passed + " checks passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
