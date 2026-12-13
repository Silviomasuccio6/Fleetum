"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  COOKIE_CONSENT_EVENT,
  PUBLIC_STATISTICS_ENABLED,
  COOKIE_CONSENT_STORAGE_KEY,
  synchronizePublicAnalyticsStorage,
  hasAnalyticsConsent,
  isDoNotTrackEnabled,
  readCookieChoice,
  saveCookieChoice,
} from "../lib/public-api";

import { animateCookieMagnet } from "./cookie-magnet";

export function CookiePreferences() {
  const [isReady, setIsReady] = useState(false);
  const [hasSavedPreferences, setHasSavedPreferences] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [dnt, setDnt] = useState(false);
  const [draftAnalytics, setDraftAnalytics] = useState(false);
  const [departing, setDeparting] = useState<"banner" | "dialog" | null>(null);
  const bannerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusAfterSave = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<"banner" | "trigger">("banner");

  useEffect(() => {
    function synchronize(resetDraft = false) {
      const choice = readCookieChoice();
      const allowed = hasAnalyticsConsent();
      synchronizePublicAnalyticsStorage();
      setAnalytics(allowed);
      setDnt(isDoNotTrackEnabled());
      setHasSavedPreferences(choice !== null);
      if (resetDraft) setDraftAnalytics(allowed);
      setIsReady(true);
      window.dispatchEvent(new Event(COOKIE_CONSENT_EVENT));
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === COOKIE_CONSENT_STORAGE_KEY) synchronize(true);
    }
    function onResume() {
      if (document.visibilityState === "visible") synchronize(true);
    }
    queueMicrotask(() => synchronize());
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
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
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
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
    const effectiveChoice = saveCookieChoice(nextAnalytics);
    focusAfterSave.current = true;
    returnFocusRef.current = "trigger";
    if (clickDetail > 0 && typeof Element.prototype.animate === "function" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDeparting(isCustomizing ? "dialog" : "banner");
    }
    setAnalytics(effectiveChoice);
    setHasSavedPreferences(true);
    setIsCustomizing(false);
  }

  if (!isReady) return null;
  const statisticsUnavailable = !PUBLIC_STATISTICS_ENABLED || dnt;
  const disabledReason = dnt ? "Il tuo browser richiede di non essere tracciato." : "Le statistiche sono sospese su questo sito.";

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
          <button type="button" className="cookie-banner-dismiss"
            aria-label="Chiudi e usa solo i necessari" onClick={(event) => save(false, event.detail)}>
            <span aria-hidden="true">×</span>
          </button>
          <div>
            <strong>Le tue preferenze cookie</strong>
            <p>
              {statisticsUnavailable ? disabledReason
                : "Usiamo strumenti necessari al funzionamento del sito. Puoi scegliere se attivare anche le statistiche di Fleetum."}
            </p>
            <a href="/cookie">Leggi la Cookie Policy</a>
          </div>
          <div className="cookie-actions">
            <button type="button" onClick={(event) => save(false, event.detail)}>
              Rifiuta non necessari
            </button>
            <button
              disabled={statisticsUnavailable}
              type="button"
              onClick={(event) => save(true, event.detail)}
            >
              Accetta statistiche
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
            <button type="button" className="cookie-banner-dismiss" aria-label="Chiudi le preferenze senza salvare"
              onClick={() => setIsCustomizing(false)}><span aria-hidden="true">×</span></button>
            <span>Preferenze privacy</span>
            <h2 id="cookie-dialog-title">Scegli quali categorie autorizzare.</h2>
            <p id="cookie-dialog-description">
              Con il tuo permesso Fleetum misura le visite con identificatori
              pseudonimi. Puoi cambiare la scelta in qualsiasi momento
              dalla linguetta con il biscotto.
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
                  <strong>Statistiche</strong>
                  <small>
                    {statisticsUnavailable ? disabledReason : "Visite alle pagine e utilizzo dei moduli."}
                  </small>
                </span>
                <input
                  type="checkbox"
                  disabled={statisticsUnavailable}
                  checked={draftAnalytics && !statisticsUnavailable}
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
