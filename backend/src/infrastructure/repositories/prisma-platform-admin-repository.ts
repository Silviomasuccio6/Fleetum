import { AppError } from "../../shared/errors/app-error.js";
import { ManualRenewal, PlatformAdminRepository, PlatformAuditEvent, PlatformLicense, PlatformTenantRow } from "../../domain/repositories/platform-admin-repository.js";
import { preservePlatformLicenseBillingLink } from "../../application/services/platform-license-billing-link.js";
import { readTenantSubscription, upsertTenantSubscription } from "../../application/services/tenant-subscription-service.js";
import { prisma } from "../database/prisma/client.js";

const PLATFORM_ACTIONS = [
  "PLATFORM_LICENSE_UPDATED",
  "PLATFORM_LICENSE_QUICK_ACTION",
  "PLATFORM_TENANT_STATUS_CHANGED"
] as const;

const parseLicenseFromDetails = (details: unknown): PlatformLicense | null => {
  if (!details || typeof details !== "object") return null;
  const payload = details as Record<string, unknown>;
  const source = payload.after && typeof payload.after === "object" ? (payload.after as Record<string, unknown>) : payload;

  return {
    plan: String(source.plan ?? "STARTER"),
    seats: Number(source.seats ?? 3),
    status: String(source.status ?? "PENDING") as PlatformLicense["status"],
    expiresAt: source.expiresAt ? String(source.expiresAt) : null,
    updatedAt: source.updatedAt ? String(source.updatedAt) : undefined,
    priceMonthly:
      Number.isFinite(Number(source.priceMonthly)) && Number(source.priceMonthly) > 0
        ? Number(source.priceMonthly)
        : null,
    billingCycle: source.billingCycle === "yearly" ? "yearly" : "monthly"
  };
};

export class PrismaPlatformAdminRepository implements PlatformAdminRepository {
  async listTenants(): Promise<PlatformTenantRow[]> {
    return prisma.tenant.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        users: {
          where: { deletedAt: null },
          include: { roles: { include: { role: { select: { key: true } } } } }
        },
        tenantProfile: {
          select: {
            legalName: true,
            tradeName: true,
            vatNumber: true,
            email: true,
            phone: true,
            profileCompletedAt: true
          }
        },
        tenantBranding: { select: { logoFilePath: true } },
        _count: { select: { users: true, vehicles: true, stoppages: true } }
      }
    }) as unknown as PlatformTenantRow[];
  }

  async getTenantById(tenantId: string): Promise<{ id: string; name: string; isActive: boolean } | null> {
    return prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, isActive: true }
    });
  }

  async getTenantCompanyProfile(tenantId: string): Promise<unknown | null> {
    return prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        tenantProfile: true,
        tenantBranding: true,
        // Keep the existing Platform payload. Rental defaults belong to the operator's workspace.
        tenantLegalSettings: {
          select: {
            id: true,
            tenantId: true,
            contractFooterText: true,
            defaultContractTerms: true,
            privacyNoticeVersion: true,
            termsVersion: true,
            dpaVersion: true,
            createdAt: true,
            updatedAt: true
          }
        }
      }
    });
  }

  async setTenantActive(
    tenantId: string,
    isActive: boolean,
    audit: { actorUserId: string; sourceIp: string }
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const [lockedTenant] = await tx.$queryRaw<Array<{ isActive: boolean }>>`
        SELECT "isActive" FROM "Tenant" WHERE "id" = ${tenantId} FOR NO KEY UPDATE
      `;
      if (!lockedTenant) throw new Error(`Tenant ${tenantId} not found while changing status`);
      const changed = lockedTenant.isActive !== isActive;
      // Revoke on every deactivation and on reactivation of a previously suspended
      // company. Repeating "active" must leave the current sessions intact.
      if (changed || !isActive) {
        await tx.refreshSession.updateMany({
          where: { tenantId, revokedAt: null },
          data: { revokedAt: new Date() }
        });
      }
      if (!changed) return lockedTenant.isActive;
      await tx.tenant.update({ where: { id: tenantId }, data: { isActive } });
      const [clock] = await tx.$queryRaw<Array<{ currentTime: Date }>>`
        SELECT clock_timestamp() AS "currentTime"
      `;
      if (!clock) throw new Error("Database clock unavailable while changing tenant status");
      await tx.auditLog.create({
        data: {
          tenantId,
          userId: audit.actorUserId,
          action: "PLATFORM_TENANT_STATUS_CHANGED",
          resource: "tenant",
          resourceId: tenantId,
          createdAt: clock.currentTime,
          details: {
            actor: audit.actorUserId,
            sourceIp: audit.sourceIp,
            happenedAt: clock.currentTime.toISOString(),
            before: { isActive: lockedTenant.isActive },
            after: { isActive }
          }
        }
      });
      return lockedTenant.isActive;
    });
  }

  async getLatestLicense(tenantId: string): Promise<PlatformLicense | null> {
    const persisted = await readTenantSubscription(tenantId);
    if (persisted) {
      return {
        plan: persisted.plan,
        seats: persisted.seats,
        status: persisted.status,
        expiresAt: persisted.expiresAt,
        updatedAt: persisted.updatedAt,
        priceMonthly: persisted.priceMonthly,
        billingCycle: persisted.billingCycle
      };
    }
    return this.getLatestLicenseAtOrBefore(tenantId, new Date());
  }

  async getLatestLicenseAtOrBefore(tenantId: string, at: Date): Promise<PlatformLicense | null> {
    const row = await prisma.auditLog.findFirst({
      where: {
        resource: "tenant",
        resourceId: tenantId,
        action: "PLATFORM_LICENSE_UPDATED",
        createdAt: { lte: at }
      },
      orderBy: { createdAt: "desc" }
    });

    return parseLicenseFromDetails(row?.details ?? null);
  }

  async applyRenewal(input: ManualRenewal): Promise<"applied" | "repeated"> {
    const { tenantId, actorUserId: userId, action, eventId, before, after } = input;
    return prisma.$transaction(async (tx) => {
      // Same order as a company status change, then serialize renewals on its subscription.
      const [tenant] = await tx.$queryRaw<Array<{ isActive: boolean }>>`
        SELECT "isActive" FROM "Tenant" WHERE id = ${tenantId} AND "deletedAt" IS NULL FOR SHARE
      `;
      if (!tenant?.isActive) throw new AppError("Azienda non attiva", 409, "TENANT_INACTIVE");
      await tx.$queryRaw`SELECT id FROM "TenantSubscription" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
      const previous = await tx.billingEvent.findUnique({ where: { eventId } });
      if (previous) {
        if (previous.provider !== "local" || previous.tenantId !== tenantId || previous.type !== action) {
          throw new AppError("Riferimento già usato per un altro rinnovo", 409, "RENEWAL_CONFLICT");
        }
        return "repeated";
      }
      const current = await tx.tenantSubscription.findUnique({ where: { tenantId } });
      if (!current || current.provider !== "local" || current.stripeSubscriptionId) {
        throw new AppError("Il rinnovo manuale richiede una licenza gestita da Platform", 409, "MANUAL_RENEWAL_UNAVAILABLE");
      }
      // Never replace a newer expiry using a stale calculation, even for a different order.
      const expiry = (current.currentPeriodEnd ?? current.trialEndsAt)?.toISOString() ?? null;
      if (current.updatedAt.toISOString() !== before.updatedAt || expiry !== before.expiresAt || current.status !== before.status) {
        throw new AppError("La licenza è cambiata. Aggiorna i dati prima di riprovare.", 409, "LICENSE_CHANGED");
      }
      await tx.tenantSubscription.update({
        where: { tenantId },
        data: { status: "ACTIVE", currentPeriodEnd: new Date(after.expiresAt!), trialEndsAt: null, canceledAt: null }
      });
      await tx.billingEvent.create({ data: {
        tenantId, eventId, provider: "local", type: action, status: "PROCESSED", processedAt: new Date(),
        payload: { previousExpiry: before.expiresAt, newExpiry: after.expiresAt }
      } });
      const common = { tenantId, userId, resource: "tenant", resourceId: tenantId };
      await tx.auditLog.createMany({ data: [
        { ...common, action: "PLATFORM_LICENSE_UPDATED", details: { ...after, persisted: true } },
        { ...common, action: "PLATFORM_LICENSE_QUICK_ACTION", details: {
          quickAction: action, actor: userId, sourceIp: input.sourceIp, happenedAt: after.updatedAt,
          before, after, eventId
        } }
      ] });
      return "applied";
    });
  }

  async setLicense(tenantId: string, userId: string, details: PlatformLicense): Promise<void> {
    const currentSubscription = await readTenantSubscription(tenantId);
    const billingLink = preservePlatformLicenseBillingLink(currentSubscription);
    const subscription = await upsertTenantSubscription({
      tenantId,
      plan: details.plan,
      seats: details.seats,
      status: details.status,
      expiresAt: details.expiresAt,
      priceMonthly: details.priceMonthly,
      billingCycle: details.billingCycle,
      ...billingLink
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: "PLATFORM_LICENSE_UPDATED",
        resource: "tenant",
        resourceId: tenantId,
        details: {
          ...details,
          persisted: true,
          subscription
        } as any
      }
    });
  }

  async appendPlatformAudit(input: {
    tenantId: string;
    actorUserId: string;
    action: string;
    resource: string;
    resourceId?: string | null;
    details: Record<string, unknown>;
  }): Promise<void> {
    await prisma.auditLog.create({
      data: {
        tenantId: input.tenantId,
        userId: input.actorUserId,
        action: input.action,
        resource: input.resource,
        resourceId: input.resourceId ?? input.tenantId,
        details: input.details as any
      }
    });
  }

  async listRecentPlatformEvents(limit: number): Promise<PlatformAuditEvent[]> {
    const rows = await prisma.auditLog.findMany({
      where: { action: { in: [...PLATFORM_ACTIONS] } },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        tenant: {
          select: {
            name: true
          }
        }
      }
    });

    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      tenantName: row.tenant.name,
      action: row.action,
      resource: row.resource,
      resourceId: row.resourceId,
      userId: row.userId,
      details: row.details,
      createdAt: row.createdAt.toISOString()
    }));
  }

  async listUsersGlobal(): Promise<Array<{ id: string; email: string; firstName: string; lastName: string; status: string; tenant: { id: string; name: string } }>> {
    return prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: { tenant: { select: { id: true, name: true } } }
    }) as unknown as Array<{ id: string; email: string; firstName: string; lastName: string; status: string; tenant: { id: string; name: string } }>;
  }
}
