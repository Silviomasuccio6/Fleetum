import type { SigningView } from "../../../application/usecases/contract-signing-usecases";

type State = Pick<SigningView, "status" | "otpDelivery" | "expiresAt" | "otpExpiresAt" | "attemptsRemaining" | "codeSendsRemaining">;

// Normalize after paste/autofill. A native six-character limit would first cut off the last digit of "012 345".
export const normalizeSigningCode = (value: string) => value.replace(/\D/g, "");

export function pendingOtpUntil(view: State | null): number {
  if (view?.status !== "PENDING" || view.otpDelivery !== "PENDING" || !view.otpExpiresAt) return 0;
  return Math.min(Date.parse(view.expiresAt), Date.parse(view.otpExpiresAt));
}

// The same decision controls the button, keyboard submission and the visible explanation.
export function signingBlocker(view: State | null, ready: boolean, code: string, consent: boolean, now: number): string | null {
  if (!view || !ready) return "Attendi il caricamento del documento.";
  if (view.status !== "PENDING" || !(Date.parse(view.expiresAt) > now)) {
    return "Collegamento non più valido. Contatta il noleggiatore.";
  }
  const retry = view.codeSendsRemaining > 0 ? "Richiedi un nuovo codice." : "Contatta il noleggiatore.";
  if (!view.otpExpiresAt) return "Premi «Invia codice email» per ricevere il codice.";
  if (!(Date.parse(view.otpExpiresAt) > now)) return "Codice scaduto. " + retry;
  if (view.attemptsRemaining <= 0) return "Tentativi esauriti. " + retry;
  if (!view.otpDelivery || view.otpDelivery === "FAILED") return "Invio non riuscito. " + retry;
  if (view.otpDelivery !== "SENT") return "Verifica dell’invio in corso. Puoi già inserire il codice.";
  if (!code) return "Invio confermato. Inserisci le 6 cifre del codice ricevuto per email.";
  if (!/^\d{6}$/.test(code)) return "Il codice deve contenere esattamente 6 cifre.";
  if (!consent) return "Per firmare, seleziona la casella di conferma dopo aver letto il contratto.";
  return null;
}
