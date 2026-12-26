import crypto from "node:crypto";
import { Request, Response } from "express";
import { protectSessionCookie, readSessionCookie } from "../../../shared/security/auth-protection.js";
import { env } from "../../../shared/config/env.js";

export const ACCESS_COOKIE_NAME = "fermi_access";
export const REFRESH_COOKIE_NAME = "fermi_refresh";
export const CSRF_COOKIE_NAME = "fermi_csrf";
const OAUTH_COOKIE_NAMES = {
  google: "fermi_oauth_google",
  apple: "fermi_oauth_apple"
} as const;

const isSecure = () => env.NODE_ENV === "production";
const sameSite: "lax" | "strict" = "lax";

const toCookieOptions = (overrides?: {
  httpOnly?: boolean;
  expiresAt?: string;
}) => ({
  httpOnly: overrides?.httpOnly ?? true,
  secure: isSecure(),
  sameSite,
  path: "/",
  ...(overrides?.expiresAt ? { expires: new Date(overrides.expiresAt) } : {})
});

export const setAccessCookie = (res: Response, token: string) => {
  res.cookie(ACCESS_COOKIE_NAME, protectSessionCookie("access-cookie", token), toCookieOptions());
};

export const setRefreshCookie = (res: Response, refreshToken: string, refreshExpiresAt: string) => {
  res.cookie(
    REFRESH_COOKIE_NAME,
    protectSessionCookie("refresh-cookie", refreshToken),
    toCookieOptions({ expiresAt: refreshExpiresAt })
  );
};

export const setCsrfCookie = (res: Response, csrfToken: string) => {
  res.cookie(CSRF_COOKIE_NAME, csrfToken, toCookieOptions({ httpOnly: false }));
};

export const clearAuthCookies = (res: Response) => {
  res.clearCookie(ACCESS_COOKIE_NAME, toCookieOptions());
  res.clearCookie(REFRESH_COOKIE_NAME, toCookieOptions());
  res.clearCookie(CSRF_COOKIE_NAME, toCookieOptions({ httpOnly: false }));
};

export const getOAuthCorrelationCookieName = (
  provider: keyof typeof OAUTH_COOKIE_NAMES,
  state: string
) => `${OAUTH_COOKIE_NAMES[provider]}_${crypto.createHash("sha256").update(state).digest("hex").slice(0, 20)}`;

type OAuthProvider = keyof typeof OAUTH_COOKIE_NAMES;

const secureOAuthCookie = (provider: OAuthProvider) => {
  // Apple's cross-site POST needs Secure even during local tests. Only Google's
  // explicit loopback HTTP callback may use a development cookie over HTTP.
  if (provider === "apple" || !["development", "test"].includes(env.NODE_ENV)) return true;
  try {
    const callback = new URL(env.GOOGLE_REDIRECT_URI);
    return callback.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(callback.hostname);
  } catch {
    return true;
  }
};

const oauthScope = (provider: OAuthProvider) => ({
  sameSite: provider === "apple" ? ("none" as const) : sameSite,
  path: "/api/auth/" + provider + "/callback"
});

export const setOAuthCorrelationCookie = (
  res: Response,
  provider: keyof typeof OAUTH_COOKIE_NAMES,
  state: string,
  browserBinding: string,
  expiresAt: Date
) => {
  res.cookie(
    getOAuthCorrelationCookieName(provider, state),
    browserBinding,
    { ...oauthScope(provider), httpOnly: true, secure: secureOAuthCookie(provider), expires: expiresAt }
  );
};

export const clearOAuthCorrelationCookie = (
  res: Response,
  provider: keyof typeof OAUTH_COOKIE_NAMES,
  state: string
) => {
  res.clearCookie(getOAuthCorrelationCookieName(provider, state), {
    ...oauthScope(provider), httpOnly: true, secure: secureOAuthCookie(provider)
  });
};

export const getOAuthCorrelationCookie = (
  req: Request,
  provider: keyof typeof OAUTH_COOKIE_NAMES,
  state: string
) => getCookieValue(req, getOAuthCorrelationCookieName(provider, state));

export const getCookieValue = (req: Request, name: string) => {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  const entries = raw.split(";").map((x) => x.trim());
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator <= 0) continue;
    const key = entry.slice(0, separator);
    if (key !== name) continue;
    let value: string;
    try {
      value = decodeURIComponent(entry.slice(separator + 1));
    } catch {
      return undefined;
    }
    if (name === ACCESS_COOKIE_NAME) return readSessionCookie("access-cookie", value);
    if (name === REFRESH_COOKIE_NAME) return readSessionCookie("refresh-cookie", value);
    return value;
  }
  return undefined;
};

export const issueCsrfToken = () => crypto.randomBytes(24).toString("base64url");
