import assert from "node:assert/strict";
import test from "node:test";
import { demoRequestHtml, platformAlertHtml } from "../src/infrastructure/email/operational-email.js";

const lead = { companyName: "Nord & Sud", fullName: "Referente QA", email: "qa@example.test", source: "example.test" };
const date = new Date("2026-12-10T09:00:00Z");
for (const plan of ["Starter", "Pro", "Enterprise", "Da valutare insieme"]) {
  test(`lead displays the selected plan: ${plan}`, () => {
    const html = demoRequestHtml({ ...lead, message: `Piano di interesse: ${plan}. Testo libero <b> & {{title}}.` }, date)!;
    assert.ok(html.includes(`>${plan}</p>`));
    assert.ok(html.includes("Testo libero &lt;b&gt; &amp; {{title}}."));
    assert.ok(html.includes("Nord &amp; Sud"));
    assert.doesNotMatch(html, />Telefono<|>Dimensione flotta<|Piano di interesse:/);
  });
}
test("a message without the structured prefix is kept in full", () => {
  const html = demoRequestHtml({ ...lead, message: "Prima riga\nSeconda riga" }, date)!;
  assert.ok(html.includes("Prima riga<br>Seconda riga"));
  assert.doesNotMatch(html, />Piano di interesse</);
});

test("platform notification preserves event context and escapes tenant and audit changes", () => {
  const html = platformAlertHtml({
    type: "PLATFORM_LICENSE_CHANGED", actor: "qa", sourceIp: "192.0.2.1",
    tenant: { name: "A & B", id: "fake" }, before: { plan: "Starter" }, after: { plan: "Pro" },
    details: "<img src=x>"
  }, date.toISOString())!;
  for (const value of ["A &amp; B (fake)", "PLATFORM_LICENSE_CHANGED", "2026-12-10 09:00:00 UTC",
    "&lt;img src=x&gt;", "Starter", "Pro", "192.0.2.1"]) assert.ok(html.includes(value));
  assert.doesNotMatch(html, /<img|<script/);
});
