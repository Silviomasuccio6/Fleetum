import assert from "node:assert/strict";
import test from "node:test";
import {
  assertCalendarUserText,
  cleanImportedCalendarText as clean
} from "../src/infrastructure/repositories/calendar-event-scope.js";

test("calendar import preserves user copy, punctuation, dates and unrelated brackets", () => {
  assert.equal(clean("  Visita [Roma] – ore 9:00\n2° piano [A]  "), "Visita [Roma] – ore 9:00\n2° piano [A]");
  assert.equal(clean("[[AUTO_VEICOLO|REVISION|qa]] Tagliando [GF_GCAL_ID:qa]\n[GF_ACAL_UID:qa]"), "Tagliando");
  assert.equal(clean("[GF_ACAL_UID:uno][GF_GCAL_ID:due][[AUTO_TRE]]"), "");
  assert.equal(clean("Roma[GF_GCAL_ID:qa]Milano"), "Roma Milano");
  assert.equal(clean("Evento [GF_ACAL_UID:qa]\nSeconda riga"), "Evento \nSeconda riga");
});

test("incomplete external references cannot consume subsequent lines", () => {
  const text = "Prima [[AUTO_parziale\r\nRiga intera]]\n[GF_GCAL_ID:aperto\nAltra riga]";
  assert.equal(clean(text), text);
  assert.equal(clean("[[AUTO_incompleto] [GF_ACAL_UID:interno]"), "[[AUTO_incompleto]");
});

test("calendar import leaves manual entry protections and server-side markers separate", () => {
  const ref = "[[AUTO_VEICOLO|REVISION|qa]]";
  assert.throws(() => assertCalendarUserText(ref), { code: "CALENDAR_RESERVED_MARKER" });
  assert.doesNotThrow(() => assertCalendarUserText(clean("Visita " + ref)));
  assert.equal(clean("Visita " + ref + "\n[GF_ACAL_UID:qa]"), "Visita");
  assert.equal(clean("[[AU[GF_ACAL_UID:qa]TO_test]]"), "[[AU TO_test]]");
});

test("long imported descriptions preserve unmatched text and clean subsequent complete markers", () => {
  for (const prefix of ["[[AUTO_", "[GF_ACAL_UID:", "[GF_GCAL_ID:"]) {
    const line = prefix.repeat(15000);
    assert.equal(clean(line + "\nRitiro [GF_GCAL_ID:qa]"), line + "\nRitiro");
  }
});
