import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { reviewPendingSignup } from "../../src/application/services/signup-retention-review.js";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.RUN_TENANT_ISOLATION_TESTS, "1");
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/fleetum_ci");
const now = new Date();
const old = new Date(+now - 31 * 86_400_000);
const dated = { createdAt: old, updatedAt: old };

test("review only the requested inactive signup, without disclosing or changing data", async t => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  await prisma.tenant.create({ data: {
    id: tenantId, name: "Synthetic review", ...dated,
    users: { create: { id: userId, email: userId + "@example.invalid", passwordHash: "disabled",
      firstName: "QA", lastName: "Review", ...dated } },
    tenantSubscription: { create: { status: "PENDING", provider: "stripe", ...dated } }
  } });
  t.after(async () => {
    await prisma.refreshSession.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.storedFileObject.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.tenantSubscription.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
  });
  assert.equal(await reviewPendingSignup(randomUUID()), "manual");
  assert.equal(await reviewPendingSignup(tenantId), "manual");
  await prisma.auditLog.create({data: { tenantId, userId, resourceId: tenantId,
    action: "PLATFORM_LICENSE_UPDATED", resource: "tenant", createdAt: old,
    details: {source: "signup_pending_billing"} }});
  const first = await prisma.tenant.findUniqueOrThrow({where: {id: tenantId}});
  assert.equal(await reviewPendingSignup(tenantId), "review");
  assert.deepEqual(await prisma.tenant.findUnique({where: {id: tenantId}}), first);

  const update = (status: string, stripeCustomerId: string | null = null) =>
    prisma.tenantSubscription.update({ where: {tenantId}, data: {status, stripeCustomerId, updatedAt:old} });
  await update("ACTIVE");
  assert.equal(await reviewPendingSignup(tenantId), "protected");
  await update("PENDING", "synthetic");
  assert.equal(await reviewPendingSignup(tenantId), "protected");
  await update("PENDING");
  await prisma.refreshSession.create({data:{tenantId,userId,tokenHash:randomUUID(),
    expiresAt: new Date(+now - 1000), revokedAt: now}});
  assert.equal(await reviewPendingSignup(tenantId), "recent");
  await prisma.refreshSession.deleteMany({where:{tenantId}});
  await prisma.storedFileObject.create({data:{tenantId,provider:"local",sizeBytes:30,
    storageKey:"synthetic-" + randomUUID(),createdAt:old}});
  assert.equal(await reviewPendingSignup(tenantId), "protected");
});
