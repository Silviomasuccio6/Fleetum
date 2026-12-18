import { COOKIE_CONSENT_VERSION, currentAnalyticsGrant } from "./consent-period";
export const COOKIE_CONSENT_STORAGE_KEY =
  "fleetum-cookie-preferences-v1";
export { COOKIE_CONSENT_VERSION } from "./consent-period";
export const PUBLIC_STATISTICS_ENABLED = process.env.NEXT_PUBLIC_FLEETUM_STATISTICS_ENABLED !== "false";
export const COOKIE_CONSENT_EVENT = "fleetum:consent-updated";

const visitorStorageKey = "fleetum-public-visitor-v1";
const sessionStorageKey = "fleetum-public-session-v1";
const attributionStorageKey = "fleetum-public-attribution-v1";
const trackingIdPattern = /^[a-zA-Z0-9._:-]{8,160}$/;

export type PublicAttribution = {
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
};

export type PublicAnalyticsContext = PublicAttribution & {
  consentVersion: typeof COOKIE_CONSENT_VERSION;
  visitorId: string;
  sessionId: string;
};

export function getPublicApiBaseUrl() {
  const configured =
    process.env.NEXT_PUBLIC_API_URL?.trim() ??
    "https://api.fleetum.it/api";
  return configured.replace(/\/+$/, "");
}

// A storage failure can only narrow the choice for the rest of this page.
let deniedInMemory = false;

export function readCookieChoice(): boolean | null {
  if (typeof window === "undefined") return null;
  if (deniedInMemory) return false;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    // Keep an earlier refusal. An unknown or malformed grant cannot enable tracking.
    if (saved?.analytics === false) return false;
    if (saved?.analytics === true && saved.version === COOKIE_CONSENT_VERSION &&
        saved.necessary === true && saved.marketing === false &&
        typeof saved.updatedAt === "string" && Number.isFinite(Date.parse(saved.updatedAt))) return currentAnalyticsGrant(saved.updatedAt);
  } catch {
    // A missing or unreadable preference leaves optional statistics off.
  }
  return null;
}

function clearTrackingKeys(area: "localStorage" | "sessionStorage", keys: string[]) {
  try {
    for (const key of keys) window[area].removeItem(key);
  } catch {
    // Storage can be unavailable in private or restricted browsing.
  }
}

export function clearPublicAnalyticsStorage() {
  clearTrackingKeys("localStorage", [visitorStorageKey]);
  clearTrackingKeys("sessionStorage", [sessionStorageKey, attributionStorageKey]);
}

function storedSession(visitorId: string | null): string | undefined {
  const raw = window.sessionStorage.getItem(sessionStorageKey);
  if (!raw || !visitorId) return undefined;
  try {
    const saved = JSON.parse(raw);
    if (saved?.visitorId === visitorId && typeof saved.sessionId === "string" && trackingIdPattern.test(saved.sessionId)) {
      return saved.sessionId;
    }
  } catch {
    // Older versions stored a plain session ID without its visitor.
  }
  return undefined;
}

export function synchronizePublicAnalyticsStorage() {
  if (!hasAnalyticsConsent()) {
    clearPublicAnalyticsStorage();
    return;
  }
  try {
    if (storedSession(window.localStorage.getItem(visitorStorageKey))) return;
  } catch {
    // A session that cannot be verified must not be reused.
  }
  clearTrackingKeys("sessionStorage", [sessionStorageKey, attributionStorageKey]);
}

export function saveCookieChoice(requested: boolean) {
  const analytics = requested && PUBLIC_STATISTICS_ENABLED && !isDoNotTrackEnabled();
  // Re-saving a valid grant must not extend the lifetime of the visitor ID.
  if (analytics && hasAnalyticsConsent()) return true;
  const choice = {
    version: COOKIE_CONSENT_VERSION, necessary: true, analytics,
    marketing: false, updatedAt: new Date().toISOString(),
  };
  clearPublicAnalyticsStorage();
  try {
    window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(choice));
    deniedInMemory = false;
  } catch {
    deniedInMemory = true;
    clearTrackingKeys("localStorage", [COOKIE_CONSENT_STORAGE_KEY]);
    clearPublicAnalyticsStorage();
  }
  window.dispatchEvent(new Event(COOKIE_CONSENT_EVENT));
  return hasAnalyticsConsent();
}

export function hasAnalyticsConsent() {
  return PUBLIC_STATISTICS_ENABLED && readCookieChoice() === true && !isDoNotTrackEnabled();
}

export function isDoNotTrackEnabled() {
  if (typeof navigator === "undefined") return false;
  return (
    navigator.doNotTrack === "1" ||
    (window as Window & { doNotTrack?: string }).doNotTrack === "1"
  );
}

function getOrCreateStorageId(
  storage: Storage,
  key: string,
) {
  const existing = storage.getItem(key);
  if (existing && trackingIdPattern.test(existing)) return existing;

  const created = crypto.randomUUID();
  storage.setItem(key, created);
  return created;
}

// A background tab may miss the revoke event and resume after a new consent.
// Tie its session to the currently consented visitor before reading any attribution.
function sessionForVisitor(visitorId: string) {
  const storage = window.sessionStorage;
  const existing = storedSession(visitorId);
  if (existing) return existing;
  storage.removeItem(attributionStorageKey);
  const sessionId = crypto.randomUUID();
  storage.setItem(sessionStorageKey, JSON.stringify({ visitorId, sessionId }));
  return sessionId;
}

function safeReferrer() {
  if (!document.referrer) return undefined;

  try {
    return new URL(document.referrer).origin;
  } catch {
    return undefined;
  }
}

const campaignFields = [
  ["utmSource", "utm_source", 120], ["utmMedium", "utm_medium", 120],
  ["utmCampaign", "utm_campaign", 160], ["utmContent", "utm_content", 160],
  ["utmTerm", "utm_term", 160],
] as const;

function readCampaign(valueFor: (key: string, param: string) => unknown) {
  const values: PublicAttribution = {};
  for (const [key, param, limit] of campaignFields) {
    const raw = valueFor(key, param);
    if (typeof raw === "string" && raw.trim()) values[key] = raw.trim().slice(0, limit);
  }
  return values;
}

function currentAttribution(): PublicAttribution {
  const url = new URL(window.location.href);
  const current = readCampaign((_key, param) => url.searchParams.get(param));
  const referrer = safeReferrer();
  if (Object.keys(current).length) {
    try {
      window.sessionStorage.setItem(attributionStorageKey, JSON.stringify(current));
    } catch {
      // The authorized values apply only to this request.
    }
    return { referrer, ...current };
  }
  try {
    const raw = window.sessionStorage.getItem(attributionStorageKey);
    const saved = raw ? JSON.parse(raw) : {};
    return { referrer, ...readCampaign(key => saved?.[key]) };
  } catch {
    return { referrer };
  }
}

export function getConsentedPublicAnalyticsContext():
  | PublicAnalyticsContext
  | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    if (!hasAnalyticsConsent() || typeof globalThis.crypto?.randomUUID !== "function") {
      clearPublicAnalyticsStorage();
      return undefined;
    }
    const visitorId = getOrCreateStorageId(window.localStorage, visitorStorageKey);
    const sessionId = sessionForVisitor(visitorId);
    return { consentVersion: COOKIE_CONSENT_VERSION, visitorId, sessionId, ...currentAttribution() };
  } catch {
    clearPublicAnalyticsStorage();
    return undefined;
  }
}
