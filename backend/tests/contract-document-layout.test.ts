import assert from "node:assert/strict";
import test from "node:test";
import { defaultContractTemplate, renderContractTemplate } from "../src/application/services/booking-contract-service.js";
import { PDFDocument } from "pdf-lib";
import { PDFParse } from "pdf-parse";
import {
  buildEnterpriseContractPdf,
  type EnterpriseContractPdfInput
} from "../src/application/services/enterprise-contract-pdf-service.js";
import { professionalContractFixture } from "./helpers/contract-pdf-fixture.js";
import { syntheticTerms } from "./helpers/contract-rental-terms.js";

async function render(input: EnterpriseContractPdfInput) {
  const bytes = await buildEnterpriseContractPdf(input);
  const pdf = await PDFDocument.load(bytes);
  const parser = new PDFParse({ data: bytes });
  try {
    const { pages } = await parser.getText();
    const texts = pages.map(page => page.text.replace(/\s+/gu, " ").trim());
    return { pdf, texts, first: texts[0], text: texts.join(" ") };
  } finally {
    await parser.destroy();
  }
}

test("first page identifies the rental and separates the agreed total from the deposit and collections", async () => {
  const input = professionalContractFixture();
  input.contract.rentalTerms.depositCents = 32145;
  const { first, text } = await render(input);

  assert.match(first, /QA001AA/);
  assert.match(first, /15\/11\/2030,? 11:00/);
  assert.match(first, /18\/11\/2030,? 11:00/);
  assert.match(first, /Totale concordato\D{0,30}80,00/i);
  assert.match(first, /Cauzione\D{0,30}321,45/i);
  assert.match(text, /Incassi netti registrati\D{0,15}50,00/i);
  assert.match(text, /Residuo da incassare\D{0,15}30,00/i);
});

test("corporate renter keeps both tax identifiers, registered office, PEC, SDI and representative", async () => {
  const input: EnterpriseContractPdfInput = professionalContractFixture();
  const company = {
    companyName: "Consorzio sintetico per i trasporti e la logistica QA S.r.l.",
    companyVatNumber: "00000000027",
    companyTaxCode: "00000000038",
    companyLegalAddress: "Via degli Esempi 99, edificio B, scala 4, località di prova QA",
    companyPec: "ufficio.contratti.noleggio.aziendale@pec.logistica.example.invalid",
    companySdi: "QA12XYZ",
    legalRepFirstName: "Lidia",
    legalRepLastName: "Prova",
    legalRepRole: "Amministratrice delegata"
  };
  input.booking.customer = { customerType: "PERSONA_GIURIDICA", ...company };
  input.booking.customerName = company.companyName;
  const { text } = await render(input);
  // An unbroken PEC may have to wrap inside a narrow column.
  const compact = text.replace(/\s/g, "");
  for (const [field, value] of Object.entries(company)) {
    assert.ok(compact.includes(value.replace(/\s/g, "")), field);
  }
  assert.match(text, /Lidia Prova/);
});

test("both authorized drivers keep their own identification and licence after long addresses wrap", async () => {
  const input: EnterpriseContractPdfInput = professionalContractFixture();
  input.contract.rentalTerms = { ...syntheticTerms, additionalDriverIds: ["synthetic-second"] };
  input.contract.drivers = ["ALFA", "BETA"].map(id => ({
    firstName: "Conducente",
    lastName: id,
    residenceAddress: `Via della residenza sintetica, complesso commerciale di prova, palazzina centrale, interno QA-${id}`,
    documentType: "Carta di identità",
    documentNumber: `DOCUMENTO-${id}`,
    drivingLicenseNumber: `PATENTE-${id}`,
    drivingLicenseExpiresAt: "2038-05-01",
    drivingLicenseCategory: "B"
  }));
  const { text } = await render(input);
  const [primary, additional] = text.split(/Conducente aggiuntivo/i);
  assert.match(primary, /Conducente principale\s+Conducente ALFA.*QA-ALFA.*DOCUMENTO-ALFA.*PATENTE-ALFA/i);
  assert.match(additional, /Conducente BETA.*QA-BETA.*DOCUMENTO-BETA.*PATENTE-BETA/i);
});

test("missing optional fields do not imply a driver, a payment or a zero deposit", async () => {
  const input: EnterpriseContractPdfInput = professionalContractFixture();
  delete input.booking.collections;
  delete input.contract.drivers;
  input.booking.customer = null;
  input.booking.vehicle = null;
  input.booking.pricingSnapshot = null;
  input.contract.rentalTerms = { ...syntheticTerms, primaryDriverId: null, depositCents: null };
  const { text } = await render(input);
  assert.match(text, /Anna Test/);
  assert.match(text, /non sono automaticamente autorizzati alla guida/i);
  assert.match(text, /Registro incassi non incluso/i);
  assert.match(text, /Cauzione concordata\s+DA DEFINIRE/i);
  assert.doesNotMatch(text, /Cauzione(?: concordata)?\s+(?:Non prevista|(?:EUR )?0,00)/i);
  assert.doesNotMatch(text, /\b(?:undefined|null|NaN|Invalid Date)\b|\[object Object\]/i);
});

test("a long custom title and all twelve annex references survive pagination on numbered portrait A4 pages", async () => {
  const input = professionalContractFixture();
  input.contract.title = "Contratto di noleggio senza conducente per le trasferte del personale e la movimentazione di materiali tra le sedi operative della convenzione quadro QA-202";
  const references = Array.from({ length: 12 }, (_, i) => `QA-ALLEGATO-${String(i + 1).padStart(2, "0")}`);
  input.contract.rentalTerms.annexes = references.map(reference =>
    `Verbale di prova per il controllo delle dotazioni del veicolo e degli accessori di bordo, riferimento ${reference}`
  );
  const { pdf, first, text, texts } = await render(input);
  assert.equal(pdf.getTitle(), input.contract.title);
  assert.ok(first.includes(input.contract.title));
  for (const reference of references) assert.ok(text.includes(reference), reference);
  const pages = pdf.getPages();
  for (const [i, page] of pages.entries()) {
    const { width, height } = page.getSize();
    assert.ok(Math.abs(width - 595.28) < 0.1 && Math.abs(height - 841.89) < 0.1);
    assert.ok(texts[i].includes(`Contratto - pagina ${i + 1} di ${pages.length}`));
  }
});

test("every paragraph of the standard contract prints in full and the last article accompanies the signatures", async () => {
  const input = professionalContractFixture();
  input.contract.content = renderContractTemplate(defaultContractTemplate().content, { "booking.code": input.booking.code });
  const { texts, text } = await render(input);
  let index = 0;
  for (const paragraph of input.contract.content.split("\n").filter(Boolean)) {
    const position = text.indexOf(paragraph, index);
    assert.ok(position >= index, "Missing, split or out-of-order paragraph: " + paragraph.slice(0, 40));
    index = position + paragraph.length;
  }
  const last = texts.at(-1)!;
  assert.match(last, /13\. SOTTOSCRIZIONE E APPROVAZIONI SPECIFICHE/);
  assert.match(last, /Firma cliente/);
  assert.match(last, /Firma operatore/);
});

test("a driver and their credentials move together when the first sheet fills up", async () => {
  const input: EnterpriseContractPdfInput = professionalContractFixture();
  input.contract.drivers = ["PRIMARY", "SECOND"].map(id => ({
    firstName: "Driver", lastName: id, residenceAddress: "Via delle strade secondarie ".repeat(9),
    documentNumber: "DOC-" + id, drivingLicenseNumber: "LIC-" + id, drivingLicenseCategory: "B"
  }));
  input.contract.rentalTerms = { ...syntheticTerms, additionalDriverIds: ["extra"] };
  const { texts } = await render(input);
  for (const id of ["PRIMARY", "SECOND"]) {
    assert.ok(texts.some(page => ["Driver ", "DOC-", "LIC-"].every(prefix => page.includes(prefix + id))));
  }
});

test("the 40-page limit also applies to the redesigned layout", async () => {
  const input = professionalContractFixture();
  input.contract.content = "A\n".repeat(1800);
  await assert.rejects(buildEnterpriseContractPdf(input), { code: "CONTRACT_PDF_TOO_MANY_PAGES", statusCode: 422 });
});

test("the company tax identifier stays whole in every footer, even for long names", async () => {
  const input = professionalContractFixture();
  input.branding.companyName = "Autonoleggio QA con una denominazione particolarmente estesa";
  input.branding.companyVat = "00000000000";
  const { texts } = await render(input);
  for (const page of texts) {
    assert.match(page, /P\.IVA 00000000000\s+Powered by Fleetum/);
  }
});

test("new company templates keep the established wording until the editor chooses Corsa", () => {
  const current = defaultContractTemplate();
  assert.equal(current.name, "Template contratto noleggio enterprise");
  assert.ok(current.content.includes("Locatore, intestatario, eventuale rappresentante"));
});
