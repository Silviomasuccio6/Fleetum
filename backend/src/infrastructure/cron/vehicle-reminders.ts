import { z } from "zod";
import { prisma } from "../database/prisma/client.js";
import type { EmailQueueService } from "../email/email-queue-service.js";
import { lockReminderLicense } from "../email/reminder-email-dispatch.js";
import { vehicleReminderHtml } from "../email/operational-email.js";
import { dueTasks, dueVehicleReminders, vehicleReminderType } from "../repositories/vehicle-reminder-repository.js";
import { logger } from "../logging/logger.js";

// Only scan the current lead window. A late tick can catch up until the
// appointment starts, without queuing a backlog of historical events.
export async function enqueueVehicleReminders(queue: EmailQueueService, now = new Date()) {
  let afterTenant: string | undefined;
  let queued = 0;
  let failedTenants = 0;
  while (true) {
    const tenants: { id: string }[] = await prisma.tenant.findMany({
      where: { isActive: true, deletedAt: null, calendarEvents: { some: dueTasks(now) },
        ...(afterTenant ? { id: { gt: afterTenant } } : {}) },
      select: { id: true }, orderBy: { id: "asc" }, take: 50
    });
    for (const { id: tenantId } of tenants) {
      afterTenant = tenantId;
      try {
        let afterId: string | undefined;
        do {
          const page = await dueVehicleReminders(prisma, tenantId, now, { afterId, take: 100 });
          afterId = page.cursor;
          const inputs = page.reminders.flatMap(row => {
            if (!z.email().safeParse(row.email).success) return [];
            return [{
              tenantId, type: vehicleReminderType, recipient: row.email, deduplicationKey: row.key,
              subject: "Fleetum · Promemoria calendario",
              body: row.action + " · " + row.when + " (ora italiana). Apri il Calendario Fermi in Fleetum per i dettagli.",
              meta: { tenantId, userId: row.userId, eventId: row.eventId, vehicleId: row.vehicleId,
                siteId: row.siteId, html: vehicleReminderHtml(row.action, row.when) }
            }];
          });
          if (inputs.length) {
            queued += await prisma.$transaction(async tx => {
              if (await lockReminderLicense(tx, tenantId)) return 0;
              return (await queue.enqueueManyOnce(inputs, tx)).count;
            });
          }
        } while (afterId);
      } catch {
        failedTenants += 1;
        logger.error("Vehicle calendar reminder scan failed for one tenant");
      }
    }
    if (tenants.length < 50) return { queued, failedTenants };
  }
}
