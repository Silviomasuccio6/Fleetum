import { enqueueVehicleReminders } from "./vehicle-reminders.js";
import cron, { ScheduledTask } from "node-cron";
import { logger } from "../logging/logger.js";
import { EmailQueueService } from "../email/email-queue-service.js";

export const startEmailQueueCron = (service: EmailQueueService): ScheduledTask => {
  return cron.schedule("*/5 * * * *", async () => {
    try {
      const result = await enqueueVehicleReminders(service);
      if (result.queued || result.failedTenants) logger.info(result, "Vehicle calendar reminder scan completed");
    } catch {
      // Reminder discovery must not prevent delivery of unrelated messages.
      logger.error("Vehicle calendar reminder scan failed");
    }
    try {
      const result = await service.processPending();
      logger.info({ result }, "Email queue cron completed");
    } catch (error) {
      logger.error({ error }, "Email queue cron failed");
    }
  });
};
