import { accountBinding, mayEnroll, mayEnrollPasskey, localTrial } from "../src/application/services/account-rollout.js";
import { permissionForEnrollment, updateSecurity } from "../src/application/services/account-center.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  generator,
  encrypt,
  decrypt,
  acceptedStep,
  consumeCode,
  recoverySet,
  enough,
  strength,
  expired,
  cfg,
  hash,
  canAttempt,
  notify,
} from "../src/application/services/account-factors.js";
import { assertSession } from "../src/application/services/account-access.js";
import { removeKey } from "../src/application/services/account-passkeys.js";
import type { AccountSecurity } from "@prisma/client";
const u = { tenantId: "lab", userId: "synthetic" };
const now = Date.now();
test("Six digits per 30 seconds, single use and bound to the exact account", () => {
  const prior = process.env.ACCOUNT_TOTP_KEY;
  try {
    delete process.env.ACCOUNT_TOTP_KEY;
    assert.throws(() => encrypt(u, "unavailable"));
    process.env.ACCOUNT_TOTP_KEY = randomBytes(32).toString("base64");
    const app = generator("qa@example.invalid");
    assert.equal(app.digits, 6);
    assert.equal(app.period, 30);
    assert.equal(app.issuer, "Fleetum");
    const box = encrypt(u, app.secret.base32);
    assert.ok(!box.includes(app.secret.base32));
    assert.equal(Buffer.from(box, "base64").length, 12 + Buffer.byteLength(app.secret.base32) + 16);
    assert.equal(decrypt(u, box), app.secret.base32);
    assert.throws(() => decrypt({ ...u, tenantId: "elsewhere" }, box));
    assert.throws(() => decrypt({ ...u, userId: "elsewhere" }, box));
    const valid = app.generate({ timestamp: now });
    const step = acceptedStep(u, box, valid, null, now);
    assert.throws(() => acceptedStep(u, box, valid, step, now));
    assert.throws(() => acceptedStep(u, box, "abc", null, now));
    const window = new Set([-1, 0, 1].map((i) => app.generate({ timestamp: now + i * 30000 })));
    const wrong = Array.from({ length: 4 }, (_, i) => String(i).padStart(6, "0")).find(
      (c) => !window.has(c),
    )!;
    assert.throws(() => acceptedStep(u, box, wrong, null, now));
    let age = 2;
    while (window.has(app.generate({ timestamp: now - age * 30000 }))) age++;
    assert.throws(() => acceptedStep(u, box, app.generate({ timestamp: now - age * 30000 }), null, now));
  } finally {
    if (prior === undefined) delete process.env.ACCOUNT_TOTP_KEY;
    else process.env.ACCOUNT_TOTP_KEY = prior;
  }
});
test("Recovery set is one-time, hashed, normalized and rate limited", async () => {
  const { codes, hashes } = recoverySet();
  assert.equal(new Set(codes).size, 8);
  assert.ok(codes.every((c, i) => hash(c.replaceAll("-", "")) === hashes[i] && !hashes.includes(c)));
  const row = { ...u, encrypted: "enabled", recovery: hashes } as AccountSecurity;
  assert.throws(() => canAttempt({ ...row, blockedUntil: new Date(Date.now() + 60000) }));
  const tx = {
    accountSecurity: {
      updateMany: async ({ data }: any) => {
        row.recovery = data.recovery;
        return { count: 1 };
      },
    },
    accountEvent: { create: async () => ({}) },
    user: { findFirst: async () => null },
  };
  assert.equal(await consumeCode(tx as any, row, codes[0].toUpperCase()), "RECOVERY");
  assert.equal(row.recovery.length, 7);
  await assert.rejects(consumeCode(tx as any, row, codes[0]));
});
test("An enrolled key is protected until a secure alternative exists", async () => {
  const tx = {
    accountKey: { findFirst: async () => ({}), count: async () => 1 },
    accountSecurity: { findUnique: async () => null },
  };
  await assert.rejects(removeKey(tx as any, u, "test", 0), { code: "LAST_FACTOR" });
  tx.accountKey.count = async () => 2;
  await assert.rejects(removeKey(tx as any, u, "test", 2), { code: "LAST_FACTOR" });
});
test("Per-role strength, limited enrollment, inactivity and absolute deadlines", () => {
  const rules = {
    ...cfg,
    requiredRoles: ["MANAGER" as const],
    strongAdmin: true,
    idleMinutes: 5,
    maxMinutes: 15,
  };
  assert.equal(strength(rules, ["ADMIN", "MANAGER"]), 2);
  assert.equal(strength(rules, ["MANAGER"]), 1);
  assert.equal(strength(rules, ["OPERATOR"]), 0);
  assert.ok(!enough(1, "PASSWORD") && !enough(2, "RECOVERY") && enough(2, "PASSKEY"));
  const s = { authenticatedAt: new Date(), lastSeenAt: new Date(), method: "PASSKEY" };
  assert.ok(expired(rules, { ...s, lastSeenAt: new Date(now - 310000) }));
  assert.ok(expired(rules, { ...s, authenticatedAt: new Date(now - 910000) }));
  assertSession(s, rules, ["ADMIN"]);
  assert.throws(() => assertSession(s, { ...cfg, allowKeys: false }, ["VIEWER"]));
  assert.throws(() =>
    assertSession({ ...s, method: "ENROLL", authenticatedAt: new Date(now - 610000) }, cfg, ["ADMIN"]),
  );
});
test("Security notices contain only a generic event, no authentication material", async () => {
  let stored = false;
  const tx = {
    accountEvent: {
      create: async ({ data }: any) => {
        stored = true;
        assert.deepEqual(Object.keys(data).sort(), ["kind", "method", "tenantId", "userId"]);
        return { id: "test-event" };
      },
    },
    user: { findFirst: async () => ({ email: "qa@example.invalid" }) },
    emailQueue: {
      create: async ({ data }: any) => {
        assert.equal(data.type, "ACCOUNT_SECURITY");
        assert.equal(data.recipient, "qa@example.invalid");
        assert.ok(!/https?:|@/.test(data.body));
      },
    },
  };
  await notify(tx as any, u, "Passkey registrata");
  assert.ok(stored);
});

test("A pilot binds one profile in one tenant. Company policy, bulk logout and other registrations stay blocked", async () => {
  const prior = process.env.ACCOUNT_SECURITY_PILOT;
  const enrollment = process.env.ACCOUNT_PASSKEY_ENROLLMENT;
  delete process.env.ACCOUNT_PASSKEY_ENROLLMENT;
  const pilot = { ...u, sessionId: "session-a" };
  const sibling = { ...pilot, userId: "other" };
  const outside = { ...pilot, tenantId: "other" };
  try {
    for (const invalid of ["", "all", " * ", "abc"]) {
      process.env.ACCOUNT_SECURITY_PILOT = invalid;
      assert.equal(localTrial(), false);
      assert.equal(mayEnroll(pilot), false);
    }
    process.env.ACCOUNT_SECURITY_PILOT = accountBinding(pilot);
    assert.equal(localTrial(), false);
    assert.equal(mayEnroll(pilot), true);
    assert.equal(mayEnrollPasskey(pilot), true);
    for (const actor of [sibling, outside]) {
      assert.equal(mayEnroll(actor), false);
      assert.equal(mayEnrollPasskey(actor), false);
      await assert.rejects(permissionForEnrollment(actor), { code: "FACTOR_UNAVAILABLE" });
      for (const op of ["passkey/register", "totp/start", "totp/finish", "alerts"]) {
        await assert.rejects(updateSecurity(actor, op, {}), { code: "FACTOR_UNAVAILABLE" });
      }
    }
    for (const value of ["pilot", "ALL", "*", "all ", "true", ""]) {
      process.env.ACCOUNT_PASSKEY_ENROLLMENT = value;
      assert.equal(mayEnrollPasskey(sibling), false);
    }
    process.env.ACCOUNT_PASSKEY_ENROLLMENT = "all";
    for (const actor of [sibling, outside]) {
      assert.equal(mayEnrollPasskey(actor), true);
      assert.equal(mayEnroll(actor), false);
      for (const op of ["totp/start", "totp/finish", "alerts", "policy", "revoke-company"]) {
        await assert.rejects(updateSecurity(actor, op, {}), { code: "FACTOR_UNAVAILABLE" });
      }
    }
    for (const op of ["policy", "revoke-company"]) {
      await assert.rejects(updateSecurity(pilot, op, {}), { code: "FACTOR_UNAVAILABLE" });
    }
  } finally {
    if (enrollment === undefined) delete process.env.ACCOUNT_PASSKEY_ENROLLMENT;
    else process.env.ACCOUNT_PASSKEY_ENROLLMENT = enrollment;
    if (prior === undefined) delete process.env.ACCOUNT_SECURITY_PILOT;
    else process.env.ACCOUNT_SECURITY_PILOT = prior;
  }
});
