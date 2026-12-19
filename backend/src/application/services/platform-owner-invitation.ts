import type { Prisma } from "@prisma/client";
import { lockUserForAuthMutation } from "../../infrastructure/database/prisma/auth-user-lock.js";
import bcrypt from "bcryptjs";
import { prisma } from "../../infrastructure/database/prisma/client.js";
import { createRawToken, EmailQueueService, hashToken } from "../../infrastructure/email/email-queue-service.js";
import { env } from "../../shared/config/env.js";
import { AppError } from "../../shared/errors/app-error.js";
import { TenantProfileService } from "./tenant-profile-service.js";

const action = "PLATFORM_OWNER_INVITED";

// This command is separate from changing lead status. Neither a demo request nor
// clicking an activation link should enable a licence or start a subscription.
export async function inviteCompanyOwner(leadId: string, confirmEmail: string, actor: string) {
  const email = confirmEmail.trim().toLowerCase();
  const placeholder = await bcrypt.hash(createRawToken(), 12);
  await prisma.$transaction(async tx => {
    // A company may have submitted more than one request under the same address.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"owner-invite:" + email}, 0))`;
    await tx.$queryRaw`SELECT id FROM "DemoLead" WHERE id = ${leadId} FOR UPDATE`;
    const lead = await tx.demoLead.findUnique({ where: { id: leadId } });
    if (!lead || lead.status !== "QUALIFIED" || lead.archivedAt || lead.email.trim().toLowerCase() !== email) {
      throw new AppError("Verifica lo stato della richiesta e l’indirizzo del destinatario.", 409, "LEAD_NOT_ELIGIBLE");
    }
    const exists = await tx.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, deletedAt: null }, select: { id: true }
    });
    const issued = await tx.auditLog.findFirst({
      where: { action, resource: "demoLead", resourceId: leadId }, select: { id: true }
    });
    if (exists || issued) {
      throw new AppError("Account o invito già presente. Verifica gli utenti prima di procedere.", 409, "ALREADY_INVITED");
    }

    const company = lead.companyName.trim();
    const [firstName, ...rest] = lead.fullName.trim().split(/\s+/);
    // Suspended licences permit billing recovery for existing customers. Keep
    // this new company inactive too until Platform explicitly hands it over.
    const tenant = await tx.tenant.create({ data: { name: company, isActive: false } });
    const tenantId = tenant.id;
    const owner = await tx.user.create({ data: {
      tenantId, email, firstName, lastName: rest.join(" "), status: "INVITED", passwordHash: placeholder,
      roles: { create: { role: { connect: { key: "ADMIN" } } } }
    } });
    await tx.tenantProfile.create({ data: { tenantId, legalName: company, adminEmail: email } });
    await new TenantProfileService().ensureDefaultsForTenant({ tenantId }, tx);
    await tx.tenantSubscription.create({ data: { tenantId, provider: "local", status: "SUSPENDED" } });

    await queueOwnerInvitation(tx, { tenantId, ownerId: owner.id, email, leadId, actor });
  });
  return { queued: true };
}

async function queueOwnerInvitation(tx: Prisma.TransactionClient, input: {
  tenantId: string; ownerId: string; email: string; leadId: string; actor: string; createdAt?: Date
}) {
  const { tenantId, ownerId, email, leadId, actor, createdAt } = input;
  const token = createRawToken();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000);
  const invitation = await tx.invitationToken.create({ data: { userId: ownerId, tokenHash: hashToken(token), expiresAt } });
  const link = new URL("/accept-invite", env.APP_URL);
  link.searchParams.set("token", token);
  const mail = await new EmailQueueService().enqueue({
    tenantId, recipient: email, type: "USER_INVITATION", subject: "Invito Fleetum",
    body: [
      "Hai ricevuto un invito come amministratore di un autonoleggio su Fleetum.",
      "Imposta la password entro 7 giorni usando questo collegamento:",
      link.toString(), "",
      "L’accesso al gestionale richiede l’abilitazione dell’azienda e della licenza da parte di Fleetum.",
      "Accettare l’invito non avvia una prova o un abbonamento.",
      "Informativa privacy: https://fleetum.it/privacy#creazione-account",
      "Se non riconosci questa richiesta, ignora il messaggio."
    ].join("\n")
  }, tx);
  await tx.auditLog.create({ data: {
    tenantId, action: createdAt ? reissued : action, resource: "demoLead", resourceId: leadId, createdAt,
    details: { actor, license: "SUSPENDED", ownerId, invitationId: invitation.id, mailId: mail.id }
  } });
}

type Management = { operation: "REISSUE" | "REVOKE"; revision: string; confirmEmail: string };
const conflict = () => new AppError("Invito non aggiornabile. Riapri i dettagli e controlla lo stato.", 409, "INVITE_CHANGED");
const reissued = "PLATFORM_OWNER_REISSUED";
const revoked = "PLATFORM_OWNER_REVOKED";

// Only the server can resolve an audit revision to the exact user, link and outbox row.
// Never locate the owner by an address supplied by the caller.
async function loadInvitation(tx: Prisma.TransactionClient, leadId: string, change?: Management) {
  if (change) await tx.$queryRaw`SELECT id FROM "DemoLead" WHERE id = ${leadId} FOR UPDATE`;
  const lead = await tx.demoLead.findUnique({ where: { id: leadId },
    select: { email: true, status: true, archivedAt: true } });
  const entry = await tx.auditLog.findFirst({
    where: { resource: "demoLead", resourceId: leadId, action: { in: [action, reissued, revoked] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, createdAt: true, action: true, tenantId: true, details: true }
  });
  if (!entry || !lead) throw conflict();
  const email = lead.email.trim().toLowerCase();
  if (change && (change.revision !== entry.id || change.confirmEmail.trim().toLowerCase() !== email)) throw conflict();
  const closed = (state: "REVOKED" | "ACCEPTED" | "UNAVAILABLE") => ({
    data: { state, revision: entry.id, expiresAt: null, canReissue: false, canRevoke: false }, current: null
  });
  if (entry.action === revoked) return closed("REVOKED");
  const refs = entry.details;
  if (!refs || typeof refs !== "object" || Array.isArray(refs) ||
      typeof refs.ownerId !== "string" || typeof refs.invitationId !== "string" || typeof refs.mailId !== "string") {
    return closed("UNAVAILABLE");
  }
  const { ownerId, invitationId, mailId } = refs;
  const tenantId = entry.tenantId;
  if (change) {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "TenantSubscription" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
    if (!await lockUserForAuthMutation(tx, ownerId)) throw conflict();
    await tx.$queryRaw`SELECT id FROM "EmailQueue" WHERE id = ${mailId} FOR UPDATE`;
  }
  const user = await tx.user.findFirst({ where: { id: ownerId, tenantId, deletedAt: null },
    select: { status: true, email: true, roles: { select: { role: { select: { key: true } } } } } });
  if (!user || user.email.toLowerCase() !== email) return closed("UNAVAILABLE");
  const invite = await tx.invitationToken.findFirst({ where: { id: invitationId, userId: ownerId },
    select: { usedAt: true, expiresAt: true } });
  if (user.status === "ACTIVE" && invite?.usedAt) return closed("ACCEPTED");
  if (user.status !== "INVITED" || !invite || invite.usedAt) return closed("UNAVAILABLE");
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { isActive: true, deletedAt: true } });
  const subscription = await tx.tenantSubscription.findUnique({ where: { tenantId },
    select: { status: true, provider: true, stripeSubscriptionId: true } });
  const mail = await tx.emailQueue.findFirst({ where: { id: mailId, tenantId, type: "USER_INVITATION" },
    select: { status: true, processingToken: true } });
  const expired = invite.expiresAt.getTime() <= Date.now();
  const state = expired ? "EXPIRED" : mail?.status ?? "UNAVAILABLE";
  const canReissue = (expired || state === "FAILED") && !!mail && mail.processingToken === null &&
    lead.status === "QUALIFIED" && !lead.archivedAt && !!tenant && !tenant.deletedAt && !tenant.isActive &&
    subscription?.status === "SUSPENDED" && subscription.provider === "local" && !subscription.stripeSubscriptionId &&
    user.roles.some(r => r.role.key === "ADMIN");
  return {
    data: { state, revision: entry.id, expiresAt: invite.expiresAt.toISOString(), canReissue, canRevoke: true },
    current: { ownerId, invitationId, mailId, tenantId, email, createdAt: entry.createdAt }
  };
}

export async function inspectOwnerInvitation(leadId: string) {
  return prisma.$transaction(async tx => (await loadInvitation(tx, leadId)).data);
}

export async function manageOwnerInvitation(leadId: string, change: Management, actor: string) {
  return prisma.$transaction(async tx => {
    const { data, current } = await loadInvitation(tx, leadId, change);
    if (!current || (change.operation === "REISSUE" && !data.canReissue)) throw conflict();
    const { tenantId, ownerId, invitationId, mailId, email } = current;
    const consumed = await tx.invitationToken.updateMany({
      where: { id: invitationId, userId: ownerId, usedAt: null }, data: { usedAt: new Date() }
    });
    if (consumed.count !== 1) throw conflict();
    // A worker might already have handed off the message. Its link is invalid either way.
    await tx.emailQueue.updateMany({
      where: { id: mailId, tenantId, type: "USER_INVITATION", status: "PENDING", processingToken: null },
      data: { status: "FAILED", lastError: "Invito annullato da Platform" }
    });
    const createdAt = new Date(Math.max(Date.now(), current.createdAt.getTime() + 1));
    if (change.operation === "REVOKE") {
      await tx.auditLog.create({ data: {
        tenantId, action: revoked, resource: "demoLead", resourceId: leadId, createdAt, details: { actor }
      } });
      return { revoked: true } as const;
    }
    await queueOwnerInvitation(tx, { tenantId, ownerId, email, leadId, actor, createdAt });
    return { queued: true } as const;
  });
}
