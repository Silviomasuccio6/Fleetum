import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { httpClient } from "../../infrastructure/api/http-client";
import type { User } from "../../domain/entities/models";
import "./security.css";

export const api = "/auth/security";
export const supported = () =>
  typeof window !== "undefined" && window.isSecureContext && typeof PublicKeyCredential !== "undefined";
export type SignedIn = { user: User; mustEnroll?: boolean };
export const post = <T = void,>(path: string, data: object = {}) =>
  httpClient.post<T>(api + "/" + path, data);
export const explain = (e: unknown) =>
  e instanceof DOMException ||
  (e instanceof Error && (e.cause instanceof DOMException && ["NotAllowedError", "AbortError"].includes(e.cause.name)
    || /NotAllowed|Abort|cancelled/i.test(e.message)))
    ? "Verifica annullata. Puoi riprovare o usare un altro metodo."
    : e instanceof Error
      ? e.message
      : "Operazione non riuscita.";
export async function assertion(mode: "login" | "conditional" | "verify", live = () => true) {
  const kit = await import("@simplewebauthn/browser");
  if (!live()) throw new DOMException("cancelled", "AbortError");
  const optionsJSON = await post<Parameters<typeof kit.startAuthentication>[0]["optionsJSON"]>(
    mode === "verify" ? "verify/options" : "options",
    { mode },
  );
  if (!live()) throw new DOMException("cancelled", "AbortError");
  const response = await kit.startAuthentication({ optionsJSON, useBrowserAutofill: mode === "conditional" });
  if (!live()) throw new DOMException("cancelled", "AbortError");
  return { mode, response };
}
export function KeyLogin({
  manual,
  signIn,
  error,
  disabled,
}: {
  manual: boolean;
  signIn: (attempt: () => Promise<SignedIn>) => Promise<void>;
  error: (text: string) => void;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const latest = useRef({ signIn, error, disabled });
  latest.current = { signIn, error, disabled };
  useEffect(() => {
    if (!supported() || disabled) {
      setBusy(false);
      return;
    }
    let disposed = false;
    let turn = 0;
    let preparedAt = 0;
    let abort: (() => void) | undefined;

    const start = async (mode: "login" | "conditional") => {
      const id = ++turn;
      const live = () => !disposed && id === turn && !latest.current.disabled;
      try {
        const data = await assertion(mode, live);
        if (!live()) return;
        setBusy(false);
        await latest.current.signIn(() => post<SignedIn>("login", data));
      } catch (e) {
        // An unavailable suggestion must never prevent password or Google login.
        if (mode === "login" && live()) {
          setBusy(false);
          latest.current.error(explain(e));
        }
      }
    };
    // A ticket lasts five minutes. Refresh a stale suggestion on interaction,
    // without polling while the login page is open.
    const prepare = () => {
      if (disposed || document.hidden || Date.now() - preparedAt < 240_000) return;
      preparedAt = Date.now();
      void start("conditional");
    };
    void import("@simplewebauthn/browser")
      .then(async (kit) => {
        if (disposed) return;
        abort = () => kit.WebAuthnAbortService.cancelCeremony();
        if (busy) return start("login");
        if (!(await kit.browserSupportsWebAuthnAutofill()) || disposed) return;
        document.addEventListener("visibilitychange", prepare);
        document.addEventListener("focusin", prepare);
        prepare();
      })
      .catch((e) => {
        if (busy && !disposed) {
          setBusy(false);
          latest.current.error(explain(e));
        }
      });
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", prepare);
      document.removeEventListener("focusin", prepare);
      abort?.();
    };
  }, [disabled, busy]);

  if (!manual || !supported()) return null;
  return (
    <button
      type="button"
      className="premium-login-social-btn f-key-login"
      disabled={busy || disabled}
      onClick={() => { error(""); setBusy(true); }}
    >
      <KeyRound aria-hidden size={18} />
      {busy ? "Attendi il dispositivo…" : "Accedi con Passkey"}
    </button>
  );
}

export function Digits({
  value,
  change,
  id,
  failed = false,
}: {
  value: string;
  change: (s: string) => void;
  id: string;
  failed?: boolean;
}) {
  const [remaining, setRemaining] = useState(30 - (Math.floor(Date.now() / 1000) % 30));
  useEffect(() => {
    const t = setInterval(() => setRemaining(30 - (Math.floor(Date.now() / 1000) % 30)), 1000);
    return () => clearInterval(t);
  }, []);
  const [pos, setPos] = useState(0);
  return (
    <div className="f-digits">
      <label htmlFor={id}>Codice a sei cifre</label>
      <div className="f-cells">
        {Array.from({ length: 6 }, (_, i) => (
          <span aria-hidden="true" key={i} data-active={Math.min(pos, 5) === i}>
            {value[i]}
          </span>
        ))}
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          required
          aria-invalid={failed}
          value={value}
          onSelect={(e) => setPos(e.currentTarget.selectionStart ?? 0)}
          onPaste={(e) => {
            e.preventDefault();
            const n = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
            change(n);
            setPos(n.length);
          }}
          onChange={(e) => {
            const n = e.target.value.replace(/\D/g, "").slice(0, 6);
            change(n);
            setPos(n.length);
          }}
        />
      </div>
      <small aria-live="off">Nuovo codice tra {remaining} s</small>
    </div>
  );
}
export function FactorLogin({ complete, cancel }: { complete: (s: SignedIn) => void; cancel: () => void }) {
  const [recovery, toggle] = useState(false),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const ref = useRef(false);
  useEffect(() => {
    document.getElementById("login-code")?.focus();
  }, [recovery]);
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (ref.current || (!recovery && code.length !== 6)) return;
    setBusy(true);
    ref.current = true;
    setError("");
    try {
      complete(await post<SignedIn>("factor", { code }));
    } catch (err) {
      setCode("");
      setError(explain(err));
      document.getElementById("login-code")?.focus();
    } finally {
      ref.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (recovery || code.length !== 6) return;
    const timer = setTimeout(() => void send(), 220);
    return () => clearTimeout(timer);
  }, [code, recovery]);
  return (
    <form className="premium-login-form f-login-factor" onSubmit={send}>
      <p>
        {recovery
          ? "Inserisci uno degli otto codici salvati durante l’attivazione."
          : "Apri la tua app di autenticazione e inserisci il codice di Fleetum."}
      </p>
      {recovery ? (
        <label>
          Codice di recupero
          <input
            id="login-code"
            className="f-recovery"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            maxLength={64}
            required
          />
        </label>
      ) : (
        <Digits id="login-code" failed={!!error} value={code} change={setCode} />
      )}
      {error && (
        <p role="alert" className="premium-login-error">
          {error}
        </p>
      )}
      <button className="f-primary" type="submit" disabled={busy || (!recovery && code.length !== 6)}>
        {busy ? "Verifica in corso…" : "Verifica e accedi"}
      </button>
      <button
        type="button"
        className="premium-login-link"
        disabled={busy}
        onClick={() => {
          toggle(!recovery);
          setCode("");
          setError("");
        }}
      >
        {recovery ? "Usa l’app di autenticazione" : "Usa un codice di recupero"}
      </button>
      <button type="button" className="premium-login-link" disabled={busy} onClick={cancel}>
        Torna all’accesso
      </button>
    </form>
  );
}
