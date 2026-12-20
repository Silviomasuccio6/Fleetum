import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSigningCode, signingBlocker, pendingOtpUntil } from "../src/presentation/pages/contracts/signing-otp";

const start = Date.UTC(2026, 11, 20, 12);
const view = {
  status: "PENDING" as const, otpDelivery: "SENT", attemptsRemaining: 5, codeSendsRemaining: 4,
  expiresAt: new Date(start + 3600000).toISOString(),
  otpExpiresAt: new Date(start + 600000).toISOString()
};

test("a delayed delivery still refreshes five minutes later, bounded by code and link expiry", () => {
  const waiting = { ...view, otpDelivery: "PENDING" };
  assert.ok(pendingOtpUntil(waiting) > start + 300000);
  assert.equal(pendingOtpUntil(waiting), start + 600000);
  assert.equal(pendingOtpUntil({ ...waiting, expiresAt: new Date(start + 12000).toISOString() }), start + 12000);
  assert.equal(pendingOtpUntil(view), 0);
  assert.equal(pendingOtpUntil({ ...waiting, status: "SIGNED" }), 0);
  assert.ok(signingBlocker(waiting, true, "012345", true, start + 300000));
  assert.equal(signingBlocker(view, true, "012345", true, start + 300000), null);
});

test("mobile paste preserves leading zero and never signs a truncated longer number", () => {
  for (const raw of ["012345", "012 345", "012-345", " 012\u00a0345\n"]) {
    assert.equal(normalizeSigningCode(raw), "012345");
  }
  for (const raw of ["", "01234", "0123456"]) {
    assert.ok(signingBlocker(view, true, normalizeSigningCode(raw), true, start));
  }
});

test("code entry alone cannot authorize a signature", () => {
  assert.ok(signingBlocker(view, false, "012345", true, start));
  assert.match(signingBlocker(view, true, "012345", false, start)!, /casella/i);
  assert.ok(signingBlocker(null, true, "012345", true, start));
  for (const patch of [
    { otpDelivery: null }, { otpDelivery: "FAILED" }, { otpExpiresAt: null },
    { attemptsRemaining: 0 }, { expiresAt: new Date(start).toISOString() },
    { status: "REVOKED" as const }, { status: "SIGNED" as const }
  ]) assert.ok(signingBlocker({ ...view, ...patch }, true, "012345", true, start));
  assert.match(signingBlocker(view, true, "012345", true, start + 600000)!, /scaduto/i);
  assert.equal(signingBlocker({ ...view, codeSendsRemaining: 0 }, true, "012345", true, start), null);
});
