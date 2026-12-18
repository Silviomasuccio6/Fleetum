import { getApiBaseUrl } from "../../infrastructure/api/api-base-url";
import {
  attributionKey, clearAnalyticsSession, COOKIE_CONSENT_VERSION, sessionGrantKey,
  sessionKey, syncAnalyticsPreference, visitorKey
} from "../../infrastructure/privacy/cookie-consent";

export type PublicAnalyticsEventType =
  | "PAGE_VIEW"
  | "CTA_CLICK"
  | "DEMO_FORM_VIEW"
  | "DEMO_FORM_SUBMIT"
  | "SIGNUP_VIEW"
  | "SIGNUP_STARTED"
  | "SIGNUP_COMPLETED"
  | "ONBOARDING_COMPANY_COMPLETED"
  | "STRIPE_CHECKOUT_STARTED"
  | "STRIPE_CHECKOUT_COMPLETED"
  | "STRIPE_CHECKOUT_FAILED"
  | "TRIAL_ACTIVATED"
  | "LOGIN_CLICK"
  | "PRICING_VIEW";

type Attribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
};

let lastPageViewFingerprint = "";
let lastPageViewAt = 0;

const trackingId = (storage: Storage, key: string) => {
  const existing = storage.getItem(key);
  if (existing) return existing;
  const fresh = crypto.randomUUID();
  storage.setItem(key, fresh);
  return fresh;
};

const currentAttribution = (): Attribution => {
  if (typeof window === "undefined") return {};
  const url = new URL(window.location.href);
  const current: Attribution = {
    utmSource: url.searchParams.get("utm_source") || undefined,
    utmMedium: url.searchParams.get("utm_medium") || undefined,
    utmCampaign: url.searchParams.get("utm_campaign") || undefined,
    utmContent: url.searchParams.get("utm_content") || undefined,
    utmTerm: url.searchParams.get("utm_term") || undefined
  };

  const hasCurrentAttribution = Object.values(current).some(Boolean);
  if (hasCurrentAttribution) {
    window.sessionStorage.setItem(attributionKey, JSON.stringify(current));
    return current;
  }

  try {
    const stored = window.sessionStorage.getItem(attributionKey);
    const value = stored ? JSON.parse(stored) : null;
    if (!value || typeof value !== "object") return {};
    for (const key of Object.keys(current) as (keyof Attribution)[]) {
      if (typeof value[key] === "string") current[key] = value[key];
    }
    return current;
  } catch {
    return {};
  }
};

const safeReferrer = () => {
  if (typeof document === "undefined" || !document.referrer) return undefined;
  try {
    return new URL(document.referrer).origin;
  } catch {
    return undefined;
  }
};

export const getConsentedPublicAnalyticsContext = () => {
  const choice = syncAnalyticsPreference();
  if (!choice) return undefined;
  try {
    if (typeof globalThis.crypto?.randomUUID !== "function") {
      clearAnalyticsSession();
      window.localStorage.removeItem(visitorKey);
      return undefined;
    }
    const visitorId = trackingId(window.localStorage, visitorKey);
    if (window.sessionStorage.getItem(sessionGrantKey) !== visitorId) {
      clearAnalyticsSession();
      window.sessionStorage.setItem(sessionGrantKey, visitorId);
    }
    return {
      visitorId, sessionId: trackingId(window.sessionStorage, sessionKey),
      consentVersion: COOKIE_CONSENT_VERSION, referrer: safeReferrer(), ...currentAttribution()
    };
  } catch {
    // Statistics are optional when Web Crypto or storage is unavailable.
    clearAnalyticsSession();
    try { window.localStorage.removeItem(visitorKey); } catch { /* Storage blocked. */ }
    return undefined;
  }
};

export function clearLastPublicPage() {
  lastPageViewFingerprint = "";
  lastPageViewAt = 0;
}

export const trackPublicEvent = (eventType: PublicAnalyticsEventType, metadata?: Record<string, unknown>) => {
  const context = getConsentedPublicAnalyticsContext();
  if (!context) { clearLastPublicPage(); return; }
  if (eventType === "PAGE_VIEW") {
    const fingerprint = window.location.pathname;
    const now = Date.now();
    if (fingerprint === lastPageViewFingerprint && now - lastPageViewAt < 1200) return;
    lastPageViewFingerprint = fingerprint;
    lastPageViewAt = now;
  }
  const payload = eventType === "DEMO_FORM_SUBMIT" ? {
    eventType, path: "/demo", consentAnalytics: true, consentVersion: context.consentVersion
  } : {
    eventType,
    path: window.location.pathname,
    ...context,
    consentAnalytics: true,
    metadata
  };

  const url = `${getApiBaseUrl()}/public/analytics/event`;
  const body = JSON.stringify(payload);

  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      if (navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))) return;
    } catch { /* The browser may reject the beacon; use the normal transport. */ }
  }

  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true
  }).catch(() => {
    // Analytics non deve mai bloccare navigazione o form pubblici.
  });
};
