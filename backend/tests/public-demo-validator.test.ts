import assert from "node:assert/strict";
import test from "node:test";
import { publicAnalyticsEventSchema, publicDemoRequestSchema } from "../src/interfaces/http/validators/public-validators.js";

test("public demo request accepts valid B2B lead", () => {
  const parsed = publicDemoRequestSchema.parse({
    companyName: "Autonoleggio Demo",
    fullName: "Mario Rossi",
    email: "MARIO.ROSSI@EXAMPLE.COM",
    phone: "+39 333 1234567",
    fleetSize: "11-30",
    message: "Vorrei vedere booking e contratti.",
    source: "fleetum.it/demo"
  });

  assert.equal(parsed.email, "mario.rossi@example.com");
  assert.equal(parsed.companyName, "Autonoleggio Demo");
  assert.equal(parsed.fleetSize, "11-30");
});

test("public demo request treats optional empty fields as missing", () => {
  const parsed = publicDemoRequestSchema.parse({
    companyName: "Autonoleggio Demo",
    fullName: "Mario Rossi",
    email: "mario.rossi@example.com",
    fleetSize: "",
    message: ""
  });

  assert.equal(parsed.fleetSize, undefined);
  assert.equal(parsed.message, undefined);
  assert.equal(parsed.consentAnalytics, false);
});

test("public demo request ignores tracking even with an explicit grant", () => {
  const parsed = publicDemoRequestSchema.parse({
    companyName: "Autonoleggio Demo",
    fullName: "Mario Rossi",
    email: "mario.rossi@example.com",
    consentAnalytics: true, consentVersion: "2026-12-17"
  });

  assert.equal(parsed.consentAnalytics, false);
});

test("public demo request rejects invalid email and unsafe oversize payload", () => {
  assert.throws(() => {
    publicDemoRequestSchema.parse({
      companyName: "Azienda Demo",
      fullName: "Mario Rossi",
      email: "non-valida",
      message: "x".repeat(1300)
    });
  });
});

test("public analytics event accepts privacy-safe attribution fields", () => {
  const parsed = publicAnalyticsEventSchema.parse({
    eventType: "CTA_CLICK",
    consentVersion: "2026-12-17",
    path: "/prezzi",
    referrer: "https://google.com",
    visitorId: "visitor-12345678",
    sessionId: "session-12345678",
    consentAnalytics: true,
    utmSource: "google",
    utmMedium: "cpc",
    utmCampaign: "starter-autonoleggi",
    utmContent: "hero",
    utmTerm: "software autonoleggio",
    metadata: {
      ctaId: "pricing-start",
      label: "Inizia ora",
      order: 1,
      highlighted: true
    }
  });

  assert.equal(parsed.consentAnalytics, true);
  assert.equal(parsed.consentVersion, "2026-12-17");
  assert.equal(parsed.utmContent, "hero");
  assert.equal(parsed.visitorId, "visitor-12345678");
});

test("analytics reject an unknown consent version", () => {
  assert.equal(publicAnalyticsEventSchema.safeParse({
    eventType: "PAGE_VIEW", path: "/", consentVersion: "other"
  }).success, false);
});

test("public analytics event defaults to no consent and rejects unsafe metadata", () => {
  const parsed = publicAnalyticsEventSchema.parse({
    eventType: "PAGE_VIEW",
    path: "/"
  });

  assert.equal(parsed.consentAnalytics, false);
  assert.throws(() => {
    publicAnalyticsEventSchema.parse({
      eventType: "PAGE_VIEW",
      path: "/",
      consentAnalytics: true,
      metadata: {
        payload: "x".repeat(2200)
      }
    });
  });
});

test("analytics metadata keeps the existing twenty-field boundary", () => {
  const metadata = Object.fromEntries(Array.from({ length: 20 }, (_, index) => ["field_" + index, index]));
  const parsed = publicAnalyticsEventSchema.parse({
    eventType: "PAGE_VIEW",
    path: "/",
    consentAnalytics: true,
    metadata
  });
  assert.deepEqual(parsed.metadata, metadata);
});

test("oversized analytics metadata is rejected before its values are visited", () => {
  const metadata = Object.fromEntries(Array.from({ length: 21 }, (_, index) => ["field_" + index, index]));
  Object.defineProperty(metadata, "field_0", {
    enumerable: true,
    get() { throw new Error("Oversized metadata values must not be traversed."); }
  });
  const result = publicAnalyticsEventSchema.safeParse({
    eventType: "PAGE_VIEW",
    path: "/",
    consentAnalytics: true,
    metadata
  });
  assert.equal(result.success, false);
  if (result.success) throw new Error("Oversized metadata must be rejected.");
  assert.deepEqual(result.error.flatten().fieldErrors.metadata, ["Troppi campi metadata analytics"]);
});

test("earlier forms can still contact us without granting measurement for the new notice", () => {
  for (const consentVersion of [undefined, "2026-12-13", "2026-12-14", "2026-12-16"]) {
    const attribution = { consentVersion, consentAnalytics: true, visitorId: "visitor-synthetic", utmSource: "example" };
    const contact = publicDemoRequestSchema.parse({
      companyName: "Esempio", fullName: "Referente QA", email: "qa@example.invalid", ...attribution
    });
    assert.equal(contact.consentAnalytics, false);
    assert.ok(!("visitorId" in contact));
    assert.ok(!("utmSource" in contact));
    const page = publicAnalyticsEventSchema.parse({ eventType: "PAGE_VIEW", path: "/", ...attribution });
    assert.equal(page.consentAnalytics, false);
  }
});
