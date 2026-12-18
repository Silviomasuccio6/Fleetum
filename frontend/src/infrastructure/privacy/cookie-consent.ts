import { COOKIE_CONSENT_VERSION, currentAnalyticsGrant } from "../../../../website/lib/consent-period";
import { statisticsEnabled } from "./statistics-config";

export type CookieConsent = {
  necessary: true;
  analytics: boolean;
  marketing: false;
  version: string;
  acceptedAt: string;
};

export { COOKIE_CONSENT_VERSION };
export const COOKIE_CONSENT_STORAGE_KEY = "fleetum_cookie_consent_v1";
export const COOKIE_CONSENT_EVENT = "fleetum-cookie-consent";
export const visitorKey = "fleetum_public_visitor";
export const sessionKey = "fleetum_public_session";
export const attributionKey = "fleetum_public_attribution";
export const sessionGrantKey = "fleetum_public_session_consent";

// If saving fails, keep this document on necessary storage only.
let temporaryRefusal: CookieConsent | null = null;

export const doNotTrackEnabled = () =>
  typeof window !== "undefined" &&
  (window.navigator?.doNotTrack === "1" || (typeof navigator !== "undefined" && navigator.doNotTrack === "1") ||
    (window as Window & { doNotTrack?: string }).doNotTrack === "1");

export const readCookieConsent = (): CookieConsent | null => {
  if (typeof window === "undefined") return null;
  if (temporaryRefusal) return temporaryRefusal;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.necessary !== true || typeof value.analytics !== "boolean" ||
        typeof value.marketing !== "boolean" || typeof value.version !== "string" ||
        typeof value.acceptedAt !== "string" || !Number.isFinite(Date.parse(value.acceptedAt))) return null;
    // Keep an earlier refusal. An old or unrecognized choice cannot enable statistics.
    return {
      necessary: true, marketing: false, acceptedAt: value.acceptedAt, version: value.version,
      analytics: value.version === COOKIE_CONSENT_VERSION && value.analytics && value.marketing === false && currentAnalyticsGrant(value.acceptedAt)
    };
  } catch {
    return null;
  }
};

export function clearAnalyticsSession() {
  for (const key of [sessionKey, attributionKey, sessionGrantKey]) {
    try { window.sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
  }
}

export function syncAnalyticsPreference() {
  const choice = readCookieConsent();
  if (typeof window === "undefined") return null;
  if (!choice?.analytics || !statisticsEnabled || doNotTrackEnabled()) {
    clearAnalyticsSession();
    try { window.localStorage.removeItem(visitorKey); } catch { /* Storage may be disabled. */ }
    return null;
  }
  try {
    // Suspended tabs may miss revocation followed by another grant. Check the
    // grant before each use, including a direct form submission on resumption.
    const visitorId = window.localStorage.getItem(visitorKey);
    if (!visitorId || window.sessionStorage.getItem(sessionGrantKey) !== visitorId) clearAnalyticsSession();
  } catch {
    return null;
  }
  return choice;
}

export function saveCookieConsent(requestAnalytics: boolean) {
  const previous = readCookieConsent();
  const analytics = requestAnalytics && statisticsEnabled && !doNotTrackEnabled();
  const choice: CookieConsent = {
    necessary: true, analytics, marketing: false, version: COOKIE_CONSENT_VERSION,
    acceptedAt: previous?.analytics && analytics ? previous.acceptedAt : new Date().toISOString()
  };
  if (analytics && !previous?.analytics) {
    // Retire identifiers left by a previous version, even if the banner is
    // the first component to run in this document.
    clearAnalyticsSession();
    try { window.localStorage.removeItem(visitorKey); } catch { /* Best effort. */ }
  }
  let persisted = true;
  try {
    window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(choice));
    temporaryRefusal = null;
  } catch {
    persisted = false;
    temporaryRefusal = { ...choice, analytics: false };
    try { window.localStorage.removeItem(COOKIE_CONSENT_STORAGE_KEY); } catch { /* Keep the in-memory refusal. */ }
  }
  syncAnalyticsPreference();
  window.dispatchEvent(new Event(COOKIE_CONSENT_EVENT));
  return persisted;
}

export function observeCookieConsent(refresh: () => void) {
  const sync = () => { syncAnalyticsPreference(); refresh(); };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === COOKIE_CONSENT_STORAGE_KEY) {
      temporaryRefusal = null;
      sync();
    }
  };
  const onVisible = () => { if (!document.hidden) sync(); };
  window.addEventListener(COOKIE_CONSENT_EVENT, sync);
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", sync);
  document.addEventListener("visibilitychange", onVisible);
  sync();
  return () => {
    window.removeEventListener(COOKIE_CONSENT_EVENT, sync);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", sync);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
