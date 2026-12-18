import { Prisma } from "@prisma/client";
import { prisma } from "../../infrastructure/database/prisma/client.js";

const inactivityPeriod = 30 * 86_400_000;
type Review = "recent" | "protected" | "manual" | "review";

// Internal, read-only triage for one reference. Never an authorization to delete.
// Mail conversations, external billing and legal holds still need individual review.
export async function reviewPendingSignup(tenantId: string): Promise<Review> {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(tenantId)) return "manual";
  return prisma.$transaction(async tx => {
    const now = new Date();
    const cutoff = new Date(+now - inactivityPeriod);
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: {
      isActive: true, deletedAt: true, createdAt: true, updatedAt: true,
      tenantProfile: { select: { updatedAt: true } },
      tenantSubscription: { select: {
        status: true, provider: true, stripeCustomerId: true, stripeSubscriptionId: true,
        currentPeriodEnd: true, trialEndsAt: true, canceledAt: true, updatedAt: true
      } },
      users: { take: 2, select: { id: true, status: true, deletedAt: true, updatedAt: true } },
      _count: { select: {
        vehicles: true, rentalCustomers: true, rentalBookings: true, bookingContracts: true,
        storedFileObjects: true, invoices: true, billingEvents: true, sites: true
      } }
    } });
    const plan = tenant?.tenantSubscription;
    if (!tenant || !plan) return "manual";
    const user = tenant.users[0];
    if (!tenant.isActive || tenant.deletedAt || tenant.users.length !== 1 || !user ||
        user.status !== "ACTIVE" || user.deletedAt || plan.provider !== "stripe" ||
        plan.status !== "PENDING" || plan.stripeCustomerId || plan.stripeSubscriptionId ||
        plan.currentPeriodEnd || plan.trialEndsAt || plan.canceledAt ||
        Object.values(tenant._count).some(count => count > 0)) return "protected";

    const origin = await tx.auditLog.findFirst({ where: {
      tenantId, userId: user.id, resource: "tenant", resourceId: tenantId,
      action: "PLATFORM_LICENSE_UPDATED", details: { path: ["source"], equals: "signup_pending_billing" }
    }, select: { createdAt: true } });
    if (!origin) return "manual";
    if ([tenant.createdAt, tenant.updatedAt, tenant.tenantProfile?.updatedAt, user.updatedAt,
      plan.updatedAt, origin.createdAt].some(date => date && date >= cutoff)) return "recent";

    const recent = { gte: cutoff };
    const recentAccess = await tx.user.findFirst({ where: { tenantId, id: user.id, OR: [
      { refreshSessions: { some: { tenantId, OR: [
        { updatedAt: recent }, { createdAt: recent }, { revokedAt: recent },
        { revokedAt: null, expiresAt: { gt: now } }
      ] } } },
      { passwordResetTokens: { some: { OR: [
        { createdAt: recent }, { usedAt: recent }, { usedAt: null, expiresAt: { gt: now } }
      ] } } },
      { invitationTokens: { some: { OR: [
        { createdAt: recent }, { usedAt: recent }, { usedAt: null, expiresAt: { gt: now } }
      ] } } },
      { privacyAcceptances: { some: { tenantId, acceptedAt: recent } } }
    ] }, select: { id: true } });
    if (recentAccess || await tx.auditLog.findFirst({
      where: { tenantId, createdAt: recent }, select: { id: true }
    })) return "recent";
    return "review";
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
