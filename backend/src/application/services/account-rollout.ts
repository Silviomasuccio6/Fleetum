import { createHash } from "node:crypto";
import { env } from "../../shared/config/env.js";
import type { Owner } from "./account-factors.js";

// This is an allow-list selector, never a proof of identity. Resolve the pair
// from the authenticated database record. No address or ID goes in the client.
export function accountBinding({ tenantId, userId }: Owner): string {
  return createHash("sha256")
    .update(JSON.stringify(["Fleetum-pilot-1", tenantId, userId]))
    .digest("hex");
}
export function localTrial(): boolean {
  return (
    env.NODE_ENV === "test" &&
    env.FLEETUM_ENVIRONMENT !== "production" &&
    process.env.ACCOUNT_SECURITY_PILOT === undefined
  );
}
export function mayEnroll(u: Owner): boolean {
  return localTrial() || process.env.ACCOUNT_SECURITY_PILOT === accountBinding(u);
}

// Only passkey enrollment can be expanded independently of the security pilot.
// The tenant policy and recent identity check still apply to every enrollment.
export function mayEnrollPasskey(u: Owner): boolean {
  return process.env.ACCOUNT_PASSKEY_ENROLLMENT === "all" || mayEnroll(u);
}
