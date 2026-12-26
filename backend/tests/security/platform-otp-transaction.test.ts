import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { assertSyntheticDatabase } from "../helpers/synthetic-database.js";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const schema = "g2_" + randomUUID().replaceAll("-", "");
const email = "founder@g2.example.test";
const ip = "127.0.0.1";
const password = "Legacy1!" + "é".repeat(40);
const nextPassword = "Updated2!" + "x".repeat(63);

describe("Platform credential transitions on isolated PostgreSQL", () => {
  let db: typeof import("../../src/infrastructure/database/prisma/client.js").prisma;
  let service: import("../../src/application/services/platform-admin-service.js").PlatformAdminService;
  let transact: typeof import("../../src/application/services/platform-otp-store.js").withPlatformOtpTransaction;
  let checkSession: typeof import("../../src/interfaces/http/middlewares/platform-auth.js").requirePlatformAuth;
  let bootstrap: PrismaClient;
  let created = false;
  let mailCode = "";

  before(async () => {
    assertSyntheticDatabase();
    const url = new URL(process.env.DATABASE_URL!);
    assert.match(schema, /^g2_[a-f0-9]{32}$/);
    bootstrap = new PrismaClient({ datasourceUrl: url.toString() });
    await bootstrap.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    url.searchParams.set("schema", schema);
    process.env.DATABASE_URL = url.toString();
    process.env.PLATFORM_ADMIN_EMAIL = email;
    process.env.PLATFORM_TRUSTED_DEVICE_ENABLED = "true";
    // Copy only the structure and indexes of the four migrated, independent Platform tables.
    // The global reset revokes every trusted device, so this suite owns its entire schema.
    for (const table of ["PlatformAdminCredential", "PlatformOtpChallenge", "PlatformTrustedDevice", "PlatformSecurityEvent"]) {
      await bootstrap.$executeRawUnsafe(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    ({ prisma: db } = await import("../../src/infrastructure/database/prisma/client.js"));
    ({ withPlatformOtpTransaction: transact } = await import("../../src/application/services/platform-otp-store.js"));
    ({ requirePlatformAuth: checkSession } = await import("../../src/interfaces/http/middlewares/platform-auth.js"));
    const { PlatformAdminService } = await import("../../src/application/services/platform-admin-service.js");
    const quiet = async () => {};
    service = new PlatformAdminService({} as any, { notify: quiet } as any, {
      assertAllowed: quiet, registerSuccess: quiet, requestPasswordReset: quiet,
      assertPasswordResetAllowed: quiet, clearPasswordReset: quiet, registerFailure: async () => ({ locked: false, failures: 1 })
    } as any, undefined, { send: async input => {
      const match = input.text?.match(/: (\d{6})/);
      assert.ok(match);
      mailCode = match[1];
      return { provider: "resend", id: "local-mail" };
    } });
    await db.platformAdminCredential.create({ data: { email, passwordHash: await bcrypt.hash(password, 4) } });
  });

  after(async () => {
    await db?.$disconnect();
    if (created) await bootstrap.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await bootstrap?.$disconnect();
  });

  async function sessionError(token: string) {
    let code: string | null = null;
    await checkSession({ headers: { authorization: `Bearer ${token}` } } as any, {} as any, (error?: any) => { code = error?.code ?? null; });
    return code;
  }

  it("rolls back both the consumed challenge and its successor if their transaction fails", async () => {
    const key = "test:atomic";
    const nextKey = "test:successor";
    const hash = digest("local-test-value");
    const expiresAt = new Date(Date.now() + 60_000);
    await transact(tx => tx.putChallenge({ key, codeHash: hash, expiresAt }));
    await assert.rejects(transact(async tx => {
      assert.equal(await tx.consume(key, hash), "accepted");
      await tx.putChallenge({ key: nextKey, codeHash: hash, expiresAt });
      throw new Error("synthetic rollback");
    }), /synthetic rollback/);
    assert.equal(await db.platformOtpChallenge.count({ where: { key } }), 1);
    assert.equal(await db.platformOtpChallenge.count({ where: { key: nextKey } }), 0);
  });

  it("rolls back a password reset, pending codes, device revocation and its audit event together", async () => {
    const key = "password-reset-token:local-rollback";
    const expiresAt = new Date(Date.now() + 60_000);
    const codeHash = digest("local-rollback");
    const device = await db.platformTrustedDevice.create({ data: {
      deviceId: "local-rollback", tokenHash: codeHash, userAgentHash: codeHash, expiresAt
    } });
    const credential = await db.platformAdminCredential.findUniqueOrThrow({ where: { email } });
    await transact(tx => tx.putChallenge({ key, codeHash, expiresAt }));
    await assert.rejects(transact(async tx => {
      assert.equal(await tx.consume(key, codeHash), "accepted");
      await tx.replaceCredential(email, credential.passwordHash, null);
      throw new Error("synthetic rollback");
    }), /synthetic rollback/);
    assert.deepEqual(await db.platformAdminCredential.findUniqueOrThrow({ where: { email } }), credential);
    assert.equal(await db.platformOtpChallenge.count({ where: { key } }), 1);
    assert.equal((await db.platformTrustedDevice.findUniqueOrThrow({ where: { id: device.id } })).revokedAt, null);
    assert.equal(await db.platformSecurityEvent.count(), 0);
    await db.platformTrustedDevice.delete({ where: { id: device.id } });
  });

  it("enforces expiry and the attempt limit and allows a newly issued challenge", async () => {
    const key = "test:limits";
    const hash = digest("local-code");
    await transact(tx => tx.putChallenge({ key, codeHash: hash, expiresAt: new Date(Date.now() - 1) }));
    assert.equal(await transact(tx => tx.consume(key, hash)), "expired");
    const valid = { key, codeHash: hash, expiresAt: new Date(Date.now() + 60_000) };
    await transact(tx => tx.putChallenge(valid));
    for (let n = 0; n < 5; n++) assert.equal(await transact(tx => tx.consume(key, digest("other-code"))), "invalid");
    assert.equal(await transact(tx => tx.consume(key, hash)), "locked");
    assert.equal(await transact(tx => tx.consume(key, hash)), "expired");
    await transact(tx => tx.putChallenge(valid));
    assert.equal(await transact(tx => tx.consume(key, hash)), "accepted");
  });

  it("issues one login and one reset result, revokes old access, then accepts the new password", async () => {
    const { verifyPlatformTrustedDevice } = await import("../../src/interfaces/http/middlewares/platform-ip-allowlist.js");
    const { setPlatformTrustedDeviceCookie, PLATFORM_TRUSTED_DEVICE_COOKIE } =
      await import("../../src/interfaces/http/utils/platform-trusted-device-cookies.js");
    const accepted = (value: string, agent?: string) =>
      verifyPlatformTrustedDevice({ headers: {
        cookie: PLATFORM_TRUSTED_DEVICE_COOKIE + "=" + value, "user-agent": agent
      } } as any, ip);
    let sealed = "";
    let legacy = "";
    const login = async (value: string) => {
      await service.login({ email, ip, password: value });
      const args = { email, ip, password: value, otp: mailCode, trustDevice: true };
      const results = await Promise.allSettled([service.login(args), service.login(args)]);
      const successes = results.filter(r => r.status === "fulfilled");
      assert.equal(successes.length, 1);
      const failures = results.filter(r => r.status === "rejected");
      assert.equal(failures[0].reason.code, "PLATFORM_OTP_EXPIRED");
      const reply = successes[0].value;
      assert.ok("token" in reply && reply.token);
      assert.ok("trustedDevice" in reply && reply.trustedDevice);
      legacy = reply.trustedDevice.cookieValue;
      setPlatformTrustedDeviceCookie({
        cookie: (_name: string, wire: string) => { sealed = wire; }
      } as any, legacy, reply.trustedDevice.expiresAt);
      assert.ok(sealed.startsWith("fc1.") && sealed !== legacy);
      return reply.token;
    };
    const resetArgs = async () => {
      await service.requestPasswordReset({ email, ip });
      return { email, ip, otp: mailCode };
    };
    const oldSession = await login(password);
    assert.equal(await sessionError(oldSession), null);
    assert.equal(await db.platformTrustedDevice.count({ where: { revokedAt: null } }), 1);
    assert.equal(await accepted(sealed), true);
    assert.equal(await accepted(legacy), true);
    assert.equal(await accepted(sealed, "different QA browser"), false);
    const device = await db.platformTrustedDevice.findFirstOrThrow({ where: { revokedAt: null } });
    await db.platformTrustedDevice.update({ where: { id: device.id }, data: { expiresAt: new Date(0) } });
    assert.equal(await accepted(sealed), false);
    assert.equal(await accepted(legacy), false);
    await db.platformTrustedDevice.update({ where: { id: device.id }, data: { expiresAt: device.expiresAt } });
    const previous = await service.verifyPasswordReset(await resetArgs());
    const args = await resetArgs();
    const exchange = await Promise.allSettled([service.verifyPasswordReset(args), service.verifyPasswordReset(args)]);
    const grants = exchange.filter(r => r.status === "fulfilled");
    assert.equal(grants.length, 1);
    assert.equal(exchange.find(r => r.status === "rejected")?.reason.code, "PLATFORM_PASSWORD_RESET_EXPIRED");
    const resetToken = grants[0].value.resetToken;

    await assert.rejects(service.confirmPasswordReset({ resetToken, ip, newPassword: nextPassword + "x" }), { code: "VALIDATION_ERROR" });
    await resetArgs(); // Another pending recovery must be retired on success.
    await service.login({ email, password, ip });
    const confirm = { resetToken, ip, newPassword: nextPassword };
    const results = await Promise.allSettled([service.confirmPasswordReset(confirm), service.confirmPasswordReset(confirm)]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(results.find(r => r.status === "rejected")?.reason.code, "PLATFORM_PASSWORD_RESET_TOKEN_EXPIRED");
    assert.equal(await db.platformTrustedDevice.count({ where: { revokedAt: null } }), 0);
    assert.equal(await db.platformSecurityEvent.count({ where: { action: "PLATFORM_TRUSTED_DEVICES_REVOKED_AFTER_PASSWORD_RESET" } }), 1);
    assert.equal(await db.platformOtpChallenge.count({ where: { OR: [
      { key: { startsWith: "password-reset" } }, { key: `login:${email}` }
    ] } }), 0);
    await assert.rejects(service.confirmPasswordReset({ ...confirm, resetToken: previous.resetToken }), { code: "PLATFORM_PASSWORD_RESET_TOKEN_EXPIRED" });
    assert.equal(await sessionError(oldSession), "PLATFORM_SESSION_REVOKED");
    assert.equal(await accepted(sealed), false);
    assert.equal(await accepted(legacy), false);
    await assert.rejects(service.login({ email, ip, password }), { code: "UNAUTHORIZED" });
    assert.equal(await sessionError(await login(nextPassword)), null);
  });
});
