import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { PDFParse } from "pdf-parse";
import { buildContractTemplateMap, renderContractTemplate } from "../src/application/services/booking-contract-service.js";
import { buildEnterpriseContractPdf } from "../src/application/services/enterprise-contract-pdf-service.js";
import { professionalContractFixture } from "./helpers/contract-pdf-fixture.js";

// Emulate the production host even when the tests run on an Italian developer machine.
const previousTimeZone = process.env.TZ;
before(() => { process.env.TZ = "UTC"; });
after(() => {
  if (previousTimeZone === undefined) delete process.env.TZ;
  else process.env.TZ = previousTimeZone;
});

// Absolute instants as stored by Fleetum, paired with the Italian calendar's wall times.
const periods = [
  ["winter", "2026-12-24T20:00:00Z", "2026-12-24T21:00:00Z", "24/12/2026, 21:00", "24/12/2026, 22:00"],
  ["summer, next day", "2026-07-23T19:00:00Z", "2026-07-23T22:30:00Z", "23/07/2026, 21:00", "24/07/2026, 00:30"],
  ["spring transition", "2026-03-29T00:30:00Z", "2026-03-29T01:30:00Z", "29/03/2026, 01:30", "29/03/2026, 03:30"],
  ["autumn transition", "2026-10-25T00:30:00Z", "2026-10-25T02:30:00Z", "25/10/2026, 02:30", "25/10/2026, 03:30"]
] as const;

for (const [season, pickupAt, returnAt, pickup, dropoff] of periods) {
  test(`contract template uses Italian booking times in ${season}`, () => {
    const dictionary = buildContractTemplateMap({
      booking: { code: "QA", pickupAt, returnAt }, customer: {}, vehicle: {}, pricing: {}
    });
    const text = renderContractTemplate("Ritiro {{booking.pickupAt}} - Rientro {{booking.returnAt}}", dictionary);
    assert.equal(text, `Ritiro ${pickup} - Rientro ${dropoff}`);
  });

  test(`PDF period table uses Italian booking times in ${season}`, async () => {
    const fixture = professionalContractFixture();
    fixture.booking.pickupAt = new Date(pickupAt);
    fixture.booking.returnAt = new Date(returnAt);
    fixture.contract.issuedAt = new Date("2026-01-01T10:00:00Z");
    const parser = new PDFParse({ data: await buildEnterpriseContractPdf(fixture) });
    try {
      const text = (await parser.getText()).text.replace(/\s+/g, " ");
      assert.ok(text.includes(`RITIRO ${pickup} · Roma`), `Expected pickup ${pickup}`);
      assert.ok(text.includes(`RIENTRO ${dropoff} · Milano`), `Expected return ${dropoff}`);
      assert.ok(text.includes("Emesso il 01/01/2026, 11:00"));
    } finally {
      await parser.destroy();
    }
  });
}

test("missing and invalid contract times still use a placeholder", () => {
  const values = buildContractTemplateMap({
    booking: { code: "QA", pickupAt: null, returnAt: "invalid" }, customer: {}, vehicle: {}, pricing: {}
  });
  assert.equal(values["booking.pickupAt"], "-");
  assert.equal(values["booking.returnAt"], "-");
});
