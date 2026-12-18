import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../infrastructure/database/prisma/client.js";

const days = 180;
const manual = { state: "manual" } as const;
type Review = { state: "manual" | "recent" | "protected" | "review"; revision?: string };

// One case at a time. Never use the age of an email to infer no commercial follow-up.
async function inspect(tx: Prisma.TransactionClient, id: string, now: number) {
  const lead = await tx.demoLead.findUnique({ where: { id }, select: {
    id: true, status: true, updatedAt: true, createdAt: true, archivedAt: true,
    contactedAt: true, emailQueueId: true, emailDeliveryStatus: true
  }});
  if (!lead) return manual;
  if (["WON", "QUALIFIED", "CONTACTED"].includes(lead.status)) return { state: "protected" } as const;
  const { createdAt, updatedAt, contactedAt, archivedAt, emailQueueId } = lead;
  if (!emailQueueId || +createdAt > +updatedAt || +updatedAt > now ||
      [contactedAt, archivedAt].some(d => d && (d < createdAt || d > updatedAt)) ||
      (lead.status === "NEW" ? Boolean(contactedAt || archivedAt)
        : !["LOST", "SPAM"].includes(lead.status) || !archivedAt)) return manual;
  const mail = await tx.emailQueue.findUnique({where: { id: emailQueueId }, select: {
    id: true, tenantId: true, type: true, status: true, createdAt: true, updatedAt: true,
    processingToken: true, payloadPurgedAt: true, meta: true
  }});
  if (!mail || mail.tenantId !== null || mail.type !== "PUBLIC_DEMO_REQUEST" ||
      !["SENT","FAILED"].includes(mail.status) || mail.processingToken !== null ||
      lead.emailDeliveryStatus !== mail.status || mail.createdAt > mail.updatedAt || +mail.updatedAt > now) return manual;
  const meta = mail.meta as Prisma.JsonObject | null;
  if (meta?.demoLeadId !== id && !(mail.payloadPurgedAt && meta?.payloadPurged === true && !("demoLeadId" in meta))) return manual;
  // A second reference in either direction requires individual reconciliation.
  if (await tx.demoLead.count({where: { emailQueueId }}) !== 1 ||
      await tx.emailQueue.count({where: {id: {not: emailQueueId}, type: "PUBLIC_DEMO_REQUEST",
        meta: {path: ["demoLeadId"], equals: id}}}) !== 0) return manual;
  const cutoff = now - days * 86_400_000;
  // Also protect a fresh reply/retry, even if the first archive date is old.
  if (Math.max(+updatedAt, +mail.createdAt, mail.payloadPurgedAt ? 0 : +mail.updatedAt) >= cutoff)
    return { state: "recent" } as const;
  const revision = createHash("sha256").update(JSON.stringify([
    id, lead.status, +updatedAt, +createdAt, contactedAt, archivedAt, emailQueueId, mail.status,
    mail.updatedAt, mail.payloadPurgedAt
  ])).digest("hex");
  return {state: "review", revision, lead, mail} as const;
}

export async function reviewDemo(id: string): Promise<Review> {
  return prisma.$transaction(async tx => {
    const result = await inspect(tx, id, Date.now());
    return result.state === "review" ? {state: result.state, revision: result.revision} : {state: result.state};
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

// Called only after checking the corresponding conversation, including replies and archives.
// No web endpoint, scheduled execution, global retention or fallback to another case.
export async function closeReviewedDemo(id: string, revision: string, mailboxConfirmed: boolean) {
  if (mailboxConfirmed !== true || !revision) throw new Error("Conferma della verifica in posta mancante");
  return prisma.$transaction(async tx => {
    const result = await inspect(tx, id, Date.now());
    if (result.state !== "review" || revision !== result.revision)
      throw new Error("Richiesta non idonea o cambiata. Ripetere la verifica.");
    const { lead, mail } = result;
    const redacted = await tx.emailQueue.updateMany({
      where: { id: mail.id, updatedAt: mail.updatedAt, type: "PUBLIC_DEMO_REQUEST",
        tenantId: null, status: mail.status, processingToken: null },
      data: { recipient: "[redacted]", subject: "[redacted]", body: "[redacted]",
        lastError: null, deduplicationKey: null, meta: { payloadPurged: true },
        payloadPurgedAt: mail.payloadPurgedAt ?? new Date() }
    });
    if (redacted.count !== 1) throw new Error("Notifica cambiata");
    const removed = await tx.demoLead.deleteMany({where: { id, status: lead.status,
      emailQueueId: mail.id, updatedAt: lead.updatedAt }});
    if (removed.count !== 1) throw new Error("Richiesta cambiata");
    return {removed: 1, redacted: mail.payloadPurgedAt ? 0 : 1};
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
