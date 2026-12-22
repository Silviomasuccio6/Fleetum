import test from "node:test";
import assert from "node:assert/strict";
import { initialReport, inspectionIssues, readReport, reportSchema } from "../src/presentation/components/contracts/corsa-report/model";

const props = {bookingId:"MI-26-00418",styleId:"suv",vehicleLabel:"Autovettura demo",plate:"XX 001 ZZ",demo:true};
test("operational report has no simulated personal data, marks, confirmations or inspection", () => {
 const doc=initialReport({...props,demo:false});
 assert.equal(doc.pickup.customer,"");
 assert.equal(doc.pickup.checked,false);
 assert.equal(doc.marks.length,0);
 assert.ok(inspectionIssues(doc,"pickup").length>0);
});
test("reject cross-booking, cross-vehicle, cross-category and demo records", () => {
 const doc=initialReport(props);
 assert.deepEqual(readReport(JSON.parse(JSON.stringify(doc)),props),doc);
 for(const change of [{bookingId:"OTHER"},{plate:"DIFFERENT"},{vehicleLabel:"OTHER"},{styleId:"pickup"},{demo:false}]) {
  assert.throws(()=>readReport(doc,{...props,...change}));
 }
});
test("invalid coordinates, duplicate markers and unknown attributes do not enter a report", () => {
 const doc=initialReport(props);
 assert.equal(reportSchema.safeParse({...doc,img:"forbidden"}).success,false);
 for(const mark of [{x:-1},{x:100.1},{y:Infinity},{phase:"return"},{kind:"unknown"},{note:"x".repeat(201)}]) {
  assert.equal(reportSchema.safeParse({...doc,marks:[{...doc.marks[0],...mark}]}).success,false);
 }
 assert.equal(reportSchema.safeParse({...doc,marks:[doc.marks[0],doc.marks[0]]}).success,false);
});
test("a locked pickup requires real readings and observations for an absent party",()=>{
 const doc=initialReport(props);
 assert.ok(reportSchema.safeParse({...doc,locked:true}).success);
 for(const change of [{km:""},{keys:""},{fuel:""},{presence:"Assente",comments:""},{date:"2026-02-31T12:00"},{checked:false}]) {
  assert.equal(reportSchema.safeParse({...doc,locked:true,pickup:{...doc.pickup,...change}}).success,false);
 }
});
test("return validation compares the readings and the time against check-out",()=>{
 const doc=initialReport(props);
 doc.locked=true;
 doc.return.checked=true;
 assert.deepEqual(inspectionIssues(doc,"return"),[]);
 doc.return.km="100";
 doc.return.date="2026-01-01T10:00";
 assert.ok(inspectionIssues(doc,"return").length>=2);
});
