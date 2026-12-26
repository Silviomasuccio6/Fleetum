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
  e instanceof DOMException || (e instanceof Error && /NotAllowed|Abort|cancelled/i.test(e.message))
    ? "Verifica annullata. Puoi riprovare o usare un altro metodo."
    : e instanceof Error
      ? e.message
      : "Operazione non riuscita.";
export async function assertion(mode: "login" | "conditional" | "verify", live = () => true) {
  const kit = await import("@simplewebauthn/browser");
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
  complete,
  error,
  disabled,
}: {
  complete: (result: SignedIn) => void;
  error: (text: string) => void;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const latest = useRef({ complete, error, disabled });
  latest.current = { complete, error, disabled };
  const turn = useRef(0);
  const start = async (auto: boolean, id: number) => {
    const live = () => turn.current === id && !latest.current.disabled;
    if (!live() || lock.current) return;
    if (!auto) {
      setBusy(true);
      latest.current.error("");
    }
    try {
      const data = await assertion(auto ? "conditional" : "login", live);
      if (!live() || lock.current) return;
      lock.current = true;
      const result = await post<SignedIn>("login", data);
      if (live()) latest.current.complete(result);
    } catch (e) {
      if (live() && !auto) latest.current.error(explain(e));
    } finally {
      if (turn.current === id) {
        setBusy(false);
        lock.current = false;
      }
    }
  };
  useEffect(() => {
    if (!supported() || disabled) return;
    const id = ++turn.current;
    void import("@simplewebauthn/browser")
      .then(async (kit) => {
        if ((await kit.browserSupportsWebAuthnAutofill()) && turn.current === id) await start(true, id);
      })
      .catch(() => undefined);
    return () => {
      ++turn.current;
      void import("@simplewebauthn/browser").then((m) => m.WebAuthnAbortService.cancelCeremony());
    };
  }, [disabled]);
  if (!supported()) return null;
  return (
    <button
      type="button"
      className="premium-login-social-btn f-key-login"
      disabled={busy || disabled}
      onClick={() => {
        if (!lock.current) void start(false, ++turn.current);
      }}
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
