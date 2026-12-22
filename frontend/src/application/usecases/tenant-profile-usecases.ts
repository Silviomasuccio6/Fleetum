import { httpClient } from "../../infrastructure/api/http-client";
import type { CompanyRentalSnapshot } from "./contract-rental-details-usecases";

export type TenantCompanyProfilePayload = {
  legalName: string;
  tradeName?: string;
  legalForm?: string;
  vatNumber?: string;
  taxCode?: string;
  pec?: string;
  sdiCode?: string;
  rea?: string;
  legalAddress?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  region?: string;
  phone?: string;
  email?: string;
  website?: string;
  adminFirstName?: string;
  adminLastName?: string;
  adminEmail?: string;
  adminPhone?: string;
  adminRole?: string;
  primaryColor?: string;
  accentColor?: string;
  fontFamily?: string;
  contractFooterText?: string;
  defaultContractTerms?: string;
  rentalDefaultsChange?: CompanyRentalSnapshot;
  termsVersion?: string;
  dpaVersion?: string;
};

export type TenantCompanyProfileResponse = {
  profile: Record<string, any> | null;
  branding: Record<string, any> | null;
  legalSettings: Record<string, any> | null;
  completeness: {
    percentage: number;
    completed: boolean;
    missing: string[];
  };
};

export const COMPANY_PROFILE_BILLING_REQUIRED_FIELDS = [
  "legalName",
  "vatNumber",
  "legalAddress",
  "city",
  "province",
  "postalCode",
  "email",
  "phone",
  "adminFirstName",
  "adminLastName",
  "adminEmail"
] as const;

export const isCompanyProfileReadyForBilling = (response: TenantCompanyProfileResponse | null | undefined) => {
  const profile = response?.profile;
  if (!profile) return false;
  return COMPANY_PROFILE_BILLING_REQUIRED_FIELDS.every((field) => String(profile[field] ?? "").trim().length > 0);
};

export const tenantProfileUseCases = {
  getProfile: () => httpClient.get<TenantCompanyProfileResponse>("/tenant/profile"),
  completeness: () => httpClient.get<TenantCompanyProfileResponse["completeness"]>("/tenant/profile/completeness"),
  updateProfile: (input: TenantCompanyProfilePayload) =>
    httpClient.patch<TenantCompanyProfileResponse>("/tenant/profile", input),
  uploadLogo: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return httpClient.post<TenantCompanyProfileResponse>("/tenant/branding/logo", formData, {
      suppressSuccessToast: true
    });
  },
  uploadCompanyVerificationDocument: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return httpClient.post<{
      document: { id: string; originalName: string | null; mimeType: string | null; sizeBytes: number; visibility: string };
    }>("/tenant/onboarding/company-verification-document", formData, {
      suppressSuccessToast: true,
      timeoutMs: 120000
    });
  },
  removeLogo: () => httpClient.delete("/tenant/branding/logo")
};
