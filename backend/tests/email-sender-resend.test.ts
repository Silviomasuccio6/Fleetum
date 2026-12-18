import assert from "node:assert/strict";
import test from "node:test";

test("email sender delivers through the Resend SDK without Nodemailer", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; init?: RequestInit }> = [];

  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return new Response(JSON.stringify({ id: "resend_email_123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const { emailSender } = await import("../src/infrastructure/email/email-sender.js");
    const pending = emailSender.send({
      to: "customer@example.test",
      subject: "Fleetum test",
      text: "Email test",
      fromName: "Fleetum Test",
      idempotencyKey: "fleetum-email-queue:test-message",
      attachments: [{ filename: "contract.pdf", content: Buffer.from("pdf"), contentType: "application/pdf" }]
    });

    // Scheduled report dispatch starts this call while holding the tenant lock,
    // but releases that lock before awaiting the network response.
    assert.equal(requests.length, 1, "sender must initiate fetch before returning its Promise");
    const sent = await pending;
    assert.deepEqual(sent, { provider: "resend", id: "resend_email_123" });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.resend.com/emails");
    assert.equal(new Headers(requests[0].init?.headers).get("Idempotency-Key"), "fleetum-email-queue:test-message");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("malformed sender cannot reach the SDK and a permanent from rejection is safe to log", async () => {
  const { createEmailSender } = await import("../src/infrastructure/email/email-sender.js");
  let calls = 0;
  const make = (resendFrom: string) => createEmailSender({
    environment: "production", provider: "resend", resendApiKey: "synthetic", resendFrom
  }, () => ({ emails: { send: async () => {
    calls++;
    return { data: null, error: { name: "validation_error", message: "Invalid `from` field. synthetic@example.invalid" } };
  } } as any }));
  const message = { to: "qa@example.invalid", subject: "QA", text: "QA" };
  const safe = (e: any) => e.code === "EMAIL_SENDER_INVALID" && !e.message.includes("@");
  for (const bad of ["no-address", "Label <a@example.test> <b@example.test>", "a@example.test\r\nBcc: other@example.test"]) {
    await assert.rejects(make(bad).send(message), safe);
  }
  assert.equal(calls, 0);
  await assert.rejects(make("Fleetum <sender@example.test>").send(message), safe);
  assert.equal(calls, 1);
});
