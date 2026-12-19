import type { EmailQueue, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../database/prisma/client.js";
import { logger } from "../logging/logger.js";
import { dueVehicleReminders } from "../repositories/vehicle-reminder-repository.js";
import type { emailSender } from "./email-sender.js";
import { lockReminderLicense } from "./reminder-email-dispatch.js";

type Receipt = Awaited<ReturnType<typeof emailSender.send>>;
type Outcome = { receipt: Receipt } | { error: unknown };
const binding = z.object({
  tenantId: z.string().min(1), userId: z.string().min(1), vehicleId: z.string().min(1),
  siteId: z.string().min(1), eventId: z.string().min(1)
});

async function authorize(tx: Prisma.TransactionClient, item: EmailQueue, now: () => Date) {
  const tenantId = item.tenantId;
  const parsed = binding.safeParse(item.meta);
  if (!parsed.success || !tenantId || parsed.data.tenantId !== tenantId) return null;
  const { userId, eventId, vehicleId, siteId } = parsed.data;

  // Serialize reassignment, sync, account revocation and license changes
  // with the start of the provider request, never with the network round trip.
  await tx.$queryRaw`SELECT id FROM "User" WHERE "tenantId"=${tenantId} AND id=${userId} FOR SHARE`;
  await tx.$queryRaw`SELECT ur.id FROM "UserRole" ur JOIN "User" u ON u.id=ur."userId"
    JOIN "Role" r ON r.id=ur."roleId" WHERE u.id=${userId} AND u."tenantId"=${tenantId} FOR SHARE OF ur,r`;
  await tx.$queryRaw`SELECT rp.id FROM "RolePermission" rp JOIN "UserRole" ur ON ur."roleId"=rp."roleId"
    JOIN "User" u ON u.id=ur."userId" JOIN "Permission" p ON p.id=rp."permissionId"
    WHERE u.id=${userId} AND u."tenantId"=${tenantId} FOR SHARE OF rp,p`;
  if (await lockReminderLicense(tx, tenantId)) return null;
  await tx.$queryRaw`SELECT id FROM "Vehicle" WHERE "tenantId"=${tenantId} AND id=${vehicleId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "Site" WHERE "tenantId"=${tenantId} AND id=${siteId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "CalendarEvent" WHERE "tenantId"=${tenantId}
    AND "userId"=${userId} AND id=${eventId} FOR SHARE`;

  const { reminders } = await dueVehicleReminders(tx, tenantId, now(), { userId, eventId });
  const row = reminders[0];
  if (!row || row.key !== item.deduplicationKey || row.vehicleId !== vehicleId ||
      row.siteId !== siteId || row.email !== item.recipient) return null;
  return row;
}

export async function dispatchVehicleReminder(
  item: EmailQueue, processingToken: string, now: () => Date, leaseMs: number, send: () => Promise<Receipt>
): Promise<Receipt | null> {
  const delivery: { outcome?: Promise<Outcome> } = {};
  try {
    await prisma.$transaction(async tx => {
      const row = await authorize(tx, item, now);
      const checkedAt = now();
      const owned = await tx.emailQueue.updateMany({
        where: { id: item.id, tenantId: item.tenantId, status: "PENDING", processingToken, leaseExpiresAt: { gt: checkedAt } },
        data: { leaseExpiresAt: new Date(+checkedAt + leaseMs) }
      });
      if (owned.count !== 1) return;
      if (!row || row.startAt <= now()) {
        await tx.emailQueue.updateMany({
          where: { id: item.id, tenantId: item.tenantId, status: "PENDING", processingToken },
          data: { status: "FAILED", lastError: "VEHICLE_REMINDER_EXPIRED_OR_REVOKED",
            processingToken: null, processingStartedAt: null, leaseExpiresAt: null }
        });
        return;
      }
      delivery.outcome = send().then(receipt => ({ receipt }), error => ({ error }));
    }, { timeout: 10000 });
  } catch (error) {
    if (!delivery.outcome) throw error;
    logger.warn("Vehicle reminder guard commit uncertain after provider initiation");
  }
  if (!delivery.outcome) return null;
  const outcome = await delivery.outcome;
  if ("error" in outcome) throw outcome.error;
  return outcome.receipt;
}
