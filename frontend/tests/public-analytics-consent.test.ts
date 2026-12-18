import assert from "node:assert/strict";
import test from "node:test";
import {
  attributionKey, COOKIE_CONSENT_STORAGE_KEY, COOKIE_CONSENT_VERSION, observeCookieConsent,
  readCookieConsent, saveCookieConsent, sessionGrantKey, sessionKey, visitorKey
} from "../src/infrastructure/privacy/cookie-consent";
import { getConsentedPublicAnalyticsContext, trackPublicEvent } from "../src/application/usecases/public-analytics-usecases";

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  };
};

test("app preference controls network and storage across refusal, revocation, suspended tabs and new consent", (t) => {
  const localStorage = createStorage();
  const tab = () => Object.assign(new EventTarget(), {
    location: new URL("https://app.example.test/signup?utm_source=synthetic"),
    localStorage, sessionStorage: createStorage(), navigator: { doNotTrack: "0" }
  });
  const primary = tab(), other = tab();
  const document = Object.assign(new EventTarget(), { referrer: "https://referrer.example.test/path" });
  const requests: Record<string, unknown>[] = [];
  const original = Object.fromEntries(["window", "document", "fetch", "crypto"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
  function setGlobal(key: string, value: unknown) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  t.after(() => {
    for (const [key,descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  setGlobal("window", primary);
  setGlobal("document", document);
  setGlobal("fetch", (_: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return Promise.resolve(new Response(null, {status: 202}));
  });
  const expectClear = (session: ReturnType<typeof createStorage>) => {
    for (const key of [sessionKey, attributionKey, sessionGrantKey]) assert.equal(session.getItem(key), null);
  };
  localStorage.setItem("fleetum-language","en");
  primary.sessionStorage.setItem("synthetic-login", "keep");
  const expired = (days: number) => JSON.stringify({
    necessary: true, analytics: true, marketing: false, version: COOKIE_CONSENT_VERSION,
    acceptedAt: new Date(Date.now() - days * 86_400_000).toISOString()
  });
  for (const raw of ["{", "null", expired(181), expired(-1), JSON.stringify({necessary:true, analytics:true, marketing:false})]) {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, raw);
    localStorage.setItem(visitorKey, "obsolete-identifier");
    primary.sessionStorage.setItem(attributionKey, "obsolete-attribution");
    trackPublicEvent("PAGE_VIEW", {source:"before"});
    assert.equal(requests.length,0);
    assert.equal(localStorage.getItem(visitorKey),null);
    expectClear(primary.sessionStorage);
  }
  const old = { necessary:true, analytics:false, marketing:false, version:"2026-05-17", acceptedAt:"2026-08-03T00:00:00Z" };
  localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY,JSON.stringify(old));
  assert.equal(readCookieConsent()?.analytics,false);
  localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY,JSON.stringify({...old, analytics:true}));
  assert.equal(getConsentedPublicAnalyticsContext(), undefined);
  const primaryStop = observeCookieConsent(() => {});
  assert.equal(saveCookieConsent(false),true);
  trackPublicEvent("CTA_CLICK");
  assert.equal(requests.length,0);
  assert.equal(saveCookieConsent(true),true);
  assert.equal(requests.length,0,"no historical page view on acceptance");
  const browserCrypto = globalThis.crypto;
  for (const unavailable of [undefined, {}, { randomUUID() { throw new Error("blocked"); } }]) {
    setGlobal("crypto", unavailable);
    trackPublicEvent("SIGNUP_STARTED");
    assert.equal(getConsentedPublicAnalyticsContext(), undefined);
    assert.equal(requests.length, 0);
    assert.equal(localStorage.getItem(visitorKey), null);
    expectClear(primary.sessionStorage);
    assert.equal(readCookieConsent()?.analytics, true);
  }
  setGlobal("crypto", browserCrypto);
  trackPublicEvent("PAGE_VIEW");
  assert.equal(requests.length,1);
  assert.equal(requests[0].consentVersion, COOKIE_CONSENT_VERSION);
  assert.equal(requests[0].utmSource,"synthetic");
  assert.equal(requests[0].referrer, "https://referrer.example.test");
  const originalVisitor = localStorage.getItem(visitorKey);
  setGlobal("window",other);
  const otherStop = observeCookieConsent(() => {});
  const oldSession = getConsentedPublicAnalyticsContext();
  assert.ok(oldSession);
  setGlobal("window",primary);
  saveCookieConsent(false);
  assert.equal(localStorage.getItem(visitorKey),null);
  expectClear(primary.sessionStorage);
  trackPublicEvent("SIGNUP_VIEW");
  assert.equal(requests.length,1);
  setGlobal("window",other);
  other.dispatchEvent(Object.assign(new Event("storage"), {key:COOKIE_CONSENT_STORAGE_KEY}));
  expectClear(other.sessionStorage);

  setGlobal("window",primary);
  saveCookieConsent(true);
  setGlobal("window",other);
  const secondSession = getConsentedPublicAnalyticsContext();
  assert.ok(secondSession);
  assert.notEqual(secondSession.visitorId, originalVisitor);
  assert.notEqual(secondSession.sessionId, oldSession.sessionId);

  // The other tab sleeps through a second revoke/accept cycle. Access the
  // form directly before any pending storage or pageshow callbacks run.
  setGlobal("window",primary);
  saveCookieConsent(false);
  saveCookieConsent(true);
  const latest = getConsentedPublicAnalyticsContext();
  assert.ok(latest);
  setGlobal("window",other);
  other.location.search = "";
  const resumed = getConsentedPublicAnalyticsContext();
  assert.ok(resumed);
  assert.equal(resumed.visitorId, latest.visitorId);
  assert.notEqual(resumed.sessionId, secondSession.sessionId);
  assert.equal(resumed.utmSource,undefined);
  other.navigator.doNotTrack = "1";
  trackPublicEvent("CTA_CLICK");
  assert.equal(requests.length,1);
  assert.equal(localStorage.getItem(visitorKey),null);
  expectClear(other.sessionStorage);
  assert.equal(saveCookieConsent(true),true);
  assert.equal(readCookieConsent()?.analytics,false);
  assert.equal(localStorage.getItem("fleetum-language"),"en");
  assert.equal(primary.sessionStorage.getItem("synthetic-login"),"keep");
  otherStop();
  setGlobal("window",primary);
  primaryStop();

  Object.defineProperty(primary, "localStorage", { get() { throw new Error("storage denied"); } });
  assert.equal(readCookieConsent(),null);
  assert.equal(saveCookieConsent(true), false);
  assert.equal(readCookieConsent()?.analytics, false);
  assert.equal(getConsentedPublicAnalyticsContext(),undefined);
  trackPublicEvent("SIGNUP_STARTED");
  assert.equal(requests.length,1);
});
