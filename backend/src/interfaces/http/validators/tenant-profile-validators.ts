import { z } from "zod";
import { companyRentalChangeSchema } from "../../../application/services/company-rental-defaults.js";
import { validateCompanyRegistrationDraft } from "../../../shared/validation/company-registration.js";

const emptyToUndefined = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const optionalText = (max = 255) => z.preprocess(emptyToUndefined, z.string().max(max).optional());
const optionalEmail = z.preprocess(emptyToUndefined, z.string().email().max(255).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().max(500).optional());
const optionalHex = z.preprocess(emptyToUndefined, z.string().regex(/^#[0-9a-fA-F]{6}$/).optional());
const countryCode = z.preprocess(
  (value) => {
    const normalized = emptyToUndefined(value);
    return typeof normalized === "string" ? normalized.toUpperCase() : normalized;
  },
  z.string().regex(/^[A-Z]{2}$/, "Seleziona una nazione valida.").optional()
).default("IT");
const validationFieldPath: Record<string, string> = {
  tenantName: "legalName",
  companyEmail: "email",
  companyPhone: "phone"
};

const withCompanyFiscalRules = <T extends z.ZodType<Record<string, string | undefined>>>(schema: T) =>
  schema.superRefine((value, ctx) => {
    const errors = validateCompanyRegistrationDraft({
      country: value.country,
      tenantName: value.legalName,
      vatNumber: value.vatNumber,
      taxCode: value.taxCode,
      pec: value.pec,
      sdiCode: value.sdiCode,
      legalAddress: value.legalAddress,
      city: value.city,
      province: value.province,
      postalCode: value.postalCode,
      companyEmail: value.email,
      companyPhone: value.phone
    });
    errors.forEach((error) => {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [validationFieldPath[error.field] ?? error.field], message: error.message });
    });
  });

export const signupCompanySchema = withCompanyFiscalRules(z.object({
  legalName: z.string().trim().min(2).max(180),
  tradeName: optionalText(180),
  legalForm: optionalText(80),
  vatNumber: optionalText(32),
  taxCode: optionalText(32),
  pec: optionalEmail,
  sdiCode: optionalText(16),
  rea: optionalText(64),
  legalAddress: optionalText(255),
  city: optionalText(120),
  province: optionalText(120),
  postalCode: optionalText(16),
  country: countryCode,
  phone: optionalText(40),
  email: optionalEmail,
  website: optionalUrl,
  adminFirstName: optionalText(80),
  adminLastName: optionalText(80),
  adminEmail: optionalEmail,
  adminPhone: optionalText(40),
  adminRole: optionalText(80),
  primaryColor: optionalHex,
  accentColor: optionalHex,
  fontFamily: optionalText(80),
  contractFooterText: optionalText(1200),
  defaultContractTerms: optionalText(12000),
  termsVersion: optionalText(40),
  dpaVersion: optionalText(40)
}));

// This edit is only available to company administrators through the protected profile route.
export const tenantCompanyProfileSchema = signupCompanySchema.safeExtend({
  rentalDefaultsChange: companyRentalChangeSchema.optional()
});

export type TenantCompanyProfileInput = z.infer<typeof tenantCompanyProfileSchema>;
export type SignupCompanyInput = z.infer<typeof signupCompanySchema>;
