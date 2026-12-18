import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/infrastructure/database/prisma/client.js";
import type { QueueEmailInput } from "../src/infrastructure/email/email-queue-service.js";
import { emailQueueCronService, handlePublicDemoRequest } from "../src/interfaces/http/routes/index.js";
import { publicDemoRequestSchema } from "../src/interfaces/http/validators/public-validators.js";

const baseRequest = {
  companyName: "Autonoleggio Demo",
  fullName: "Mario Rossi",
  email: "mario.rossi@example.com",
  source: "fleetum.it",
  referrer: "https://example.test",
  visitorId: "visitor-12345678",
  sessionId: "session-12345678"
};

for (const consentVersion of [undefined, "2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17", "2026-12-18", "unknown"]) {
  test(`demo excludes visit data for consent version ${consentVersion}`, () => {
    const input = publicDemoRequestSchema.parse({
      ...baseRequest, consentAnalytics: true, consentVersion, utmSource: "example",
      utmCampaign: "test", utmTerm: "contact", utmMedium: "ad", utmContent: "offer"
    });
    assert.equal(input.email, baseRequest.email);
    assert.equal(input.consentAnalytics, false);
    for (const key of ["visitorId", "sessionId", "referrer", "utmSource", "utmCampaign",
      "utmTerm", "utmMedium", "utmContent", "consentVersion"]) assert.ok(!(key in input));
  });
}

test("demo accepts an email that is already leased and still pending", async () => {
  const originalTransaction = prisma.$transaction;
  const originalLeadUpdate = prisma.demoLead.update;
  const originalQueueFindUnique = prisma.emailQueue.findUnique;
  const originalEnqueue = emailQueueCronService.enqueue;
  const originalProcessPending = emailQueueCronService.processPending;
  let persistedDeliveryStatus: string | undefined;

  const transactionClient = {
    $queryRaw: async () => [{ locked: "1" }],
    demoLead: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        for (const key of ["visitorId", "sessionId", "referrer", "utmCampaign"]) assert.equal(data[key], undefined);
        return { id: "lead_pending", createdAt: new Date("2030-01-01T00:00:00.000Z") };
      },
      update: async (input: any) => ({ id: input.where.id, ...input.data })
    },
    websiteEvent: { create: async () => ({ id: "event_pending" }) }
  };
  (prisma as any).$transaction = async (callback: (tx: typeof transactionClient) => unknown) => callback(transactionClient);
  (prisma.demoLead as any).update = async (input: any) => {
    persistedDeliveryStatus = input.data.emailDeliveryStatus;
    return { id: input.where.id, ...input.data };
  };
  (prisma.emailQueue as any).findUnique = async () => ({ status: "PENDING", lastError: null, meta: null });
  let queued: QueueEmailInput | undefined;
  (emailQueueCronService as any).enqueue = async (input: QueueEmailInput) => {
    queued = input;
    return { id: "queue_pending" };
  };
  (emailQueueCronService as any).processPending = async () => ({ processed: 0 });

  const response = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    setHeader() {
      return undefined;
    }
  };

  try {
    await handlePublicDemoRequest({
      body: baseRequest,
      ip: "203.0.113.10",
      headers: { "user-agent": "Synthetic Browser", "x-idempotency-key": "demo-request-pending" }
    } as any, response as any);

    assert.equal(response.statusCode, 202);
    assert.equal((response.body as any).delivery.status, "PENDING");
    assert.equal((response.body as any).delivery.queueEmailId, "queue_pending");
    assert.equal(persistedDeliveryStatus, "PENDING");
    assert.equal(queued?.meta?.replyTo, baseRequest.email);
    assert.equal(queued?.type, "PUBLIC_DEMO_REQUEST");
    assert.match(queued?.body ?? "", /Azienda: Autonoleggio Demo/);
    assert.match(String(queued?.meta?.html), /Azienda da ricontattare/);
  } finally {
    (prisma as any).$transaction = originalTransaction;
    (prisma.demoLead as any).update = originalLeadUpdate;
    (prisma.emailQueue as any).findUnique = originalQueueFindUnique;
    (emailQueueCronService as any).enqueue = originalEnqueue;
    (emailQueueCronService as any).processPending = originalProcessPending;
  }
});
