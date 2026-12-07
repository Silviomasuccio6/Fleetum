import type { Prisma } from "@prisma/client";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { EmailQueueService, type QueueEmailInput } from "../../src/infrastructure/email/email-queue-service.js";

/** Jobs in these dispatch tests are already due when the worker polls, regardless of clock rounding. */
export class ReadyEmailQueue extends EmailQueueService {
  override async enqueue(input: QueueEmailInput, db: Prisma.TransactionClient | typeof prisma = prisma) {
    const row = await super.enqueue(input, db);
    return db.emailQueue.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(0) } });
  }
}
