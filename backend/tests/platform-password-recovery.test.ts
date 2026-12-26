import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import bcrypt from "bcryptjs";
import { PlatformAdminService } from "../src/application/services/platform-admin-service.js";
import { env } from "../src/shared/config/env.js";

type OtpRecord = {
  key: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
};

const makeService = () => {
  const otps = new Map<string, OtpRecord>();
  const sentMessages: Array<{ text: string }> = [];
  const trustedDevices: Array<Record<string, unknown>> = [];
  const securityEvents: Array<Record<string, unknown>> = [];
  let passwordHash: string | null = null;
  let resetRequests = 0;
  let resetsCleared = 0;
  let loginSuccesses = 0;

  const operations = {
    credential: async () => passwordHash ? { passwordHash, passwordChangedAt: new Date(0) } : null,
    putChallenge: async (record: Omit<OtpRecord, "attempts">) => { otps.set(record.key, { ...record, attempts: 0 }); },
    consume: async (key: string, hash: string) => {
      const row = otps.get(key);
      if (!row || row.expiresAt <= new Date()) return "expired";
      if (row.attempts >= 5) return "locked";
      if (row.codeHash !== hash) { row.attempts++; return "invalid"; }
      otps.delete(key);
      return "accepted";
    },
    replaceCredential: async (_email: string, nextHash: string) => {
      passwordHash = nextHash;
      otps.clear();
      trustedDevices.length = 0;
      securityEvents.push({ action: "PLATFORM_TRUSTED_DEVICES_REVOKED_AFTER_PASSWORD_RESET" });
    },
    trustDevice: async (input: Record<string, unknown>) => {
      trustedDevices.push(input);
      securityEvents.push({ action: "PLATFORM_TRUSTED_DEVICE_CREATED" });
    }
  };

  const authStore = {
    findPasswordCredential: async () => passwordHash ? { passwordHash } : null,
    findActiveOtp: async (key: string, now: Date) => {
      const record = otps.get(key);
      return record && record.expiresAt > now ? record : null;
    },
    withOtpTransaction: async (work: (ops: typeof operations) => Promise<unknown>) => work(operations),
    listTrustedDevices: async () => [],
    revokeTrustedDevice: async () => {},
    appendSecurityEvent: async (input: Record<string, unknown>) => {
      securityEvents.push(input);
    }
  };

  const loginGuard = {
    assertAllowed: async () => {},
    registerFailure: async () => ({ locked: false, failures: 1 }),
    registerSuccess: async () => { loginSuccesses += 1; },
    requestPasswordReset: async () => { resetRequests += 1; },
    assertPasswordResetAllowed: async () => {},
    clearPasswordReset: async () => { resetsCleared += 1; }
  };

  const service = new PlatformAdminService(
    {} as any,
    { notify: async () => {} } as any,
    loginGuard as any,
    authStore as any,
    {
      send: async (input: { text: string }) => {
        sentMessages.push({ text: input.text });
        return { provider: "resend" as const, id: "email_test" };
      }
    }
  );

  return {
    service,
    otps,
    sentMessages,
    getPasswordHash: () => passwordHash,
    setPasswordHash: (value: string) => {
      passwordHash = value;
    },
    getResetRequests: () => resetRequests,
    getResetsCleared: () => resetsCleared,
    getLoginSuccesses: () => loginSuccesses,
    getTrustedDevices: () => trustedDevices,
    getSecurityEvents: () => securityEvents
  };
};

test("platform password recovery verifies OTP before password update and does not create a platform session", async () => {
  const fixture = makeService();
  const email = env.PLATFORM_ADMIN_EMAIL;

  const request = await fixture.service.requestPasswordReset({ email, ip: "127.0.0.1" });
  assert.match(request.message, /codice OTP/i);
  assert.equal(fixture.getResetRequests(), 1);
  assert.equal(fixture.sentMessages.length, 1);

  const code = fixture.sentMessages[0]?.text.match(/: (\d{6})/)?.[1];
  assert.ok(code);
  assert.ok(fixture.otps.has(`password-reset:${email}`));

  const verification = await fixture.service.verifyPasswordReset({
    email,
    otp: code,
    ip: "127.0.0.1"
  });

  assert.match(verification.message, /Codice OTP verificato/i);
  assert.equal(typeof verification.resetToken, "string");
  assert.equal(fixture.otps.has(`password-reset:${email}`), false);
  assert.equal([...fixture.otps.keys()].filter((key) => key.startsWith("password-reset-token:")).length, 1);

  const result = await fixture.service.confirmPasswordReset({
    resetToken: verification.resetToken,
    newPassword: "a-new-platform-password-with-16-chars",
    ip: "127.0.0.1"
  });

  assert.match(result.message, /Password aggiornata/i);
  assert.equal("token" in result, false);
  assert.equal(fixture.otps.has(`password-reset:${email}`), false);
  assert.equal(fixture.getResetsCleared(), 1);
  assert.equal(fixture.getLoginSuccesses(), 1);
  assert.equal(await bcrypt.compare("a-new-platform-password-with-16-chars", fixture.getPasswordHash()!), true);

  await assert.rejects(
    fixture.service.confirmPasswordReset({
      resetToken: verification.resetToken,
      newPassword: "another-platform-password-with-16-chars",
      ip: "127.0.0.1"
    }),
    (error: { code?: string }) => error.code === "PLATFORM_PASSWORD_RESET_TOKEN_EXPIRED"
  );
});

test("platform password recovery returns a generic response for an unauthorized email without sending an OTP", async () => {
  const fixture = makeService();
  const result = await fixture.service.requestPasswordReset({ email: "unknown@example.test", ip: "127.0.0.1" });

  assert.match(result.message, /autorizzato/i);
  assert.equal(fixture.sentMessages.length, 0);
  assert.equal(fixture.otps.size, 0);
});

test("platform password recovery rejects an invalid OTP and records an attempt", async () => {
  const fixture = makeService();
  const email = env.PLATFORM_ADMIN_EMAIL;
  const key = `password-reset:${email}`;
  fixture.otps.set(key, {
    key,
    codeHash: crypto.createHash("sha256").update("123456").digest("hex"),
    expiresAt: new Date(Date.now() + 60_000),
    attempts: 0
  });

  await assert.rejects(
    fixture.service.verifyPasswordReset({
      email,
      otp: "654321",
      ip: "127.0.0.1"
    }),
    (error: { code?: string }) => error.code === "PLATFORM_PASSWORD_RESET_INVALID"
  );

  assert.equal(fixture.otps.get(key)?.attempts, 1);
});

test("platform login can create a trusted device only after a valid OTP", async () => {
  const fixture = makeService();
  const email = env.PLATFORM_ADMIN_EMAIL;
  const password = "valid-platform-password-with-16-chars";
  fixture.setPasswordHash(await bcrypt.hash(password, 12));

  const firstStep = await fixture.service.login({
    email,
    password,
    ip: "127.0.0.1"
  });

  assert.equal(firstStep.requiresOtp, true);
  const code = fixture.sentMessages.at(-1)?.text.match(/: (\d{6})/)?.[1];
  assert.ok(code);

  const result = await fixture.service.login({
    email,
    password,
    otp: code,
    ip: "127.0.0.1",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    trustDevice: true
  });

  assert.equal(typeof result.token, "string");
  assert.ok("trustedDevice" in result);
  assert.equal(fixture.getTrustedDevices().length, 1);
  assert.equal(fixture.getSecurityEvents().some((event) => event.action === "PLATFORM_TRUSTED_DEVICE_CREATED"), true);
});

test("Platform stores a per-challenge reset verifier and refuses an obsolete or expired challenge", async () => {
  const fixture = makeService();
  const email = env.PLATFORM_ADMIN_EMAIL;
  const ip = "127.0.0.1";
  await fixture.service.requestPasswordReset({ email: email.toUpperCase(), ip });
  const otp = fixture.sentMessages.at(-1)?.text.match(/: (\d{6})/)?.[1];
  assert.ok(otp);
  const { resetToken } = await fixture.service.verifyPasswordReset({ email, ip, otp });
  const row = [...fixture.otps.values()].find(record => record.key.startsWith("password-reset-token:"));
  assert.ok(row);
  const jti = row.key.slice("password-reset-token:".length);
  assert.ok(jti);
  const reference = crypto.scryptSync(resetToken, "fleetum:platform:reset:v1:" + jti, 32).toString("hex");
  assert.ok(row.codeHash === reference);
  const request = { resetToken, ip, newPassword: "synthetic-password-for-local-test-only" };
  const expected = row.codeHash;
  row.codeHash = "0".repeat(64);
  await assert.rejects(fixture.service.confirmPasswordReset(request), { code: "PLATFORM_PASSWORD_RESET_TOKEN_INVALID" });
  row.codeHash = expected;
  row.expiresAt = new Date(0);
  await assert.rejects(fixture.service.confirmPasswordReset(request), { code: "PLATFORM_PASSWORD_RESET_TOKEN_EXPIRED" });
  assert.equal(fixture.getPasswordHash(), null);
  assert.equal(fixture.getLoginSuccesses(), 0);
});
