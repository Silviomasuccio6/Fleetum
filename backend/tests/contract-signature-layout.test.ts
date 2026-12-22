import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {PDFDocument,PDFRawStream,PDFName,PDFArray,PDFDict} from 'pdf-lib';
import {PDFParse} from 'pdf-parse';
import {buildEnterpriseContractPdf} from '../src/application/services/enterprise-contract-pdf-service.js';
import {buildSignedContractPdf} from '../src/application/services/contract-signed-pdf.js';
import {buildSigningEvidencePdf} from '../src/application/services/contract-signing-evidence-pdf.js';
import {professionalContractFixture} from './helpers/contract-pdf-fixture.js';
const row=(method='EMAIL_OTP')=>({id:'synthetic-request',method,bookingCode:'QA-PRO-001',version:7,contractRevision:2,signerName:'Анна Тест',issuerName:'Νοικιάσεις QA',recipient:'signer@example.invalid',documentTitle:'Contratto sintetico',documentSha256:'a'.repeat(64),signedAt:new Date('2030-11-02T10:00:00Z'),evidence:{consent:'Ho letto il documento sintetico e confermo questa prova.',consentVersion:'qa-v1'}} as any);
const text=async(bytes:Buffer)=>{const parser=new PDFParse({data:bytes});try{return(await parser.getText()).text;}finally{await parser.destroy();}};
test('OTP proof is visible inside the customer field only on the confirmed copy, even after repagination',async()=>{
 for(const repetitions of [1,100]){
  const fixture=professionalContractFixture();
  fixture.contract.content=fixture.contract.content.repeat(repetitions);
  const original=await buildEnterpriseContractPdf(fixture,{emailSigning:true}),before=Buffer.from(original);
  const pages=(await PDFDocument.load(original)).getPageCount();
  const preview=await text(original);
  assert.match(preview,/Firma cliente/);
  assert.doesNotMatch(preview,/Firmato con OTP|Анна Тест|11:00:00/);
  const request={...row(),status:'SIGNED'};
  const final=await buildSignedContractPdf(original,request);
  assert.deepEqual(original,before);
  const parser=new PDFParse({data:final});
  try{
   const result=await parser.getText();
   const body=result.pages[pages-1].text;
   assert.match(body,/Firma cliente/);
   assert.match(body,/Firmato con OTP via email/);
   assert.match(body,/Анна Тест/);
   assert.match(body,/02\/11\/2030/);
   assert.match(body,/11:00:00/);
   assert.doesNotMatch(result.text,/Da sottoscrivere|Da compilare alla sottoscrizione/);
   assert.match(result.pages[pages].text,/Registrazione firma/);
   assert.equal(result.text.match(/Firmato con OTP via email/g)?.length,1);
  }finally{await parser.destroy();}
 }
});
test('OTP field requires confirmed signing and a valid reserved position',async()=>{
 const original=await buildEnterpriseContractPdf(professionalContractFixture(),{emailSigning:true});
 await assert.rejects(buildSignedContractPdf(original,{...row(),status:'PENDING',signedAt:null}),{code:'CONTRACT_NOT_SIGNED'});
 const pdf=await PDFDocument.load(original);
 pdf.getPages().at(-1)!.node.delete(PDFName.of('FleetumOtpTop'));
 await assert.rejects(buildSignedContractPdf(Buffer.from(await pdf.save()),{...row(),status:'SIGNED'}),{code:'CONTRACT_SIGNATURE_FIELD_INVALID'});
});
test('very long names stay in the appendix and summer time uses Rome',async()=>{
 const original=await buildEnterpriseContractPdf(professionalContractFixture(),{emailSigning:true});
 const request={...row(),status:'SIGNED',signedAt:new Date('2030-07-01T22:04:05Z'),signerName:'N'.repeat(270)+'FINE-NOME'};
 const final=await buildSignedContractPdf(original,request);
 const parser=new PDFParse({data:final});
 try{
  const {pages}=await parser.getText();
  const body=pages.find(page=>page.text.includes('Firma cliente'))!.text;
  assert.match(body,/02\/07\/2030/);
  assert.match(body,/00:04:05/);
  assert.match(body,/Nome completo in allegato/);
  assert.match(body,/Firmato con OTP via email/);
  assert.doesNotMatch(body,/NNNN/);
  assert.ok(pages.some(page=>page.text.replace(/\s/g,"").includes(request.signerName)));
 }finally{await parser.destroy();}
});
test('new OTP appendix keeps original pages and uses separate complete section numbering',async()=>{
 const original=await buildEnterpriseContractPdf(professionalContractFixture()),request=row(),before=Buffer.from(original);
 const final=await buildSignedContractPdf(original,request),pdf=await PDFDocument.load(final),originalPdf=await PDFDocument.load(original);
 assert.deepEqual(original,before);assert.equal(pdf.getPageCount(),originalPdf.getPageCount()+1);assert.equal(request.evidence.pdfLayoutVersion,2);
 const actual=await text(final);assert.match(actual,/Registrazione firma - pagina 1 di 1/);assert.match(actual,/revisione 3 - richiesta di firma 7/);assert.match(actual,/Анна Тест/);assert.match(actual,/non certifica una firma qualificata/);
 for(let i=0;i<originalPdf.getPageCount();i++){
  const contents=(doc:PDFDocument,index:number)=>{
   const object=doc.getPage(index).node.Contents();
   const refs=object instanceof PDFArray?object.asArray():object?[object]:[];
   return refs.map(ref=>{const stream=doc.context.lookup(ref);assert.ok(stream instanceof PDFRawStream);return Buffer.from(stream.getContents());});
  };
  assert.deepEqual(contents(pdf,i),contents(originalPdf,i));
 }
 assert.ok(actual.includes(`Contratto - pagina 1 di ${originalPdf.getPageCount()}`));
});
test('in-person graphic signature belongs to a single evidence section',async()=>{
 const original=await buildEnterpriseContractPdf(professionalContractFixture()),request=row('IN_PERSON');
 const png=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="180"><path d="M20 100 Q90 20 130 120 T300 100 L500 90" fill="none" stroke="#172232" stroke-width="4"/></svg>')).png().toBuffer();
 const final=await buildSignedContractPdf(original,request,'data:image/png;base64,'+png.toString('base64'));
 const pdf=await PDFDocument.load(final);assert.equal(pdf.getPageCount(),(await PDFDocument.load(original)).getPageCount()+1);
 const images=pdf.context.enumerateIndirectObjects().filter(([,v])=>v instanceof PDFRawStream&&v.dict.get(PDFName.of('Subtype'))===PDFName.of('Image'));assert.ok(images.length>0);
 const actual=await text(final);assert.match(actual,/Firma grafica raccolta in presenza/);assert.doesNotMatch(actual,/Recapito del codice monouso/);
});
test('receipt wraps very long unbroken names and includes the final character',async()=>{
 const request=row();request.evidence.pdfLayoutVersion=2;request.signerName='N'.repeat(1800)+'FINE-NOME';
 const actual=await text(await buildSigningEvidencePdf(request));assert.match(actual,/FINE-NOME/);assert.match(actual,/Registrazione firma - pagina 2 di 2/);
});
test('historical frozen originals keep their established appendix path',async()=>{
 const original=await PDFDocument.create();original.addPage();const request=row();request.signerName='Anna Test';request.issuerName='Autonoleggio sintetico';
 const final=await buildSignedContractPdf(Buffer.from(await original.save()),request);assert.equal(request.evidence.pdfLayoutVersion,undefined);assert.equal((await PDFDocument.load(final)).getPageCount(),2);
});
test('in-person drawing is in the reserved customer box on the confirmed copy and the original stays intact',async()=>{
 const original=await buildEnterpriseContractPdf(professionalContractFixture(),{inPersonSigning:true});
 const before=Buffer.from(original);
 const request={...row('IN_PERSON'),status:'SIGNED'};
 const png=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="180"><path d="M25 94 Q96 30 170 100 T330 96" fill="none" stroke="black" stroke-width="5"/></svg>')).png().toBuffer();
 const data='data:image/png;base64,'+png.toString('base64');
 const final=await buildSignedContractPdf(original,request,data);
 assert.deepEqual(original,before);
 const source=await PDFDocument.load(original);
 const pageIndex=source.getPageCount()-1;
 const confirmed=await PDFDocument.load(final);
 const originalPage=source.getPage(pageIndex),signedPage=confirmed.getPage(pageIndex);
 const marker=PDFName.of("FleetumInPersonTop");
 assert.ok(originalPage.node.has(marker));
 assert.ok(!signedPage.node.has(marker));
 const images=(page:typeof signedPage)=>page.node.Resources()?.lookupMaybe(PDFName.of('XObject'),PDFDict)?.entries().length??0;
 assert.equal(images(signedPage),images(originalPage)+1);
 const body=await text(final);
 assert.match(body,/Firmato in presenza/);
 assert.doesNotMatch(body,/Da sottoscrivere|Firmato con OTP/);
 assert.doesNotMatch(await text(original),/Firmato in presenza/);
 await assert.rejects(buildSignedContractPdf(original,{...request,status:'PENDING'},data),{code:'CONTRACT_NOT_SIGNED'});
 await assert.rejects(buildSignedContractPdf(original,{...request,method:'EMAIL_OTP'},data),{code:'CONTRACT_NOT_SIGNED'});
 await assert.rejects(buildSignedContractPdf(original,request),{code:'CONTRACT_SIGNATURE_INVALID'});
 originalPage.node.delete(marker);
 await assert.rejects(buildSignedContractPdf(Buffer.from(await source.save()),request,data),{code:'CONTRACT_SIGNATURE_FIELD_INVALID'});
});
