// Run: JITI_ALIAS={"@":"$PWD/src"} npx jiti scripts/check-save-queue.ts
// Хадгалах дараалал: дараалал, алдаа буцаана, дахин оролдлого давхардуулахгүй, өөр кафейн id, хаалт хүлээнэ, ээлж эхлэх барих/алдаа, давхардлын асуулт.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  enqueueSave,
  failLane,
  holdLane,
  releaseLane,
  retrySave,
  saveLane,
  settleLaneBeforeLeave,
  waitForLane,
} from "../src/lib/saveQueue";

type Row = Record<string, any>;
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log("ok  " + name);
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function queueChecks() {
  await check("order kept per lane, other lanes run in parallel", async () => {
    const log: string[] = [];
    const mk = (lane: string, key: string, ms: number) => enqueueSave({ key, lane, label: key, run: async () => { await tick(ms); log.push(key); } });
    void mk("a", "a1", 20);
    void mk("a", "a2", 1);
    void mk("b", "b1", 1);
    await Promise.all([waitForLane("a"), waitForLane("b")]);
    assert.deepEqual(log.filter((k) => k !== "b1"), ["a1", "a2"]);
    assert.equal(log[0], "b1");
  });

  await check("double press does not add twice", async () => {
    let n = 0;
    const job = { key: "d1", lane: "d", label: "d", run: async () => { await tick(); n += 1; } };
    void enqueueSave(job);
    void enqueueSave(job);
    await waitForLane("d");
    assert.equal(n, 1);
  });

  await check("failure returns the entry with its reason; retry runs the same job", async () => {
    let tries = 0;
    const saved: string[] = [];
    void enqueueSave({ key: "f1", lane: "f", label: "Сүү: 2 л", draft: { qty: "2" }, run: async () => { tries += 1; if (tries === 1) throw new Error("Сүлжээ тасарсан."); saved.push("f1"); } });
    void enqueueSave({ key: "f2", lane: "f", label: "next", run: async () => { saved.push("f2"); } });
    await waitForLane("f");
    assert.deepEqual(saved, ["f2"], "later entries continue after a failure");
    const failed = saveLane("f").failed;
    assert.equal(failed.length, 1);
    assert.equal(failed[0].message, "Сүлжээ тасарсан.");
    assert.deepEqual(failed[0].draft, { qty: "2" });
    await retrySave("f", "f1");
    await waitForLane("f");
    assert.deepEqual(saved, ["f2", "f1"]);
    assert.equal(saveLane("f").failed.length, 0);
  });

  await check("leaving waits until the lane is saved, then reports failed entries", async () => {
    let done = false;
    void enqueueSave({ key: "w1", lane: "w", label: "w", run: async () => { await tick(20); done = true; } });
    void enqueueSave({ key: "w2", lane: "w", label: "w2", run: async () => { throw new Error("Алдаа"); } });
    const failed = await settleLaneBeforeLeave("w");
    assert.equal(done, true);
    assert.equal(failed, 1);
  });

  await check("start shift: held entries wait for the shift id, in order", async () => {
    const got: [string, unknown][] = [];
    holdLane("s");
    void enqueueSave({ key: "s1", lane: "s", label: "s1", shiftId: null, run: async ({ shiftId }) => { got.push(["s1", shiftId]); } });
    void enqueueSave({ key: "s2", lane: "s", label: "s2", shiftId: null, run: async ({ shiftId }) => { got.push(["s2", shiftId]); } });
    await tick(10);
    assert.equal(got.length, 0, "nothing saved before the shift id");
    let left = false;
    const leaving = settleLaneBeforeLeave("s").then(() => { left = true; });
    await tick(10);
    assert.equal(left, false, "leaving waits while the shift is starting");
    releaseLane("s", "shift-9");
    await leaving;
    assert.deepEqual(got, [["s1", "shift-9"], ["s2", "shift-9"]]);
    // Дараагийн бичлэг өөрийн ээлжээ авна.
    void enqueueSave({ key: "s3", lane: "s", label: "s3", shiftId: "shift-10", run: async ({ shiftId }) => { got.push(["s3", shiftId]); } });
    await waitForLane("s");
    assert.deepEqual(got[2], ["s3", "shift-10"]);
  });

  await check("start shift failure: held entries come back with the reason, nothing saved", async () => {
    let ran = 0;
    holdLane("x");
    void enqueueSave({ key: "x1", lane: "x", label: "x1", run: async () => { ran += 1; } });
    failLane("x", "Ээлж эхлээгүй тул хадгалагдсангүй.");
    await settleLaneBeforeLeave("x");
    assert.equal(ran, 0);
    assert.equal(saveLane("x").failed.length, 1);
    assert.equal(saveLane("x").failed[0].message, "Ээлж эхлээгүй тул хадгалагдсангүй.");
    assert.equal(saveLane("x").pending, 0);
  });
}

// ---- Сервер: logs.insert клиент id ----
const db: Record<string, Row[]> = {};
function fakeFrom(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op = "select";
  let payload: any = null;
  let one = false;
  let seq = 0;
  const run = () => {
    const rows = (db[table] ||= []);
    if (op === "insert") {
      const next = (payload as Row[]).map((r) => ({ id: "srv-" + ++seq + "-" + Math.random().toString(16).slice(2), ...r }));
      const ids = [...rows, ...next].map((r) => r.id);
      if (new Set(ids).size !== ids.length) return { data: null, error: { code: "23505", message: "duplicate key" } };
      rows.push(...next);
      return { data: one ? next[0] : next, error: null };
    }
    const found = rows.filter((r) => filters.every((f) => f(r)));
    return { data: one ? found[0] ?? null : structuredClone(found), error: null };
  };
  const q: any = {
    select: () => q,
    insert: (v: any) => { op = "insert"; payload = Array.isArray(v) ? v : [v]; return q; },
    update: (v: any) => { op = "update"; payload = v; return q; },
    upsert: (v: any) => { op = "select"; return q; },
    eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return q; },
    in: (c: string, v: any[]) => { filters.push((r) => v.includes(r[c])); return q; },
    gte: () => q,
    not: () => q,
    order: () => q,
    limit: () => q,
    maybeSingle: () => { one = true; return q; },
    single: () => { one = true; return q; },
    then: (ok: any, bad: any) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}

async function serverChecks() {
  process.env.KIOSK_TOKEN_SECRET = "test-secret";
  const { supabaseAdmin } = await import("../src/lib/supabaseAdmin");
  (supabaseAdmin as any).from = fakeFrom;
  const { signWorkerToken } = await import("../src/lib/kioskAuth");
  const { POST } = await import("../src/app/api/kiosk/ops/route");
  // `after()` нь хүсэлтийн хүрээнээс гадуур алдаа өгдөг: insert дууссаны дараах алдааг л үл тооно.
  const settled = (res: Row, id: string) => res.ok === true || (res.status === 500 && (db.inventory_logs || []).some((r) => r.id === id));
  const call = async (action: string, body: Row = {}) => {
    const workerToken = signWorkerToken({ wid: "bar", did: "dev", cid: "cafe" } as any);
    const res = await POST(new Request("http://t", { method: "POST", body: JSON.stringify({ deviceToken: "tablet", workerToken, action, ...body }) }));
    return { status: res.status, ...(await res.json()) };
  };
  const reset = () => {
    for (const k of Object.keys(db)) delete db[k];
    db.kiosk_devices = [{ id: "dev", client_id: "cafe", device_token: "tablet", is_active: true }];
    db.profiles = [{ id: "bar", role: "Бариста", full_name: "Болд", client_id: "cafe" }];
    db.ingredients = [{ id: "milk", client_id: "cafe", unit: "л" }];
    db.shifts = [{ id: "11111111-1111-4111-8111-111111111111", client_id: "cafe", is_active: true, character_role: "Бариста (Болд)", start_time: new Date().toISOString() }];
    db.inventory_logs = [];
  };
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const waste = (id: string) => ({ id, ingredient_id: "milk", quantity: -1, type: "spoilage" });

  await check("retry with the same client id does not save twice", async () => {
    reset();
    const first = await call("logs.insert", { logs: [waste(A)] });
    assert.ok(settled(first, A), JSON.stringify(first));
    const again = await call("logs.insert", { logs: [waste(A)] });
    assert.equal(again.ok, true);
    assert.equal(again.already, true);
    assert.equal(db.inventory_logs.length, 1);
    assert.equal(db.inventory_logs[0].id, A);
  });

  await check("another cafe's id is refused", async () => {
    reset();
    db.inventory_logs.push({ id: B, client_id: "other", type: "spoilage" });
    const res = await call("logs.insert", { logs: [waste(B)] });
    assert.equal(res.status, 409);
    assert.equal(res.code, "foreign_id");
    assert.equal(db.inventory_logs.length, 1);
  });

  await check("captured shift is used; another worker's shift refused", async () => {
    reset();
    db.shifts.push({ id: "22222222-2222-4222-8222-222222222222", client_id: "cafe", is_active: false, character_role: "Бариста (Болд)" });
    db.shifts.push({ id: "33333333-3333-4333-8333-333333333333", client_id: "cafe", is_active: true, character_role: "Бариста (Дорж)" });
    const ok = await call("logs.insert", { logs: [waste(A)], shift_id: "22222222-2222-4222-8222-222222222222" });
    assert.ok(settled(ok, A), JSON.stringify(ok));
    assert.equal(db.inventory_logs[0].shift_id, "22222222-2222-4222-8222-222222222222");
    const bad = await call("logs.insert", { logs: [waste(B)], shift_id: "33333333-3333-4333-8333-333333333333" });
    assert.equal(bad.status, 409);
  });

  await check("duplicate purchase still answers 409 until confirmed", async () => {
    reset();
    const buy = (id: string) => ({ id, ingredient_id: "milk", quantity: 2, total_cost: 5000, type: "purchase" });
    assert.ok(settled(await call("logs.insert", { logs: [buy(A)] }), A));
    const dup = await call("logs.insert", { logs: [buy(B)] });
    assert.equal(dup.status, 409);
    assert.equal(dup.code, "duplicate");
    assert.equal(db.inventory_logs.length, 1);
    assert.ok(settled(await call("logs.insert", { logs: [buy(B)], confirmDuplicate: true }), B));
    assert.equal(db.inventory_logs.length, 2);
    // Амжилттай хадгалагдсаны дараах дахин оролдлого давхардлын асуулт асуухгүй, давхардуулахгүй.
    const retry = await call("logs.insert", { logs: [buy(B)], confirmDuplicate: true });
    assert.equal(retry.already, true);
    assert.equal(db.inventory_logs.length, 2);
  });
}

function sourceChecks() {
  const kiosk = fs.readFileSync("src/app/kiosk/page.tsx", "utf8");
  return check("kiosk asks the duplicate question, waits for insert before undo, shows failed entries", () => {
    assert.ok(kiosk.includes('err.data?.code === "duplicate"'));
    assert.ok(kiosk.includes("await kioskConfirm("));
    assert.ok(kiosk.includes("await waitForInsert(idToUndo);"));
    assert.ok(kiosk.includes("<SaveQueueStatus />"));
    assert.ok(!kiosk.includes("saveLaneRef"), "queue key follows the current worker");
    const close = kiosk.slice(kiosk.indexOf("const handleCloseShift"), kiosk.indexOf("const handleCloseShift") + 200);
    assert.ok(close.length > 0);
  });
}

(async () => {
  await queueChecks();
  await serverChecks();
  await sourceChecks();
  console.log(passed + " checks passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
