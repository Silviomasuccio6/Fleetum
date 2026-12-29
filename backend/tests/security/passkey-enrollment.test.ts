import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { permissionForEnrollment, summary, updateSecurity } from "../../src/application/services/account-center.js";
import { registerOptions } from "../../src/application/services/account-passkeys.js";

test("optional passkeys still require the account, tenant policy and fresh verification", async () => {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.RUN_TENANT_ISOLATION_TESTS, "1");
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.pathname, "/fleetum_ci");
  const previous = { ...process.env };
  const tenant = await prisma.tenant.create({ data: { name: "Synthetic " + randomUUID() } });
  const tenantId = tenant.id;
  const email = randomUUID() + "@example.invalid";
  try {
    process.env.ACCOUNT_SECURITY_PILOT = "unrelated-pilot";
    process.env.ACCOUNT_PASSKEY_ENROLLMENT = "all";
    const user = await prisma.user.create({ data: {
      tenantId, email, firstName: "Synthetic", lastName: "Passkey", passwordHash: "fixture", status: "ACTIVE",
    } });
    const session = await prisma.refreshSession.create({ data: {
      tenantId, userId: user.id, tokenHash: randomUUID(), method: "PASSWORD",
      expiresAt: new Date(Date.now() + 600_000),
    } });
    const actor = { userId: user.id, tenantId, sessionId: session.id };
    const settings = await summary(actor);
    assert.equal(settings.canEnrollPasskey, true);
    assert.equal(settings.canEnroll, false);
    assert.equal(settings.admin, false);
    await assert.rejects(permissionForEnrollment(actor), { code: "RECENT_REQUIRED" });
    await assert.rejects(permissionForEnrollment({ ...actor, tenantId: randomUUID() }), { code: "FACTOR_INVALID" });
    const where = { id: session.id };
    await prisma.refreshSession.update({ where, data: { verifiedAt: new Date(Date.now() - 301_000) } });
    await assert.rejects(permissionForEnrollment(actor), { code: "RECENT_REQUIRED" });
    await prisma.refreshSession.update({ where, data: { verifiedAt: new Date() } });
    assert.equal(await permissionForEnrollment(actor), email);
    const { ticket, options } = await registerOptions(actor, email);
    assert.equal(options.authenticatorSelection?.residentKey, "required");
    assert.equal(options.authenticatorSelection?.userVerification, "required");
    await prisma.accountPolicy.create({ data: { tenantId, allowKeys: false } });
    assert.equal((await summary(actor)).canEnrollPasskey, false);
    await assert.rejects(permissionForEnrollment(actor), { code: "FACTOR_UNAVAILABLE" });
    await assert.rejects(registerOptions(actor, email), { code: "FACTOR_UNAVAILABLE" });
    await assert.rejects(updateSecurity(actor, "passkey/register", { name: "QA", response: {} }, ticket),
      { code: "FACTOR_UNAVAILABLE" });
    assert.equal(await prisma.accountKey.count({ where: { tenantId } }), 0);
    await prisma.accountPolicy.update({ where: { tenantId }, data: { allowKeys: true } });
    process.env.ACCOUNT_PASSKEY_ENROLLMENT = "pilot";
    assert.equal((await summary(actor)).canEnrollPasskey, false);
    await assert.rejects(permissionForEnrollment(actor), { code: "FACTOR_UNAVAILABLE" });
    process.env.ACCOUNT_PASSKEY_ENROLLMENT = "all";
    await prisma.refreshSession.update({ where, data: { revokedAt: new Date() } });
    await assert.rejects(permissionForEnrollment(actor), { code: "FACTOR_INVALID" });
  } finally {
    for (const key of ["ACCOUNT_SECURITY_PILOT", "ACCOUNT_PASSKEY_ENROLLMENT"]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await prisma.accountChallenge.deleteMany({ where: { tenantId } });
    await prisma.refreshSession.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  }
});
