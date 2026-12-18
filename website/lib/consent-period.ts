// Product policy. Only grants expire. A refusal never becomes a grant or a new prompt.
export const COOKIE_CONSENT_VERSION = "2026-12-18";
const grantLifetime = 180 * 86_400_000;

export function currentAnalyticsGrant(value: unknown, now = Date.now()) {
  if (typeof value !== "string") return false;
  const acceptedAt = Date.parse(value);
  return Number.isFinite(acceptedAt) && acceptedAt <= now && now - acceptedAt < grantLifetime;
}
