"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  COOKIE_CONSENT_EVENT,
  COOKIE_CONSENT_STORAGE_KEY,
} from "../lib/public-api";

import { animateCookieMagnet } from "./cookie-magnet";

type CookiePreferences = {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
};

export function CookiePreferences() {
  const [isReady, setIsReady] = useState(false);
  const [hasSavedPreferences, setHasSavedPreferences] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [draftAnalytics, setDraftAnalytics] = useState(false);
  const [departing, setDeparting] = useState<"banner" | "dialog" | null>(null);
  const bannerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusAfterSave = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<"banner" | "trigger">("banner");

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const stored = window.localStorage.getItem(
          COOKIE_CONSENT_STORAGE_KEY,
        );
        if (stored) {
          const parsed = JSON.parse(stored) as CookiePreferences;
          setAnalytics(Boolean(parsed.analytics));
          setHasSavedPreferences(true);
        }
      } catch {
        // A blocked storage API leaves optional cookies disabled.
      } finally {
        setIsReady(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!isCustomizing) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    queueMicrotask(() => dialogRef.current?.focus());

    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setIsCustomizing(false);
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown);
      document.body.style.overflow = previousOverflow;
      const returnFocusTarget = returnFocusRef.current;
      queueMicrotask(() => {
        const origin = document.querySelector<HTMLButtonElement>(
          `[data-cookie-return-focus="${returnFocusTarget}"]`,
        );
        const trigger = document.querySelector<HTMLButtonElement>(
          '[data-cookie-return-focus="trigger"]',
        );
        (origin ?? trigger)?.focus({ preventScroll: true });
      });
    };
  }, [isCustomizing]);

  useLayoutEffect(() => {
    if (focusAfterSave.current) {
      triggerRef.current?.focus({ preventScroll: true });
      focusAfterSave.current = false;
    }
    if (!departing) return;
    const panel = departing === "banner" ? bannerRef.current : dialogRef.current;
    if (panel && triggerRef.current) {
      return animateCookieMagnet(panel, triggerRef.current, () => setDeparting(null));
    }
  }, [departing, hasSavedPreferences, isCustomizing]);

  function openPreferences(source: "banner" | "trigger") {
    setDeparting(null);
    returnFocusRef.current = source;
    setDraftAnalytics(analytics);
    setIsCustomizing(true);
  }

  function save(nextAnalytics: boolean, clickDetail: number) {
    const preferences: CookiePreferences = {
      necessary: true,
      analytics: nextAnalytics,
      marketing: false,
      updatedAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem(
        COOKIE_CONSENT_STORAGE_KEY,
        JSON.stringify(preferences),
      );
    } catch {
      // Preferences still apply to this local in-memory session.
    }

    focusAfterSave.current = true;
    returnFocusRef.current = "trigger";
    if (clickDetail > 0 && typeof Element.prototype.animate === "function" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDeparting(isCustomizing ? "dialog" : "banner");
    }
    setAnalytics(nextAnalytics);
    setHasSavedPreferences(true);
    setIsCustomizing(false);
    window.dispatchEvent(
      new CustomEvent(COOKIE_CONSENT_EVENT, {
        detail: preferences,
      }),
    );
  }

  if (!isReady) return null;

  return (
    <>
      {((!hasSavedPreferences && !isCustomizing) || departing === "banner") && (
        <section
          ref={bannerRef}
          inert={departing === "banner"}
          aria-hidden={departing === "banner" || undefined}
          className="cookie-banner"
          aria-label="Preferenze cookie"
          aria-live="polite"
        >
          <div>
            <strong>Sei tu a scegliere cosa misurare.</strong>
            <p>
              I cookie necessari sono sempre attivi. Le statistiche Fleetum
              restano disattivate finché non le autorizzi. Non utilizziamo
              strumenti di marketing in questa fase.
            </p>
            <a href="/cookie">Leggi la Cookie Policy</a>
          </div>
          <div className="cookie-actions">
            <button type="button" onClick={(event) => save(false, event.detail)}>
              Rifiuta non necessari
            </button>
            <button
              className="cookie-accept"
              type="button"
              onClick={(event) => save(true, event.detail)}
            >
              Accetta Analytics
            </button>
            <button
              data-cookie-return-focus="banner"
              type="button"
              onClick={() => openPreferences("banner")}
            >
              Personalizza
            </button>
          </div>
        </section>
      )}

      {(isCustomizing || departing === "dialog") && (
        <div className="cookie-dialog-backdrop" inert={departing === "dialog"} aria-hidden={departing === "dialog" || undefined}>
          <section
            className="cookie-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-dialog-title"
            aria-describedby="cookie-dialog-description"
            ref={dialogRef}
            tabIndex={-1}
          >
            <span>Preferenze privacy</span>
            <h2 id="cookie-dialog-title">Scegli quali categorie autorizzare.</h2>
            <p id="cookie-dialog-description">
              Le statistiche first-party Fleetum vengono inviate solo dopo il
              consenso e usano identificatori pseudonimi. La scelta viene
              memorizzata in questo browser.
              {" "}<a href="/cookie">Leggi la Cookie Policy</a>
            </p>
            <div className="cookie-options">
              <label>
                <span>
                  <strong>Necessari</strong>
                  <small>Preferenze essenziali e sicurezza.</small>
                </span>
                <input type="checkbox" checked disabled />
              </label>
              <label>
                <span>
                  <strong>Analytics</strong>
                  <small>
                    Misurazione first-party pseudonima, solo dopo consenso.
                  </small>
                </span>
                <input
                  type="checkbox"
                  checked={draftAnalytics}
                  onChange={(event) => setDraftAnalytics(event.target.checked)}
                />
              </label>
              <label aria-disabled="true">
                <span>
                  <strong>Marketing</strong>
                  <small>Non utilizzato: nessun tracciamento marketing attivo.</small>
                </span>
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                />
              </label>
            </div>
            <div className="cookie-actions">
              <button type="button" onClick={() => setIsCustomizing(false)}>
                Annulla
              </button>
              <button
                className="cookie-accept"
                type="button"
                onClick={(event) => save(draftAnalytics, event.detail)}
              >
                Salva preferenze
              </button>
            </div>
          </section>
        </div>
      )}

      {hasSavedPreferences && !isCustomizing && (
        <button
          data-cookie-return-focus="trigger"
          ref={triggerRef}
          className="cookie-preferences-trigger"
          aria-label="Preferenze cookie"
          aria-haspopup="dialog"
          title="Preferenze cookie"
          type="button"
          onClick={() => openPreferences("trigger")}
        >
          <span className="cookie-pebble" aria-hidden="true"><span className="cookie-biscuit">🍪</span></span>
        </button>
      )}
    </>
  );
}
