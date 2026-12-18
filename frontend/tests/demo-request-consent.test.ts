import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { z } from "zod";

const sourceModule = (path: URL, imports: Record<string, unknown>, globals: Record<string, unknown> = {}) => {
  const module = { exports: {} as Record<string, any> };
  const output = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  runInNewContext(output, {
    module, exports: module.exports,
    require: (name: string) => {
      assert.ok(Object.hasOwn(imports, name), `Unexpected dependency: ${name}`);
      return imports[name];
    },
    URL, URLSearchParams, ...globals
  });
  return module.exports;
};

const storage = (values: Record<string, string> = {}) => {
  const entries = new Map(Object.entries(values));
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key)
  };
};

const schema = sourceModule(new URL("../../backend/src/interfaces/http/validators/public-validators.ts", import.meta.url), { zod: { z } }).publicDemoRequestSchema;
// Execute the real submission handler with a synthetic browser and transport.
const submitDemo = async (analytics: boolean | undefined, doNotTrack = "0", statisticsEnabled = true, uuidAvailable = true) => {
  const consent = analytics === undefined ? {} : {
    fleetum_cookie_consent_v1: JSON.stringify({ necessary: true, analytics, marketing: false, version: "2026-12-18", acceptedAt: new Date().toISOString() })
  };
  const browser = {
    location: new URL("https://fleetum.example.test/demo?utm_source=synthetic-campaign"),
    localStorage: storage(consent), sessionStorage: storage()
  };
  const events: Array<Record<string, unknown>> = [];
  const globals = {
    window: browser, document: { referrer: "https://synthetic-referrer.example.test/demo" },
    navigator: { doNotTrack },
    crypto: uuidAvailable ? { randomUUID: () => "synthetic-request-uuid" } : undefined,
    Blob,
    fetch: async (_url: string, init: { body: string }) => { events.push(JSON.parse(init.body)); }
  };
  const { createDemoRequestKey } = sourceModule(new URL("../../website/lib/demo-request-key.ts", import.meta.url), {}, globals);
  const consentModule = sourceModule(new URL("../src/infrastructure/privacy/cookie-consent.ts", import.meta.url), {
    "./statistics-config": { statisticsEnabled },
    "../../../../website/lib/consent-period": sourceModule(new URL("../../website/lib/consent-period.ts", import.meta.url), {})
  }, globals);
  const analyticsModule = sourceModule(new URL("../src/application/usecases/public-analytics-usecases.ts", import.meta.url), {
    "../../infrastructure/api/api-base-url": { getApiBaseUrl: () => "/api" },
    "../../infrastructure/privacy/cookie-consent": consentModule
  }, globals);

  const pagePath = new URL("../src/presentation/pages/legal/legal-pages.tsx", import.meta.url);
  const page = ts.createSourceFile(pagePath.pathname, readFileSync(pagePath, "utf8"), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let handler: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(page) === "submit") handler = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(page);
  assert.ok(handler, "The actual demo submit handler must exist");
  const output = ts.transpileModule(`const run = ${handler.getText(page)}; run`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  let request: { body: Record<string, unknown>; headers: Record<string, string> } | undefined;
  const statuses: string[] = [];
  const errors: string[] = [];
  const fields = { companyName: "Synthetic Rental", fullName: "Synthetic Operator", email: "operator@example.test", source: "fleetum.it/demo", fleetSize: "1-10" };
  const form = { entries: Object.entries(fields), reset() {} };
  class SyntheticFormData {
    constructor(private value: { entries: Array<[string, string]> }) {}
    get(key: string) { return this.value.entries.find(([name]) => name === key)?.[1] ?? null; }
    entries() { return this.value.entries.values(); }
  }
  const submit = runInNewContext(output, {
    ...globals, createDemoRequestKey, FormData: SyntheticFormData, requestRef: { current: null }, apiBaseUrl: "/api",
    getConsentedPublicAnalyticsContext: analyticsModule.getConsentedPublicAnalyticsContext,
    setStatus: (status: string) => statuses.push(status), setError: (error: string) => errors.push(error),
    trackPublicEvent: analyticsModule.trackPublicEvent,
    fetch: async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      request = { body: JSON.parse(init.body), headers: init.headers };
      return { ok: true };
    }
  }) as (event: unknown) => Promise<void>;
  await submit({ preventDefault() {}, currentTarget: form });
  assert.ok(request);
  assert.deepEqual(statuses, ["loading", "success"]);
  assert.deepEqual(errors, [""]);
  if (uuidAvailable) assert.equal(request.headers["X-Idempotency-Key"], "synthetic-request-uuid");
  else assert.match(request.headers["X-Idempotency-Key"], /^[A-Za-z0-9._:-]{8,128}$/);
  for (const key of ["visitorId", "sessionId", "utmSource", "referrer", "consentVersion"]) {
    assert.ok(!(key in request.body));
  }
  assert.equal(schema.parse(request.body).consentAnalytics, false);
  return events;
};

test("a successful demo with consent produces a separate minimal count", async () => {
  const events = await submitDemo(true);
  assert.deepEqual(events, [{
    eventType: "DEMO_FORM_SUBMIT", path: "/demo", consentAnalytics: true, consentVersion: "2026-12-18"
  }]);
});

for (const { label, consent, dnt, enabled, uuidAvailable } of [
  { label: "Web Crypto unavailable", consent: true, uuidAvailable: false },
  { label: "measurement suspended at release", consent: true, dnt: "0", enabled: false },
  { label: "rejected consent", consent: false, dnt: "0" },
  { label: "missing consent", consent: undefined, dnt: "0" },
  { label: "Do Not Track", consent: true, dnt: "1" }
]) {
  test(`the React demo form sends the contact without analytics with ${label}`, async () => {
    assert.deepEqual(await submitDemo(consent, dnt, enabled, uuidAvailable), []);
  });
}
