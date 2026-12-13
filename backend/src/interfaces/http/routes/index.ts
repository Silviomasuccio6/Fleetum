import { demoRequestHtml } from "../../../infrastructure/email/operational-email.js";
import { contractSigningPublicRoutes } from "./contract-signing-routes.js";
import { requireCompanyResourceView } from "../middlewares/company-resources.js";
import { requirePermissions } from "../middlewares/permissions.js";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { Prisma, type DemoLead } from "@prisma/client";
import { AcceptInviteUseCase } from "../../../application/usecases/auth/accept-invite-usecase.js";
import { LoginUseCase } from "../../../application/usecases/auth/login-usecase.js";
import { ManageProfileUseCase } from "../../../application/usecases/auth/manage-profile-usecase.js";
import { ImportMasterDataUseCase } from "../../../application/usecases/master-data/import-master-data-usecase.js";
import { RequestPasswordResetUseCase } from "../../../application/usecases/auth/request-password-reset-usecase.js";
import { ResetPasswordUseCase } from "../../../application/usecases/auth/reset-password-usecase.js";
import { SignupUseCase } from "../../../application/usecases/auth/signup-usecase.js";
import { SendReminderUseCase } from "../../../application/usecases/reminders/send-reminder-usecase.js";
import { ManageSitesUseCases } from "../../../application/usecases/sites/manage-sites-usecases.js";
import { GetDashboardStatsUseCase } from "../../../application/usecases/stats/get-dashboard-stats-usecase.js";
import { ManageStoppagesUseCases } from "../../../application/usecases/stoppages/manage-stoppages-usecases.js";
import { ManageUsersUseCases } from "../../../application/usecases/users/manage-users-usecases.js";
import { ManageVehiclesUseCases } from "../../../application/usecases/vehicles/manage-vehicles-usecases.js";
import { ManageWorkshopsUseCases } from "../../../application/usecases/workshops/manage-workshops-usecases.js";
import { AuditService } from "../../../application/services/audit-service.js";
import { AuthSessionService } from "../../../application/services/auth-session-service.js";
import { AuthThreatDetectionService } from "../../../application/services/auth-threat-detection-service.js";
import { BillingService } from "../../../application/services/billing-service.js";
import { InvoiceService } from "../../../application/services/invoice-service.js";
import { LicensePolicyService } from "../../../application/services/license-policy-service.js";
import { NotificationsService } from "../../../application/services/notifications-service.js";
import { PrivacyComplianceService } from "../../../application/services/privacy-compliance-service.js";
import { buildConsentedDemoAnalyticsEvent } from "../../../application/services/public-demo-analytics-service.js";
import { PrivacyNoticeService } from "../../../application/services/privacy-notice-service.js";
import { RentalPaymentService } from "../../../application/services/rental-payment-service.js";
import { SocialOAuthService } from "../../../application/services/social-oauth-service.js";
import { SettingsService } from "../../../application/services/settings-service.js";
import { TenantProfileService } from "../../../application/services/tenant-profile-service.js";
import { prisma } from "../../../infrastructure/database/prisma/client.js";
import { env } from "../../../shared/config/env.js";
import { privacyHash } from "../../../shared/utils/privacy-hash.js";
import { uploadCompanyVerificationDocument } from "../../../infrastructure/storage/multer.js";
import { cleanupOnUploadFailure } from "../../../infrastructure/storage/upload-lifecycle.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { EmailQueueService } from "../../../infrastructure/email/email-queue-service.js";
import { metrics } from "../../../infrastructure/observability/metrics.js";
import { PrismaAuditLogRepository } from "../../../infrastructure/repositories/prisma-audit-log-repository.js";
import { PrismaNotificationsRepository } from "../../../infrastructure/repositories/prisma-notifications-repository.js";
import { PrismaReminderRepository } from "../../../infrastructure/repositories/prisma-reminder-repository.js";
import { PrismaSiteRepository } from "../../../infrastructure/repositories/prisma-site-repository.js";
import { PrismaStoppageOpsRepository } from "../../../infrastructure/repositories/prisma-stoppage-ops-repository.js";
import { PrismaStoppageRepository } from "../../../infrastructure/repositories/prisma-stoppage-repository.js";
import { PrismaUserRepository } from "../../../infrastructure/repositories/prisma-user-repository.js";
import { PrismaVehicleRepository } from "../../../infrastructure/repositories/prisma-vehicle-repository.js";
import { PrismaWorkshopRepository } from "../../../infrastructure/repositories/prisma-workshop-repository.js";
import { AuthController } from "../controllers/auth-controller.js";
import { AuditController } from "../controllers/audit-controller.js";
import { BillingController } from "../controllers/billing-controller.js";
import { MasterDataController } from "../controllers/master-data-controller.js";
import { NotificationsController } from "../controllers/notifications-controller.js";
import { PrivacyComplianceController } from "../controllers/privacy-compliance-controller.js";
import { RentalPaymentsController } from "../controllers/rental-payments-controller.js";
import { SettingsController } from "../controllers/settings-controller.js";
import { StatsController } from "../controllers/stats-controller.js";
import { StoppagesController } from "../controllers/stoppages-controller.js";
import { UsersController } from "../controllers/users-controller.js";
import { RentalBookingsController } from "../controllers/rental-bookings-controller.js";
import { RentalPricingController } from "../controllers/rental-pricing-controller.js";
import { TenantProfileController } from "../controllers/tenant-profile-controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireSiteAccess } from "../middlewares/site-access.js";
import { requireCsrfProtection } from "../middlewares/csrf-protection.js";
import { createRequireFeature } from "../middlewares/feature-entitlements.js";
import { requireValidLicense } from "../middlewares/license-guard.js";
import { publicAnalyticsEventSchema, publicDemoRequestSchema } from "../validators/public-validators.js";
import { authRoutes } from "./auth-routes.js";
import { auditRoutes } from "./audit-routes.js";
import { billingRoutes, billingWebhookRoutes } from "./billing-routes.js";
import { masterDataRoutes } from "./master-data-routes.js";
import { notificationsRoutes } from "./notifications-routes.js";
import { privacyComplianceRoutes } from "./privacy-compliance-routes.js";
import { gdprRoutes } from "./gdpr-routes.js";
import { settingsRoutes } from "./settings-routes.js";
import { statsRoutes } from "./stats-routes.js";
import { stoppagesRoutes } from "./stoppages-routes.js";
import { uploadsRoutes } from "./uploads-routes.js";
import { usersRoutes } from "./users-routes.js";
import { rentalBookingsRoutes } from "./rental-bookings-routes.js";
import { rentalPaymentsRoutes } from "./rental-payments-routes.js";
import { contractTemplatesRoutes } from "./contract-templates-routes.js";
import { rentalCustomersRoutes } from "./rental-customers-routes.js";
import { rentalPricingRoutes } from "./rental-pricing-routes.js";
import { tenantProfileRoutes } from "./tenant-profile-routes.js";
import { TokenService } from "../../../application/services/token-service.js";
import { asyncHandler } from "./async-handler.js";

const userRepo = new PrismaUserRepository();
const siteRepo = new PrismaSiteRepository();
const workshopRepo = new PrismaWorkshopRepository();
const vehicleRepo = new PrismaVehicleRepository();
const stoppageRepo = new PrismaStoppageRepository();
const stoppageOpsRepo = new PrismaStoppageOpsRepository();
const reminderRepo = new PrismaReminderRepository();
const auditRepo = new PrismaAuditLogRepository();
const notificationsRepo = new PrismaNotificationsRepository();
const emailQueueService = new EmailQueueService();
const invoiceService = new InvoiceService(emailQueueService);
const settingsService = new SettingsService(auditRepo);
const auditService = new AuditService(auditRepo);
const rentalPaymentService = new RentalPaymentService(auditRepo);
const billingService = new BillingService(auditRepo, undefined, {}, undefined, rentalPaymentService);
const notificationsService = new NotificationsService(notificationsRepo);
const privacyComplianceService = new PrivacyComplianceService();
export const licensePolicyService = new LicensePolicyService(auditRepo);
const privacyNoticeService = new PrivacyNoticeService();
const tenantProfileService = new TenantProfileService();
const requireFeature = createRequireFeature(licensePolicyService, auditRepo);
const tokenService = new TokenService();
const authSessionService = new AuthSessionService(tokenService, userRepo);
const authThreatDetectionService = new AuthThreatDetectionService(auditRepo);
const socialOAuthService = new SocialOAuthService();

const publicDemoRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Troppe richieste demo. Riprova tra qualche minuto.", error: "DEMO_RATE_LIMIT" }
});

const publicAnalyticsRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Troppe richieste analytics.", error: "ANALYTICS_RATE_LIMIT" }
});

const demoLeadRecipient = () =>
  env.DEMO_LEAD_RECIPIENT_EMAIL || process.env.PLATFORM_ALERT_EMAILS?.split(",").map((x) => x.trim()).find(Boolean) || env.PLATFORM_ADMIN_EMAIL;

const detectDevice = (userAgent = "") => {
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet/.test(ua)) return "tablet";
  if (/mobile|iphone|android/.test(ua)) return "mobile";
  if (!ua) return "unknown";
  return "desktop";
};

const detectBrowser = (userAgent = "") => {
  const ua = userAgent.toLowerCase();
  if (ua.includes("edg/")) return "Edge";
  if (ua.includes("chrome/") && !ua.includes("chromium")) return "Chrome";
  if (ua.includes("safari/") && !ua.includes("chrome/")) return "Safari";
  if (ua.includes("firefox/")) return "Firefox";
  return "Other";
};

const signupUseCase = new SignupUseCase(userRepo);
const loginUseCase = new LoginUseCase(userRepo, tokenService, licensePolicyService, authSessionService);
const requestPasswordResetUseCase = new RequestPasswordResetUseCase(emailQueueService);
const resetPasswordUseCase = new ResetPasswordUseCase();
const acceptInviteUseCase = new AcceptInviteUseCase();
const manageProfileUseCase = new ManageProfileUseCase(userRepo, authSessionService);
const usersUseCases = new ManageUsersUseCases(userRepo, emailQueueService);
const sitesUseCases = new ManageSitesUseCases(siteRepo);
const workshopsUseCases = new ManageWorkshopsUseCases(workshopRepo);
const vehiclesUseCases = new ManageVehiclesUseCases(vehicleRepo);
const importMasterDataUseCase = new ImportMasterDataUseCase();
const stoppagesUseCases = new ManageStoppagesUseCases(stoppageRepo);
const reminderUseCase = new SendReminderUseCase(stoppageRepo, reminderRepo, emailQueueService);
const statsUseCase = new GetDashboardStatsUseCase();

export const reminderCronUseCase = reminderUseCase;
export const emailQueueCronService = emailQueueService;

const authController = new AuthController(
  signupUseCase,
  loginUseCase,
    requestPasswordResetUseCase,
    resetPasswordUseCase,
    acceptInviteUseCase,
    manageProfileUseCase,
    licensePolicyService,
    authSessionService,
    authThreatDetectionService,
    socialOAuthService,
    privacyNoticeService
);
const billingController = new BillingController(billingService, invoiceService);
const usersController = new UsersController(usersUseCases);
const masterDataController = new MasterDataController(
  sitesUseCases,
  workshopsUseCases,
  vehiclesUseCases,
  importMasterDataUseCase
);
const stoppagesController = new StoppagesController(stoppagesUseCases, reminderUseCase, stoppageOpsRepo);
const statsController = new StatsController(statsUseCase);
const notificationsController = new NotificationsController(notificationsService);
const privacyComplianceController = new PrivacyComplianceController(privacyComplianceService);
const settingsController = new SettingsController(settingsService);
const auditController = new AuditController(auditService);
const rentalBookingsController = new RentalBookingsController(emailQueueService);
const rentalPaymentsController = new RentalPaymentsController(rentalPaymentService);
const rentalPricingController = new RentalPricingController();
const tenantProfileController = new TenantProfileController(tenantProfileService);

export const apiRouter = Router();
apiRouter.get("/health", (_req, res) => res.json({ ok: true, service: "fleetum-backend", timestamp: new Date().toISOString() }));
apiRouter.post("/public/analytics/event", publicAnalyticsRateLimit, asyncHandler(async (req, res) => {
  const input = publicAnalyticsEventSchema.parse(req.body);
  if (!input.consentAnalytics) {
    res.status(202).json({ ok: true, stored: false });
    return;
  }

  const userAgent = req.headers["user-agent"] ?? "";
  const metadata = { ...input.metadata };
  delete metadata.consentVersion;
  if (input.consentVersion) metadata.consentVersion = input.consentVersion;
  await prisma.websiteEvent.create({
    data: {
      eventType: input.eventType as Prisma.WebsiteEventUncheckedCreateInput["eventType"],
      path: input.path,
      referrer: input.referrer,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      utmContent: input.utmContent,
      utmTerm: input.utmTerm,
      consentAnalytics: true,
      visitorId: input.visitorId ? privacyHash(input.visitorId) : undefined,
      sessionId: input.sessionId ? privacyHash(input.sessionId) : undefined,
      ipHash: privacyHash(req.ip),
      userAgentHash: privacyHash(String(userAgent)),
      deviceType: detectDevice(String(userAgent)),
      browser: detectBrowser(String(userAgent)),
      metadata: Object.keys(metadata).length ? (metadata as Prisma.InputJsonObject) : undefined
    }
  });
  res.status(202).json({ ok: true, stored: true });
}));

const DEMO_IDEMPOTENCY_HEADER = "x-idempotency-key";
const DEMO_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const publicDemoIdempotencyKey = (req: Request) => {
  const fromHelper = typeof req.header === "function" ? req.header(DEMO_IDEMPOTENCY_HEADER) : undefined;
  const fromHeaders = req.headers?.[DEMO_IDEMPOTENCY_HEADER];
  const raw = fromHelper ?? (Array.isArray(fromHeaders) ? fromHeaders[0] : fromHeaders);
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key) {
    throw new AppError(
      "Header x-idempotency-key obbligatorio per inviare una richiesta demo.",
      400,
      "IDEMPOTENCY_KEY_REQUIRED"
    );
  }
  if (!DEMO_IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new AppError("Header x-idempotency-key non valido.", 400, "INVALID_IDEMPOTENCY_KEY");
  }
  return key;
};

type DemoContactDetails = Pick<DemoLead, "companyName" | "fullName" | "email" | "source">
  & Partial<Pick<DemoLead, "phone" | "fleetSize" | "message">>;

function demoContactHash(contact: DemoContactDetails) {
  // Attribution and consent may change between a submission and its retry.
  return crypto.createHash("sha256").update(JSON.stringify([
    contact.companyName, contact.fullName, contact.email, contact.source,
    contact.phone ?? null, contact.fleetSize ?? null, contact.message ?? null
  ])).digest("hex");
}

export const handlePublicDemoRequest = async (req: Request, res: Response) => {
  const input = publicDemoRequestSchema.parse(req.body);
  const idempotencyKey = publicDemoIdempotencyKey(req);
  const lockKey = `fleetum:public-demo:${idempotencyKey}`;
  const requestHash = demoContactHash(input);
  const recipient = demoLeadRecipient();
  const enqueued = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ locked: string }>>`
      SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked
    `;
    const priorLead = await tx.demoLead.findUnique({ where: { idempotencyKey } });
    if (priorLead) {
      // Existing leads from earlier releases have a hash of the whole request.
      if (priorLead.requestHash !== requestHash &&
          (!priorLead.requestHash || demoContactHash(priorLead) !== requestHash)) {
        throw new AppError(
          "La chiave di idempotenza e' gia' associata a una richiesta demo diversa.",
          409,
          "IDEMPOTENCY_KEY_REUSED"
        );
      }
      if (!priorLead.emailQueueId) {
        throw new AppError(
          "Coda richiesta demo non disponibile per la richiesta idempotente.",
          500,
          "DEMO_EMAIL_OUTBOX_INCONSISTENT"
        );
      }
      const queuedEmail = await tx.emailQueue.findFirst({
        where: { id: priorLead.emailQueueId, type: "PUBLIC_DEMO_REQUEST" }
      });
      if (!queuedEmail) {
        throw new AppError(
          "Coda richiesta demo non disponibile per la richiesta idempotente.",
          500,
          "DEMO_EMAIL_OUTBOX_INCONSISTENT"
        );
      }
      return { lead: priorLead, queuedEmail, replayed: true };
    }

    const lead = await tx.demoLead.create({
      data: {
        companyName: input.companyName,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        fleetSize: input.fleetSize,
        message: input.message,
        source: input.source,
        ...(input.consentAnalytics ? {
          referrer: input.referrer,
          utmSource: input.utmSource,
          utmMedium: input.utmMedium,
          utmCampaign: input.utmCampaign,
          utmContent: input.utmContent,
          utmTerm: input.utmTerm,
          visitorId: input.visitorId ? privacyHash(input.visitorId) : undefined,
          sessionId: input.sessionId ? privacyHash(input.sessionId) : undefined
        } : {}),
        idempotencyKey,
        requestHash
      }
    });
    const body = [
      "Nuova richiesta demo Fleetum",
      `Azienda: ${input.companyName}`,
      `Referente: ${input.fullName}`,
      `Email: ${input.email}`,
      input.phone ? `Telefono: ${input.phone}` : null,
      input.fleetSize ? `Dimensione flotta: ${input.fleetSize}` : null,
      input.message ? `Messaggio: ${input.message}` : null,
      `Fonte: ${input.source}`,
      `Data: ${lead.createdAt.toISOString()}`
    ].filter(Boolean).join("\n");
    const queuedEmail = await emailQueueService.enqueue({
      type: "PUBLIC_DEMO_REQUEST",
      recipient,
      subject: `Nuova demo Fleetum - ${input.companyName}`,
      body,
      meta: {
        html: demoRequestHtml(input, lead.createdAt),
        source: input.source,
        companyName: input.companyName,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone ?? null,
        fleetSize: input.fleetSize ?? null,
        replyTo: input.email,
        fromName: "Fleetum",
        demoLeadId: lead.id,
        demoRequestKey: idempotencyKey
      }
    }, tx);
    const linkedLead = await tx.demoLead.update({
      where: { id: lead.id },
      data: { emailQueueId: queuedEmail.id, emailDeliveryStatus: "PENDING" }
    });
    return { lead: linkedLead, queuedEmail, replayed: false };
  });
  const { lead, queuedEmail, replayed } = enqueued;

  await emailQueueService.processPending(new Date(), { ids: [queuedEmail.id], take: 1 });
  const processed = await prisma.emailQueue.findUnique({
    where: { id: queuedEmail.id },
    select: { status: true, lastError: true, meta: true }
  });
  await prisma.demoLead.update({
    where: { id: lead.id },
    data: {
      emailQueueId: queuedEmail.id,
      emailDeliveryStatus: processed?.status ?? "UNKNOWN"
    }
  });
  if (!processed || processed.status === "FAILED") {
    throw new AppError(
      processed?.lastError ?? "Invio richiesta demo non riuscito. Riprova tra poco.",
      502,
      "DEMO_EMAIL_FAILED"
    );
  }

  const analyticsEvent = buildConsentedDemoAnalyticsEvent({
    input,
    previousVisit: replayed ? {
      // Only current-format leads store identifiers exclusively after opt-in.
      visitorId: lead.requestHash === requestHash ? lead.visitorId : null,
      sessionId: lead.sessionId
    } : undefined,
    leadId: lead.id,
    ip: req.ip,
    userAgent: String(req.headers["user-agent"] ?? "")
  });
  if (analyticsEvent) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ locked: string }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked
      `;
      // Older releases assigned a generated ID, so deduplicate by the lead reference.
      const existing = await tx.websiteEvent.findFirst({
        where: {
          eventType: "DEMO_FORM_SUBMIT",
          metadata: { path: ["leadId"], equals: lead.id }
        },
        select: { id: true }
      });
      if (!existing) await tx.websiteEvent.create({ data: analyticsEvent });
    });
  }

  const emailMeta = (processed.meta ?? {}) as Record<string, unknown>;
  if (replayed) res.setHeader("Idempotency-Replayed", "true");
  res.status(202).json({
    ok: true,
    message: "Richiesta demo ricevuta",
    delivery: {
      status: processed.status,
      queueEmailId: queuedEmail.id,
      leadId: lead.id,
      provider: typeof emailMeta.emailProvider === "string" ? emailMeta.emailProvider : null,
      providerMessageId: typeof emailMeta.providerMessageId === "string" ? emailMeta.providerMessageId : null
    }
  });
};

apiRouter.post("/public/demo-request", publicDemoRateLimit, asyncHandler(handlePublicDemoRequest));

apiRouter.get("/calendar/apple/feed.ics", asyncHandler(stoppagesController.appleCalendarFeedPublic));
apiRouter.get("/calendar/google/callback", asyncHandler(stoppagesController.googleCalendarCallback));
apiRouter.get("/contracts/public/:token", asyncHandler(rentalBookingsController.downloadContractPdfPublic));
apiRouter.use("/billing", billingWebhookRoutes(billingController));
apiRouter.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    metrics.setDbAvailable(true);
    res.json({ ok: true, db: "up" });
  } catch {
    metrics.setDbAvailable(false);
    res.status(503).json({
      ok: false,
      db: "down",
      message: process.env.NODE_ENV === "production" ? "Database non disponibile" : "Database query failed"
    });
  }
});
apiRouter.use("/auth", authRoutes(authController));
apiRouter.use("/contracts/signing",contractSigningPublicRoutes());
apiRouter.use(requireAuth);
apiRouter.use(requireSiteAccess);
apiRouter.use(["/billing", "/tenant", "/users", "/settings", "/contract-templates", "/master-data/sites", "/master-data/workshops"], (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
apiRouter.use("/billing", requireCsrfProtection, billingRoutes(billingController));
apiRouter.use("/tenant", requireCsrfProtection, tenantProfileRoutes(tenantProfileController));
apiRouter.post(
  "/tenant/onboarding/company-verification-document",
  requireCsrfProtection,
  requirePermissions("users:write"),
  requireCompanyResourceView,
  cleanupOnUploadFailure(uploadCompanyVerificationDocument.single("file")),
  asyncHandler(tenantProfileController.uploadCompanyVerificationDocument)
);
apiRouter.use(requireValidLicense(licensePolicyService));
apiRouter.use(requireCsrfProtection);
apiRouter.use("/users", usersRoutes(usersController));
apiRouter.use("/master-data", masterDataRoutes(masterDataController, requireFeature));
apiRouter.use("/stoppages", stoppagesRoutes(stoppagesController, requireFeature));
apiRouter.use("/stats", statsRoutes(statsController, requireFeature));
apiRouter.use("/notifications", notificationsRoutes(notificationsController));
apiRouter.use("/settings", settingsRoutes(settingsController, requireFeature));
apiRouter.use("/gdpr", gdprRoutes(privacyComplianceController));
apiRouter.use("/privacy", privacyComplianceRoutes(privacyComplianceController));
apiRouter.use("/audit", auditRoutes(auditController, requireFeature));
apiRouter.use("/uploads", uploadsRoutes());
apiRouter.use("/rental-payments", rentalPaymentsRoutes(rentalPaymentsController));
apiRouter.use("/rental-bookings", rentalBookingsRoutes(rentalBookingsController));
apiRouter.use("/rental-pricing", rentalPricingRoutes(rentalPricingController));
apiRouter.use("/rental-customers", rentalCustomersRoutes(rentalBookingsController));
apiRouter.use("/contract-templates", contractTemplatesRoutes(rentalBookingsController));
