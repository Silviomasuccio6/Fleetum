import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { PrivacyComplianceService } from "../../src/application/services/privacy-compliance-service.js";

import { assertSyntheticDatabase } from "../helpers/synthetic-database.js";

assertSyntheticDatabase();
const key = randomUUID();
const old = new Date(Date.now() - 4000 * 86400000);
const service = new PrivacyComplianceService();
const windowDays = { websiteEventRetentionDays: 3650, emailQueuePayloadRetentionDays: 3650 };
const config = { ...windowDays, confirmation: "RUN_GLOBAL_RETENTION", limit: 2 };
const owned = { id: { startsWith: key } };

after(async () => {
  await prisma.websiteEvent.deleteMany({ where: owned });
  await prisma.emailQueue.deleteMany({ where: owned });
  await prisma.demoLead.deleteMany({ where: owned });
  await prisma.$disconnect();
});

test("global cleanup needs a named target and a bounded limit", async () => {
  for (const bad of [{}, { target:"all" }, { target:"queue", limit:0 }, { target:"events", limit:1001 }]) {
    await assert.rejects(service.runGlobalRetention({ ...config, ...bad } as any), { code: "INVALID_RETENTION_POLICY" });
  }
});

test("separate resumable batches keep leads, receipts in progress, and recent data", async () => {
  // Refuse to touch any other suite's fixtures in the shared CI database.
  const before = await service.previewGlobalRetention(windowDays);
  assert.equal(before.candidates.websiteEvents + before.candidates.emailQueuePayloads, 0);
  await prisma.demoLead.create({ data:{ id:key, fullName:"Test", companyName:"Test", email:"test@example.invalid", createdAt:old } });
  await prisma.websiteEvent.createMany({data: [0,1,2,3].map(i=>({
    id:key+i, eventType:"PAGE_VIEW", path:"/demo", createdAt:i<3 ? old : new Date()
  }))});
  await prisma.emailQueue.createMany({data:[0,1,2,3,4,5].map(i=>({
    id:key+i, type:"REMINDER_EMAIL", subject:"QA",body:"QA",recipient:"test@example.invalid",
    status:i===3 ? "PENDING" : i===1 ? "SENT" : "FAILED", processingToken:i===4 ? key : null,
    createdAt:old,updatedAt:i===5 ? new Date() : old,
    meta:{stoppageId:"test",reminderType:"AUTOMATIC",automaticHold:true,untrusted:"private"}
  }))});
  const events = await service.runGlobalRetention({ ...config, target:"events" });
  assert.equal(events.deleted.websiteEvents,2);
  assert.equal(await prisma.emailQueue.count({where:{...owned,payloadPurgedAt:null}}),6);
  assert.equal((await service.runGlobalRetention({...config,target:"queue"})).purged.emailQueuePayloads,2);
  assert.equal((await service.runGlobalRetention({...config,target:"queue"})).purged.emailQueuePayloads,1);
  assert.equal((await service.runGlobalRetention({...config,target:"queue"})).purged.emailQueuePayloads,0);
  assert.equal(await prisma.websiteEvent.count({where:owned}),2);
  assert.equal(await prisma.demoLead.count({where:owned}),1);
  const items = await prisma.emailQueue.findMany({where:owned,orderBy:{id:"asc"}});
  for(const item of items.slice(0,3)){
    assert.equal(item.body,"[redacted]");
    assert.deepEqual(item.meta,{stoppageId:"test",reminderType:"AUTOMATIC",automaticHold:true,payloadPurged:true});
  }
  for(const item of items.slice(3))assert.equal(item.body,"QA");
  assert.equal((await service.runGlobalRetention({...config,target:"events"})).deleted.websiteEvents,1);
  assert.equal((await service.runGlobalRetention({...config,target:"events"})).deleted.websiteEvents,0);
});

test("overlapping workers skip only the busy archive and resume after transaction end", async () => {
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(182612, hashtext('events')) AS acquired`;
    const skipped = await service.runGlobalRetention({ ...config, target:"events" });
    assert.equal(skipped.executed,false);
    assert.equal(skipped.more,null);
  });
  assert.equal((await service.runGlobalRetention({ ...config, target:"events" })).executed,true);
});
