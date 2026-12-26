import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

type TenantCookiePurpose = "access-cookie" | "refresh-cookie";
type CookiePurpose = TenantCookiePurpose | "platform-device-cookie";
const version = "fc1";
const tagLength = 16;

export const deriveAuthKey = (purpose: TenantCookiePurpose | "oauth-binding") =>
  Buffer.from(hkdfSync("sha256", env.JWT_SECRET, "fleetum:auth:v1", purpose, 32));

// Keep Platform material separate from tenant sessions and JWT signatures.
const cookieKey = (purpose: CookiePurpose) =>
  purpose === "platform-device-cookie"
    ? Buffer.from(hkdfSync("sha256", env.PLATFORM_JWT_SECRET, "fleetum:platform:v1", purpose, 32))
    : deriveAuthKey(purpose);

// Only for scheduling renewal in the QA client. Authorization always uses the
// validated token inside the cookie, never this header.
const expiryHint = (purpose: CookiePurpose, value: string) => {
  const payload = purpose === "access-cookie" ? jwt.decode(value) : null;
  const exp = payload && typeof payload === "object" ? payload.exp : undefined;
  return Buffer.from(JSON.stringify(Number.isSafeInteger(exp) ? { exp } : {})).toString("base64url");
};

export const protectSessionCookie = (purpose: CookiePurpose, value: string) => {
  const iv = randomBytes(12);
  const header = version + "." + expiryHint(purpose, value);
  const cipher = createCipheriv("aes-256-gcm", cookieKey(purpose), iv, { authTagLength: tagLength });
  cipher.setAAD(Buffer.from(purpose + ":" + header));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return [header, iv.toString("base64url"), data.toString("base64url")].join(".");
};

export const readSessionCookie = (purpose: CookiePurpose, value: string): string | undefined => {
  // The old wire formats still require the usual JWT or refresh-session checks.
  // Refresh always issues the new format, including for a legacy session.
  if (!value.startsWith(version + ".")) {
    // Existing devices still require the matching active, unexpired database entry and user agent.
    if (purpose === "platform-device-cookie") {
      return /^[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
    }
    const legacy = purpose === "access-cookie"
      ? /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/
      : /^[a-f0-9]{96}$/;
    return legacy.test(value) ? value : undefined;
  }
  const parts = value.split(".");
  if (parts.length !== 4) return undefined;
  const [, hint, nonce, body] = parts;
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(hint) || nonce.length !== 16) return undefined;
  const iv = Buffer.from(nonce, "base64url");
  const data = Buffer.from(body, "base64url");
  if (iv.length !== 12 || iv.toString("base64url") !== nonce ||
      data.length <= tagLength || data.toString("base64url") !== body) return undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", cookieKey(purpose), iv, { authTagLength: tagLength });
    decipher.setAAD(Buffer.from(purpose + ":" + version + "." + hint));
    decipher.setAuthTag(data.subarray(-tagLength));
    return Buffer.concat([decipher.update(data.subarray(0, -tagLength)), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
};
