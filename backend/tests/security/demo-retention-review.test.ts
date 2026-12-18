import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { reviewDemo, closeReviewedDemo } from "../../src/application/services/demo-retention-review.js";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.RUN_TENANT_ISOLATION_TESTS, "1");
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/fleetum_ci");
const source = "qa-" + randomUUID();
const old = new Date(Date.now() - 181 * 86400000);
const ids: string[] = [];
const make = async () => {
  const id = randomUUID();
  const mail = await prisma.emailQueue.create({data: {recipient:"recipient@fleetum-qa.invalid", type:"PUBLIC_DEMO_REQUEST",
    subject:"QA", body:"QA", status:"SENT", meta:{demoLeadId:id}, createdAt:old, updatedAt:old}});
  ids.push(mail.id);
  return prisma.demoLead.create({data: { id, source, fullName:"QA", email:"qa@fleetum-qa.invalid", companyName:"QA",
    status:"NEW", createdAt:old, updatedAt:old, emailQueueId:mail.id, emailDeliveryStatus:"SENT" }});
};
after(async () => {
  await prisma.demoLead.deleteMany({where:{source}});
  await prisma.emailQueue.deleteMany({where:{id:{in:ids}}});
  await prisma.$disconnect();
});
test("preview is read-only and one explicit review redacts only its own notification", async () => {
  const lead = await make(), other = await make();
  const check = await reviewDemo(lead.id);
  assert.equal(check.state,"review");
  assert.ok(check.revision);
  assert.ok(await prisma.demoLead.findUnique({where:{id:lead.id}}));
  await assert.rejects(() => closeReviewedDemo(lead.id, check.revision!, false));
  const outcomes = await Promise.allSettled([1,2].map(() => closeReviewedDemo(lead.id, check.revision!, true)));
  assert.equal(outcomes.filter(o=>o.status==="fulfilled").length,1);
  assert.equal(await prisma.demoLead.count({where:{id:lead.id}}),0);
  const mail = await prisma.emailQueue.findUniqueOrThrow({where:{id:lead.emailQueueId!}});
  assert.equal(mail.recipient, "[redacted]");
  assert.equal(mail.body, "[redacted]");
  assert.deepEqual(mail.meta, {payloadPurged:true});
  assert.equal((await reviewDemo(other.id)).state,"review");
  assert.equal(await prisma.emailQueue.count({where:{id:other.emailQueueId!,body:"QA"}}),1);
});
test("reopening, a last-minute update or an invalid email link stops the operation", async () => {
  const lead=await make();
  const check=await reviewDemo(lead.id);
  await prisma.demoLead.update({where:{id:lead.id},data:{status:"CONTACTED",contactedAt:new Date()}});
  assert.equal((await reviewDemo(lead.id)).state,"protected");
  await assert.rejects(()=>closeReviewedDemo(lead.id,check.revision!,true));
  await prisma.demoLead.update({where:{id:lead.id},data:{status:"LOST",archivedAt:old}});
  assert.equal((await reviewDemo(lead.id)).state,"recent");
  const pending=await make();
  await prisma.emailQueue.update({where:{id:pending.emailQueueId!},data:{status:"PENDING"}});
  assert.equal((await reviewDemo(pending.id)).state,"manual");
  const duplicate=await make(), unrelated=await make();
  await prisma.emailQueue.update({where:{id:unrelated.emailQueueId!},data:{meta:{demoLeadId:duplicate.id}}});
  assert.equal((await reviewDemo(duplicate.id)).state,"manual");
  assert.equal((await reviewDemo(unrelated.id)).state,"manual");
  assert.equal(await prisma.emailQueue.count({where:{id:lead.emailQueueId!,body:"QA"}}),1);
});

test("old review cannot be reused after a change, even for a still eligible case", async () => {
  const lead = await make();
  const review = await reviewDemo(lead.id);
  const closed = new Date(Date.now() - 180.5 * 86400000);
  await prisma.demoLead.update({where:{id:lead.id},data:{status:"SPAM",archivedAt:closed,updatedAt:closed}});
  await assert.rejects(() => closeReviewedDemo(lead.id, review.revision!, true));
  assert.equal((await reviewDemo(lead.id)).state,"review");
  assert.equal(await prisma.emailQueue.count({where:{id:lead.emailQueueId!,body:"QA"}}),1);
});
test("protected deals, foreign mail and recent failures never qualify", async () => {
  const lead = await make();
  for (const status of ["QUALIFIED","WON"] as const) {
    await prisma.demoLead.update({where:{id:lead.id},data:{status,updatedAt:old}});
    assert.equal((await reviewDemo(lead.id)).state,"protected");
  }
  await prisma.demoLead.update({where:{id:lead.id},data:{status:"NEW",updatedAt:old}});
  await prisma.emailQueue.update({where:{id:lead.emailQueueId!},data:{tenantId:randomUUID(),updatedAt:old}});
  assert.equal((await reviewDemo(lead.id)).state,"manual");
  await prisma.emailQueue.update({where:{id:lead.emailQueueId!},data:{tenantId:null,status:"FAILED"}});
  await prisma.demoLead.update({where:{id:lead.id},data:{emailDeliveryStatus:"FAILED",updatedAt:old}});
  assert.equal((await reviewDemo(lead.id)).state,"recent");
});
