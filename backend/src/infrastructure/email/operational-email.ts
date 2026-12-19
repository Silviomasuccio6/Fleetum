import { readFileSync } from "node:fs";
import { escapeHtml } from "../../shared/utils/escape-html.js";
import type { PublicDemoRequestInput } from "../../interfaces/http/validators/public-validators.js";
import type { PlatformAlertInput, PlatformAlertType } from "../../application/services/platform-alert-service.js";

type EmailRow = [label: string, value: string | null | undefined];
type EmailCopy = {
  title: string; area: string; intro: string; accent: string;
  focusLabel: string; focus: string; footer: string;
};

let layout: string | undefined;
const fill = (fragment: string, values: Record<string, string>) =>
  fragment.replace(/{{(\w+)}}/g, (_, key: string) => escapeHtml(values[key]).replace(/\r\n?|\n/g, "<br>"));

function render(copy: EmailCopy, rows: EmailRow[]) {
  if (!layout) {
    try {
      layout = readFileSync(new URL("../../../assets/operational-email.html", import.meta.url), "utf8");
    } catch (error) {
      // The text part must still reach the operator if the asset is unavailable.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }
  // Process each original fragment only once, even when a submitted message contains template syntax.
  return layout.replace(/{{#rows}}([\s\S]*?){{\/rows}}|{{(\w+)}}/g, (token, row: string | undefined) => {
    if (row === undefined) return fill(token, copy);
    return rows.flatMap(([label, value]) => value ? [fill(row, { label, value })] : []).join("");
  });
}

const utc = (iso: string) => iso.replace("T", " ").replace(/(?:\.\d{3})?Z$/, " UTC");

type Lead = Pick<PublicDemoRequestInput, "companyName" | "fullName" | "email" | "phone" | "fleetSize" | "message" | "source">;

export function demoRequestHtml(lead: Lead, createdAt: Date) {
  // The public form puts the plan first. Preserve free-form messages from other sources.
  const plan = lead.message?.match(/^Piano di interesse: (Starter|Pro|Enterprise|Da valutare insieme)\.(?:\s+|$)/i);
  const message = plan ? lead.message?.slice(plan[0].length) : lead.message;
  return render({
    area: "Commerciale", title: "Nuova richiesta demo", intro: "Una nuova richiesta è arrivata dal sito Fleetum.",
    accent: "#73dcd3", focusLabel: "Azienda da ricontattare", focus: lead.companyName,
    footer: "Rispondi a questa email per contattare direttamente il referente."
  }, [
    ["Referente", lead.fullName], ["Email", lead.email], ["Telefono", lead.phone],
    ["Piano di interesse", plan?.[1]], ["Dimensione flotta", lead.fleetSize], ["Richiesta", message],
    ["Fonte", lead.source], ["Ricevuta il", utc(createdAt.toISOString())]
  ]);
}

const eventTitles: Record<PlatformAlertType, string> = {
  PLATFORM_LOGIN_LOCKED: "Accesso bloccato", PLATFORM_LOGIN_FAILURES: "Tentativi di accesso non riusciti",
  PLATFORM_PASSWORD_RESET_REQUESTED: "Recupero password richiesto", PLATFORM_PASSWORD_RESET_COMPLETED: "Password reimpostata",
  PLATFORM_PASSWORD_RESET_LOCKED: "Recupero password bloccato", PLATFORM_TRUSTED_DEVICE_CREATED: "Dispositivo fidato aggiunto",
  PLATFORM_TRUSTED_DEVICE_REVOKED: "Dispositivo fidato revocato", PLATFORM_UNAUTHORIZED_IP: "Indirizzo IP non autorizzato",
  PLATFORM_LICENSE_CHANGED: "Licenza modificata", PLATFORM_TENANT_STATUS_CHANGED: "Stato azienda modificato"
};

export function platformAlertHtml(input: PlatformAlertInput, occurredAt: string) {
  return render({
    area: "Platform Console", title: eventTitles[input.type], intro: "La Platform Console ha registrato questo evento.",
    accent: "#92b8ff", focusLabel: "Account o processo", focus: input.actor,
    footer: "Per verificare l’evento, consulta il registro della Platform Console."
  }, [
    ["Data evento", utc(occurredAt)], ["Azienda", input.tenant && `${input.tenant.name} (${input.tenant.id})`],
    ["Indirizzo IP", input.sourceIp], ["Dettagli", input.details],
    ["Prima", input.before && JSON.stringify(input.before)], ["Dopo", input.after && JSON.stringify(input.after)],
    ["Codice evento", input.type]
  ]);
}

export function vehicleReminderHtml(action: string, when: string) {
  return render({
    area: "Scadenziario veicoli", title: "Promemoria calendario",
    intro: "Hai un intervento in programma. Apri il Calendario Fermi in Fleetum per i dettagli.",
    accent: "#73dcd3", focusLabel: "Attività", focus: action,
    footer: "Ricevi questo avviso perché hai aggiunto la scadenza al tuo calendario Fleetum."
  }, [["Data e ora italiana", when]]);
}
