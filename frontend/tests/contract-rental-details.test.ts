import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
function client(){
 const calls:any[]=[],exports:any={};const source=readFileSync(new URL("../src/application/usecases/contract-rental-details-usecases.ts",import.meta.url),"utf8");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:()=>({httpClient:{get:(...args:any[])=>calls.push(["get",...args]),patch:(...args:any[])=>calls.push(["patch",...args])}})});
 return{calls,...exports};
}
test("rental amounts use exact cents and distinguish zero from blank",()=>{
 const{parseContractCents:parse}=client();assert.equal(parse(""),null);assert.equal(parse("0"),0);assert.equal(parse("149,99"),14999);assert.equal(parse("0.01"),1);assert.equal(parse("9999999.99"),999999999);
 for(const value of ["-1","1,999","1e2","NaN","1 000","10000000",".50"])assert.throws(()=>parse(value));
});
test("rental conditions use scoped HTTP, encode identifiers and send the saved revision",()=>{
 const c=client();c.contractRentalDetailsUseCases.read("booking/id");c.contractRentalDetailsUseCases.candidates("booking/id","Anna & B");const terms={version:1,depositCents:0};c.contractRentalDetailsUseCases.save("booking/id",7,terms);
 assert.equal(c.calls[0][1],"/rental-bookings/booking%2Fid/contract/rental-details");assert.ok(c.calls[1][1].endsWith("?search=Anna%20%26%20B"));assert.equal(c.calls[2][0],"patch");assert.equal(c.calls[2][2].revision,7);assert.equal(c.calls[2][2].terms,terms);
});

test("copying defaults is a read operation scoped to the booking", () => {
 const c=client();
 c.contractRentalDetailsUseCases.defaults("booking/id");
 assert.deepEqual(c.calls, [["get","/rental-bookings/booking%2Fid/contract/rental-details/defaults"]]);
});
test("company defaults preserve exact cents and enforce the document and text limits", () => {
 const c=client(), form=c.companyRentalDraft();
 form.amounts.depositCents="320,50";
 form.amounts.theftDeductibleCents="0";
 form.conditions.assistance="  Numero di prova ";
 form.annexes=" Verbale \n\n Polizza";
 const parsed=c.parseCompanyRentalDraft(form);
 assert.equal(parsed.depositCents,32050);
 assert.equal(parsed.theftDeductibleCents,0);
 assert.equal(parsed.damageDeductibleCents,null);
 assert.equal(parsed.assistance,"Numero di prova");
 assert.equal(parsed.annexes.join(","),"Verbale,Polizza");
 assert.equal(c.companyRentalDraft(parsed).amounts.depositCents,"320,50");
 assert.throws(()=>c.parseCompanyRentalDraft({...form,annexes:"x".repeat(201)}));
 assert.throws(()=>c.parseCompanyRentalDraft({...form,annexes:"x\n".repeat(13)}));
 assert.throws(()=>c.parseCompanyRentalDraft({...form,conditions:{assistance:"x".repeat(4001)}}));
 assert.throws(()=>c.parseCompanyRentalDraft({...form,amounts:{depositCents:"-3"}}));
});
test("fill only empty draft inputs preserving drivers, vehicle, edited fields and zero", () => {
 const c=client(), empty=c.parseCompanyRentalDraft(c.companyRentalDraft());
 const defaults={...empty,depositCents:20000,theftDeductibleCents:0,annexes:["Polizza"],territory:"Italia",assistance:"Recapito di prova"};
 const draft={...empty,primaryDriverId:"A",additionalDriverIds:["B"],territory:"Italia e Francia",corsaBodyStyle:"suv"};
 const next=c.fillEmptyRentalFields(draft,{depositCents:"0"},"Verbale",defaults);
 assert.equal(next.count,2);
 assert.equal(next.amounts.depositCents,"0");
 assert.equal(next.amounts.theftDeductibleCents,"0,00");
 assert.equal(next.annexes,"Verbale");
 assert.equal(next.draft.territory,"Italia e Francia");
 assert.equal(next.draft.corsaBodyStyle,"suv");
 assert.equal(next.draft.primaryDriverId,"A");
 assert.equal(next.draft.additionalDriverIds[0],"B");
 assert.equal(next.draft.assistance,"Recapito di prova");
 assert.equal(draft.assistance,null);
 const second=c.fillEmptyRentalFields(next.draft,next.amounts,next.annexes,defaults);
 assert.equal(second.count,0);
});

// Exercise the panel's loader dependencies without starting an HTTP request.
test("late vehicle labels preserve pending edits, while changing booking or site invalidates the form",()=>{
 const filename="../src/presentation/components/contracts/contract-rental-details-panel.tsx";
 const source=readFileSync(new URL(filename,import.meta.url),"utf8");
 const effects:unknown[][]=[];
 const scope={owner:"qa",revision:1};
 const hooks={
  useState:(value:unknown)=>[value,()=>{}],
  useId:()=>"qa",
  useRef:(current:unknown)=>({current}),
  useEffect:(_:()=>void,deps:unknown[])=>effects.push(deps),
  useSiteAccessStore:(select:(state:typeof scope)=>unknown)=>select(scope),
  jsx:()=>null,jsxs:()=>null
 };
 const exports:any={};
 const js=ts.transpileModule(source,{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX
 }}).outputText;
 runInNewContext(js,{exports,require:()=>hooks});
 const render=(bookingId:string,labels={})=>{
  effects.length=0;
  exports.ContractRentalDetailsPanel({bookingId,vehicleId:"vehicle-1",...labels});
  return JSON.stringify(effects);
 };
 const first=render("booking-a");
 assert.equal(render("booking-a",{plate:"QA000AA",vehicleLabel:"Panda"}),first);
 assert.notEqual(render("booking-b"),first);
 scope.revision++;
 assert.notEqual(render("booking-a"),first);
});
