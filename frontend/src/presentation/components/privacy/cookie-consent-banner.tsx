import { animateCookieMagnet } from "../../../../../website/components/cookie-magnet";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import {
  doNotTrackEnabled, observeCookieConsent, readCookieConsent, saveCookieConsent
} from "../../../infrastructure/privacy/cookie-consent";
import { clearLastPublicPage } from "../../../application/usecases/public-analytics-usecases";
import { statisticsEnabled } from "../../../infrastructure/privacy/statistics-config";
import { useFleetumLanguage } from "../../i18n/fleetum-language";
import { getPublicHomeHref } from "../../routes/public-home";

// No browser focus or animation is needed while prerendering the public routes.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const messages = {
  it: {
    title: "Preferenze cookie Fleetum", heading: "Cookie e statistiche", preferences: "Preferenze cookie",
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
    title: "Fleetum cookie preferences", heading: "Cookies and statistics", preferences: "Cookie preferences",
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

export type OpenCookiePreferences = (returnTo: HTMLButtonElement | null) => void;
type CookieConsentProps = {
  inlineNotice?: boolean;
  footer?: boolean;
  profileOpener?: Ref<OpenCookiePreferences>;
};

export const CookieConsentBanner = ({ inlineNotice = false, footer, profileOpener }: CookieConsentProps = {}) => {
  const floating = !footer && !profileOpener;
  const { language } = useFleetumLanguage();
  const t = messages[language];
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [departing, setDeparting] = useState<false | "inline" | "floating">(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const profileButton = useRef<HTMLButtonElement | null>(null);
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

  useBrowserLayoutEffect(() => {
    if (expanded) closeButton.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      (profileButton.current ?? trigger.current ?? firstOption.current)?.focus({ preventScroll: true });
      profileButton.current = null;
      restoreFocus.current = false;
    }
  }, [expanded, saved]);

  useBrowserLayoutEffect(() => {
    if (!departing || !panel.current || !trigger.current) return;
    const source = panel.current;
    source.inert = true;
    const stopAnimation = animateCookieMagnet(source, trigger.current, () => setDeparting(false));
    return () => {
      stopAnimation();
      source.inert = false;
    };
  }, [departing]);

  const open = () => {
    setDeparting(false);
    setAnalytics(!dnt && Boolean(readCookieConsent()?.analytics));
    setExpanded(true);
  };

  useImperativeHandle(profileOpener, () => (returnTo) => {
    profileButton.current = returnTo;
    open();
  });

  const save = useCallback((next: boolean, clickDetail: number) => {
    setSaveFailed(!saveCookieConsent(next));
    restoreFocus.current = true;
    const animate = floating && clickDetail > 0 && typeof panel.current?.animate === "function" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Keep the original position during the animation, even after the choice is stored.
    setDeparting(animate ? (inlineNotice && !saved ? "inline" : "floating") : false);
    setExpanded(false);
  }, [floating, inlineNotice, saved]);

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
      {saved && !expanded && footer && (
        <button ref={trigger} type="button" className="mx-auto block p-3 text-sm underline"
          aria-haspopup="dialog" onClick={open}>{t.preferences}</button>
      )}
      {saved && !expanded && floating && (
        <button ref={trigger} type="button" className="fleetum-cookie-tab cookie-preferences-trigger" aria-label={t.reopen}
          title={t.reopen} aria-haspopup="dialog" onClick={open}>
          <span className="cookie-pebble" aria-hidden="true"><span className="cookie-biscuit">🍪</span></span>
        </button>
      )}
      {(!saved || expanded || departing) && (
        <section ref={panel} className="fleetum-cookie-banner" role="dialog" aria-label={t.title}
          data-inline={(inlineNotice && !saved) || departing === "inline" || undefined}
          aria-hidden={departing ? true : undefined}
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
