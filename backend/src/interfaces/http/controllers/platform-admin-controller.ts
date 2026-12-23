import { inviteCompanyOwner, inspectOwnerInvitation, manageOwnerInvitation } from "../../../application/services/platform-owner-invitation.js";
import { Request, Response } from "express";
import { PlatformSessionService, platformSessionService } from "../../../application/services/platform-session-service.js";
import { PlatformAdminService } from "../../../application/services/platform-admin-service.js";
import { InvoiceService } from "../../../application/services/invoice-service.js";
import { PlatformConsoleService } from "../../../application/services/platform-console-service.js";
import { getClientIp } from "../../../shared/utils/ip.js";
import { AppError } from "../../../shared/errors/app-error.js";
import {
  demoLeadIdSchema,
  inviteOwnerSchema,
  invoiceIdSchema,
  platformLoginSchema,
  platformPasswordResetConfirmSchema,
  platformPasswordResetRequestSchema,
  platformPasswordResetVerifySchema,
  platformRangeQuerySchema,
  quickLicenseActionSchema,
  recentEventsQuerySchema,
  revenueReportQuerySchema,
  trustedDeviceIdSchema,
  tenantIdSchema,
  updateDemoLeadSchema,
  updateInvoiceStatusSchema,
  updateLicenseSchema,
  updateTenantStatusSchema
} from "../validators/platform-admin-validators.js";
import {
  clearPlatformTrustedDeviceCookie,
  setPlatformTrustedDeviceCookie
} from "../utils/platform-trusted-device-cookies.js";

const IDEMPOTENCY_HEADER = "x-idempotency-key";
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const requiredIdempotencyKey = (req: Request) => {
  const header = req.header(IDEMPOTENCY_HEADER)?.trim();
  if (!header) {
    throw new AppError(
      "Header x-idempotency-key obbligatorio per inviare una fattura.",
      400,
      "IDEMPOTENCY_KEY_REQUIRED"
    );
  }
  if (!IDEMPOTENCY_KEY_PATTERN.test(header)) {
    throw new AppError("Header x-idempotency-key non valido.", 400, "INVALID_IDEMPOTENCY_KEY");
  }
  return header;
};

export class PlatformAdminController {
  constructor(
    private readonly service: PlatformAdminService,
    private readonly invoiceService: InvoiceService,
    private readonly consoleService: PlatformConsoleService,
    private readonly sessions: PlatformSessionService = platformSessionService
  ) {}

  login = async (req: Request, res: Response) => {
    const input = platformLoginSchema.parse(req.body);
    const result = await this.service.login({
      ...input,
      ip: getClientIp(req),
      userAgent: req.headers["user-agent"]
    });
    if ("trustedDevice" in result && result.trustedDevice) {
      setPlatformTrustedDeviceCookie(res, result.trustedDevice.cookieValue, result.trustedDevice.expiresAt);
      const { trustedDevice: _trustedDevice, ...safeResult } = result;
      res.json({ ...safeResult, trustedDevice: { expiresAt: _trustedDevice.expiresAt.toISOString() } });
      return;
    }
    res.json(result);
  };

  logout = async (req: Request, res: Response) => {
    const token = req.headers.authorization?.slice(7);
    if (!token) throw new AppError("Token platform mancante", 401, "UNAUTHORIZED");
    const result = await this.sessions.logout(token);
    res.setHeader("Cache-Control", "no-store");
    res.json(result);
  };

  requestPasswordReset = async (req: Request, res: Response) => {
    const input = platformPasswordResetRequestSchema.parse(req.body);
    const result = await this.service.requestPasswordReset({ ...input, ip: getClientIp(req) });
    res.status(202).json(result);
  };

  verifyPasswordReset = async (req: Request, res: Response) => {
    const input = platformPasswordResetVerifySchema.parse(req.body);
    const result = await this.service.verifyPasswordReset({ ...input, ip: getClientIp(req) });
    res.json(result);
  };

  confirmPasswordReset = async (req: Request, res: Response) => {
    const input = platformPasswordResetConfirmSchema.parse(req.body);
    const result = await this.service.confirmPasswordReset({ ...input, ip: getClientIp(req) });
    clearPlatformTrustedDeviceCookie(res);
    res.json(result);
  };

  trustedDevices = async (_req: Request, res: Response) => {
    const result = await this.service.listTrustedDevices();
    res.json(result);
  };

  revokeTrustedDevice = async (req: Request, res: Response) => {
    const id = trustedDeviceIdSchema.parse(req.params.id);
    const result = await this.service.revokeTrustedDevice({
      id,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req),
      userAgent: req.headers["user-agent"]
    });
    res.json(result);
  };

  tenants = async (_req: Request, res: Response) => {
    const result = await this.service.listTenantsWithLicenses();
    res.json(result);
  };

  users = async (_req: Request, res: Response) => {
    const result = await this.service.listUsersGlobal();
    res.json(result);
  };

  overview = async (req: Request, res: Response) => {
    const query = platformRangeQuerySchema.parse(req.query);
    const result = await this.consoleService.overview(query.days);
    res.json(result);
  };

  websiteAnalytics = async (req: Request, res: Response) => {
    const query = platformRangeQuerySchema.parse(req.query);
    const result = await this.consoleService.websiteAnalytics(query.days);
    res.json(result);
  };

  demoLeads = async (_req: Request, res: Response) => {
    const result = await this.consoleService.listDemoLeads();
    res.json(result);
  };

  ownerInvitation = async (req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await inspectOwnerInvitation(demoLeadIdSchema.parse(req.params.id)));
  };

  inviteOwner = async (req: Request, res: Response) => {
    const id = demoLeadIdSchema.parse(req.params.id);
    const input = inviteOwnerSchema.parse(req.body);
    if ("operation" in input) {
      const result = await manageOwnerInvitation(id, input, req.auth!.userId);
      res.status(input.operation === "REVOKE" ? 200 : 202).json(result);
      return;
    }
    const { confirmEmail } = input;
    const result = await inviteCompanyOwner(id, confirmEmail, req.auth!.userId);
    res.status(202).json(result);
  };

  updateDemoLead = async (req: Request, res: Response) => {
    const id = demoLeadIdSchema.parse(req.params.id);
    const payload = updateDemoLeadSchema.parse(req.body);
    const result = await this.consoleService.updateDemoLead({ id, status: payload.status });
    res.json(result);
  };

  systemHealth = async (_req: Request, res: Response) => {
    const result = await this.consoleService.systemHealth();
    res.json(result);
  };

  securityOverview = async (_req: Request, res: Response) => {
    const result = await this.consoleService.securityOverview();
    res.json(result);
  };

  tenantProfile = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.id);
    const result = await this.service.tenantCompanyProfile(tenantId);
    res.json(result);
  };

  tenantOnboardingStatus = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.id);
    const result = await this.service.tenantOnboardingStatus(tenantId);
    res.json(result);
  };

  recentEvents = async (req: Request, res: Response) => {
    const query = recentEventsQuerySchema.parse(req.query);
    const result = await this.service.listRecentEvents(query.limit);
    res.json(result);
  };

  revenueMetrics = async (req: Request, res: Response) => {
    const query = revenueReportQuerySchema.parse(req.query);
    const result = await this.service.revenueReport(query);
    res.json(result);
  };

  revenueCsv = async (req: Request, res: Response) => {
    const query = revenueReportQuerySchema.parse(req.query);
    const exported = await this.service.revenueReportCsv(query);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename=\"${exported.fileName}\"`);
    res.send(exported.csv);
  };

  dashboardLiveMetrics = async (req: Request, res: Response) => {
    const windowMinutes = Math.min(Math.max(Number(req.query.windowMinutes ?? 15), 1), 120);
    const result = await this.consoleService.dashboardLiveMetrics(windowMinutes);
    res.json(result);
  };

  updateLicense = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.id);
    const payload = updateLicenseSchema.parse(req.body);
    const result = await this.service.updateLicense({
      tenantId,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req),
      ...payload
    });
    res.json(result);
  };

  updateTenantStatus = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.id);
    const payload = updateTenantStatusSchema.parse(req.body);
    const result = await this.service.updateTenantStatus({
      tenantId,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req),
      isActive: payload.isActive
    });
    res.json(result);
  };

  quickAction = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.id);
    const payload = quickLicenseActionSchema.parse(req.body);
    const result = await this.service.executeQuickAction({
      tenantId,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req),
      action: payload.action,
      renewalReference: payload.renewalReference
    });
    res.json(result);
  };

  invoices = async (_req: Request, res: Response) => {
    const result = await this.invoiceService.listPlatformInvoices();
    res.json(result);
  };

  tenantInvoices = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.tenantId);
    const result = await this.invoiceService.listTenantInvoices(tenantId);
    res.json(result);
  };

  generateInvoice = async (req: Request, res: Response) => {
    const tenantId = tenantIdSchema.parse(req.params.tenantId);
    const result = await this.invoiceService.generateForTenant({
      tenantId,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req)
    });
    res.status(201).json(result);
  };

  invoice = async (req: Request, res: Response) => {
    const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
    const result = await this.invoiceService.getPlatformInvoice(invoiceId);
    res.json(result);
  };

  invoicePdf = async (req: Request, res: Response) => {
    const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
    const pdf = await this.invoiceService.pdfBufferForPlatform(invoiceId);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename=\"fleetum-${invoiceId}.pdf\"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(pdf);
  };

  sendInvoiceEmail = async (req: Request, res: Response) => {
    const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
    const result = await this.invoiceService.sendEmail({
      invoiceId,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req),
      idempotencyKey: requiredIdempotencyKey(req)
    });
    if (result.replayed) res.setHeader("Idempotency-Replayed", "true");
    res.json(result);
  };

  updateInvoiceStatus = async (req: Request, res: Response) => {
    const invoiceId = invoiceIdSchema.parse(req.params.invoiceId);
    const payload = updateInvoiceStatusSchema.parse(req.body);
    const result = await this.invoiceService.updateStatus({
      invoiceId,
      status: payload.status,
      actorUserId: req.auth?.userId ?? "platform-admin",
      sourceIp: getClientIp(req)
    });
    res.json(result);
  };
}
