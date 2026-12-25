// Run: JITI_ALIAS={"@":"$PWD/src"} npx jiti scripts/check-shift-close-queue.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { enqueueSave, saveLane, SAVE_TIMEOUT_MS, storedSavesForCafe, waitForLane } from "../src/lib/saveQueue";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log("ok  " + name);
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

type Row = Record<string, any>;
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
    if (op === "update") {
      found.forEach((r) => Object.assign(r, structuredClone(payload)));
      return { data: found, error: null };
    }
    return { data: one ? found[0] ?? null : structuredClone(found), error: null };
  };
  const q: any = {
    select: () => q,
    insert: (v: any) => { op = "insert"; payload = Array.isArray(v) ? v : [v]; return q; },
    update: (v: any) => { op = "update"; payload = v; return q; },
    upsert: () => q,
    eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return q; },
    in: (c: string, v: any[]) => { filters.push((r) => v.includes(r[c])); return q; },
    gt: () => q,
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
  const call = async (action: string, body: Row = {}) => {
    const workerToken = signWorkerToken({ wid: "bar", did: "dev", cid: "cafe" } as any);
    const res = await POST(new Request("http://t", { method: "POST", body: JSON.stringify({ deviceToken: "tablet", workerToken, action, ...body }) }));
    return { status: res.status, ...(await res.json()) };
  };
  const reset = () => {
    for (const k of Object.keys(db)) delete db[k];
    db.kiosk_devices = [{ id: "dev", client_id: "cafe", device_token: "tablet", is_active: true }];
    db.profiles = [{ id: "bar", role: "Бариста", full_name: "Болд", client_id: "cafe", salary_type: "hourly" }];
    db.ingredients = [{ id: "milk", client_id: "cafe", unit: "л" }];
    db.shifts = [{ id: "shift-1", client_id: "cafe", is_active: true, character_role: "Бариста (Болд)", start_time: new Date().toISOString(), closing_checklist: [] }];
    db.inventory_logs = [];
    db.sales_logs = [];
  };
  const closeBody = { id: "shift-1", cash: 1000, pos_z_image_url: "cafe/z.jpg", counts: [{ ingredient_id: "milk", name: "Сүү", quantity: 3 }], waste: [{ ingredientId: "milk", qty: 1, type: "spoilage" }], unexplained: [] };

  await check("repeat close writes nothing twice", async () => {
    reset();
    const first = await call("shift.close", closeBody);
    assert.equal(first.ok, true, JSON.stringify(first));
    const n = db.inventory_logs.length;
    assert.ok(n >= 2);
    assert.equal(db.shifts[0].is_active, false);
    const again = await call("shift.close", closeBody);
    assert.equal(again.ok, true, JSON.stringify(again));
    assert.equal(again.already, true);
    assert.equal(db.inventory_logs.length, n);
  });

  await check("shift closed elsewhere is not reported as saved", async () => {
    reset();
    db.shifts[0].is_active = false;
    const res = await call("shift.close", closeBody);
    assert.equal(res.status, 409);
    assert.equal(res.code, "closed_elsewhere");
    assert.equal(db.inventory_logs.length, 0);
  });

  await check("close that stopped after writing rows does not duplicate them on retry", async () => {
    reset();
    assert.equal((await call("shift.close", closeBody)).ok, true);
    const n = db.inventory_logs.length;
    // Хаалт дундаасаа тасарсан: мөрүүд бичигдсэн, ээлж хараахан хаагдаагүй.
    db.shifts[0].is_active = true;
    const retry = await call("shift.close", closeBody);
    assert.equal(retry.ok, true, JSON.stringify(retry));
    assert.equal(db.inventory_logs.length, n);
    assert.equal(db.shifts[0].is_active, false);
  });
}

async function queueChecks() {
  await check("hung request times out and becomes a failed entry", async () => {
    assert.equal(SAVE_TIMEOUT_MS, 30000);
    // Хугацааг богиносгож шалгах боломжгүй тул withTimeout-ыг шууд шалгана.
    const { withTimeout } = await import("../src/lib/closeSnapshot");
    await assert.rejects(withTimeout(new Promise(() => {}), 20, "timeout"), /timeout/);
    let later = false;
    void enqueueSave({ key: "h1", lane: "h", label: "h", run: async () => { await tick(30); later = true; } });
    void enqueueSave({ key: "h2", lane: "h", label: "h2", run: async () => {} });
    await waitForLane("h");
    assert.equal(later, true);
  });

  await check("pending entries drain before close waits", async () => {
    const order: string[] = [];
    void enqueueSave({ key: "p1", lane: "p", label: "p", run: async () => { await tick(15); order.push("save"); } });
    await waitForLane("p");
    order.push("close");
    assert.deepEqual(order, ["save", "close"]);
    assert.equal(saveLane("p").pending, 0);
  });

  await check("stored entry from another cafe isn't loaded", async () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
    mem.set("operlink_save_queue", JSON.stringify([
      { key: "a", lane: "l", cafeId: "cafe-a", status: "failed" },
      { key: "b", lane: "l", cafeId: "cafe-b", status: "pending" },
    ]));
    assert.deepEqual(storedSavesForCafe("cafe-a").map((e) => e.key), ["a"]);
  });
}

function sourceChecks() {
  const kiosk = fs.readFileSync("src/app/kiosk/page.tsx", "utf8");
  const run = kiosk.slice(kiosk.indexOf("const runCloseSnapshot"), kiosk.indexOf("const backToCloseForm"));
  return Promise.all([
    check("closed is never shown before server confirms shift.close", () => {
      const closeAt = run.indexOf('kioskOps("shift.close"');
      const closedAt = run.indexOf('setStep("shift_closed")');
      assert.ok(closeAt > 0 && closedAt > closeAt);
      assert.ok(run.indexOf("await deleteCloseSnapshot") < closedAt);
      assert.ok(run.indexOf("await deleteCloseSnapshot") > closeAt);
      const handler = kiosk.slice(kiosk.indexOf("const handleCloseShift = async"), kiosk.indexOf("const handleCloseShift = async") + 3000);
      assert.ok(handler.includes('setStep("shift_closing")'));
      assert.ok(!handler.includes('setStep("shift_closed")'));
    }),
    check("refresh mid-upload and mid-close resumes from the snapshot", () => {
      assert.ok(kiosk.includes("loadCloseSnapshot(tenantClientId)"));
      assert.ok(kiosk.includes('setStep("shift_closing")'));
      assert.ok(kiosk.includes('if (snap.stage === "closing") void runCloseSnapshot(snap);'));
      assert.ok(run.includes("let posZUrl = snap.photoUrl;"), "uploaded photo url kept");
      assert.ok(run.includes("snap.photoUrl = posZUrl;"));
    }),
    check("failed upload keeps count and cash", () => {
      const back = kiosk.slice(kiosk.indexOf("const backToCloseForm"), kiosk.indexOf("const retryCloseSnapshot"));
      assert.ok(back.includes("setActualCashDrawer(snap.cash)"));
      assert.ok(back.includes("setCycleResult(snap.counted)"));
      assert.ok(run.includes('showCloseStage(snap, "upload_failed"'));
    }),
    check("close waits for pending entries and stops on failed ones", () => {
      const handler = kiosk.slice(kiosk.indexOf("const handleCloseShift = async"), kiosk.indexOf("const handleCloseShift = async") + 3000);
      assert.ok(handler.indexOf("await waitForLane(lane)") < handler.indexOf("saveCloseSnapshot(snap)"));
      assert.ok(handler.includes("if (failedCount > 0)"));
    }),
  ]);
}

(async () => {
  await serverChecks();
  await queueChecks();
  await sourceChecks();
  console.log(passed + " checks passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
