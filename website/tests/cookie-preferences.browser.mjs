import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "@playwright/test";

// Run after verify:website with: node --test website/tests/cookie-preferences.browser.mjs
const origin = "https://fleetum.test";
const output = new URL("../out/", import.meta.url);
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

  for (const width of [1440, 390]) {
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
      await banner.getByRole("button", { name: "Rifiuta non necessari" }).click();
      await handle.waitFor();
      assert.equal((await preference()).analytics, false);
      await page.reload();
      // A real click at the center catches overlap with the home page scene index.
      await handle.click();
      const dialog = page.getByRole("dialog");
      const analytics = dialog.getByRole("checkbox", { name: /Analytics/ });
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
