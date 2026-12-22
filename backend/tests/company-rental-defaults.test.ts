import assert from "node:assert/strict";
import test from "node:test";
import { type BookingContract, Prisma } from "@prisma/client";
import { readFileSync } from "node:fs";
import { prisma } from "../src/infrastructure/database/prisma/client.js";
import { PrismaPlatformAdminRepository } from "../src/infrastructure/repositories/prisma-platform-admin-repository.js";
import { TenantProfileService } from "../src/application/services/tenant-profile-service.js";
import { loadSigningSource } from "../src/application/services/contract-signing-source.js";
import { syntheticTerms } from "./helpers/contract-rental-terms.js";
import {
  companyRentalDefaultsSchema, companyRentalChangeSchema, saveCompanyRentalDefaults, readCompanyRentalDefaults
} from "../src/application/services/company-rental-defaults.js";
import { canApplyCompanyDefaults } from "../src/application/services/contract-rental-details-service.js";
import { runWithSiteAccess } from "../src/infrastructure/auth/site-access-context.js";
import { signupCompanySchema, tenantCompanyProfileSchema } from "../src/interfaces/http/validators/tenant-profile-validators.js";

const { primaryDriverId: _primary, additionalDriverIds: _others, ...terms } = syntheticTerms;
const change = { revision: 3, terms };
const branch = { tenantId: "company-A", canViewAllSites: false, allSites: false, siteIds: ["A1"] };
const company = { ...branch, canViewAllSites: true, allSites: true, siteIds: [] };
const profile = {
  country:"US", legalName:"QA Mobility Synthetic LLC", vatNumber:"QA-MOBILITY-4826",
  email:"office@fleetum-qa.invalid", phone:"+12025550154", legalAddress:"42 QA Avenue",
  city:"QA City", province:"QA State", postalCode:"QA 8426"
};
test("company defaults keep the pricing and text limits, rejecting booking-specific fields", () => {
  assert.deepEqual(companyRentalDefaultsSchema.parse(terms), terms);
  for (const invalid of [
    { primaryDriverId: null }, { additionalDriverIds: [] }, { corsaBodyStyle: "suv" }, { tenantId: "company-B" },
    { paymentTerms: "x".repeat(4001) }, { depositCents: -1 }, { damageDeductibleCents: 0.1 },
    { theftDeductibleCents: 1e9 }, { annexes: Array(13).fill("QA") }, { annexes: ["x".repeat(201)] }
  ]) assert.equal(companyRentalDefaultsSchema.safeParse({ ...terms, ...invalid }).success, false);
  const parsed = companyRentalDefaultsSchema.parse({ ...terms, depositCents: 0, theftDeductibleCents: null });
  assert.equal(parsed.depositCents, 0);
  assert.equal(parsed.theftDeductibleCents, null);
  assert.equal(companyRentalChangeSchema.safeParse({ ...change, revision:-1 }).success, false);
});
test("defaults can be changed through the profile only, preserving earlier fiscal checks", () => {
  const input = { ...profile, rentalDefaultsChange: change };
  assert.deepEqual(tenantCompanyProfileSchema.parse(input).rentalDefaultsChange, change);
  assert.equal("rentalDefaultsChange" in signupCompanySchema.parse(input), false);
  assert.equal("rentalDefaultsChange" in tenantCompanyProfileSchema.parse(profile), false);
  assert.equal(tenantCompanyProfileSchema.safeParse({ ...input, phone:"" }).success, false);
});
test("only an untouched draft is eligible for company defaults", () => {
  const draft = { status:"DRAFT", rentalTerms:null, rentalTermsRevision:0 } as BookingContract;
  assert.equal(canApplyCompanyDefaults(draft), true);
  for (const state of [
    { status:"SIGNED" }, { status:"READY" }, { signedAt:new Date() }, { issuedAt:new Date() },
    { lastSentAt:new Date() }, { rentalTermsRevision:1 }, { rentalTerms:syntheticTerms }
  ]) assert.equal(canApplyCompanyDefaults({ ...draft, ...state } as BookingContract), false);
});
test("company write is versioned, scoped and rejects stale revisions and branch edits", async () => {
  const calls: unknown[] = [];
  const db = { tenantLegalSettings:{ updateMany:async (args: unknown) => {
    calls.push(args);
    return { count:calls.length===1 ? 1 : 0 };
  } } } as unknown as Prisma.TransactionClient;
  await assert.rejects(runWithSiteAccess(branch, () => saveCompanyRentalDefaults(db, branch.tenantId, change)), { statusCode:403 });
  await assert.rejects(runWithSiteAccess(company, () => saveCompanyRentalDefaults(db, "company-B", change)), { statusCode:403 });
  assert.equal(calls.length, 0);
  const write = () => runWithSiteAccess(company, () => saveCompanyRentalDefaults(db, company.tenantId, change));
  assert.deepEqual(await write(), { rentalDefaults:terms, rentalDefaultsRevision:4 });
  assert.deepEqual(calls[0], {
    where:{ tenantId:company.tenantId, rentalDefaultsRevision:3 },
    data:{ rentalDefaults:terms, rentalDefaultsRevision:{ increment:1 } }
  });
  await assert.rejects(write(), { statusCode:409 });
});
test("assigned branches receive only company defaults, unassigned and foreign scopes fail before reading", async () => {
  const calls: unknown[] = [];
  const db = { tenantLegalSettings:{ findUnique:async (args: unknown) => {
    calls.push(args);
    return { rentalDefaults:terms, rentalDefaultsRevision:3 };
  } } } as unknown as Prisma.TransactionClient;
  await assert.rejects(runWithSiteAccess(branch, () => readCompanyRentalDefaults(db, "company-B")), { statusCode:403 });
  await assert.rejects(runWithSiteAccess({ ...branch, siteIds:[] }, () => readCompanyRentalDefaults(db, branch.tenantId)), { statusCode:403 });
  assert.equal(calls.length, 0);
  assert.deepEqual(await runWithSiteAccess(branch, () => readCompanyRentalDefaults(db, branch.tenantId)), change);
  assert.deepEqual(calls, [{ where:{ tenantId:branch.tenantId }, select:{ rentalDefaults:true, rentalDefaultsRevision:true } }]);
});

test("the additive SQL and generated Prisma client agree on legacy defaults and tenant ownership", () => {
  const model = Prisma.dmmf.datamodel.models.find(item => item.name === "TenantLegalSettings")!;
  const field = (name: string) => model.fields.find(item => item.name === name)!;
  assert.equal(field("tenantId").isUnique, true);
  assert.equal(field("rentalDefaults").type, "Json");
  assert.equal(field("rentalDefaults").isRequired, false);
  assert.equal(field("rentalDefaultsRevision").type, "Int");
  assert.equal(field("rentalDefaultsRevision").default, 0);
  const sql = readFileSync(new URL("../prisma/migrations/20261221160000_company_rental_defaults/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE "TenantLegalSettings"/);
  assert.match(sql, /ADD COLUMN "rentalDefaults" JSONB,/);
  assert.match(sql, /ADD COLUMN "rentalDefaultsRevision" INTEGER NOT NULL DEFAULT 0,/);
  assert.doesNotMatch(sql, /BookingContract|\bDROP\b|\bUPDATE\b/i);
});

test("the legacy Platform response does not gain access to company rental defaults", async () => {
  const original = prisma.tenant.findUnique;
  let selected: any;
  try {
    (prisma.tenant as any).findUnique = async (args: unknown) => { selected = args; return null; };
    assert.notEqual(prisma.tenant.findUnique, original);
    await new PrismaPlatformAdminRepository().getTenantCompanyProfile(company.tenantId);
    assert.deepEqual(selected.where, { id:company.tenantId });
    assert.deepEqual(Object.keys(selected.select.tenantLegalSettings.select).sort(), [
      "id", "tenantId", "contractFooterText", "defaultContractTerms", "privacyNoticeVersion",
      "termsVersion", "dpaVersion", "createdAt", "updatedAt"
    ].sort());
  } finally { prisma.tenant.findUnique = original; }
});

test("an older profile request keeps existing defaults and an intentional change audits only the revision", async () => {
  const original = prisma.$transaction;
  const audits: any[] = [];
  let writes = 0;
  const tx = {
    tenantProfile: { upsert: async ({create}: any) => ({id:"profile-A", ...create}) },
    tenantBranding: { upsert: async () => ({ id:"branding-A", logoFilePath:null }) },
    tenant: { update: async () => ({ id:company.tenantId }) },
    site: { findFirst: async () => ({ id:"site-A" }) },
    tenantLegalSettings: {
      upsert: async ({where, update}: any) => {
        assert.deepEqual(where, { tenantId:company.tenantId });
        assert.equal("rentalDefaults" in update, false);
        assert.equal("rentalDefaultsRevision" in update, false);
        return { id:"settings-A", rentalDefaults:terms, rentalDefaultsRevision:3, ...update };
      },
      updateMany: async ({where}: any) => {
        writes++;
        return { count:where.tenantId === company.tenantId && where.rentalDefaultsRevision === 3 ? 1 : 0 };
      }
    },
    auditLog: { create: async ({data}: any) => audits.push(data) }
  };
  try {
    (prisma as any).$transaction = async (fn: (value: typeof tx) => unknown) => fn(tx);
    assert.notEqual(prisma.$transaction, original);
    const save = (extra: object) => runWithSiteAccess(company, () => new TenantProfileService().updateProfile(
      company.tenantId, "manager-A", tenantCompanyProfileSchema.parse({ ...profile, ...extra })
    ));
    const legacy = await save({});
    assert.equal(legacy.legalSettings.rentalDefaultsRevision, 3);
    assert.deepEqual(legacy.legalSettings.rentalDefaults, terms);
    assert.equal(writes, 0);
    const edit = { revision:3, terms:{ ...terms, territory:"PRIVATE_DEFAULT_ONLY" } };
    const updated = await save({ rentalDefaultsChange:edit });
    assert.equal(updated.legalSettings.rentalDefaultsRevision, 4);
    assert.deepEqual(updated.legalSettings.rentalDefaults, edit.terms);
    assert.equal(writes, 1);
    await assert.rejects(save({ rentalDefaultsChange:{ ...edit, revision:1 } }), { statusCode:409 });
    assert.equal(audits.length, 2);
    assert.equal(audits[1].details.rentalDefaultsRevision, 4);
    assert.doesNotMatch(JSON.stringify(audits), /PRIVATE_DEFAULT_ONLY/);
  } finally { prisma.$transaction = original; }
});

test("changed company suggestions leave both legacy and Corsa signing inputs unchanged", async () => {
  const source = (corsa: boolean, enabled: boolean) => {
    const db = {
      bookingContract: { findFirst: async () => ({
        id:"contract-A", documentRevision:0, content:"Synthetic agreement", title:"Rental",
        rentalTerms: { ...syntheticTerms, ...(corsa ? { corsaBodyStyle:"suv" } : {}) },
        booking:{
          id:"booking-A", vehicle:{plate:"QA",brand:"Demo",model:"QA"},
          customer:{ firstName:"Anna", lastName:"Demo" }, finalTotal:null, expectedTotal:null
        },
        tenant:{
          tenantProfile:{ legalName:"QA Company", tradeName:"QA" },
          tenantLegalSettings:{
            contractFooterText:"Existing heading", defaultContractTerms:"Existing supplement",
            ...(enabled ? { rentalDefaults:{ ...terms, territory:"PRIVATE_DEFAULT_ONLY" }, rentalDefaultsRevision:1 } : {})
          }
        }
      }) },
      rentalCustomer:{ findMany:async () => [{ id:syntheticTerms.primaryDriverId, firstName:"Anna", lastName:"Demo" }] },
      rentalCollectionEntry:{ findMany:async () => [] },
      $queryRawUnsafe:async () => [{ id:"booking-A", expectedTotalExact:null, finalTotalExact:null }]
    } as unknown as Prisma.TransactionClient;
    return loadSigningSource(company.tenantId, "booking-A", db);
  };
  for (const corsa of [false,true]) {
    const before = await source(corsa, false), after = await source(corsa, true);
    assert.equal(after.sourceHash, before.sourceHash);
    assert.equal(after.legacySourceHash, before.legacySourceHash);
    assert.deepEqual(after.input.contract, before.input.contract);
    assert.doesNotMatch(JSON.stringify(after.input), /PRIVATE_DEFAULT_ONLY/);
    assert.match(after.input.contract.content, /Existing supplement/);
  }
});
