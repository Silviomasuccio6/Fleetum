import { z } from "zod";
import { SIGNUP_PRIVACY_VERSION } from "../../../application/dtos/auth-dto.js";
import { newTenantPasswordSchema } from "./new-password-schema.js";
import { signupCompanySchema } from "./tenant-profile-validators.js";

const trimString = (value: unknown) => (typeof value === "string" ? value.trim() : value);
const emptyToUndefined = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};
const requiredText = (min = 2, max = 255) => z.preprocess(trimString, z.string().min(min).max(max));
const requiredEmail = z.preprocess(trimString, z.string().email().max(320));
const optionalText = (max = 255) => z.preprocess(emptyToUndefined, z.string().max(max).optional());

export const signupSchema = z.object({
  tenantName: requiredText(2, 180),
  firstName: requiredText(2, 80),
  lastName: requiredText(2, 80),
  email: requiredEmail,
  phone: optionalText(40),
  adminRole: optionalText(80),
  // A pre-versioning server rejects this object instead of recording the tenant notice.
  // Existing browser tabs can still submit the earlier boolean shape.
  privacyAccepted: z.union([
    z.boolean(),
    z.object({ acknowledged: z.literal(true), version: z.literal(SIGNUP_PRIVACY_VERSION) }).strict()
  ]).optional().default(false),
  privacyNoticeVersion: z.literal(SIGNUP_PRIVACY_VERSION).optional(),
  company: signupCompanySchema,
  password: newTenantPasswordSchema
}).refine(input => !input.privacyNoticeVersion || input.privacyAccepted === true, {
  message: "Conferma la presa visione dell’informativa indicata.",
  path: ["privacyAccepted"]
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export const forgotPasswordSchema = z.object({ email: z.string().email() });

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: newTenantPasswordSchema
});

export const acceptInviteSchema = z.object({
  token: z.string().min(10),
  password: newTenantPasswordSchema,
  firstName: z.string().min(2).optional(),
  lastName: z.string().min(2).optional()
});

export const updateProfileSchema = z.object({
  firstName: z.string().min(2),
  lastName: z.string().min(2)
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: newTenantPasswordSchema,
  logoutAllDevices: z.boolean().optional().default(false)
});
