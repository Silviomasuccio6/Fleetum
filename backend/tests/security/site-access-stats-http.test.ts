import {assertSyntheticDatabase} from "../helpers/synthetic-database.js";
import assert from "node:assert/strict";
import { after,before,describe,it } from "node:test";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import ExcelJS from "exceljs";
import { PDFParse } from "pdf-parse";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { requireAuth } from "../../src/interfaces/http/middlewares/auth.js";
import { SiteAccessService } from "../../src/application/services/site-access-service.js";
import { runWithSiteAccess } from "../../src/infrastructure/auth/site-access-context.js";
import { EmailQueueService } from "../../src/infrastructure/email/email-queue-service.js";
import { emailSender } from "../../src/infrastructure/email/email-sender.js";
import { runReportsCronCycle } from "../../src/infrastructure/cron/reports-cron.js";
import { LicensePolicyService } from "../../src/application/services/license-policy-service.js";
import { PrismaAuditLogRepository } from "../../src/infrastructure/repositories/prisma-audit-log-repository.js";
import { signTenantAccessToken } from "../helpers/http-auth.js";

const ids:Record<string,string>={},tokens:Record<string,string>={},tenants:string[]=[];
const run=`stats-scope-${Date.now()}`,sent:unknown[]=[];
const originalSend=emailSender.send;
let server:http.Server|undefined,base="";
const now=new Date(),start=new Date(now);start.setHours(0,0,0,0);
const from=new Date(now.getTime()-60*86400000),to=new Date(now.getTime()+60*86400000);
const range=`?from=${from.toISOString()}&to=${to.toISOString()}`;
const analyticsRange=`?dateFrom=${from.toISOString()}&dateTo=${to.toISOString()}`;
const payload={enabled:true,recipients:["synthetic-report@example.invalid"],frequency:"daily",hour:8,minute:0,reportStyle:"EXECUTIVE"};
const call=(who:string,url:string,options:{method?:string;body?:object;site?:string}={})=>fetch(base+url,{method:options.method??"GET",headers:{Authorization:`Bearer ${tokens[who]}`,...(options.body?{"Content-Type":"application/json"}:{}),...(options.site?{"X-Fleetum-Site":options.site}:{})},...(options.body?{body:JSON.stringify(options.body)}:{})});
const json=async(who:string,url:string,site?:string)=>{const r=await call(who,url,{site});assert.equal(r.status,200,await r.clone().text());return r.json() as Promise<any>;};
const hidden=(value:unknown)=>{const text=typeof value==="string"?value:JSON.stringify(value);for(const marker of ["MILAN_PRIVATE","UNCLASSIFIED_PRIVATE","FOREIGN_PRIVATE",ids.privateBooking,ids.legacyBooking,ids.foreignBooking])assert.ok(!text.includes(marker),marker);};
const save=async()=>{const r=await call("manager","/settings/reports",{method:"PUT",body:payload});assert.equal(r.status,200,await r.clone().text());return prisma.auditLog.findFirstOrThrow({where:{tenantId:ids.a,resource:"reports",action:"SETTINGS_REPORTS"},orderBy:[{createdAt:"desc"},{id:"desc"}]});};
const enqueue=async(settings:any,authorization:any=(settings.details as any).__siteAuthorization)=>new EmailQueueService().enqueue({tenantId:ids.a,type:"SCHEDULED_REPORT",recipient:payload.recipients[0],subject:"Synthetic report",body:"Synthetic",meta:{companyReportAuthorization:authorization,settingsAuditLogId:settings.id}});

describe("E02 statistics, exports and company scheduled report authorization",()=>{
  before(async()=>{
    assertSyntheticDatabase({user:"fleetum_e02_stats",database:"fleetum_e02_stats_test",port:"61524"});
    assert.equal(process.env.NODE_ENV,"test");assert.equal(process.env.DOTENV_CONFIG_PATH,"/dev/null");const target=new URL(process.env.DATABASE_URL!);
    emailSender.send=async input=>{sent.push(input);return{provider:"resend",id:"synthetic-report-receipt"};};
    for(const role of ["ADMIN","MANAGER","OPERATOR"]){ids[role]=(await prisma.role.upsert({where:{key:role},update:{},create:{key:role,name:role}})).id;for(const key of ["stats:read","reports:export","vehicles:read","vehicle:economics:read","users:write"]){const p=await prisma.permission.upsert({where:{key},update:{},create:{key,description:"Synthetic"}});ids[key]=p.id;await prisma.rolePermission.upsert({where:{roleId_permissionId:{roleId:ids[role],permissionId:p.id}},update:{},create:{roleId:ids[role],permissionId:p.id}});}}
    for(const name of ["a","b"]){ids[name]=(await prisma.tenant.create({data:{name:`Synthetic ${run}-${name}`}})).id;tenants.push(ids[name]);await prisma.tenantSubscription.create({data:{tenantId:ids[name],provider:"test",plan:"ENTERPRISE",status:"ACTIVE",seats:20}});}
    for(const [name,tenant] of [["rome","a"],["milan","a"],["naples","a"],["foreign","b"]]){ids[name]=(await prisma.site.create({data:{tenantId:ids[tenant],name,address:"Synthetic",city:"Synthetic"}})).id;ids[name+"Vehicle"]=(await prisma.vehicle.create({data:{tenantId:ids[tenant],siteId:ids[name],plate:name==="milan"?"MILAN_PRIVATE":name==="foreign"?"FOREIGN_PRIVATE":`SYN-${name}`,brand:"Synthetic",model:"Car",purchasePrice:1000}})).id;}
    ids.emptyVehicle=(await prisma.vehicle.create({data:{tenantId:ids.a,siteId:ids.rome,plate:"SYN-empty",brand:"Synthetic",model:"Car"}})).id;
    for(const [name,role,tenant,site] of [["rome","OPERATOR","a",ids.rome],["milan","OPERATOR","a",ids.milan],["unassigned","OPERATOR","a",null],["manager","MANAGER","a",null],["admin","ADMIN","a",null],["foreign","ADMIN","b",null]] as const){const u=await prisma.user.create({data:{tenantId:ids[tenant],email:`${run}-${name}@example.invalid`,firstName:"Synthetic",lastName:name,passwordHash:"synthetic-unused",assignedSiteId:site,roles:{create:{roleId:ids[role]}}}});ids[name+"User"]=u.id;const session=await prisma.refreshSession.create({data:{verifiedAt:new Date(),tenantId:ids[tenant],userId:u.id,tokenHash:`${run}-${name}`,expiresAt:new Date(Date.now()+3600000)}});tokens[name]=signTenantAccessToken({tenantId:ids[tenant],userId:u.id,sessionId:session.id});}
    ids.customer=(await prisma.rentalCustomer.create({data:{tenantId:ids.a,firstName:"Synthetic",lastName:"Customer"}})).id;
    for(const [name,tenant,vehicle,site,destination,amount,code] of [["local","a",ids.romeVehicle,ids.rome,ids.rome,100,"ROME_ALLOWED"],["cross","a",ids.naplesVehicle,ids.rome,ids.milan,200,"CROSS_ALLOWED"],["private","a",ids.romeVehicle,ids.milan,ids.milan,900,"MILAN_PRIVATE"],["currentMilan","a",ids.milanVehicle,ids.milan,ids.milan,700,"MILAN_PRIVATE_CURRENT"],["legacy","a",ids.emptyVehicle,null,null,500,"UNCLASSIFIED_PRIVATE"],["foreign","b",ids.foreignVehicle,ids.foreign,ids.foreign,9999,"FOREIGN_PRIVATE"]] as const){ids[name+"Booking"]=(await prisma.rentalBooking.create({data:{tenantId:ids[tenant],vehicleId:vehicle,siteId:site,pickupSiteId:site,returnSiteId:destination,customerId:tenant==="a"?ids.customer:null,customerName:code,code:`${run}-${code}`,status:"CONFIRMED",pickupAt:new Date(start.getTime()-86400000),returnAt:new Date(start.getTime()+2*86400000),expectedTotal:amount}})).id;const contract=await prisma.bookingContract.create({data:{tenantId:ids[tenant],bookingId:ids[name+"Booking"],title:code,content:code,status:"READY"}});await prisma.bookingContractDelivery.create({data:{tenantId:ids[tenant],bookingId:ids[name+"Booking"],contractId:contract.id,channel:"EMAIL",recipient:`${name}@example.invalid`,subject:code,body:code,status:"FAILED",errorMessage:code}});}
    for(const name of ["rome","milan"]){ids[name+"Workshop"]=(await prisma.workshop.create({data:{tenantId:ids.a,name:name==="milan"?"MILAN_PRIVATE":"ROME_WORKSHOP"}})).id;ids[name+"Stop"]=(await prisma.stoppage.create({data:{tenantId:ids.a,siteId:ids[name],vehicleId:ids[name+"Vehicle"],workshopId:ids[name+"Workshop"],createdByUserId:ids[name+"User"],assignedToUserId:ids[name+"User"],reason:name==="milan"?"MILAN_PRIVATE":"ROME_ALLOWED",openedAt:new Date(now.getTime()-10*86400000),estimatedCostPerDay:10}})).id;await prisma.reminder.create({data:{tenantId:ids.a,stoppageId:ids[name+"Stop"],type:"MANUAL",channel:"EMAIL",recipient:`${name}@example.invalid`,body:name==="milan"?"MILAN_PRIVATE":"ROME_ALLOWED",success:false}});}
    await prisma.vehicleMaintenance.create({data:{tenantId:ids.a,vehicleId:ids.romeVehicle,performedAt:now,maintenanceType:"Synthetic",cost:30}});
    const app=createApp();server=app.listen(0,"127.0.0.1");await new Promise<void>(resolve=>server!.once("listening",resolve));base=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });
  after(async()=>{if(server?.listening)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()));emailSender.send=originalSend;if(tenants.length){const where={tenantId:{in:tenants}};await prisma.emailQueue.deleteMany({where});await prisma.scheduledReportCursor.deleteMany({where});await prisma.auditLog.deleteMany({where});await prisma.reminder.deleteMany({where});await prisma.stoppage.deleteMany({where});await prisma.bookingContractDelivery.deleteMany({where});await prisma.bookingContract.deleteMany({where});await prisma.rentalBooking.deleteMany({where});await prisma.rentalCustomer.deleteMany({where});await prisma.vehicleMaintenance.deleteMany({where});await prisma.vehicle.deleteMany({where});await prisma.workshop.deleteMany({where});await prisma.refreshSession.deleteMany({where});await prisma.userRole.deleteMany({where:{user:where}});await prisma.user.deleteMany({where});await prisma.site.deleteMany({where});await prisma.tenantSubscription.deleteMany({where});await prisma.tenant.deleteMany({where:{id:{in:tenants}}});}await prisma.$disconnect();});
  it("scopes dashboard practice totals, revenue, contracts and staff feeds",async()=>{const data=await json("rome","/stats/dashboard");hidden(data);assert.equal(data.booking.kpis.totalRentalVehicles,2);assert.equal(data.booking.kpis.activeBookings,2);assert.equal(data.booking.economicKpis.expectedRevenueMonth,300);assert.ok(!JSON.stringify(data.feeds.recentUsers).includes(ids.milanUser));assert.equal(data.booking.contractKpis.toSend,2);});
  it("counts occupied fleet vehicles once, including hidden blockers, without returning their identities",async()=>{const data=await json("rome","/stats/dashboard");assert.equal(data.booking.kpis.occupiedToday,2);assert.equal(data.booking.kpis.availableToday,0);assert.equal(data.booking.kpis.utilizationRateToday,100);assert.ok(data.booking.charts.utilization.every((x:any)=>x.utilization<=100));hidden(data);});
  it("keeps manager views and cross-site bookings coherent without double counting aggregation",async()=>{const all=await json("manager","/stats/dashboard"),rome=await json("manager","/stats/dashboard",ids.rome),milan=await json("manager","/stats/dashboard",ids.milan);assert.equal(all.booking.kpis.activeBookings,5);assert.equal(rome.booking.kpis.activeBookings,2);assert.equal(milan.booking.kpis.activeBookings,3);assert.equal((await json("unassigned","/stats/dashboard")).booking.kpis.activeBookings,0);});
  it("applies site filters to analytics and related workshop/team projections",async()=>{for(const route of ["/analytics","/workshops/health","/workshops/capacity","/team/performance","/ai/suggestions"]){const data=await json("rome","/stats"+route+analyticsRange);hidden(data);if(route==="/team/performance")assert.ok(!JSON.stringify(data).includes(ids.milanUser));}assert.equal((await json("rome","/stats/analytics"+analyticsRange+"&siteId="+ids.milan)).kpis.totalStoppages,0);});
  it("limits profitability to the current fleet and authorized historical bookings",async()=>{const report=await json("rome","/stats/vehicles/profitability"+range);hidden(report);assert.equal(report.summary.totalRevenue,100);assert.equal(report.summary.totalCosts,30);assert.equal(report.summary.bookingsCount,1);assert.equal(report.vehicles.length,2);assert.equal((await call("rome",`/stats/vehicles/${ids.milanVehicle}/profitability${range}`)).status,404);});
  it("cannot expand a profitability view with a forged site filter",async()=>{const report=await json("rome","/stats/vehicles/profitability"+range+"&siteId="+ids.milan);assert.equal(report.vehicles.length,0);assert.equal(report.summary.totalRevenue,0);});
  it("filters CSV, XLSX and PDF data through the same authorized report",async()=>{for(const format of ["csv","xlsx","pdf"]){const r=await call("rome",`/stats/vehicles/profitability/export.${format}${range}`);assert.equal(r.status,200,await r.clone().text());const bytes=new Uint8Array(await r.arrayBuffer());let text="";if(format==="csv")text=new TextDecoder().decode(bytes);if(format==="xlsx"){const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(bytes) as any);text=JSON.stringify(book.model);}if(format==="pdf"){const pdf=new PDFParse({data:bytes});try{text=(await pdf.getText()).text;}finally{await pdf.destroy();}}hidden(text);assert.ok(text.includes("SYN-rome"),format);}});
  it("keeps analytics downloads and HTTP caches inside the selected view",async()=>{for(const route of ["/stats/dashboard","/stats/analytics/export.csv"+analyticsRange,"/stats/analytics/export.xlsx"+analyticsRange]){const r=await call("rome",route);assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"private, no-store");if(route.includes("csv"))hidden(await r.text());}});
  it("keeps foreign tenant data out and reacts to assignment revocation",async()=>{hidden(await json("rome","/stats/dashboard?tenantId="+ids.b));await prisma.user.update({where:{id:ids.romeUser},data:{assignedSiteId:ids.milan}});try{const d=await json("rome","/stats/dashboard");assert.equal(d.booking.kpis.totalRentalVehicles,1);assert.equal(d.booking.kpis.activeBookings,3);}finally{await prisma.user.update({where:{id:ids.romeUser},data:{assignedSiteId:ids.rome}});}});
  it("keeps company report settings out of branch-only access even with users:write",async()=>{assert.equal((await call("rome","/settings/reports")).status,403);assert.equal((await call("rome","/settings/reports",{method:"PUT",body:payload})).status,403);assert.equal((await call("manager","/settings/reports",{method:"PUT",body:payload,site:ids.rome})).status,403);});
  it("records server-side company authority while omitting it from public settings",async()=>{const row=await save();assert.equal((row.details as any).__siteAuthorization.userId,ids.managerUser);const data=await json("manager","/settings/reports");assert.ok(!("__siteAuthorization" in data));assert.deepEqual(data.recipients,payload.recipients);});
  it("does not inherit an HTTP branch context into a company report job",async()=>{const setting=await save(),slot=new Date(now);slot.setDate(slot.getDate()+2);slot.setHours(8,0,0,0);await prisma.scheduledReportCursor.update({where:{tenantId:ids.a},data:{nextRunAt:slot}});await runWithSiteAccess({tenantId:ids.a,allSites:false,canViewAllSites:false,siteIds:[ids.rome]},()=>runReportsCronCycle(new EmailQueueService(),new LicensePolicyService(new PrismaAuditLogRepository()),new Date(slot.getTime()+1000)));const row=await prisma.emailQueue.findFirstOrThrow({where:{tenantId:ids.a,type:"SCHEDULED_REPORT"},orderBy:{createdAt:"desc"}});const meta=row.meta as any;const csv=Buffer.from(meta.attachments.find((x:any)=>x.contentType==="text/csv").contentBase64,"base64").toString();assert.match(csv,/total_stoppages,2/);assert.equal(meta.settingsAuditLogId,setting.id);assert.equal(meta.companyReportAuthorization.userId,ids.managerUser);});
  it("rechecks company authority before a queued report is sent",async()=>{const setting=await save(),row=await enqueue(setting),before=sent.length;await prisma.userRole.deleteMany({where:{userId:ids.managerUser}});await prisma.userRole.create({data:{userId:ids.managerUser,roleId:ids.OPERATOR}});try{await new EmailQueueService().processPending(row.nextAttemptAt,{ids:[row.id],take:1});assert.equal(sent.length,before);assert.equal((await prisma.emailQueue.findUniqueOrThrow({where:{id:row.id}})).status,"FAILED");}finally{await prisma.userRole.deleteMany({where:{userId:ids.managerUser}});await prisma.userRole.create({data:{userId:ids.managerUser,roleId:ids.MANAGER}});}});
  it("blocks stale settings and malformed company metadata before simulated delivery",async()=>{const setting=await save(),stale=await enqueue(setting);await save();const malformed=await enqueue(setting,{version:1,userId:ids.managerUser,kind:"branch"});for(const row of [stale,malformed]){const before=sent.length;await new EmailQueueService().processPending(row.nextAttemptAt,{ids:[row.id],take:1});assert.equal(sent.length,before);assert.equal((await prisma.emailQueue.findUniqueOrThrow({where:{id:row.id}})).status,"FAILED");}});
  it("allows an authorized company report to reach only the fake sender when due", async () => {
    const setting = await save(), row = await enqueue(setting), before = sent.length;
    const queue = new EmailQueueService();
    const options = { ids: [row.id], take: 1 };

    // PostgreSQL rounds the scheduled timestamp to milliseconds. The local
    // wall clock can still be one millisecond earlier when enqueue returns.
    await queue.processPending(new Date(row.nextAttemptAt.getTime() - 1), options);
    assert.equal(sent.length, before);
    assert.equal((await prisma.emailQueue.findUniqueOrThrow({ where: { id: row.id } })).status, "PENDING");

    await queue.processPending(row.nextAttemptAt, options);
    assert.equal(sent.length, before + 1);
    assert.equal((await prisma.emailQueue.findUniqueOrThrow({ where: { id: row.id } })).status, "SENT");
  });
  it("does not generate a report after the configurator loses authority",async()=>{
    await save();const slot=new Date(now);slot.setDate(slot.getDate()+3);slot.setHours(8,0,0,0);await prisma.scheduledReportCursor.update({where:{tenantId:ids.a},data:{nextRunAt:slot}});const count=await prisma.emailQueue.count({where:{tenantId:ids.a,type:"SCHEDULED_REPORT"}});await prisma.user.update({where:{id:ids.managerUser},data:{status:"SUSPENDED"}});
    try{await runReportsCronCycle(new EmailQueueService(),new LicensePolicyService(new PrismaAuditLogRepository()),new Date(slot.getTime()+1000));assert.equal(await prisma.emailQueue.count({where:{tenantId:ids.a,type:"SCHEDULED_REPORT"}}),count);assert.equal((await prisma.scheduledReportCursor.findUniqueOrThrow({where:{tenantId:ids.a}})).lastSkipReason,"REPORT_AUTHORITY_REVOKED");}finally{await prisma.user.update({where:{id:ids.managerUser},data:{status:"ACTIVE"}});}
  });
  it("rechecks authority inside the final queue transaction after report calculation",async()=>{
    await save();const slot=new Date(now);slot.setDate(slot.getDate()+4);slot.setHours(8,0,0,0);await prisma.scheduledReportCursor.update({where:{tenantId:ids.a},data:{nextRunAt:slot}});const count=await prisma.emailQueue.count({where:{tenantId:ids.a,type:"SCHEDULED_REPORT"}});const original=prisma.$transaction;let changed=false;
    (prisma as any).$transaction=async(...args:any[])=>{if(typeof args[0]==="function"&&!changed){changed=true;await prisma.user.update({where:{id:ids.managerUser},data:{status:"SUSPENDED"}});}return (original as any).apply(prisma,args);};
    try{await runReportsCronCycle(new EmailQueueService(),new LicensePolicyService(new PrismaAuditLogRepository()),new Date(slot.getTime()+1000));assert.equal(changed,true);assert.equal(await prisma.emailQueue.count({where:{tenantId:ids.a,type:"SCHEDULED_REPORT"}}),count);assert.equal((await prisma.scheduledReportCursor.findUniqueOrThrow({where:{tenantId:ids.a}})).lastSkipReason,"REPORT_AUTHORITY_REVOKED");}finally{prisma.$transaction=original;await prisma.user.update({where:{id:ids.managerUser},data:{status:"ACTIVE"}});}
  });
  it("preserves export permissions and tenant boundaries while filtering the site",async()=>{
    const key={roleId_permissionId:{roleId:ids.OPERATOR,permissionId:ids["reports:export"]}};await prisma.rolePermission.delete({where:key});
    try{assert.equal((await call("rome","/stats/analytics/export.csv"+analyticsRange)).status,403);}finally{await prisma.rolePermission.upsert({where:key,update:{},create:{roleId:ids.OPERATOR,permissionId:ids["reports:export"]}});}
    assert.equal((await call("foreign",`/stats/vehicles/${ids.romeVehicle}/profitability${range}`)).status,404);
  });
  it("blocks queued reports after suspension or permission removal",async()=>{
    for(const change of ["status","permission"]){const setting=await save(),row=await enqueue(setting),before=sent.length;const key={roleId_permissionId:{roleId:ids.MANAGER,permissionId:ids["users:write"]}};
      try{if(change==="status")await prisma.user.update({where:{id:ids.managerUser},data:{status:"SUSPENDED"}});else await prisma.rolePermission.delete({where:key});await new EmailQueueService().processPending(row.nextAttemptAt,{ids:[row.id],take:1});assert.equal(sent.length,before);assert.equal((await prisma.emailQueue.findUniqueOrThrow({where:{id:row.id}})).status,"FAILED");}
      finally{await prisma.user.update({where:{id:ids.managerUser},data:{status:"ACTIVE"}});await prisma.rolePermission.upsert({where:key,update:{},create:{roleId:ids.MANAGER,permissionId:ids["users:write"]}});}
    }
  });
  it("does not mix concurrent dashboard and profitability request contexts",async()=>{
    await Promise.all(Array.from({length:16},(_,i)=>json(["rome","milan","unassigned","manager"][i%4],"/stats/dashboard").then(result=>assert.equal(result.booking.kpis.activeBookings,[2,3,0,5][i%4]))));
  });

  it("does not use a corrupted cross-tenant pricing snapshot in dashboard or financial exports",async()=>{
    const snapshot=await prisma.rentalBookingPricingSnapshot.create({data:{tenantId:ids.b,bookingId:ids.localBooking,expectedTotal:99999,finalTotal:99999}});
    try{const d=await json("rome","/stats/dashboard");assert.equal(d.booking.economicKpis.expectedRevenueMonth,300);const report=await json("rome","/stats/vehicles/profitability"+range);assert.equal(report.summary.totalRevenue,100);}finally{await prisma.rentalBookingPricingSnapshot.delete({where:{id:snapshot.id}});}
  });

});
