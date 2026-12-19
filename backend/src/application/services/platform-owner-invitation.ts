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

    const token = createRawToken();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await tx.invitationToken.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt } });
    const link = new URL("/accept-invite", env.APP_URL);
    link.searchParams.set("token", token);
    await new EmailQueueService().enqueue({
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
      tenantId, action, resource: "demoLead", resourceId: leadId, details: { actor, license: "SUSPENDED" }
    } });
  });
  return { queued: true };
}
