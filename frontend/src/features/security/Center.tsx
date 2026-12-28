import { useEffect, useId, useRef, useState, type ReactNode, type FormEvent } from "react";
import { ChevronRight, Eye, EyeOff, KeyRound, Laptop, Smartphone, X } from "lucide-react";
import { httpClient, HttpClientError } from "../../infrastructure/api/http-client";
import { useAuthStore } from "../../application/stores/auth-store";
import { authUseCases } from "../../application/usecases/auth-usecases";
import { api, assertion, Digits, explain, post, supported } from "./access";

type Key = { id: string; name: string; createdAt: string; lastUsedAt?: string };
type Session = {
  id: string;
  method: string;
  type: string;
  os: string;
  browser: string;
  current: boolean;
  authenticatedAt: string;
  lastSeenAt: string;
};
type Rule = {
  revision: number;
  requiredRoles: string[];
  strongAdmin: boolean;
  allowKeys: boolean;
  maxMinutes: number;
  idleMinutes: number;
};
type State = {
  keys: Key[];
  totp: boolean;
  admin: boolean;
  enrollment: boolean;
  canEnroll: boolean;
  canEnrollPasskey?: boolean;
  required: number;
  method: string;
  remaining: number;
  emailAlerts: boolean;
  credentialsAt?: string;
  events: { id: string; kind: string; createdAt: string; method?: string; readAt?: string }[];
  sessions: Session[];
  rules: Rule;
};
type Result = { logout?: boolean; codes?: string[]; secret?: string; uri?: string };
const method: Record<string, string> = {
  SOCIAL: "Accesso social",
  LEGACY: "Sessione precedente",
  TOTP: "App di autenticazione",
  PASSWORD: "Password",
  RECOVERY: "Codice di recupero",
  PASSKEY: "Passkey",
};
const date = (v?: string) =>
  v ? new Date(v).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" }) : "Mai";
const state = () => httpClient.get<State>(api);
const leave = () => {
  useAuthStore.getState().logout();
  window.location.assign("/login");
};
const titles: Record<string, string> = {
  "totp/start": "Configura l’app",
  "totp/finish": "Verifica il primo codice",
  "totp/renew": "Sostituisci i codici",
  "totp/disable": "Disattiva l’app",
  "passkey/register": "Aggiungi Passkey",
  "passkey/remove": "Rimuovi Passkey",
  "sessions/revoke": "Disconnetti dispositivo",
  "sessions/report": "Segnala e disconnetti",
  "sessions/others": "Disconnetti gli altri dispositivi",
  all: "Disconnetti tutti",
  policy: "Regole aziendali",
  "revoke-company": "Disconnetti tutta l’azienda",
  alerts: "Notifiche email",
  codes: "Salva i codici di recupero",
  password: "Modifica password",
};
const roles: Record<string, string> = {
  ADMIN: "Amministratore",
  MANAGER: "Manager",
  OPERATOR: "Operatore",
  VIEWER: "Sola lettura",
};
function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="f-sec f-dialog"
      aria-labelledby="security-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id="security-dialog-title">{title}</h2>
        <button aria-label="Chiudi" onClick={close}>
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function Check({ data, done }: { data: State; done: () => void }) {
  const fieldId = useId();
  const [visible, setVisible] = useState(false);
  const [busy, wait] = useState(false),
    [error, set] = useState("");
  const canUsePassword = data.enrollment || (data.required < 2 && (data.totp || data.required === 0));
  useEffect(() => {
    if (!visible) return;
    const hide = () => setVisible(false);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [visible]);
  const verify = async (form?: FormData) => {
    if (busy) return;
    setVisible(false);
    wait(true);
    set("");
    try {
      await post("verify", form ? Object.fromEntries(form) : await assertion("verify"));
      done();
    } catch (e) {
      // Keep joint password and TOTP failures indistinguishable.
      if (form && e instanceof HttpClientError && e.code === "FACTOR_INVALID") {
        set(data.totp
          ? "Identità non confermata. Controlla la password Fleetum e il codice dell’app."
          : "Identità non confermata. Controlla la password Fleetum o usa il recupero password.");
      } else set(explain(e));
    } finally {
      wait(false);
    }
  };
  return (
    <>
      <p id={fieldId + "-hint"}>
        {data.method === "SOCIAL" && canUsePassword
          ? "Usa la password del gestionale Fleetum anche se hai effettuato l’accesso con Google."
          : "Per proteggere il tuo account, conferma la tua identità prima di continuare."}
      </p>
      {data.keys.length > 0 && data.rules.allowKeys && supported() && (
        <button className="f-secondary" disabled={busy} onClick={() => void verify()}>
          <KeyRound size={17} />
          Conferma con Passkey
        </button>
      )}
      {canUsePassword && (
        <form method="post"
          onSubmit={(e) => {
            e.preventDefault();
            void verify(new FormData(e.currentTarget));
          }}
        >
          <div>
            <label htmlFor={fieldId}>Password Fleetum</label>
            <div className="f-confirm-password" onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setVisible(false);
            }}>
              <input id={fieldId} type={visible ? "text" : "password"} autoComplete="current-password"
                autoCapitalize="none" autoCorrect="off" spellCheck={false}
                aria-describedby={fieldId + "-hint"} name="password" maxLength={256} required />
              <button type="button" aria-label={visible ? "Nascondi password" : "Mostra password"}
                aria-controls={fieldId} disabled={busy} onClick={() => setVisible((v) => !v)}>
                {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </div>
          </div>
          {data.totp && (
            <label>
              Codice dell’app o di recupero
              <input name="code" autoComplete="one-time-code" maxLength={64} required />
            </label>
          )}
          <button type="submit" className="f-primary" disabled={busy}>
            Conferma identità
          </button>
          <a className="f-forgot" href="/forgot-password">Password dimenticata?</a>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function RecentIdentity() {
  const [info, show] = useState<State | null>(null);
  const [verified, ok] = useState(false);
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    let live = true;
    const open = () => {
      void state()
        .then((d) => {
          if (live) {
            ok(false);
            show(d);
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener("fleetum:verify", open);
    return () => {
      live = false;
      show(null);
      window.removeEventListener("fleetum:verify", open);
    };
  }, [user?.id, user?.tenantId]);
  return info ? (
    <Dialog title={verified ? "Identità confermata" : "Verifica di sicurezza"} close={() => show(null)}>
      {verified ? (
        <>
          <p>Puoi ripetere l’azione che hai richiesto.</p>
          <button className="f-primary" onClick={() => show(null)}>
            Continua
          </button>
        </>
      ) : (
        <Check data={info} done={() => ok(true)} />
      )}
    </Dialog>
  ) : null;
}
function Policy({ current, save, busy }: { current: Rule; save: (r: Rule) => void; busy: boolean }) {
  const [p, edit] = useState(current);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(p);
      }}
    >
      <fieldset>
        <legend>Richiedi due fattori o Passkey</legend>
        <label>
          <input
            type="checkbox"
            checked={p.requiredRoles.length === 4}
            onChange={(e) => edit({ ...p, requiredRoles: e.target.checked ? Object.keys(roles) : [] })}
          />
          Tutti i ruoli
        </label>
        {Object.entries(roles).map(([v, n]) => (
          <label key={v}>
            <input
              type="checkbox"
              checked={p.requiredRoles.includes(v)}
              onChange={(e) =>
                edit({
                  ...p,
                  requiredRoles: e.target.checked
                    ? [...p.requiredRoles, v]
                    : p.requiredRoles.filter((r) => r !== v),
                })
              }
            />
            {n}
          </label>
        ))}
      </fieldset>
      <label>
        <input
          type="checkbox"
          checked={p.allowKeys}
          onChange={(e) => edit({ ...p, allowKeys: e.target.checked })}
        />
        Consenti le Passkey
      </label>
      <label>
        <input
          type="checkbox"
          checked={p.strongAdmin}
          onChange={(e) => edit({ ...p, strongAdmin: e.target.checked })}
        />
        Passkey obbligatoria per gli amministratori
      </label>
      <small>
        Registra due Passkey per amministratore su dispositivi indipendenti e accedi con una prima di rendere
        obbligatoria questa regola.
      </small>
      <label>
        Durata massima, minuti
        <input
          type="number"
          min={0}
          max={43200}
          required
          value={p.maxMinutes}
          onChange={(e) => edit({ ...p, maxMinutes: Number(e.target.value) })}
        />
      </label>
      <label>
        Inattività, minuti
        <input
          type="number"
          min={0}
          max={1440}
          required
          value={p.idleMinutes}
          onChange={(e) => edit({ ...p, idleMinutes: Number(e.target.value) })}
        />
      </label>
      <small>
        0 mantiene i limiti standard. Minimi personalizzati di 15 e 5 minuti. L’applicazione disconnette tutta
        l’azienda, te compreso.
      </small>
      <button className="f-primary" disabled={busy}>
        Applica e disconnetti
      </button>
    </form>
  );
}
export function Center({ enroll = false }: { enroll?: boolean }) {
  const [d, set] = useState<State | null>(null),
    [error, fail] = useState(""),
    [note, say] = useState(""),
    [busy, wait] = useState(false);
  const [action, open] = useState(""),
    [item, select] = useState(""),
    [checked, ok] = useState(false);
  const [code, type] = useState(""),
    [name, rename] = useState(""),
    [qr, image] = useState(""),
    [secret, manual] = useState("");
  const [codes, backup] = useState<string[]>([]),
    [saved, ack] = useState(false),
    [exit, logout] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let alive = true;
    void state()
      .then((v) => {
        if (alive) set(v);
      })
      .catch((e) => {
        if (alive) fail(explain(e));
      });
    return () => {
      alive = false;
    };
  }, []);
  const close = () => {
    if (lock.current || (codes.length && !saved)) return;
    open("");
    type("");
    rename("");
    image("");
    manual("");
    backup([]);
    ack(false);
    fail("");
    if (exit) leave();
  };
  const start = (path: string, id = "") => {
    ok(path.startsWith("sessions/") || path === "all");
    open(path);
    select(id);
    fail("");
    say("");
  };
  const save = async (body: object = {}, path = action) => {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      let result: Result = {};
      if (path === "passkey/register") {
        const { startRegistration } = await import("@simplewebauthn/browser");
        const optionsJSON =
          await post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("passkey/options");
        result = await post<Result>(path, { name, response: await startRegistration({ optionsJSON }) });
      } else if (path === "password") {
        const values = body as { newPassword: string; repeat: string; currentPassword: string; all?: string };
        if (values.repeat !== values.newPassword) throw new Error("Le password non coincidono.");
        const r = await authUseCases.changePassword({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
          logoutAllDevices: !!values.all,
        });
        result.logout = r.sessionsRevoked;
      } else if (path === "all") {
        await authUseCases.revokeAllSessions();
        result.logout = true;
      } else result = await post<Result>(path, body);
      if (result.secret && result.uri) {
        const QR = await import("qrcode");
        image(await QR.toDataURL(result.uri, { width: 240, margin: 4, errorCorrectionLevel: "M" }));
        manual(result.secret);
        open("totp/finish");
        return;
      }
      if (result.codes) {
        image("");
        manual("");
        type("");
        backup(result.codes);
        open("codes");
        logout(!!result.logout);
        return;
      }
      if (result.logout) {
        leave();
        return;
      }
      open("");
      type("");
      rename("");
      set(await state());
      say("Modifica salvata.");
    } catch (e) {
      fail(explain(e));
      type("");
    } finally {
      lock.current = false;
      wait(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([codes.join("\n") + "\n"], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "Fleetum-recupero.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const row = (name: string, sub: string, label: string, op: string, id = "") => (
    <div className="f-row">
      <div>
        <h3>{name}</h3>
        <p>{sub}</p>
      </div>
      <button className="f-action" disabled={busy} onClick={() => start(op, id)}>
        {label}
        <ChevronRight size={15} aria-hidden />
      </button>
    </div>
  );
  if (!d)
    return (
      <section className="f-sec">
        <p role="status">{error || "Caricamento sicurezza…"}</p>
        {error && <button onClick={() => location.reload()}>Riprova</button>}
      </section>
    );
  const limited = enroll || d.enrollment;
  const canAddPasskey = d.canEnrollPasskey ?? d.canEnroll;
  return (
    <section className="f-sec f-center" aria-label="Sicurezza dell’account">
      <header>
        <div>
          <h2>{limited ? "Proteggi il tuo accesso" : "Sicurezza"}</h2>
          <p>
            {limited
              ? "La tua azienda richiede un metodo aggiuntivo. Dopo averlo configurato, accedi di nuovo."
              : d.credentialsAt
                ? "Ultima modifica delle credenziali · " + date(d.credentialsAt)
                : "Gestisci come accedi al tuo account."}
          </p>
        </div>
        <span className="f-status">
          {d.totp
            ? "Due fattori attivi"
            : d.keys.length && d.rules.allowKeys
              ? "Passkey disponibile"
              : "Password"}
        </span>
      </header>
      {!action && error && <p role="alert">{error}</p>}
      <div role="status">{note}</div>
      {!limited && row("Password", "Scegli una password che non usi altrove.", "Modifica", "password")}
      {(d.canEnroll || d.totp) &&
        (!limited || d.required !== 2) &&
        row(
          "App di autenticazione",
          d.totp
            ? "Richiesta dopo la password. Il codice cambia ogni 30 secondi."
            : "Usa Google Authenticator, Microsoft Authenticator, Authy o un’app compatibile.",
          d.totp ? "Disattiva" : "Attiva",
          d.totp ? "totp/disable" : "totp/start",
        )}
      {!limited &&
        d.totp &&
        row(
          "Codici di recupero",
          d.remaining + " di 8 ancora disponibili. I codici precedenti saranno invalidati.",
          "Rigenera",
          "totp/renew",
        )}
      {(canAddPasskey || d.keys.length > 0) && (
        <section>
          <h2>Passkey</h2>
          <p>
            Usa lo sblocco del dispositivo o una chiave di sicurezza. I dati biometrici restano sul
            dispositivo.
          </p>
          {d.keys.map((k) => (
            <div key={k.id}>
              {row(
                k.name,
                "Creata " + date(k.createdAt) + " · Ultimo uso " + date(k.lastUsedAt),
                "Rimuovi",
                "passkey/remove",
                k.id,
              )}
            </div>
          ))}
          {canAddPasskey &&
            (d.rules.allowKeys && supported() ? (
              <button className="f-secondary" onClick={() => start("passkey/register")}>
                <KeyRound size={16} />
                Aggiungi Passkey
              </button>
            ) : (
              <p>
                {d.rules.allowKeys
                  ? "Serve un browser compatibile in HTTPS o su localhost."
                  : "Le Passkey sono disabilitate dall’azienda."}
              </p>
            ))}
          {d.keys.length > 0 && (
            <p>
              <a href="/login?passkey=1" target="_blank" rel="noopener noreferrer">
                Accesso con Passkey
              </a>{" "}
              · Usa questo collegamento se il browser non suggerisce la Passkey nel campo email.
            </p>
          )}
        </section>
      )}
      {limited ? (
        <button onClick={() => void authUseCases.logout().finally(leave)}>Esci</button>
      ) : (
        <>
          <section>
            <h2>Dispositivi e sessioni attive</h2>
            {d.sessions.map((s) => (
              <div key={s.id} className="f-row">
                <div>
                  {s.type === "Computer" ? <Laptop size={18} /> : <Smartphone size={18} />}
                  <h3>
                    {s.browser} · {s.os}
                    {s.current ? " · Questo dispositivo" : ""}
                  </h3>
                  <p>
                    {s.type} · {method[s.method]} · Accesso {date(s.authenticatedAt)}
                    <br />
                    Ultima attività {date(s.lastSeenAt)}
                  </p>
                </div>
                {!s.current && (
                  <div>
                    <button onClick={() => start("sessions/revoke", s.id)}>Disconnetti</button>
                    <button onClick={() => start("sessions/report", s.id)}>Non lo riconosco</button>
                  </div>
                )}
              </div>
            ))}
            <div className="f-row">
              {d.sessions.length > 1 && (
                <button onClick={() => start("sessions/others")}>Disconnetti gli altri dispositivi</button>
              )}
              <button onClick={() => start("all")}>Revoca tutte le sessioni</button>
            </div>
          </section>
          <section>
            <h2>Notifiche e cronologia</h2>
            {d.canEnroll &&
              row(
                "Avvisi via email",
                d.emailAlerts
                  ? "Attivi se il servizio è configurato."
                  : "Disattivati. Gli eventi restano visibili qui.",
                d.emailAlerts ? "Disattiva" : "Attiva",
                "alerts",
              )}
            <details>
              <summary>Attività recente · {d.events.filter((e) => !e.readAt).length} da leggere</summary>
              {d.events.map((e) => (
                <div key={e.id} className="f-row">
                  <div>
                    <h3>
                      {e.kind}
                      {e.method ? " · " + method[e.method] : ""}
                    </h3>
                    <p>{date(e.createdAt)}</p>
                  </div>
                </div>
              ))}
              <button onClick={() => void save({}, "events/read")}>Segna come letti</button>
            </details>
          </section>
          {d.admin && (
            <section>
              <h2>Sicurezza aziendale</h2>
              {row(
                "Regole di accesso",
                "Valgono per tutte le sedi della tua azienda.",
                "Configura",
                "policy",
              )}
              <button onClick={() => start("revoke-company")}>Disconnetti tutta l’azienda</button>
            </section>
          )}
        </>
      )}
      {action && (
        <Dialog title={checked ? titles[action] : "Conferma identità"} close={close}>
          {!checked ? (
            <Check data={d} done={() => ok(true)} />
          ) : (
            <>
              {action === "password" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save(Object.fromEntries(new FormData(e.currentTarget)));
                  }}
                >
                  <label>
                    Password attuale
                    <input type="password" name="currentPassword" autoComplete="current-password" required />
                  </label>
                  <label>
                    Nuova password
                    <input
                      type="password"
                      name="newPassword"
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                  <label>
                    Conferma nuova password
                    <input type="password" name="repeat" autoComplete="new-password" required />
                  </label>
                  <label>
                    <input type="checkbox" name="all" defaultChecked />
                    Disconnetti tutti i dispositivi
                  </label>
                  <button className="f-primary" disabled={busy}>
                    Aggiorna password
                  </button>
                </form>
              ) : action === "policy" ? (
                <Policy busy={busy} current={d.rules} save={(p) => void save(p)} />
              ) : action === "codes" ? (
                <>
                  <p>
                    App attiva. Questi otto codici monouso compaiono solo ora. Custodiscili separatamente dal
                    telefono.
                  </p>
                  <div className="f-codes" translate="no">
                    {codes.map((c) => (
                      <code key={c}>{c}</code>
                    ))}
                  </div>
                  <div className="f-row">
                    <button
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(codes.join("\n"))
                          .then(() => say("Codici copiati."))
                          .catch(() => fail("Usa Scarica codici."))
                      }
                    >
                      Copia codici
                    </button>
                    <button onClick={download}>Scarica codici</button>
                  </div>
                  <label>
                    <input type="checkbox" checked={saved} onChange={(e) => ack(e.target.checked)} />
                    Ho conservato i codici
                  </label>
                  <button
                    className="f-primary"
                    disabled={!saved}
                    onClick={() => {
                      close();
                      if (!exit)
                        void state()
                          .then(set)
                          .catch((e) => fail(explain(e)));
                    }}
                  >
                    Ho salvato i codici
                  </button>
                </>
              ) : action === "totp/finish" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save({ code });
                  }}
                >
                  <p>Scansiona il QR nell’app. Se usi lo stesso telefono, inserisci la chiave manualmente.</p>
                  <img
                    className="f-qr"
                    width={210}
                    height={210}
                    src={qr}
                    alt="Codice QR di configurazione TOTP"
                  />
                  <details>
                    <summary>Inserisci la chiave a mano</summary>
                    <code translate="no">{secret}</code>
                  </details>
                  <Digits id="first-code" value={code} change={type} failed={!!error} />
                  <button className="f-primary" disabled={code.length !== 6 || busy}>
                    Verifica e attiva
                  </button>
                </form>
              ) : action === "passkey/register" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                >
                  <label>
                    Nome Passkey
                    <input
                      value={name}
                      onChange={(e) => rename(e.target.value)}
                      placeholder="Es. Portachiavi personale"
                      required
                      maxLength={60}
                    />
                  </label>
                  <p>Se il dispositivo lo consente, puoi anche scegliere un telefono o una chiave esterna.</p>
                  <button className="f-primary" disabled={busy || !name.trim()}>
                    Registra Passkey
                  </button>
                </form>
              ) : (
                <>
                  <p>
                    {action === "totp/start"
                      ? "Prepara l’app di autenticazione. Dopo la verifica le altre sessioni verranno chiuse."
                      : action === "passkey/remove"
                        ? "Rimuovere “" +
                          d.keys.find((k) => k.id === item)?.name +
                          "” e chiudere le sessioni collegate?"
                        : action === "totp/renew"
                          ? "I vecchi codici smetteranno di funzionare."
                          : action === "totp/disable"
                            ? "I codici di recupero saranno invalidati e gli altri dispositivi disconnessi."
                            : action === "sessions/report"
                              ? "Chiuderemo la sessione e registreremo l’evento. Cambia anche la password."
                              : action === "alerts"
                                ? "Gli avvisi nella cronologia resteranno disponibili."
                                : action === "revoke-company"
                                  ? "Tutti gli utenti della tua azienda dovranno accedere di nuovo."
                                  : "Vuoi procedere con la disconnessione?"}
                  </p>
                  <button
                    className="f-primary"
                    disabled={busy}
                    onClick={() =>
                      void save(action === "alerts" ? { emailAlerts: !d.emailAlerts } : { id: item })
                    }
                  >
                    {action === "totp/start" ? "Mostra QR" : "Conferma"}
                  </button>
                </>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">Attendi…</p>}
        </Dialog>
      )}
    </section>
  );
}
