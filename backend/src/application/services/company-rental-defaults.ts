import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { AppError } from "../../shared/errors/app-error.js";
import { assertCompanyResourceView, assertSharedCompanyResourceView } from "../../infrastructure/auth/company-resource-access.js";
import { rentalTermsSchema } from "./contract-rental-terms.js";

// Only fields shared across rentals. Future booking-specific fields stay out by default.
const shape = rentalTermsSchema.shape;
export const companyRentalDefaultsSchema = z.strictObject({
  version: shape.version,
  depositCents: shape.depositCents,
  damageDeductibleCents: shape.damageDeductibleCents,
  theftDeductibleCents: shape.theftDeductibleCents,
  paymentTerms: shape.paymentTerms,
  insuranceSummary: shape.insuranceSummary,
  fuelPolicy: shape.fuelPolicy,
  territory: shape.territory,
  assistance: shape.assistance,
  cancellation: shape.cancellation,
  lateReturn: shape.lateReturn,
  damageProcedure: shape.damageProcedure,
  annexes: shape.annexes
});

export const companyRentalChangeSchema = z.strictObject({
  revision: z.number().int().min(0).max(2147483646),
  terms: companyRentalDefaultsSchema
});

// The company settings row was already upserted by the caller, in the same transaction.
export async function saveCompanyRentalDefaults(
  tx: Prisma.TransactionClient, tenantId: string, change: z.infer<typeof companyRentalChangeSchema>
) {
  assertCompanyResourceView(tenantId);
  const { revision, terms } = companyRentalChangeSchema.parse(change);
  const result = await tx.tenantLegalSettings.updateMany({
    where: { tenantId, rentalDefaultsRevision: revision },
    data: { rentalDefaults: terms, rentalDefaultsRevision: { increment: 1 } }
  });
  if (result.count !== 1) {
    throw new AppError("Un collega ha modificato le condizioni aziendali. Ricarica il profilo e verifica i nuovi valori.", 409, "RENTAL_DEFAULTS_CONFLICT");
  }
  return { rentalDefaults: terms, rentalDefaultsRevision: revision + 1 };
}

export async function readCompanyRentalDefaults(tx: Prisma.TransactionClient, tenantId: string) {
  assertSharedCompanyResourceView(tenantId);
  const settings = await tx.tenantLegalSettings.findUnique({
    where: { tenantId }, select: { rentalDefaults: true, rentalDefaultsRevision: true }
  });
  if (!settings?.rentalDefaults) return null;
  return companyRentalChangeSchema.parse({ revision: settings.rentalDefaultsRevision, terms: settings.rentalDefaults });
}
