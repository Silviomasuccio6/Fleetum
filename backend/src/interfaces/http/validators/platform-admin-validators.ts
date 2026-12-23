import { z } from "zod";
import { newPlatformPasswordSchema } from "./new-password-schema.js";

export const tenantIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);
export const invoiceIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);

export const platformLoginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(12).max(256),
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
  trustDevice: z.boolean().optional().default(false)
});

export const trustedDeviceIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);

export const platformPasswordResetRequestSchema = z.object({
  email: z.string().email().max(320)
});

export const platformPasswordResetVerifySchema = z.object({
  email: z.string().email().max(320),
  otp: z.string().trim().regex(/^\d{6}$/)
});

export const platformPasswordResetConfirmSchema = z.object({
  resetToken: z.string().trim().min(32).max(4096),
  newPassword: newPlatformPasswordSchema,
  confirmPassword: newPlatformPasswordSchema
}).refine((value) => value.newPassword === value.confirmPassword, {
  message: "Le password non coincidono",
  path: ["confirmPassword"]
});

export const updateLicenseSchema = z.object({
  plan: z.enum(["STARTER", "PRO", "ENTERPRISE"]),
  seats: z.number().int().min(1).max(10000),
  status: z.enum(["PENDING", "ACTIVE", "SUSPENDED", "EXPIRED", "TRIAL", "PAST_DUE", "CANCELED"]),
  expiresAt: z.string().datetime().nullable().optional(),
  priceMonthly: z.number().positive().max(1_000_000).nullable().optional(),
  billingCycle: z.enum(["monthly", "yearly"]).optional()
});

export const updateTenantStatusSchema = z.object({
  isActive: z.boolean()
});

export const quickLicenseActionSchema = z.object({
  renewalReference: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,63}$/).optional(),
  action: z.enum([
    "ACTIVATE_LICENSE",
    "SUSPEND_LICENSE",
    "TRIAL_14_DAYS",
    "RENEW_30_DAYS",
    "RENEW_365_DAYS",
    "DEACTIVATE_TENANT",
    "REACTIVATE_TENANT"
  ])
});

export const updateInvoiceStatusSchema = z.object({
  status: z.enum(["DRAFT", "GENERATED", "SENT", "PAID", "OVERDUE", "VOID", "ERROR"])
});

export const recentEventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const revenueReportQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  months: z.coerce.number().int().min(2).max(12).default(12)
});

export const platformRangeQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30)
});

export const updateDemoLeadSchema = z.object({
  status: z.enum(["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST", "SPAM"])
});

export const demoLeadIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);

const firstOwnerInvite = z.object({
  confirmEmail: z.string().trim().email().max(320)
}).strict();

export const inviteOwnerSchema = z.union([
  firstOwnerInvite,
  firstOwnerInvite.extend({
    operation: z.enum(["REISSUE", "REVOKE"]),
    revision: demoLeadIdSchema
  }).strict()
]);
