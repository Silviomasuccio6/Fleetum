import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { platformAdminUseCases as platform } from "../src/application/usecases/platform/platform-admin-usecases";
import { platformAuthStorage } from "../src/infrastructure/platform/platform-auth-storage";

const original = globalThis.fetch;
const confirmEmail = "qa@example.invalid";
const revision = "event-v2";
afterEach(() => {
  globalThis.fetch = original;
  platformAuthStorage.clear();
});

test("Platform reads a fresh invitation status and confirms the same revision and address", async () => {
  platformAuthStorage.set("synthetic-session");
  const calls: unknown[] = [];
  const status = { revision, state: "FAILED", canReissue: true, canRevoke: true, expiresAt: null };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "/platform-api/demo-leads/synthetic%2Flead/invite");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer synthetic-session");
    if (init?.method !== "POST") {
      assert.equal(init?.cache, "no-store");
      return Response.json(status);
    }
    const body = JSON.parse(String(init.body));
    calls.push(body);
    return body.operation === "REVOKE" ? Response.json({ revoked: true })
      : Response.json({ queued: true }, { status: 202 });
  };
  const id = "synthetic/lead";
  await platform.inviteCompanyOwner(id, confirmEmail);
  const current = await platform.inspectOwnerInvitation(id);
  assert.deepEqual(current, status);
  await platform.inviteCompanyOwner(id, confirmEmail, { operation: "REISSUE", revision: current.revision });
  await platform.inviteCompanyOwner(id, confirmEmail, { operation: "REVOKE", revision: "event-v3" });
  assert.deepEqual(calls, [
    { confirmEmail }, { confirmEmail, operation: "REISSUE", revision },
    { confirmEmail, operation: "REVOKE", revision: "event-v3" }
  ]);
});

test("An incomplete read, an ambiguous acknowledgement or a stale revision never confirms success", async () => {
  globalThis.fetch = async () => Response.json({});
  await assert.rejects(platform.inspectOwnerInvitation("test"));
  const manage = (operation: "REISSUE" | "REVOKE") =>
    platform.inviteCompanyOwner("test", confirmEmail, { operation, revision });
  globalThis.fetch = async () => Response.json({ queued: true });
  await assert.rejects(manage("REISSUE"));
  await assert.rejects(manage("REVOKE"));
  globalThis.fetch = async () => Response.json({ revoked: true }, { status: 202 });
  await assert.rejects(manage("REVOKE"));
  await assert.rejects(manage("REISSUE"));
  globalThis.fetch = async () => Response.json({ message: "Aggiorna" }, { status: 409 });
  await assert.rejects(manage("REISSUE"), { status: 409 });
});
