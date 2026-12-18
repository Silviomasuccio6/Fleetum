"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { getPublicApiBaseUrl } from "../lib/public-api";
import { trackPublicEvent } from "../lib/public-analytics";
import { createDemoRequestKey } from "../lib/demo-request-key";
import { plans } from "../lib/site-data";

type FormErrors = Partial<
  Record<
    | "name"
    | "email"
    | "company"
    | "preferredDate"
    | "preferredTime"
    | "privacy",
    string
  >
>;

type SubmittedDemoRequest = {
  company: string;
  vehicles: string;
  plan: string;
  preferredDate: string;
  preferredTime: string;
};

function fieldValue(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

function focusFirstError(form: HTMLFormElement, errors: FormErrors) {
  const firstField = Object.keys(errors)[0];
  if (!firstField) return false;

  requestAnimationFrame(() => {
    const control = form.elements.namedItem(firstField);
    if (control instanceof HTMLElement) control.focus();
  });
  return true;
}

function subscribeToLocationChange(onStoreChange: () => void) {
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
}

function requestedPlanFromLocation() {
  return new URLSearchParams(window.location.search).get("plan") ?? "";
}

export function DemoForm({ initialPlan }: { initialPlan?: string }) {
  const normalizedInitialPlan = useMemo(
    () =>
      plans.find(
        (plan) => plan.name.toLowerCase() === initialPlan?.toLowerCase(),
      )?.name ?? "",
    [initialPlan],
  );
  const requestedPlan = useSyncExternalStore(
    subscribeToLocationChange,
    requestedPlanFromLocation,
    () => "",
  );
  const normalizedRequestedPlan = useMemo(
    () =>
      plans.find(
        (plan) => plan.code.toLowerCase() === requestedPlan,
      )?.name ?? "",
    [requestedPlan],
  );
  const isPlanContact = Boolean(normalizedInitialPlan || normalizedRequestedPlan);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const activePlan =
    selectedPlan !== null
      ? selectedPlan
      : normalizedInitialPlan || normalizedRequestedPlan;
  const [step, setStep] = useState<1 | 2>(1);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [submittedRequest, setSubmittedRequest] =
    useState<SubmittedDemoRequest | null>(null);
  const continueLabel = isPlanContact ? "Continua" : "Scegli giorno e percorso";
  const submitLabel = isPlanContact ? "Invia richiesta" : "Invia richiesta demo";
  const hasStarted = useRef(false);
  const submissionInFlight = useRef(false);
  const requestRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const stepTwoRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const today = useMemo(() => new Date().toISOString().split("T")[0], []);

  useEffect(() => {
    if (submitted) {
      successRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [submitted]);

  function trackStart() {
    if (hasStarted.current) return;
    hasStarted.current = true;
    trackPublicEvent("form_start", { form: "demo_progressive" });
  }

  function validateFirstStep(form: FormData) {
    const nextErrors: FormErrors = {};
    const email = fieldValue(form, "email");

    if (!fieldValue(form, "name")) {
      nextErrors.name = "Inserisci nome e cognome.";
    }
    if (!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)) {
      nextErrors.email = "Inserisci un indirizzo email valido.";
    }

    return nextErrors;
  }

  function validateSecondStep(form: FormData) {
    const nextErrors: FormErrors = {};
    if (!fieldValue(form, "company")) {
      nextErrors.company = "Inserisci il nome dell’azienda.";
    }
    const preferredDate = fieldValue(form, "preferredDate");
    const preferredTime = fieldValue(form, "preferredTime");
    if (!preferredDate && (!isPlanContact || preferredTime)) {
      nextErrors.preferredDate = "Scegli un giorno indicativo.";
    }
    if (!preferredTime && (!isPlanContact || preferredDate)) {
      nextErrors.preferredTime = "Scegli una fascia oraria.";
    }
    if (form.get("privacy") !== "accepted") {
      nextErrors.privacy = "Conferma di aver letto l’informativa privacy.";
    }
    return nextErrors;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) return;

    const currentForm = event.currentTarget;
    const form = new FormData(currentForm);

    if (step === 1) {
      const nextErrors = validateFirstStep(form);
      setErrors(nextErrors);
      if (focusFirstError(currentForm, nextErrors)) return;

      setStep(2);
      trackPublicEvent("form_step_complete", {
        form: "demo_progressive",
        step: 1,
      });
      window.setTimeout(() => {
        stepTwoRef.current?.focus({ preventScroll: true });
        stepTwoRef.current
          ?.closest("form")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 0);
      return;
    }

    const firstStepErrors = validateFirstStep(form);
    const firstStepIsInvalid = Object.keys(firstStepErrors).length > 0;
    const nextErrors = firstStepIsInvalid ? firstStepErrors : validateSecondStep(form);
    if (firstStepIsInvalid) setStep(1);
    setErrors(nextErrors);
    setSaveError("");
    if (focusFirstError(currentForm, nextErrors)) return;

    const submittedSummary: SubmittedDemoRequest = {
      company: fieldValue(form, "company"),
      vehicles: fieldValue(form, "vehicles"),
      plan: activePlan,
      preferredDate: fieldValue(form, "preferredDate"),
      preferredTime: fieldValue(form, "preferredTime"),
    };
    const goals = fieldValue(form, "goals");
    const { preferredDate, preferredTime } = submittedSummary;
    const message = [
      `Piano di interesse: ${submittedSummary.plan || "Da valutare insieme"}.`,
      preferredDate && preferredTime
        ? `Preferenza di contatto: ${preferredDate} alle ${preferredTime}.`
        : "",
      goals ? `Priorità operative: ${goals}` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 1200);
    const contact = {
      companyName: submittedSummary.company,
      fullName: fieldValue(form, "name"),
      email: fieldValue(form, "email"),
      phone: fieldValue(form, "phone") || undefined,
      fleetSize: submittedSummary.vehicles || undefined,
      message,
      source: window.location.hostname || "fleetum.it",
      websiteUrl: fieldValue(form, "websiteUrl"),
    };
    const request = { ...contact, consentAnalytics: false };
    submissionInFlight.current = true;
    setIsSubmitting(true);

    try {
      const requestFingerprint = JSON.stringify(contact);
      if (requestRef.current?.fingerprint !== requestFingerprint) {
        requestRef.current = { fingerprint: requestFingerprint, key: createDemoRequestKey() };
      }
      const response = await fetch(
        `${getPublicApiBaseUrl()}/public/demo-request`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Idempotency-Key": requestRef.current.key,
          },
          body: JSON.stringify(request),
        },
      );

      const result = await response.json().catch(() => null);
      if (response.status === 429) {
        setSaveError(
          "Hai effettuato troppe richieste. Attendi qualche minuto e riprova.",
        );
        return;
      }
      if (response.status === 409 && result?.error === "IDEMPOTENCY_KEY_REUSED") {
        setSaveError("Una richiesta precedente potrebbe essere già arrivata. Non inviarla di nuovo. Per una verifica scrivi a info@fleetum.it.");
        return;
      }
      if (response.status === 502 && result?.error === "DEMO_EMAIL_FAILED") {
        setSaveError(
          "La richiesta è registrata. La notifica non è partita. Puoi riprovare con gli stessi dati senza creare un doppione.",
        );
        return;
      }
      if (response.status !== 202 || result?.ok !== true) {
        setSaveError("Non è stato possibile confermare l’invio. Riprova tra poco.");
        return;
      }

      trackPublicEvent("form_submit");
      setSubmittedRequest(submittedSummary);
      setSubmitted(true);
      requestRef.current = null;
      currentForm.reset();
    } catch {
      setSaveError(
        "Connessione temporaneamente non disponibile. Riprova tra poco.",
      );
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div
        className="form-success"
        ref={successRef}
        role="status"
        aria-live="polite"
      >
        <h2>{isPlanContact ? "Richiesta ricevuta" : "La demo è stata richiesta."}</h2>
        {isPlanContact ? (
          <p>Silvio Masuccio ti risponderà all’indirizzo email che hai indicato.</p>
        ) : (
          <p>
            Hai scelto il {submittedRequest?.preferredDate} alle{" "}
            {submittedRequest?.preferredTime}. Silvio Masuccio ti contatterà
            per confermare l’appuntamento.
          </p>
        )}
        <div className="success-summary">
          <div>
            <span>Flotta</span>
            <strong>{submittedRequest?.vehicles ? `${submittedRequest.vehicles} veicoli` : "Non indicata"}</strong>
          </div>
          <div>
            <span>Piano</span>
            <strong>{submittedRequest?.plan || "Da valutare"}</strong>
          </div>
        </div>
        <button
          className="button button-ghost"
          type="button"
          onClick={() => {
            setSubmitted(false);
            setSubmittedRequest(null);
            setSelectedPlan(null);
            setStep(1);
            setErrors({});
            hasStarted.current = false;
            requestRef.current = null;
          }}
        >
          Prepara un’altra richiesta
        </button>
      </div>
    );
  }

  return (
    <form
      className="demo-form demo-form-progressive"
      noValidate
      onSubmit={submit}
      onFocus={trackStart}
    >
      <div className="form-progress" aria-label="Avanzamento richiesta">
        <div className={step === 1 ? "is-active" : "is-complete"}>
          <span>01</span>
          <strong>Contesto</strong>
        </div>
        <i />
        <div className={step === 2 ? "is-active" : ""}>
          <span>02</span>
          <strong>{isPlanContact ? "Preferenze" : "Agenda"}</strong>
        </div>
      </div>

      <div className="form-heading">
        <span>
          {isPlanContact ? "Richiesta di contatto" : "Richiesta demo"} · passaggio {step} di 2
        </span>
        <h2>
          {isPlanContact && activePlan
            ? `Informazioni sul piano ${activePlan}`
            : step === 1
              ? "Come possiamo ricontattarti?"
              : "Scegli quando approfondire."}
        </h2>
        {step === 1 ? (
          <p className="demo-privacy-intro">
            Silvio Masuccio usa i tuoi dati per rispondere alle domande sul piano o organizzare la demo.
            La richiesta non ti iscrive a comunicazioni promozionali. Per la privacy puoi scrivere a{" "}
            <a href="mailto:info@fleetum.it">info@fleetum.it</a>.{" "}
            <a href="/privacy#richieste-demo" target="_blank" rel="noopener noreferrer">
              Leggi l’informativa sulle richieste di informazioni e demo<span className="sr-only"> (si apre in una nuova scheda)</span>
            </a>.
          </p>
        ) : (
          <p>{isPlanContact
            ? "Indica per quale azienda chiedi informazioni. Giorno e orario sono facoltativi."
            : "Indica l’azienda e quando preferisci fare la demo."}</p>
        )}
      </div>

      <div className="form-step" hidden={step !== 1}>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="name">Nome e cognome *</label>
            <input
              id="name"
              name="name"
              type="text"
              autoComplete="name"
              aria-describedby={errors.name ? "name-error" : undefined}
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name && (
              <span className="field-error" id="name-error">
                {errors.name}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="email">Email di lavoro *</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              aria-describedby={errors.email ? "email-error" : undefined}
              aria-invalid={Boolean(errors.email)}
            />
            {errors.email && (
              <span className="field-error" id="email-error">
                {errors.email}
              </span>
            )}
          </div>

          <div className="field field-full">
            <label htmlFor="vehicles">Dimensione flotta (facoltativa)</label>
            <select
              id="vehicles"
              name="vehicles"
              defaultValue=""
            >
              <option value="">
                Non indicata
              </option>
              <option value="1-10">1–10 veicoli</option>
              <option value="11-30">11–30 veicoli</option>
              <option value="31-80">31–80 veicoli</option>
              <option value="80+">Più di 80 veicoli</option>
            </select>
          </div>
        </div>
      </div>

      <div
        className="form-step"
        hidden={step !== 2}
        ref={stepTwoRef}
        tabIndex={-1}
      >
        <div className="field-grid">
          <div className="field">
            <label htmlFor="company">Azienda *</label>
            <input
              id="company"
              name="company"
              type="text"
              autoComplete="organization"
              aria-describedby={errors.company ? "company-error" : undefined}
              aria-invalid={Boolean(errors.company)}
            />
            {errors.company && (
              <span className="field-error" id="company-error">
                {errors.company}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="plan">Piano di interesse</label>
            <select
              id="plan"
              name="plan"
              value={activePlan}
              onChange={(event) => setSelectedPlan(event.target.value)}
            >
              <option value="">Da valutare insieme</option>
              {plans.map((plan) => (
                <option key={plan.name} value={plan.name}>
                  {plan.name} — {plan.price} €/mese
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="preferredDate">
              Giorno preferito{!isPlanContact && " *"}
            </label>
            <input
              id="preferredDate"
              name="preferredDate"
              type="date"
              min={today}
              aria-describedby={
                errors.preferredDate ? "preferred-date-error" : undefined
              }
              aria-invalid={Boolean(errors.preferredDate)}
            />
            {errors.preferredDate && (
              <span className="field-error" id="preferred-date-error">
                {errors.preferredDate}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="preferredTime">
              Orario preferito{!isPlanContact && " *"}
            </label>
            <select
              id="preferredTime"
              name="preferredTime"
              defaultValue=""
              aria-describedby={
                errors.preferredTime ? "preferred-time-error" : undefined
              }
              aria-invalid={Boolean(errors.preferredTime)}
            >
              <option value="" disabled>
                Seleziona un orario
              </option>
              <option value="09:00">09:00</option>
              <option value="11:30">11:30</option>
              <option value="15:00">15:00</option>
              <option value="17:30">17:30</option>
            </select>
            {errors.preferredTime && (
              <span className="field-error" id="preferred-time-error">
                {errors.preferredTime}
              </span>
            )}
          </div>
        </div>

        <details className="form-optional">
          <summary>Aggiungi telefono o priorità operative (facoltativo)</summary>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="phone">Telefono</label>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
              />
            </div>
            <div className="field">
              <label htmlFor="goals">Cosa vuoi migliorare?</label>
              <textarea
                id="goals"
                name="goals"
                rows={3}
                placeholder="Booking, contratti, scadenze, multi-sede…"
              />
            </div>
          </div>
        </details>

        <div className="privacy-field">
          <label>
            <input
              type="checkbox"
              name="privacy"
              value="accepted"
              aria-describedby={errors.privacy ? "privacy-error" : undefined}
              aria-invalid={Boolean(errors.privacy)}
            />
            <span>
              Ho letto l’<a href="/privacy#richieste-demo" target="_blank" rel="noopener noreferrer">informativa privacy<span className="sr-only"> (si apre in una nuova scheda)</span></a>. *
            </span>
          </label>
          {errors.privacy && (
            <span className="field-error" id="privacy-error">
              {errors.privacy}
            </span>
          )}
        </div>
      </div>

      {saveError && (
        <p className="form-error-summary" role="alert">
          {saveError}
        </p>
      )}

      <div
        aria-hidden="true"
        hidden
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
        }}
      >
        <label htmlFor="websiteUrl">Sito web</label>
        <input
          id="websiteUrl"
          name="websiteUrl"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <div className="form-actions">
        {step === 2 && (
          <button
            className="button button-ghost"
            type="button"
            onClick={() => {
              setStep(1);
              setErrors({});
            }}
          >
            Indietro
          </button>
        )}
        <button
          className="button button-primary submit-button"
          type="submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? "Invio in corso…" : step === 1 ? continueLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}
