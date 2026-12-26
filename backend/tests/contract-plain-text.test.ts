import assert from "node:assert/strict";
import test from "node:test";
import { PDFParse } from "pdf-parse";
import { renderContractTemplate, sanitizeTemplateInput } from "../src/application/services/booking-contract-service.js";
import { buildEnterpriseContractPdf } from "../src/application/services/enterprise-contract-pdf-service.js";
import { professionalContractFixture } from "./helpers/contract-pdf-fixture.js";

test("contract text preserves Italian copy, amounts, comparisons, URLs and line breaks", () => {
  const copy = "Società A & B • Milano\n0 €   |   79,90 €\nKm < 100 e > 50\nhttps://example.invalid/a?x=1&y=2";
  assert.equal(sanitizeTemplateInput("  " + copy + "\n"), copy);
  assert.equal(sanitizeTemplateInput("Ufficio <QA@example.invalid>"), "Ufficio QA@example.invalid");
  assert.equal(sanitizeTemplateInput("3 < 5\nA &amp; B"), "3 < 5\nA &amp; B");
});

test("contract template extracts only visible text, including old rich text paragraphs", () => {
  const raw = "<style>omesso</style><p>Cliente <b>QA</b></p><div>Ritiro<br>Roma</div><script>omesso</script>";
  const text = sanitizeTemplateInput(raw);
  assert.equal(text, "Cliente QA\nRitiro\nRoma");
  assert.equal(sanitizeTemplateInput(text), text);
  assert.equal(sanitizeTemplateInput("Prima<!-- nota --> dopo"), "Prima dopo");
  assert.equal(sanitizeTemplateInput("<a href='https://example.invalid'>Portale</a>"), "Portale");
  assert.equal(sanitizeTemplateInput("Contatto <img alt='foto'>"), "Contatto");
});

test("contract substitution accepts own fields, extracts visible text and never evaluates field templates", () => {
  const values = { booking: "QA-1", company: "<b>Società Rossi</b>", note: "{{booking}}" };
  assert.equal(renderContractTemplate("{{ booking }} / {{company}} / {{note}}", values), "QA-1 / Società Rossi / {{booking}}");
  assert.equal(renderContractTemplate("{{missing}}{{constructor}}{{toString}}", values), "");
  assert.equal(renderContractTemplate("Testo {{booking}}", { booking: "$& $1" }), "Testo $& $1");
});

test("long contract content and incomplete placeholders preserve plain text", () => {
  const raw = "{{".repeat(24000) + " fine documento";
  assert.equal(renderContractTemplate(raw, {}), raw);
  assert.equal(sanitizeTemplateInput("Testo\n" + "<b>QA</b>".repeat(5000)), "Testo\n" + "QA".repeat(5000));
});

test("professional PDF includes the rendered terms and no hidden presentation text", async () => {
  const fixture = professionalContractFixture();
  fixture.contract.content = renderContractTemplate(
    "<p>Condizioni {{booking.code}} per {{customer}}</p><style>STILE_OMESSO</style><p>Consegna Milano</p>",
    { "booking.code": "QA-12", customer: "Cliente sintetico" }
  );
  const parser = new PDFParse({ data: await buildEnterpriseContractPdf(fixture) });
  try {
    const text = (await parser.getText()).text.replace(/\s+/g, " ");
    assert.match(text, /Condizioni QA-12 per Cliente sintetico/);
    assert.ok(text.includes("Consegna Milano"));
    assert.ok(!text.includes("STILE_OMESSO"));
  } finally { await parser.destroy(); }
});

test("plain text keeps Italian dates and public references without active URI prefixes", () => {
  const ordinary = "Data: 25/12/2026, ore 12:00. Data:25/12/2026. https://example.invalid/contatti";
  assert.equal(sanitizeTemplateInput(ordinary), ordinary);
  for (const date of ["25/12/2026", "2026-12-25", "25/12"]) {
    const label = `Data:${date}, ore 19:45`;
    assert.equal(sanitizeTemplateInput(label), label);
    assert.equal(renderContractTemplate("Data:{{date}}, ore 19:45", { date }), label);
  }
  for (const prefix of ["javascript:", "VBScript:", "data:text/plain,", "data:,", "data:;base64,", "data:image/svg+xml;charset=utf-8,"]) {
    assert.ok(!sanitizeTemplateInput("Nota " + prefix + "QA").includes(prefix));
  }
});
