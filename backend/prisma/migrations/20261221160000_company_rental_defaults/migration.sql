-- Company-owned defaults. Existing contracts keep their own terms and revision.
ALTER TABLE "TenantLegalSettings"
  ADD COLUMN "rentalDefaults" JSONB,
  ADD COLUMN "rentalDefaultsRevision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "TenantLegalSettings_rentalDefaultsRevision_nonnegative" CHECK ("rentalDefaultsRevision" >= 0);
