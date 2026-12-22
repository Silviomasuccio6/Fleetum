import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { ContractSigningRequest, Prisma } from "@prisma/client";
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import { PDFParse } from "pdf-parse";
import sharp from "sharp";
import { assertSigningReady, loadSigningSource, signingHash } from "../src/application/services/contract-signing-source.js";
import { buildSignedContractPdf } from "../src/application/services/contract-signed-pdf.js";
import { buildEnterpriseContractPdf } from "../src/application/services/enterprise-contract-pdf-service.js";
import { corsaStyles, type CorsaBodyStyle } from "../src/application/services/corsa-body-styles.js";
import { professionalContractFixture } from "./helpers/contract-pdf-fixture.js";
import { syntheticTerms } from "./helpers/contract-rental-terms.js";

const suv = { id:"qa-vehicle-1", brand:"Peugeot", model:"3008 Hybrid", plate:"QA001AA" };
const wagon = { id:"qa-vehicle-2", brand:"Fiat", model:"Tipo SW", plate:"QA002AA" };
const automatic = { ...syntheticTerms, corsaBodyStyle:"auto-v1" };

// Build the actual signing input against a read-only synthetic repository.
function source(vehicle = suv, rentalTerms: object | null = automatic, changes: object = {}) {
  const { booking, contract, branding } = professionalContractFixture();
  const driver = { ...contract.drivers[0], id:syntheticTerms.primaryDriverId,
    dateOfBirth:new Date("1990-01-01"), documentExpiresAt:new Date("2035-01-01") };
  const db = {
    bookingContract: { findFirst: async () => ({
      ...contract, id:"qa-contract", status:"DRAFT", issuedAt:null, signedAt:null, lastSentAt:null,
      rentalTermsRevision:rentalTerms ? 1 : 0, rentalTerms, ...changes,
      booking:{ ...booking, id:"qa-booking", vehicleId:vehicle.id, vehicle },
      tenant:{ tenantProfile:{ legalName:branding.companyName, legalAddress:branding.companyAddress, vatNumber:"00000000000" } }
    }) },
    rentalCustomer:{ findMany:async () => [driver] },
    rentalCollectionEntry:{ findMany:async () => [] },
    $queryRawUnsafe:async () => [{ id:"qa-booking", expectedTotalExact:"80.00", finalTotalExact:"80.00" }]
  } as unknown as Prisma.TransactionClient;
  return loadSigningSource("qa-company", "qa-booking", db);
}

// Check the rendered vehicle identity and the real RGB pixels, independently of the caption.
async function inspect(bytes:Buffer, vehicle:typeof suv, expected:CorsaBodyStyle | null) {
  const pdf = await PDFDocument.load(bytes);
  const xobjects = pdf.getPage(0).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const pictures = (xobjects?.entries() ?? []).map(([,ref]) => pdf.context.lookup(ref))
    .filter((obj): obj is PDFRawStream => obj instanceof PDFRawStream &&
      obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image") &&
      obj.dict.lookup(PDFName.of("Width"),PDFNumber).asNumber() === 1000 &&
      obj.dict.lookup(PDFName.of("Height"),PDFNumber).asNumber() === 390);
  assert.equal(pictures.length, expected ? 1 : 0, vehicle.model);
  if (expected) {
    const png = await readFile(new URL("../assets/corsa/"+expected+".png", import.meta.url));
    const pixels = await sharp(png).removeAlpha().raw().toBuffer();
    assert.ok(pixels.equals(decodePDFRawStream(pictures[0]).decode()), expected);
  }
  const parser = new PDFParse({data:bytes});
  try {
    const {pages, text} = await parser.getText();
    const first = pages[0].text.replace(/\s+/gu, " ");
    assert.ok(first.includes(vehicle.brand+" "+vehicle.model) && first.includes(vehicle.plate));
    if (expected) assert.ok(first.includes("Sagoma indicativa · "+corsaStyles[expected]));
    else assert.doesNotMatch(first,/Sagoma indicativa/);
    return text;
  } finally { await parser.destroy(); }
}

test("Corsa draft preview shows the vehicle without creating terms or enabling a signature", async () => {
  const draft = await source(suv, null);
  assert.equal(draft.input.contract.rentalTerms, null);
  assert.equal(draft.input.contract.corsaDraftAuto, true);
  assert.throws(() => assertSigningReady(draft), {code:"CONTRACT_RENTAL_DETAILS_INCOMPLETE"});
  await inspect(await buildEnterpriseContractPdf(draft.input), suv, "suv");
  for (const changes of [{issuedAt:new Date()}, {signedAt:new Date()}, {lastSentAt:new Date()}, {rentalTermsRevision:1}, {status:"READY"}]) {
    const old = await source(suv,null,changes);
    assert.notEqual(old.input.contract.corsaDraftAuto,true);
  }
});

test("Existing contracts without a choice and explicit text-only rentals stay text-only", async () => {
  for (const terms of [syntheticTerms, {...syntheticTerms,corsaBodyStyle:"none"}]) {
    const stored = await source(suv,terms);
    assert.deepEqual(stored.input.contract.rentalTerms,terms);
    await inspect(await buildEnterpriseContractPdf(stored.input),suv,null);
  }
});

test("Corsa omits ambiguous and wrong-brand silhouettes while preserving plate, make and model", async () => {
  for (const vehicle of [{...wagon,model:"Tipo"}, {...wagon,brand:"Ford",model:"Focus"}, {...suv,brand:"BMW",model:"3008"}]) {
    await inspect(await buildEnterpriseContractPdf((await source(vehicle)).input),vehicle,null);
  }
});

test("A manual choice wins only for its vehicle and changes the signing fingerprint", async () => {
  const initial = await source();
  const key = initial.input.contract.corsaVehicleKey;
  assert.ok(key);
  const custom = {...syntheticTerms,corsaBodyStyle:"crossover",corsaVehicleKey:key};
  const manual = await source(suv,custom);
  assert.notEqual(initial.sourceHash,manual.sourceHash);
  await inspect(await buildEnterpriseContractPdf(manual.input),suv,"crossover");
  const changed = await source(wagon,custom);
  assert.notEqual(changed.input.contract.corsaVehicleKey,key);
  await inspect(await buildEnterpriseContractPdf(changed.input),wagon,null);
});

test("Changing vehicle updates auto drafts and never changes the frozen PDF or its simulated OTP copy", async () => {
  const first = await source();
  assertSigningReady(first);
  const original = await buildEnterpriseContractPdf(first.input,{emailSigning:true});
  const preserved = Buffer.from(original);
  const second = await source(wagon);
  assert.notEqual(first.sourceHash,second.sourceHash);
  assert.equal((await source()).sourceHash,first.sourceHash);
  await inspect(await buildEnterpriseContractPdf(second.input),wagon,"station");
  const request: Partial<ContractSigningRequest> = {
    id:"qa-request",method:"EMAIL_OTP",status:"SIGNED",bookingCode:first.booking.code,
    version:1,contractRevision:0,signerName:first.signerName,issuerName:first.issuerName,
    recipient:"qa@example.invalid",documentTitle:first.input.contract.title,documentSha256:signingHash(original),
    signedAt:new Date("2030-11-02T10:00:00Z"),evidence:{consent:"Prova sintetica",consentVersion:"qa-v1"}
  };
  const signed = await buildSignedContractPdf(original,request as ContractSigningRequest);
  assert.deepEqual(original,preserved);
  assert.ok(signed.length < 3*1024*1024);
  assert.match(await inspect(signed,suv,"suv"),/Firmato con OTP via email/);
});
