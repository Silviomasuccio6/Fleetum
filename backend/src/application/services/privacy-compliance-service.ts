import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../infrastructure/database/prisma/client.js";
import { logger } from "../../infrastructure/logging/logger.js";
import { PrismaAuditLogRepository } from "../../infrastructure/repositories/prisma-audit-log-repository.js";
import { metrics } from "../../infrastructure/observability/metrics.js";
import { deleteRetiredPhysicalObject } from "../../infrastructure/storage/upload-persistence.js";
import { storageProvider } from "../../infrastructure/storage/storage-provider.js";
import { env, isRetentionTarget, type RetentionTarget } from "../../shared/config/env.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  RENTAL_CUSTOMER_DATA_EXPORT_SCHEMA_VERSION,
  RENTAL_CUSTOMER_EXPORT_RELATION_INVENTORY
} from "./rental-customer-data-export-inventory.js";
import { buildRentalCustomerAnonymizationData } from "./rental-customer-pii.js";
import { ownedVehicleWhere } from "../../infrastructure/repositories/vehicle-tenant-scope.js";
import { lockOwnedRentalCustomer } from "../../infrastructure/repositories/rental-customer-tenant-scope.js";

const retentionDefaults = {
  expiredTokenRetentionDays: 30,
  expiredSessionRetentionDays: 90,
  deletedCustomerAttachmentGraceDays: 30,
  deletedStoredFileObjectGraceDays: env.PRIVACY_RETENTION_DELETED_FILE_GRACE_DAYS,
  websiteEventRetentionDays: env.PRIVACY_RETENTION_WEBSITE_EVENT_DAYS,
  demoLeadRetentionDays: env.PRIVACY_RETENTION_DEMO_LEAD_DAYS,
  emailQueuePayloadRetentionDays: env.PRIVACY_RETENTION_EMAIL_QUEUE_PAYLOAD_DAYS
};

const subDays = (date: Date, days: number) => new Date(date.getTime() - days * 86400000);

const validateRetentionDays = (value: number | undefined, fallback: number, name: string) => {
  const days = value ?? fallback;
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new AppError(`${name} deve essere un intero tra 1 e 3650`, 400, "INVALID_RETENTION_POLICY");
  }
  return days;
};

type GlobalPolicy = {
  websiteEventRetentionDays?: number;
  demoLeadRetentionDays?: number;
  emailQueuePayloadRetentionDays?: number;
};

const retentionWindow = (input: GlobalPolicy) => {
  const now = new Date();
  const policy = {
    websiteEventRetentionDays: validateRetentionDays(
      input.websiteEventRetentionDays, retentionDefaults.websiteEventRetentionDays, "websiteEventRetentionDays"
    ),
    demoLeadRetentionDays: validateRetentionDays(
      input.demoLeadRetentionDays, retentionDefaults.demoLeadRetentionDays, "demoLeadRetentionDays"
    ),
    emailQueuePayloadRetentionDays: validateRetentionDays(
      input.emailQueuePayloadRetentionDays, retentionDefaults.emailQueuePayloadRetentionDays, "emailQueuePayloadRetentionDays"
    ),
    ...(env.PRIVACY_RETENTION_FAILED_REMINDER_DAYS
      ? { failedReminderDays: env.PRIVACY_RETENTION_FAILED_REMINDER_DAYS } : {})
  };
  const cutoffs = {
    websiteEventCutoff: subDays(now, policy.websiteEventRetentionDays).toISOString(),
    demoLeadCutoff: subDays(now, policy.demoLeadRetentionDays).toISOString(),
    emailQueuePayloadCutoff: subDays(now, policy.emailQueuePayloadRetentionDays).toISOString(),
    ...(policy.failedReminderDays ? { failedReminderCutoff: subDays(now, policy.failedReminderDays).toISOString() } : {})
  };
  const events = { createdAt: { lt: new Date(cutoffs.websiteEventCutoff) } };
  const queue: Prisma.EmailQueueWhereInput = {
    status: { in: ["SENT", "FAILED"] }, payloadPurgedAt: null, processingToken: null,
    updatedAt: { lt: new Date(cutoffs.emailQueuePayloadCutoff) }
  };
  const failed: Prisma.ReminderWhereInput | undefined = cutoffs.failedReminderCutoff ? {
    channel: "EMAIL", type: { in: ["AUTOMATIC", "AUTOMATIC_RETRY", "ESCALATION"] },
    success: false, sentAt: { lt: new Date(cutoffs.failedReminderCutoff) },
    OR: [{ recipient: { not: "[redacted]" } }, { subject: { not: null } },
      { body: { not: "[redacted]" } }, { errorMessage: { not: null } }]
  } : undefined;
  return { now, policy, cutoffs, events, queue, failed };
};

const safeEmailQueueMetaKeys = new Set([
  "tenantId",
  "contractId",
  "contractDeliveryId",
  "bookingId",
  "invoiceId",
  "invoiceDeliveryId",
  "stoppageId",
  "reminderType",
  "automaticHold",
  "emailProvider",
  "sentAt"
]);

const purgeEmailQueueMeta = (value: Prisma.JsonValue | null): Prisma.InputJsonObject => {
  const retained: Record<string, Prisma.InputJsonValue> = { payloadPurged: true };
  if (!value || typeof value !== "object" || Array.isArray(value)) return retained as Prisma.InputJsonObject;

  for (const [key, nested] of Object.entries(value)) {
    if (!safeEmailQueueMetaKeys.has(key)) continue;
    if (nested !== null && ["string", "number", "boolean"].includes(typeof nested)) {
      retained[key] = nested as string | number | boolean;
    }
  }
  return retained as Prisma.InputJsonObject;
};

const anonymizedLabel = (id: string) => `Cliente anonimizzato ${crypto.createHash("sha256").update(id).digest("hex").slice(0, 8)}`;

const scrubJson = (value: unknown): unknown => {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map(scrubJson);
  if (typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const blocked = new Set([
    "email",
    "phone",
    "customerEmail",
    "customerPhone",
    "documentNumber",
    "drivingLicenseNumber",
    "taxCode",
    "companyVatNumber",
    "signatureDataUrl",
    "signatureFilePath",
    "recipient"
  ]);
  return Object.fromEntries(
    Object.entries(source).map(([key, nested]) => [key, blocked.has(key) ? "[redacted]" : scrubJson(nested)])
  );
};

const exportBlockedInternalKeys = new Set([
  "password",
  "passwordhash",
  "token",
  "accesstoken",
  "refreshtoken",
  "clientsecret",
  "secret",
  "stripecustomerid",
  "stripepaymentmethodid",
  "stripesetupintentid",
  "stripepaymentintentid",
  "stripesessionid",
  "storagekey",
  "bucket",
  "signedurl",
  "contentbase64"
]);

const scrubExportInternalValues = (value: unknown): unknown => {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map(scrubExportInternalValues);
  if (typeof value !== "object") return value;

  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, nested]) => {
    const normalizedKey = key.replace(/[_-]/g, "").toLowerCase();
    return [key, exportBlockedInternalKeys.has(normalizedKey) ? "[excluded]" : scrubExportInternalValues(nested)];
  }));
};

export class PrivacyComplianceService {
  private readonly auditRepository = new PrismaAuditLogRepository();
  private readonly currentStorageBucket = storageProvider.name === "s3" ? env.S3_BUCKET ?? "s3" : "local";

  private deletedStoredFileWhere(tenantId: string, cutoff: Date): Prisma.StoredFileObjectWhereInput {
    const bucketFilter =
      storageProvider.name === "local"
        ? { OR: [{ bucket: this.currentStorageBucket }, { bucket: null }] }
        : { bucket: this.currentStorageBucket };

    return {
      tenantId,
      provider: storageProvider.name,
      deletedAt: { lt: cutoff },
      ...bucketFilter
    };
  }

  async previewGlobalRetention(input: GlobalPolicy = {}) {
    const { now, policy, cutoffs, events, queue, failed } = retentionWindow(input);
    const [websiteEvents, demoLeads, emailQueuePayloads, failedReminders] = await Promise.all([
      prisma.websiteEvent.count({ where: events }),
      prisma.demoLead.count({ where: { createdAt: { lt: new Date(cutoffs.demoLeadCutoff) } } }),
      prisma.emailQueue.count({ where: queue }),
      failed ? prisma.reminder.count({ where: failed }) : undefined
    ]);
    return {
      generatedAt: now.toISOString(), mode: "dry_run", policy, cutoffs,
      scheduled: {
        enabled: env.PRIVACY_RETENTION_CRON_ENABLED && env.PRIVACY_RETENTION_GLOBAL_ENABLED && env.PRIVACY_RETENTION_TARGETS.length > 0,
        targets: env.PRIVACY_RETENTION_TARGETS, limitPerTarget: env.PRIVACY_RETENTION_BATCH_SIZE
      },
      manualReview: { demoLeadsByCreationDate: demoLeads },
      candidates: { websiteEvents, demoLeads: 0, emailQueuePayloads, ...(failed ? { failedReminders } : {}) }
    };
  }

  async runGlobalRetention(input: GlobalPolicy & {
    confirmation: string;
    target: RetentionTarget;
    limit?: number;
  }) {
    if (input.confirmation !== "RUN_GLOBAL_RETENTION") {
      throw new AppError("Conferma richiesta per eseguire la retention globale", 400, "RETENTION_CONFIRMATION_REQUIRED");
    }
    const { target } = input;
    const limit = input.limit ?? env.PRIVACY_RETENTION_BATCH_SIZE;
    if (!isRetentionTarget(target) || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new AppError("Archivio o limite non valido", 400, "INVALID_RETENTION_POLICY");
    }
    const { now, policy, cutoffs, events, queue, failed } = retentionWindow(input);
    if (target === "failedReminders" && !failed) {
      throw new AppError("Definire il termine per i solleciti falliti", 400, "INVALID_RETENTION_POLICY");
    }
    // One transaction per archive. Concurrent workers skip a busy archive.
    // Read one extra id to report backlog, never loop over an unbounded snapshot.
    return prisma.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_xact_lock(182612, hashtext(${target})) AS acquired
      `;
      const deleted = { websiteEvents: 0, demoLeads: 0 };
      const purged = { emailQueuePayloads: 0, failedReminders: 0 };
      const result = { target, limit, generatedAt: now.toISOString(), policy, cutoffs, deleted, purged };
      if (!lock?.acquired) return { ...result, executed: false, more: null };
      let more = false;
      if (target === "events") {
        const batch = await tx.websiteEvent.findMany({
          where: events, take: limit + 1, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true }
        });
        const ids = batch.slice(0, limit).map(row => row.id);
        deleted.websiteEvents = (await tx.websiteEvent.deleteMany({
          where: { ...events, id: { in: ids } }
        })).count;
        more = batch.length > limit;
      } else if (target === "queue") {
        const batch = await tx.emailQueue.findMany({
          where: queue, take: limit + 1, orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
          select: { id: true, meta: true, updatedAt: true }
        });
        for (const email of batch.slice(0, limit)) {
          // A retry or edit since selection must win over redaction.
          const updated = await tx.emailQueue.updateMany({
            where: { ...queue, id: email.id, AND: { updatedAt: email.updatedAt } },
            data: {
              recipient: "[redacted]", subject: "[redacted]", body: "[redacted]",
              lastError: null, deduplicationKey: null, meta: purgeEmailQueueMeta(email.meta),
              payloadPurgedAt: now
            }
          });
          purged.emailQueuePayloads += updated.count;
        }
        more = batch.length > limit;
      } else if (failed) {
        const batch = await tx.reminder.findMany({
          where: failed, take: limit + 1, orderBy: [{ sentAt: "asc" }, { id: "asc" }],
          select: { id: true, tenantId: true, stoppageId: true, stoppage: { select: { tenantId: true } } }
        });
        for (const row of batch.slice(0, limit)) {
          if (row.stoppage.tenantId !== row.tenantId) throw new Error("Reminder ownership mismatch");
          const updated = await tx.reminder.updateMany({
            where: { ...failed, id: row.id, tenantId: row.tenantId, stoppageId: row.stoppageId,
              stoppage: { is: { tenantId: row.tenantId } } },
            data: { recipient: "[redacted]", subject: null, body: "[redacted]", errorMessage: null }
          });
          purged.failedReminders += updated.count;
        }
        more = batch.length > limit;
      }
      return { ...result, executed: true, more };
    }, { maxWait: 2000, timeout: 15000 });
  }

  async createErasureRequest(input: {
    tenantId: string;
    userId?: string | null;
    customerId: string;
    legalBasis: string;
    deleteAttachments?: boolean;
  }) {
    const requestedAt = new Date();

    await this.auditRepository.create({
      tenantId: input.tenantId,
      userId: input.userId,
      action: "DATA_SUBJECT_ERASURE_REQUESTED",
      resource: "RentalCustomer",
      resourceId: input.customerId,
      details: {
        legalBasis: input.legalBasis.slice(0, 300),
        deleteAttachments: input.deleteAttachments !== false,
        requestedAt: requestedAt.toISOString()
      }
    });

    const result = await this.anonymizeCustomer({
      tenantId: input.tenantId,
      userId: input.userId,
      customerId: input.customerId,
      confirmation: "ANONYMIZE_CUSTOMER",
      legalBasis: input.legalBasis,
      deleteAttachments: input.deleteAttachments
    });

    return {
      requestLogged: true,
      requestedAt: requestedAt.toISOString(),
      ...result
    };
  }

  async exportCustomerData(input: { tenantId: string; userId?: string | null; customerId: string }) {
    const customer = await prisma.rentalCustomer.findFirst({
      where: { tenantId: input.tenantId, id: input.customerId, deletedAt: null },
      include: {
        attachments: {
          select: {
            id: true,
            bookingId: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            category: true,
            createdAt: true
          },
          orderBy: { createdAt: "desc" }
        },
        bookings: {
          where: { tenantId: input.tenantId, vehicle: ownedVehicleWhere(input.tenantId, true) },
          orderBy: { pickupAt: "desc" },
          select: {
            id: true,
            priceAgreement:true,
            collectionEntries:{where:{tenantId:input.tenantId},orderBy:{createdAt:"asc"},select:{id:true,kind:true,method:true,amountCents:true,currency:true,occurredAt:true,reference:true,reason:true,sourceId:true,createdAt:true}},
            code: true,
            status: true,
            contractStatus: true,
            cargosStatus: true,
            customerName: true,
            customerEmail: true,
            customerPhone: true,
            customerDocument: true,
            pickupAt: true,
            returnAt: true,
            pickupLocation: true,
            returnLocation: true,
            pickupKm: true,
            returnKm: true,
            expectedTotal: true,
            finalTotal: true,
            reason: true,
            internalNotes: true,
            contractSignedAt: true,
            cargosSentAt: true,
            cargosOutcomeMessage: true,
            cargosTransmissionId: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true,
            vehicle: { select: { id: true, plate: true, brand: true, model: true } },
            notes: {
              select: { id: true, type: true, message: true, createdAt: true },
              orderBy: { createdAt: "asc" }
            },
            attachments: {
              select: {
                id: true,
                fileName: true,
                mimeType: true,
                sizeBytes: true,
                category: true,
                createdAt: true
              },
              orderBy: { createdAt: "asc" }
            },
            pricingSnapshot: {
              select: {
                id: true,
                priceListName: true,
                pricePackageName: true,
                extraKmPolicyName: true,
                baseRateUnit: true,
                baseRateAmount: true,
                vatRate: true,
                discountPercent: true,
                hourOverflowRule: true,
                estimatedKm: true,
                actualKm: true,
                includedKmTotal: true,
                extraKmEstimated: true,
                extraKmActual: true,
                extraKmEstimatedCost: true,
                extraKmActualCost: true,
                daysCharged: true,
                expectedSubtotal: true,
                expectedTaxAmount: true,
                expectedTotal: true,
                finalSubtotal: true,
                finalTaxAmount: true,
                finalTotal: true,
                notes: true,
                metadata: true,
                createdAt: true,
                updatedAt: true,
                deletedAt: true
              }
            },
            contract: {
              select: {
                id: true,
                status: true,
                templateVersion: true,
                documentRevision:true,issuedAt:true,
                signingRequests:{where:{tenantId:input.tenantId},orderBy:{version:"asc"},select:{id:true,version:true,contractRevision:true,method:true,status:true,documentTitle:true,documentSha256:true,signedDocumentSha256:true,signerName:true,recipient:true,signedAt:true,consentVersion:true,expiresAt:true,createdAt:true}},
                title: true,
                content: true,
                emailTo: true,
                emailSubject: true,
                emailBody: true,
                pdfFileName: true,
                pdfGeneratedAt: true,
                lastSentAt: true,
                signedAt: true,
                errorMessage: true,
                createdAt: true,
                updatedAt: true,
                deletedAt: true,
                events: {
                  select: { id: true, type: true, message: true, details: true, createdAt: true },
                  orderBy: { createdAt: "asc" }
                },
                deliveries: {
                  select: {
                    id: true,
                    channel: true,
                    recipient: true,
                    subject: true,
                    body: true,
                    status: true,
                    sentAt: true,
                    details: true,
                    errorMessage: true,
                    createdAt: true
                  },
                  orderBy: { createdAt: "asc" }
                }
              }
            }
          }
        },
        paymentProfiles: {
          select: { id: true, status: true, createdAt: true, updatedAt: true, deletedAt: true },
          orderBy: { createdAt: "asc" }
        },
        paymentMethods: {
          select: {
            id: true,
            bookingId: true,
            cardBrand: true,
            cardLast4: true,
            cardExpMonth: true,
            cardExpYear: true,
            cardholderName: true,
            status: true,
            mandateAccepted: true,
            mandateAcceptedAt: true,
            mandateIp: true,
            mandateUserAgent: true,
            termsVersion: true,
            isDefault: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true
          },
          orderBy: { createdAt: "asc" }
        },
        rentalDeposits: {
          select: {
            id: true,
            bookingId: true,
            vehicleId: true,
            paymentMethodId: true,
            amountCents: true,
            capturedAmountCents: true,
            currency: true,
            status: true,
            failureReason: true,
            authorizedAt: true,
            capturedAt: true,
            releasedAt: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true
          },
          orderBy: { createdAt: "asc" }
        },
        rentalExtraCharges: {
          select: {
            id: true,
            bookingId: true,
            vehicleId: true,
            paymentMethodId: true,
            type: true,
            description: true,
            amountCents: true,
            adminFeeCents: true,
            totalAmountCents: true,
            currency: true,
            status: true,
            evidenceFileUrl: true,
            notifiedAt: true,
            chargedAt: true,
            failureReason: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true
          },
          orderBy: { createdAt: "asc" }
        },
        rentalPaymentEvents: {
          select: {
            id: true,
            provider: true,
            eventId: true,
            type: true,
            paymentProfileId: true,
            paymentMethodId: true,
            depositId: true,
            extraChargeId: true,
            bookingId: true,
            processedAt: true,
            status: true,
            errorMessage: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true
          },
          orderBy: { createdAt: "asc" }
        }
      }
    });

    if (!customer) throw new AppError("Cliente non trovato", 404, "CUSTOMER_NOT_FOUND");

    const {
      attachments,
      bookings,
      paymentProfiles,
      paymentMethods,
      rentalDeposits,
      rentalExtraCharges,
      rentalPaymentEvents,
      ...profile
    } = customer;
    const bookingIds = bookings.map((booking) => booking.id);
    const contractIds = bookings.flatMap((booking) => booking.contract ? [booking.contract.id] : []);
    const attachmentIds = attachments.map((attachment) => attachment.id);
    const relatedResourceIds = Array.from(new Set([
      input.customerId,
      ...bookingIds,
      ...contractIds,
      ...attachmentIds,
      ...rentalDeposits.map((deposit) => deposit.id),
      ...rentalExtraCharges.map((charge) => charge.id)
    ]));
    const contractDeliveries = bookings.flatMap((booking) => booking.contract?.deliveries ?? []);
    // A shared email address does not establish ownership of a queued message.
    // Export only contract queue receipts whose complete reference chain belongs
    // to this subject. The related delivery already carries the document copy;
    // raw queue payloads and credential messages never enter the export.
    const contractMailReferences = bookings.flatMap((booking) =>
      booking.contract?.deliveries.map((delivery) => ({ AND: [
        { meta: { path: ["bookingId"], equals: booking.id } },
        { meta: { path: ["contractId"], equals: booking.contract!.id } },
        { meta: { path: ["contractDeliveryId"], equals: delivery.id } }
      ] })) ?? []
    );
    const emailFilter: Prisma.EmailQueueWhereInput | null = contractMailReferences.length
      ? { tenantId: input.tenantId, type: "BOOKING_CONTRACT", OR: contractMailReferences }
      : null;

    const [consents, emailQueue, auditTrail, storedFiles] = await Promise.all([
      prisma.consentLog.findMany({
        where: {
          tenantId: input.tenantId,
          OR: [
            { customerId: input.customerId },
            { subjectType: "rental_customer", subjectId: input.customerId }
          ]
        },
        select: {
          id: true,
          subjectType: true,
          subjectId: true,
          consentType: true,
          granted: true,
          channel: true,
          source: true,
          ipAddress: true,
          userAgent: true,
          documentCode: true,
          documentVersion: true,
          metadata: true,
          createdAt: true
        },
        orderBy: { createdAt: "asc" }
      }),
      emailFilter
        ? prisma.emailQueue.findMany({
            where: emailFilter,
            select: {
              id: true,
              type: true,
              recipient: true,
              status: true,
              attempts: true,
              maxAttempts: true,
              nextAttemptAt: true,
              createdAt: true,
              updatedAt: true
            },
            orderBy: { createdAt: "asc" }
          })
        : Promise.resolve([]),
      prisma.auditLog.findMany({
        where: { tenantId: input.tenantId, resourceId: { in: relatedResourceIds } },
        select: { id: true, action: true, resource: true, resourceId: true, details: true, createdAt: true },
        orderBy: { createdAt: "asc" }
      }),
      prisma.storedFileObject.findMany({
        where: { tenantId: input.tenantId, resourceId: { in: relatedResourceIds } },
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          checksumSha256: true,
          resourceType: true,
          resourceId: true,
          visibility: true,
          createdAt: true,
          deletedAt: true
        },
        orderBy: { createdAt: "asc" }
      })
    ]);
    const exportedConsents = consents.map((consent) => ({
      ...consent,
      metadata: scrubExportInternalValues(consent.metadata)
    }));
    const exportedAuditTrail = auditTrail.map((event) => ({
      ...event,
      details: scrubExportInternalValues(event.details)
    }));

    await this.auditRepository.create({
      tenantId: input.tenantId,
      userId: input.userId,
      action: "DATA_SUBJECT_EXPORT",
      resource: "RentalCustomer",
      resourceId: input.customerId,
      details: {
        schemaVersion: RENTAL_CUSTOMER_DATA_EXPORT_SCHEMA_VERSION,
        bookings: bookings.length,
        attachments: attachments.length,
        paymentRecords:
          paymentProfiles.length + paymentMethods.length + rentalDeposits.length +
          rentalExtraCharges.length + rentalPaymentEvents.length + bookings.reduce((sum,booking)=>sum+(booking.collectionEntries?.length??0),0),
        consents: exportedConsents.length,
        communications: contractDeliveries.length + emailQueue.length,
        auditEvents: exportedAuditTrail.length,
        storedFiles: storedFiles.length
      }
    });

    return {
      schemaVersion: RENTAL_CUSTOMER_DATA_EXPORT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      scope: "rental_customer",
      subject: { type: "rental_customer", id: input.customerId },
      data: {
        profile,
        attachments,
        bookings,
        payments: {
          profiles: paymentProfiles,
          methods: paymentMethods,
          deposits: rentalDeposits,
          extraCharges: rentalExtraCharges,
          events: rentalPaymentEvents
        },
        consents: exportedConsents,
        communications: { contractDeliveries, emailQueue },
        auditTrail: exportedAuditTrail,
        storedFiles
      },
      inventory: RENTAL_CUSTOMER_EXPORT_RELATION_INVENTORY,
      securityExclusions: {
        rawProviderPayloads: "Excluded to prevent disclosure of provider secrets and unrelated payload data.",
        reusableProviderIdentifiers: "Stripe customer, payment method, setup intent and payment intent identifiers are excluded.",
        storageLocations: "Provider buckets, storage keys and newly generated signed URLs are excluded; file metadata remains included.",
        embeddedAttachments: "Binary and Base64 attachments are not embedded in this JSON export.",
        unlinkedCommunications: "Address-only, ambiguous and unrelated queued messages are excluded; only verified booking/contract/delivery references are included.",
        queuedCredentialPayloads: "Credential messages and raw queue subject, body, metadata and error text are excluded; linked contract delivery copies remain included."
      }
    };
  }

  async anonymizeCustomer(input: {
    tenantId: string;
    userId?: string | null;
    customerId: string;
    confirmation: string;
    legalBasis: string;
    deleteAttachments?: boolean;
  }) {
    if (input.confirmation !== "ANONYMIZE_CUSTOMER") {
      throw new AppError("Conferma richiesta per anonimizzare il cliente", 400, "PRIVACY_CONFIRMATION_REQUIRED");
    }
    if (!input.legalBasis.trim()) {
      throw new AppError("Base decisionale/privacy richiesta", 422, "PRIVACY_LEGAL_BASIS_REQUIRED");
    }

    const label = anonymizedLabel(input.customerId);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      await lockOwnedRentalCustomer(tx, input.tenantId, input.customerId, true);
      // Discover exactly the relationships to be removed while holding the
      // same subject lock used by attachment uploads, never before the commit.
      const attachments = input.deleteAttachments !== false
        ? await tx.rentalCustomerAttachment.findMany({
            where: { tenantId: input.tenantId, customerId: input.customerId },
            select: { id: true, filePath: true }
          })
        : [];

      const bookingUpdate = await tx.rentalBooking.updateMany({
        where: { tenantId: input.tenantId, customerId: input.customerId },
        data: {
          customerName: label,
          customerEmail: null,
          customerPhone: null,
          customerDocument: null
        }
      });

      const contractUpdate = await tx.bookingContract.updateMany({
        where: { tenantId: input.tenantId, booking: { customerId: input.customerId } },
        data: {
          emailTo: null,
          emailBody: null,
          errorMessage: null
        }
      });

      const attachmentDelete = input.deleteAttachments !== false
        ? await tx.rentalCustomerAttachment.deleteMany({
            where: { tenantId: input.tenantId, customerId: input.customerId }
          })
        : { count: 0 };

      if (attachments.length > 0) {
        await tx.storedFileObject.updateMany({
          where: {
            tenantId: input.tenantId,
            storageKey: { in: attachments.map((attachment) => attachment.filePath) },
            deletedAt: null
          },
          data: { deletedAt: now }
        });
      }

      await tx.rentalCustomer.update({
        where: { id: input.customerId },
        data: buildRentalCustomerAnonymizationData({ label, deletedAt: now })
      });

      await tx.auditLog.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId ?? null,
          action: "DATA_SUBJECT_ANONYMIZED",
          resource: "RentalCustomer",
          resourceId: input.customerId,
          details: {
            legalBasis: input.legalBasis.slice(0, 300),
            bookingsUpdated: bookingUpdate.count,
            contractsUpdated: contractUpdate.count,
            attachmentsDeleted: attachmentDelete.count,
            contractRecordsPreserved: true,
            executedAt: now.toISOString()
          } as Prisma.InputJsonValue
        }
      });

      return {
        bookingsUpdated: bookingUpdate.count,
        contractsUpdated: contractUpdate.count,
        attachmentsDeleted: attachmentDelete.count,
        attachments
      };
    });

    for (const attachment of result.attachments) {
      await deleteRetiredPhysicalObject({
        key: attachment.filePath,
        resourceType: "RentalCustomerAttachment"
      });
    }

    return {
      anonymized: true,
      customerId: input.customerId,
      label,
      bookingsUpdated: result.bookingsUpdated,
      contractsUpdated: result.contractsUpdated,
      attachmentsDeleted: result.attachmentsDeleted
    };
  }

  async previewRetention(input: {
    tenantId: string;
    expiredTokenRetentionDays?: number;
    expiredSessionRetentionDays?: number;
    deletedCustomerAttachmentGraceDays?: number;
    deletedStoredFileObjectGraceDays?: number;
  }) {
    const now = new Date();
    const tokenCutoff = subDays(now, input.expiredTokenRetentionDays ?? retentionDefaults.expiredTokenRetentionDays);
    const sessionCutoff = subDays(now, input.expiredSessionRetentionDays ?? retentionDefaults.expiredSessionRetentionDays);
    const deletedCustomerCutoff = subDays(now, input.deletedCustomerAttachmentGraceDays ?? retentionDefaults.deletedCustomerAttachmentGraceDays);
    const deletedStoredFileCutoff = subDays(now, input.deletedStoredFileObjectGraceDays ?? retentionDefaults.deletedStoredFileObjectGraceDays);

    const [passwordResetTokens, invitationTokens, refreshSessions, deletedCustomerAttachments, deletedStoredFileObjects] = await Promise.all([
      prisma.passwordResetToken.count({
        where: { expiresAt: { lt: tokenCutoff }, user: { tenantId: input.tenantId } }
      }),
      prisma.invitationToken.count({
        where: { expiresAt: { lt: tokenCutoff }, user: { tenantId: input.tenantId } }
      }),
      prisma.refreshSession.count({
        where: {
          tenantId: input.tenantId,
          OR: [
            { expiresAt: { lt: sessionCutoff } },
            { revokedAt: { lt: sessionCutoff } }
          ]
        }
      }),
      prisma.rentalCustomerAttachment.count({
        where: {
          tenantId: input.tenantId,
          customer: { deletedAt: { lt: deletedCustomerCutoff } }
        }
      }),
      prisma.storedFileObject.count({
        where: this.deletedStoredFileWhere(input.tenantId, deletedStoredFileCutoff)
      })
    ]);

    return {
      generatedAt: now.toISOString(),
      mode: "dry_run",
      cutoffs: {
        tokenCutoff: tokenCutoff.toISOString(),
        sessionCutoff: sessionCutoff.toISOString(),
        deletedCustomerCutoff: deletedCustomerCutoff.toISOString(),
        deletedStoredFileCutoff: deletedStoredFileCutoff.toISOString()
      },
      candidates: {
        passwordResetTokens,
        invitationTokens,
        refreshSessions,
        deletedCustomerAttachments,
        deletedStoredFileObjects
      }
    };
  }

  async runRetention(input: {
    tenantId: string;
    userId?: string | null;
    confirmation: string;
    expiredTokenRetentionDays?: number;
    expiredSessionRetentionDays?: number;
    deletedCustomerAttachmentGraceDays?: number;
    deletedStoredFileObjectGraceDays?: number;
  }) {
    if (input.confirmation !== "RUN_RETENTION") {
      throw new AppError("Conferma richiesta per eseguire la retention", 400, "RETENTION_CONFIRMATION_REQUIRED");
    }

    const preview = await this.previewRetention(input);
    const deletedCustomerCutoff = new Date(preview.cutoffs.deletedCustomerCutoff);
    const sessionCutoff = new Date(preview.cutoffs.sessionCutoff);
    const tokenCutoff = new Date(preview.cutoffs.tokenCutoff);
    const deletedStoredFileCutoff = new Date(preview.cutoffs.deletedStoredFileCutoff);

    const [attachments, deletedStoredFiles] = await Promise.all([
      prisma.rentalCustomerAttachment.findMany({
        where: {
          tenantId: input.tenantId,
          customer: { deletedAt: { lt: deletedCustomerCutoff } }
        },
        select: { id: true, filePath: true }
      }),
      prisma.storedFileObject.findMany({
        where: this.deletedStoredFileWhere(input.tenantId, deletedStoredFileCutoff),
        select: { id: true, storageKey: true }
      })
    ]);

    const physicalCleanup = await Promise.allSettled(
      deletedStoredFiles.map((file) => storageProvider.delete(file.storageKey))
    );
    const deletedStoredFileIds = deletedStoredFiles
      .filter((_file, index) => physicalCleanup[index]?.status === "fulfilled")
      .map((file) => file.id);
    const failedPhysicalCleanup = physicalCleanup.filter((entry) => entry.status === "rejected").length;
    if (failedPhysicalCleanup > 0) {
      logger.error(
        {
          failedObjects: failedPhysicalCleanup,
          objectCount: deletedStoredFiles.length,
          resourceType: "PrivacyRetention"
        },
        "Retention kept stored-file metadata because physical cleanup failed"
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const passwordResetTokens = await tx.passwordResetToken.deleteMany({
        where: { expiresAt: { lt: tokenCutoff }, user: { tenantId: input.tenantId } }
      });
      const invitationTokens = await tx.invitationToken.deleteMany({
        where: { expiresAt: { lt: tokenCutoff }, user: { tenantId: input.tenantId } }
      });
      const refreshSessions = await tx.refreshSession.deleteMany({
        where: {
          tenantId: input.tenantId,
          OR: [
            { expiresAt: { lt: sessionCutoff } },
            { revokedAt: { lt: sessionCutoff } }
          ]
        }
      });
      const deletedCustomerAttachments = await tx.rentalCustomerAttachment.deleteMany({
        where: {
          tenantId: input.tenantId,
          customer: { deletedAt: { lt: deletedCustomerCutoff } }
        }
      });
      if (attachments.length > 0) {
        await tx.storedFileObject.updateMany({
          where: {
            tenantId: input.tenantId,
            provider: storageProvider.name,
            ...(storageProvider.name === "local"
              ? { OR: [{ bucket: this.currentStorageBucket }, { bucket: null }] }
              : { bucket: this.currentStorageBucket }),
            storageKey: { in: attachments.map((attachment) => attachment.filePath) },
            deletedAt: null
          },
          data: { deletedAt: new Date() }
        });
      }
      const deletedStoredFileObjects = deletedStoredFileIds.length
        ? await tx.storedFileObject.deleteMany({
            where: {
              tenantId: input.tenantId,
              id: { in: deletedStoredFileIds }
            }
          })
        : { count: 0 };

      await tx.auditLog.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId ?? null,
          action: "DATA_RETENTION_EXECUTED",
          resource: "PrivacyRetention",
          resourceId: input.tenantId,
          details: {
            preview: scrubJson(preview),
            deleted: {
              passwordResetTokens: passwordResetTokens.count,
              invitationTokens: invitationTokens.count,
              refreshSessions: refreshSessions.count,
              deletedCustomerAttachments: deletedCustomerAttachments.count,
              deletedStoredFileObjects: deletedStoredFileObjects.count
            },
            storageProvider: storageProvider.name,
            storageBucket: this.currentStorageBucket,
            executedAt: new Date().toISOString()
          } as Prisma.InputJsonValue
        }
      });

      return {
        passwordResetTokens: passwordResetTokens.count,
        invitationTokens: invitationTokens.count,
        refreshSessions: refreshSessions.count,
        deletedCustomerAttachments: deletedCustomerAttachments.count,
        deletedStoredFileObjects: deletedStoredFileObjects.count
      };
    });

    for (const attachment of attachments) {
      await deleteRetiredPhysicalObject({
        key: attachment.filePath,
        resourceType: "RentalCustomerAttachment"
      });
    }

    metrics.observeRetentionRun({
      status: "success",
      tenants: 1,
      deletedStoredFileObjects: result.deletedStoredFileObjects
    });

    return {
      executed: true,
      generatedAt: new Date().toISOString(),
      deleted: result
    };
  }
}
