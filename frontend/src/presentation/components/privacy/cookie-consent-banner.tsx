import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  doNotTrackEnabled, observeCookieConsent, readCookieConsent, saveCookieConsent
} from "../../../infrastructure/privacy/cookie-consent";
import { clearLastPublicPage } from "../../../application/usecases/public-analytics-usecases";
import { statisticsEnabled } from "../../../infrastructure/privacy/statistics-config";
import { useFleetumLanguage } from "../../i18n/fleetum-language";
import { getPublicHomeHref } from "../../routes/public-home";

const messages = {
  it: {
    title: "Preferenze cookie Fleetum", heading: "Cookie e statistiche",
    detail: "Gli strumenti necessari consentono l’accesso e proteggono i moduli. Puoi scegliere se aiutarci a misurare l’uso di Fleetum.",
    policy: "Informativa cookie", accept: "Accetta statistiche", reject: "Rifiuta non necessari",
    customize: "Personalizza", close: "Chiudi preferenze", firstClose: "Chiudi e usa solo i necessari",
    statistics: "Statistiche facoltative", save: "Salva preferenze", reopen: "Riapri preferenze cookie",
    paused: "Le statistiche sono sospese. Sono attivi soltanto gli strumenti necessari.",
    dismiss: "Chiudi",
    dnt: "Do Not Track è attivo nel browser. Le statistiche sono disattivate.",
    unsaved: "Il browser non ha salvato la preferenza. In questa pagina le statistiche sono disattivate."
  },
  en: {
    title: "Fleetum cookie preferences", heading: "Cookies and statistics",
    detail: "Essential tools enable sign-in and protect forms. You can choose whether to help us measure how Fleetum is used.",
    policy: "Cookie policy", accept: "Accept statistics", reject: "Reject non-essential",
    customize: "Customize", close: "Close preferences", firstClose: "Close and use essential tools only",
    statistics: "Optional statistics", save: "Save preferences", reopen: "Reopen cookie preferences",
    paused: "Statistics are paused. Only essential tools are active.",
    dismiss: "Close",
    dnt: "Do Not Track is enabled in your browser. Statistics are switched off.",
    unsaved: "Your browser could not save the choice. Statistics are switched off on this page."
  }
};

export const CookieConsentBanner = () => {
  const { language } = useFleetumLanguage();
  const t = messages[language];
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [departing, setDeparting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstOption = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const lastSavedChoice = useRef<string | null>(null);
  const dnt = doNotTrackEnabled();

  useEffect(() => observeCookieConsent(() => {
    const choice = readCookieConsent();
    const enabled = statisticsEnabled && !doNotTrackEnabled() && Boolean(choice?.analytics);
    if (!enabled) clearLastPublicPage();
    const signature = choice ? `${choice.acceptedAt}:${enabled}` : null;
    // Keep an open editor in step with another tab, but preserve an unsaved
    // change when the user simply leaves and returns to this page.
    if (signature !== lastSavedChoice.current) {
      lastSavedChoice.current = signature;
      setAnalytics(enabled);
    }
    setSaved(Boolean(choice));
    setReady(true);
  }), []);

  useLayoutEffect(() => {
    if (expanded) closeButton.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      (trigger.current ?? firstOption.current)?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }
  }, [expanded, saved]);

  useLayoutEffect(() => {
    if (!departing || !panel.current || !trigger.current) return;
    const source = panel.current;
    source.inert = true;
    const target = trigger.current.getBoundingClientRect();
    const box = source.getBoundingClientRect();
    const dx = target.left + target.width / 2 - box.left - box.width / 2;
    const dy = target.top + target.height / 2 - box.top - box.height / 2;
    const animation = source.animate([
      { opacity: 1, transform: "none" },
      { offset: .35, opacity: .8, transform: `translate(${dx * .12}px,${dy * .15}px) scale(.5)`, borderRadius: "45px" },
      { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(${25 / box.width},${25 / box.height})`, borderRadius: "50%" }
    ], { duration: 330, easing: "cubic-bezier(.36,.04,.22,1)", fill: "both" });
    const finish = () => setDeparting(false);
    animation.onfinish = finish;
    window.addEventListener("resize", finish);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduced.addEventListener("change", finish);
    return () => {
      reduced.removeEventListener("change", finish);
      window.removeEventListener("resize", finish);
      source.inert = false;
      animation.onfinish = null;
      animation.cancel();
    };
  }, [departing]);

  const open = () => {
    setDeparting(false);
    setAnalytics(!dnt && Boolean(readCookieConsent()?.analytics));
    setExpanded(true);
  };

  const save = useCallback((next: boolean, clickDetail: number) => {
    setSaveFailed(!saveCookieConsent(next));
    restoreFocus.current = true;
    setDeparting(clickDetail > 0 && typeof panel.current?.animate === "function" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setExpanded(false);
  }, []);

  const close = useCallback((clickDetail: number) => {
    if (!saved) { save(false, clickDetail); return; }
    restoreFocus.current = true;
    setExpanded(false);
  }, [saved, save]);

  useEffect(() => {
    if (!expanded) return;
    // WebKit can move focus to the document after a pointer toggles a checkbox.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close(0);
      }
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [expanded, close]);

  if (!ready) return null;
  return (
    <div data-no-translate lang={language}>
      {saved && !expanded && (
        <button ref={trigger} type="button" className="fleetum-cookie-tab" aria-label={t.reopen}
          title={t.reopen} aria-haspopup="dialog" onClick={open}>
          <span aria-hidden="true">🍪</span>
        </button>
      )}
      {(!saved || expanded || departing) && (
        <section ref={panel} className="fleetum-cookie-banner" role="dialog" aria-label={t.title}
          aria-hidden={departing || undefined}
          onKeyDown={(event) => {
            if (event.key === "Escape") { event.preventDefault(); close(0); }
          }}>
          <button ref={closeButton} className="fleetum-cookie-close" type="button"
            aria-label={saved ? t.close : t.firstClose} onClick={(event) => close(event.detail)}>
            <span aria-hidden="true">×</span>
          </button>
          <div className="fleetum-cookie-copy">
            <h2>{t.heading}</h2>
            <p>{statisticsEnabled ? t.detail : t.paused} <a href={`${getPublicHomeHref()}cookie`} target="_blank" rel="noopener noreferrer">{t.policy}</a></p>
            {statisticsEnabled && dnt && <p>{t.dnt}</p>}
            {saveFailed && <p role="status">{t.unsaved}</p>}
          </div>
          {statisticsEnabled && expanded && <label className="fleetum-cookie-option">
            <input type="checkbox" checked={!dnt && analytics} disabled={dnt}
              onChange={(event) => setAnalytics(event.target.checked)} /> {t.statistics}
          </label>}
          <div className="fleetum-cookie-actions">
            {!statisticsEnabled ? (
              <button type="button" onClick={(event) => close(event.detail)}>{t.dismiss}</button>
            ) : expanded ? (
              <button type="button" onClick={(event) => save(analytics, event.detail)}>{t.save}</button>
            ) : <>
              <button type="button" onClick={(event) => save(false, event.detail)}>{t.reject}</button>
              <button type="button" disabled={dnt} onClick={(event) => save(true, event.detail)}>{t.accept}</button>
              <button ref={firstOption} type="button" onClick={open}>{t.customize}</button>
            </>}
          </div>
        </section>
      )}
    </div>
  );
};
