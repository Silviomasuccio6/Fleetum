import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, expect } from "@playwright/test";

// Run after verify:website with: node --test website/tests/cookie-preferences.browser.mjs
const origin = "https://fleetum.test";
const output = process.env.FLEETUM_TEST_WEBSITE_EXPORT
  ? new URL(process.env.FLEETUM_TEST_WEBSITE_EXPORT, "file:///")
  : new URL("../out/", import.meta.url);
const storageKey = "fleetum-cookie-preferences-v1";
const mediaTypes = {
  js: "text/javascript", css: "text/css", html: "text/html",
  webp: "image/webp", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2",
};

async function serveExport(route) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || request.method() !== "GET") return route.abort();
  const pathname = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
  const file = new URL("." + pathname, output);
  if (!file.href.startsWith(output.href)) return route.abort();
  try {
    const body = await readFile(file);
    await route.fulfill({ body, contentType: mediaTypes[pathname.split(".").at(-1)] });
  } catch {
    await route.fulfill({ status: 404, body: "" });
  }
}

test("the public cookie handle works after decline, reload and later consent changes", async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  t.after(() => browser.close());

  for (const width of [1440, 390, 320]) {
    await t.test(`viewport ${width}`, async (t) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
      t.after(() => context.close());
      await context.route("**/*", serveExport);
      const page = await context.newPage();
      await page.goto(origin);
      const handle = page.getByRole("button", { name: "Preferenze cookie", exact: true });
      const banner = page.getByRole("region", { name: "Preferenze cookie" });
      const preference = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey);

      await banner.waitFor();
      assert.equal(await preference(), null);
      const accept = banner.getByRole("button", { name: "Accetta statistiche" });
      const decline = banner.getByRole("button", { name: "Rifiuta non necessari" });
      const appearance = (button) => button.evaluate((element) => {
        const { backgroundColor, color, fontWeight, fontSize, border, height } = getComputedStyle(element);
        return { backgroundColor, color, fontWeight, fontSize, border, height };
      });
      assert.deepEqual(await appearance(accept), await appearance(decline));
      assert.ok(await banner.evaluate((element) => element.scrollWidth <= element.clientWidth));
      await banner.getByRole("button", { name: "Rifiuta non necessari" }).click();
      await handle.waitFor();
      assert.equal((await preference()).analytics, false);
      await page.reload();
      // A real click at the center catches overlap with the home page scene index.
      await handle.click();
      const dialog = page.getByRole("dialog");
      const analytics = dialog.getByRole("checkbox", { name: /Statistiche/ });
      assert.equal(await analytics.isChecked(), false);
      await analytics.check();
      await dialog.getByRole("button", { name: "Salva preferenze" }).click();
      assert.equal((await preference()).analytics, true);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await handle.focus();
      await page.keyboard.press("Enter");
      await analytics.uncheck();
      await dialog.getByRole("button", { name: "Salva preferenze" }).click();
      assert.equal((await preference()).analytics, false);
      assert.equal((await preference()).marketing, false);
      assert.ok(await handle.evaluate((button) => button === document.activeElement));
    });
  }
});

const visitorKey = "fleetum-public-visitor-v1";
const sessionKey = "fleetum-public-session-v1";
const campaignKey = "fleetum-public-attribution-v1";
const snapshot = (page) => page.evaluate(([visitor, session, campaign]) => ({
  visitor: localStorage.getItem(visitor),
  session: sessionStorage.getItem(session),
  campaign: sessionStorage.getItem(campaign),
  locale: localStorage.getItem("test-essential-locale"),
}), [visitorKey, sessionKey, campaignKey]);
const handle = (page) => page.getByRole("button", { name: "Preferenze cookie", exact: true });
const banner = (page) => page.getByRole("region", { name: "Preferenze cookie" });
const statistics = (page) => page.getByRole("checkbox", { name: /Statistiche/ });

async function consentFixture(t) {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
  const events = [];
  await context.route("**/*", serveExport);
  await context.route("**/public/analytics/event", async (route) => {
    if (route.request().method() === "POST") events.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, headers: {
      "access-control-allow-origin": origin, "access-control-allow-credentials": "true",
      "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type",
    }, body: "{}" });
  });
  return { context, events };
}

async function checkDemoRetry(t, mode) {
  const { context, events } = await consentFixture(t);
  await context.addInitScript((mode) => {
    if (mode === "no crypto") Object.defineProperty(window, "crypto", { value: undefined });
    else Object.defineProperty(crypto, "randomUUID", { value: undefined });
  }, mode);
  const submissions = [];
  await context.route("**/public/demo-request", async (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type, x-idempotency-key",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    submissions.push({ key: request.headers()["x-idempotency-key"], body: request.postDataJSON() });
    if (mode === "version conflict" && submissions.length === 2) {
      return route.fulfill({ status: 409, headers, json: { error: "IDEMPOTENCY_KEY_REUSED" } });
    }
    const ok = submissions.length === 2;
    await route.fulfill({ status: ok ? 202 : 503, headers, json: { ok } });
  });
  const page = await context.newPage();
  await page.goto(origin + "/demo/?plan=pro&utm_source=fixture");
  await banner(page).getByRole("button", { name: "Accetta statistiche" }).click();
  await handle(page).waitFor();
  await page.locator("#name").fill("Operatore QA");
  await page.locator("#email").fill("demo@example.test");
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  await page.locator("#company").fill("Noleggio QA");
  await page.locator('input[name="privacy"]').check();
  const submit = page.getByRole("button", { name: "Invia richiesta", exact: true });
  await submit.click();
  await expect(page.getByText(/Non è stato possibile confermare/)).toBeVisible();
  await submit.click();
  if (mode === "version conflict") {
    await expect(page.getByText(/Una richiesta precedente potrebbe/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Richiesta ricevuta" })).toHaveCount(0);
    await expect(page.locator("#company")).toHaveValue("Noleggio QA");
  } else {
    await expect(page.getByRole("heading", { name: "Richiesta ricevuta" })).toBeVisible();
  }
  assert.equal(submissions.length, 2);
  assert.match(submissions[0].key, /^[A-Za-z0-9._:-]{8,128}$/);
  assert.deepEqual(submissions[1], submissions[0]);
  assert.equal(submissions[0].body.consentAnalytics, false);
  assert.equal(submissions[0].body.visitorId, undefined);
  assert.equal(submissions[0].body.sessionId, undefined);
  assert.equal(events.length, 0);
  assert.deepEqual(await snapshot(page), { visitor: null, session: null, campaign: null, locale: null });
}

test("demo retries with one key and no analytics when UUID generation is unavailable", async (t) => {
  for (const mode of ["no randomUUID", "no crypto", "version conflict"]) {
    await t.test(mode, (t) => checkDemoRetry(t, mode));
  }
});

test("closing uses only necessary storage; consent and withdrawal cover all open tabs", async (t) => {
  const { context, events } = await consentFixture(t);
  const a = await context.newPage();
  const b = await context.newPage();
  await b.addInitScript(() => Object.defineProperty(navigator, "sendBeacon", {
    value() { throw new Error("beacon blocked by test browser"); }
  }));
  await a.goto(origin + "/demo/?utm_campaign=fixture");
  await b.goto(origin + "/prezzi/?utm_campaign=fixture");
  await banner(b).waitFor();
  await banner(a).getByRole("button", { name: "Chiudi e usa solo i necessari" }).focus();
  await a.keyboard.press("Enter");
  await handle(b).waitFor();
  await a.evaluate(() => localStorage.setItem("test-essential-locale", "it"));
  const off = { visitor: null, session: null, campaign: null, locale: "it" };
  assert.deepEqual(await snapshot(a), off);
  assert.deepEqual(await snapshot(b), off);
  assert.equal(events.length, 0);

  await handle(a).click();
  await statistics(a).check();
  await a.getByRole("button", { name: "Salva preferenze" }).click();
  await b.waitForFunction((key) => !!sessionStorage.getItem(key), sessionKey);
  const initial = await snapshot(b);
  assert.ok(initial.visitor && initial.session && initial.campaign);
  await expect.poll(() => events.some(event => event.path.startsWith("/prezzi"))).toBe(true);
  assert.ok(events.every(event => event.consentVersion === "2026-12-18"));
  await handle(b).click();
  assert.equal(await statistics(b).isChecked(), true);
  await statistics(b).uncheck();
  await b.getByRole("button", { name: "Chiudi le preferenze senza salvare" }).click();
  await handle(b).click();
  assert.equal(await statistics(b).isChecked(), true);
  await b.keyboard.press("Escape");
  assert.ok(await handle(b).evaluate((element) => document.activeElement === element));
  assert.deepEqual(await snapshot(b), initial);

  await handle(a).click();
  await statistics(a).uncheck();
  await a.getByRole("button", { name: "Salva preferenze" }).click();
  await b.waitForFunction((key) => !sessionStorage.getItem(key), sessionKey);
  const afterWithdrawal = events.length;
  assert.deepEqual(await snapshot(a), off);
  assert.deepEqual(await snapshot(b), off);
  await a.goto(origin + "/demo/");
  await b.goto(origin + "/prezzi/");
  await handle(a).waitFor();
  await handle(b).waitFor();
  assert.equal(events.length, afterWithdrawal);

  await handle(a).click();
  await statistics(a).check();
  await a.getByRole("button", { name: "Salva preferenze" }).click();
  await b.waitForFunction((key) => !!sessionStorage.getItem(key), sessionKey);
  // Model a resumed tab holding an old session even though consent has since been re-granted.
  await b.evaluate(([session, campaign, old]) => {
    sessionStorage.setItem(session, old.session);
    sessionStorage.setItem(campaign, old.campaign);
  }, [sessionKey, campaignKey, initial]);
  await b.bringToFront();
  await b.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await b.waitForFunction((key) => sessionStorage.getItem(key) === null, sessionKey);
  await b.reload();
  await b.waitForFunction(([key, old]) => !!sessionStorage.getItem(key) && sessionStorage.getItem(key) !== old, [sessionKey, initial.session]);
  const renewed = await snapshot(b);
  assert.ok(renewed.visitor && renewed.session);
  assert.notEqual(renewed.visitor, initial.visitor);
  assert.notEqual(JSON.parse(renewed.session).sessionId, JSON.parse(initial.session).sessionId);
  assert.equal(renewed.campaign, null);
  assert.equal(renewed.locale, "it");
});

test("legacy refusals persist; corrupt or old grants, blocked storage and DNT fail closed", async (t) => {
  for (const scenario of ["expired", "future", "old-refusal", "old-grant", "malformed", "bad-type", "blocked", "dnt"]) {
    await t.test(scenario, async (t) => {
      const { context, events } = await consentFixture(t);
      await context.addInitScript(([mode, preference, visitor, session, campaign]) => {
        localStorage.setItem("test-essential-locale", "it");
        if (mode === "blocked") {
          Object.defineProperty(window, "localStorage", { get() { throw new Error("storage blocked"); } });
          return;
        }
        localStorage.setItem(visitor, "synthetic-legacy-visitor");
        sessionStorage.setItem(session, "synthetic-legacy-session");
        sessionStorage.setItem(campaign, '{"utmCampaign":"old"}');
        if (mode === "dnt") Object.defineProperty(navigator, "doNotTrack", { value: "1" });
        if (mode === "expired" || mode === "future") localStorage.setItem(preference, JSON.stringify({
          necessary: true, analytics: true, marketing: false, version: "2026-12-18",
          updatedAt: new Date(Date.now() + (mode === "expired" ? -181 : 1) * 86_400_000).toISOString(),
        }));
        if (mode === "old-refusal") localStorage.setItem(preference, '{"analytics":false}');
        if (mode === "old-grant") localStorage.setItem(preference, '{"analytics":true}');
        if (mode === "malformed") localStorage.setItem(preference, "{");
        if (mode === "bad-type") localStorage.setItem(preference, '{"analytics":"false"}');
      }, [scenario, storageKey, visitorKey, sessionKey, campaignKey]);
      const page = await context.newPage();
      await page.goto(origin + "/demo/?utm_source=fixture");
      if (["old-refusal", "expired", "future"].includes(scenario)) await handle(page).waitFor();
      else await banner(page).waitFor();
      if (scenario === "dnt") assert.equal(await banner(page).getByRole("button", { name: "Accetta statistiche" }).isDisabled(), true);
      if (scenario === "blocked") {
        await banner(page).getByRole("button", { name: "Accetta statistiche" }).click();
        await handle(page).click();
        assert.equal(await statistics(page).isChecked(), false);
      } else {
        assert.deepEqual(await snapshot(page), { visitor: null, session: null, campaign: null, locale: "it" });
      }
      assert.equal(events.length, 0);
    });
  }
});

// Run on a separate export built with NEXT_PUBLIC_FLEETUM_STATISTICS_ENABLED=false.
if (process.env.FLEETUM_TEST_STATISTICS_PAUSED === "1") {
  test("a paused build ignores existing grants and keeps the optional control disabled", async (t) => {
    const { context, events } = await consentFixture(t);
    await context.addInitScript(([key, visitor, session, campaign]) => {
      localStorage.setItem(key, JSON.stringify({
        version: "2026-12-18", necessary: true, analytics: true, marketing: false,
        updatedAt: new Date().toISOString(),
      }));
      localStorage.setItem(visitor, "previous-fixture-visitor");
      sessionStorage.setItem(session, "previous-fixture-session");
      sessionStorage.setItem(campaign, '{"utmCampaign":"old"}');
      localStorage.setItem("test-essential-locale", "it");
    }, [storageKey, visitorKey, sessionKey, campaignKey]);
    const page = await context.newPage();
    await page.goto(origin + "/demo/?utm_source=fixture");
    await handle(page).click();
    assert.equal(await statistics(page).isDisabled(), true);
    assert.equal(await statistics(page).isChecked(), false);
    await page.getByText("Le statistiche sono sospese su questo sito.").waitFor();
    assert.deepEqual(await snapshot(page), { visitor: null, session: null, campaign: null, locale: "it" });
    assert.equal(events.length, 0);
  });
}

test("all plans accept a contact independently from optional statistics", async (t) => {
  for (const [plan, choice] of [["starter", "decline"], ["pro", "grant"], ["enterprise", "dismiss"]]) {
    await t.test(plan, async (t) => {
      const { context, events } = await consentFixture(t);
      const requests = [];
      await context.route("**/public/demo-request", async (route) => {
        const headers = {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type, x-idempotency-key",
        };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        requests.push(route.request().postDataJSON());
        return route.fulfill({ status: 202, headers, json: { ok: true } });
      });
      const page = await context.newPage();
      await page.setViewportSize({ width: plan === "starter" ? 1440 : 390, height: 900 });
      await page.goto(origin + "/demo/?plan=" + plan + "&utm_source=synthetic");
      const action = choice === "decline" ? "Rifiuta non necessari"
        : choice === "dismiss" ? "Chiudi e usa solo i necessari" : "Accetta statistiche";
      await banner(page).getByRole("button", { name: action, exact: true }).click();
      await handle(page).waitFor();
      await page.locator("#name").fill("Operatore QA");
      await page.locator("#email").fill("demo@example.invalid");
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page.locator("#company").fill("Noleggio QA");
      const submit = page.getByRole("button", { name: "Invia richiesta", exact: true });
      await submit.click();
      assert.equal(requests.length, 0);
      await page.locator('input[name="privacy"]').check();
      await submit.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: "Richiesta ricevuta" })).toBeVisible();
      assert.equal(requests.length, 1);
      const request = requests[0];
      assert.ok(request.message.toLowerCase().includes("piano di interesse: " + plan));
      assert.equal(request.consentAnalytics, false);
      for (const key of ["visitorId", "sessionId", "utmSource", "referrer", "consentVersion"]) {
        assert.ok(!(key in request));
      }
      if (choice === "grant") {
        await expect.poll(() => events.filter(e => e.eventType === "DEMO_FORM_SUBMIT")).toEqual([{
          eventType: "DEMO_FORM_SUBMIT", path: "/demo", consentAnalytics: true, consentVersion: "2026-12-18"
        }]);
      } else {
        assert.equal(events.length, 0);
      }
    });
  }
});

test("saving the same statistics choice does not extend an existing visitor beyond 180 days", async (t) => {
  const { context, events } = await consentFixture(t);
  const page = await context.newPage();
  const day = 86_400_000;
  const start = Date.UTC(2026, 0, 1, 12);
  await page.clock.setFixedTime(start);
  await page.goto(origin + "/demo/");
  await banner(page).getByRole("button", { name: "Chiudi e usa solo i necessari" }).click();
  await handle(page).click();
  await statistics(page).check();
  const save = page.getByRole("button", { name: "Salva preferenze" });
  await save.click();
  const readStamp = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).updatedAt, storageKey);
  const stamp = await readStamp();
  assert.equal(stamp, new Date(start).toISOString());
  await expect.poll(() => events.length).toBeGreaterThan(0);
  const first = await snapshot(page);
  assert.ok(first.visitor);
  await page.clock.setFixedTime(start + 179 * day);
  await handle(page).click();
  assert.equal(await statistics(page).isChecked(), true);
  await save.click();
  assert.equal(await readStamp(), stamp);
  assert.equal((await snapshot(page)).visitor, first.visitor);

  const recorded = events.length;
  await page.clock.setFixedTime(start + 180 * day);
  await page.reload();
  await handle(page).click();
  assert.equal(await statistics(page).isChecked(), false);
  assert.deepEqual(await snapshot(page), { visitor: null, session: null, campaign: null, locale: null });
  assert.equal(events.length, recorded);
  await statistics(page).check();
  await save.click();
  await expect.poll(async () => (await snapshot(page)).visitor).toBeTruthy();
  assert.notEqual((await snapshot(page)).visitor, first.visitor);
  assert.equal(await readStamp(), new Date(start + 180 * day).toISOString());
});
