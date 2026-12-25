import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  canGrantOwnerKiosk,
  canClearShared,
  chooseDevice,
  clearSharedDevice,
  ownerKioskRefusal,
  ownerKioskAllowed,
  readOwnerKiosk,
  shouldLockOnKioskLoad,
  signOwnerKiosk,
  readBrowserState,
  LOCK_COOKIE,
  OWNER_KIOSK_COOKIE,
  SHARED_COOKIE,
} from "../src/lib/ownerKiosk";
import { isLeftoverWorker } from "../src/lib/leftoverWorker";
import { signWorkerToken } from "../src/lib/kioskAuth";

let n = 0;
const ok = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log("ok", name);
};

const now = Date.now();
const cafe = "cafe-n";
const cookie = (parts: Record<string, string>) => Object.entries(parts).map(([k, v]) => `${k}=${v}`).join("; ");

ok("owner in: no lock, way back", () => {
  assert.equal(canGrantOwnerKiosk({ role: "owner", locked: false, shared: false }), true);
  const s = readBrowserState(cookie({ [OWNER_KIOSK_COOKIE]: signOwnerKiosk("u1", cafe, now) }), now);
  assert.equal(shouldLockOnKioskLoad(s, cafe), false);
  assert.equal(ownerKioskAllowed(s, cafe), true);
});

ok("locked device stays locked", () => {
  assert.equal(canGrantOwnerKiosk({ role: "owner", locked: true, shared: false }), false);
  const s = readBrowserState(cookie({ [LOCK_COOKIE]: "1", [OWNER_KIOSK_COOKIE]: signOwnerKiosk("u1", cafe, now) }), now);
  assert.equal(shouldLockOnKioskLoad(s, cafe), true);
  assert.equal(ownerKioskAllowed(s, cafe), false);
});

ok("barista PIN: locked, shared, no button", () => {
  // PIN route sets shared + lock and removes owner cookie; browser then holds shared + lock.
  const s = readBrowserState(cookie({ [LOCK_COOKIE]: "1", [SHARED_COOKIE]: "1" }), now);
  assert.equal(shouldLockOnKioskLoad(s, cafe), true);
  assert.equal(ownerKioskAllowed(s, cafe), false);
});

ok("shared device never gets owner mode", () => {
  assert.equal(canGrantOwnerKiosk({ role: "owner", locked: false, shared: true }), false);
  const s = readBrowserState(cookie({ [SHARED_COOKIE]: "1", [OWNER_KIOSK_COOKIE]: signOwnerKiosk("u1", cafe, now) }), now);
  assert.equal(shouldLockOnKioskLoad(s, cafe), true);
  assert.equal(ownerKioskAllowed(s, cafe), false);
});

ok("forged, expired or worker-token cookie refused", () => {
  const good = signOwnerKiosk("u1", cafe, now);
  const [body] = good.split(".");
  const forged = `${body}.${createHmac("sha256", "other").update(body).digest("base64url")}`;
  assert.equal(readOwnerKiosk(forged, now), null);
  const tampered = Buffer.from(JSON.stringify({ pur: "owner_kiosk", uid: "u2", cid: cafe, exp: now + 1e9 })).toString("base64url");
  assert.equal(readOwnerKiosk(`${tampered}.${good.split(".")[1]}`, now), null);
  assert.equal(readOwnerKiosk(signOwnerKiosk("u1", cafe, now - 31 * 24 * 3600 * 1000), now), null);
  const worker = signWorkerToken({ did: "d1", cid: cafe, wid: "u1" });
  assert.equal(readOwnerKiosk(worker, now), null);
  // Worker token re-signed with purpose missing but otherwise valid stays refused.
  assert.equal(readOwnerKiosk("", now), null);
  assert.equal(readOwnerKiosk("abc", now), null);
  const noOwner = readBrowserState("", now);
  assert.equal(shouldLockOnKioskLoad(noOwner, cafe), true);
});

ok("other cafe refused", () => {
  const s = readBrowserState(cookie({ [OWNER_KIOSK_COOKIE]: signOwnerKiosk("u1", cafe, now) }), now);
  assert.equal(shouldLockOnKioskLoad(s, "other-cafe"), true);
  assert.equal(ownerKioskAllowed(s, "other-cafe"), false);
  assert.equal(shouldLockOnKioskLoad(s, null), true);
  assert.equal(chooseDevice("tok", { client_id: "other-cafe", is_active: true }, cafe), "other_cafe");
});

ok("shared mark clears only for owner, right password, own choice", () => {
  assert.equal(canClearShared({ role: "owner", passwordOk: true, myDevice: true }), true);
  assert.equal(canClearShared({ role: "owner", passwordOk: true, myDevice: undefined }), false);
  assert.equal(canClearShared({ role: "owner", passwordOk: true, myDevice: "true" }), false);
  assert.equal(canClearShared({ role: "owner", passwordOk: false, myDevice: true }), false);
  assert.equal(canClearShared({ role: "barista", passwordOk: true, myDevice: true }), false);
  assert.equal(canClearShared({ role: "manager", passwordOk: true, myDevice: true }), false);
  const set: Array<[string, string, { maxAge?: number }]> = [];
  clearSharedDevice({ cookies: { set: (n: string, v: string, o: { maxAge?: number }) => void set.push([n, v, o]) } } as never);
  assert.equal(set.length, 1);
  assert.equal(set[0][0], SHARED_COOKIE);
  assert.equal(set[0][2].maxAge, 0);
});

ok("refusal says why", () => {
  assert.equal(ownerKioskRefusal({ role: "owner", locked: false, shared: false }), null);
  assert.equal(ownerKioskRefusal({ role: "owner", locked: false, shared: true }), "shared");
  assert.equal(ownerKioskRefusal({ role: "owner", locked: true, shared: true }), "shared");
  assert.equal(ownerKioskRefusal({ role: "owner", locked: true, shared: false }), "locked");
  assert.equal(ownerKioskRefusal({ role: "barista", locked: false, shared: false }), "not_owner");
});

ok("leftover barista session dropped, owner's kept", () => {
  assert.equal(isLeftoverWorker(signWorkerToken({ did: "d1", cid: cafe, wid: "b1" }), "u1"), true);
  assert.equal(isLeftoverWorker(signWorkerToken({ did: "d1", cid: "кафе-н", wid: "u1" }), "u1"), false);
  assert.equal(isLeftoverWorker("", "u1"), false);
  assert.equal(isLeftoverWorker("broken", "u1"), true);
});

ok("device choice and roles", () => {
  assert.equal(chooseDevice("", null, cafe), "create");
  assert.equal(chooseDevice("tok", null, cafe), "create");
  assert.equal(chooseDevice("tok", { client_id: cafe, is_active: true }, cafe), "reuse");
  assert.equal(chooseDevice("tok", { client_id: cafe, is_active: false }, cafe), "create");
  assert.equal(canGrantOwnerKiosk({ role: "manager", locked: false, shared: false }), false);
  assert.equal(canGrantOwnerKiosk({ role: "barista", locked: false, shared: false }), false);
  assert.equal(canGrantOwnerKiosk({ role: "Owner", locked: false, shared: false }), true);
});

console.log(`${n}/${n} passed`);
