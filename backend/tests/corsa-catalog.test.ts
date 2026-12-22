import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFParse } from "pdf-parse";
import { buildEnterpriseContractPdf, type EnterpriseContractPdfInput } from "../src/application/services/enterprise-contract-pdf-service.js";
import { corsaStyles, corsaStyleIds } from "../src/application/services/corsa-body-styles.js";
import { rentalTermsSchema,emptyRentalTerms } from "../src/application/services/contract-rental-terms.js";
import { defaultContractTemplate, renderContractTemplate } from "../src/application/services/booking-contract-service.js";
import { professionalContractFixture } from "./helpers/contract-pdf-fixture.js";
import { syntheticTerms } from "./helpers/contract-rental-terms.js";

test("New rentals default to plain identity. Old records stay intact. Only the closed catalogue is accepted",()=>{
 assert.equal(emptyRentalTerms().corsaBodyStyle,"none");
 assert.deepEqual(rentalTermsSchema.parse(syntheticTerms),syntheticTerms);
 for(const id of ["../invoice/secret","__proto__","constructor","suv.png","SUV",null]){
   assert.equal(rentalTermsSchema.safeParse({...syntheticTerms,corsaBodyStyle:id}).success,false);
 }
});
test("Twelve distinct local silhouettes use identical keys and labels in the editor and on paper",async()=>{
 const editor=await readFile(new URL("../../frontend/src/presentation/components/contracts/corsa-styles.ts",import.meta.url),"utf8");
 const images=new Set<string>();
 for(const id of corsaStyleIds){
  assert.ok(editor.includes(JSON.stringify(id)+": "+JSON.stringify(corsaStyles[id])));
  assert.ok(editor.includes("/corsa/"+id+".png"));
  const file=await readFile(new URL("../assets/corsa/"+id+".png",import.meta.url));
  assert.equal(file.readUInt32BE(16),1000);
  assert.equal(file.readUInt32BE(20),390);
  assert.equal(file[25],6);
  images.add(file.toString('base64'));
 }
 assert.equal(images.size,12);
});
for (const style of [...corsaStyleIds,"none"]){
 test("A4 Corsa • "+style+" • identity, full text, legibility, signature and size",async()=>{
  const ex=professionalContractFixture();
  const input:EnterpriseContractPdfInput=ex;
  input.contract.content=renderContractTemplate(defaultContractTemplate().content,{"booking.code":input.booking.code});
  input.contract.rentalTerms={...ex.contract.rentalTerms,corsaBodyStyle:style};
  const bytes=await buildEnterpriseContractPdf(input,{emailSigning:true});
  assert.ok(bytes.length<3*1024*1024);
  const parser=new PDFParse({data:bytes});
  try {
   const {pages,text}=await parser.getText();
   const first=pages[0].text.replace(/\s+/gu," ");
   assert.ok(first.includes("Fiat Panda")&&first.includes("QA001AA"));
   if(style!=="none")assert.ok(first.includes("Sagoma indicativa · "+corsaStyles[style as keyof typeof corsaStyles]));
   else assert.doesNotMatch(first,/Sagoma indicativa/);
   for(const line of input.contract.content.split("\n").filter(Boolean))assert.ok(text.replace(/\s+/gu," ").includes(line),line.slice(0,40));
   const last=pages.at(-1)!.text;
   assert.match(last,/13\. SOTTOSCRIZIONE/);
   assert.match(last,/Firma cliente/);
  } finally {await parser.destroy()}
 });
}
