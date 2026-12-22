import { useId } from "react";
import {
  amountLabels, conditionLabels, companyRentalDraft,
  type CompanyRentalDefaults, type CompanyRentalDraft
} from "../../../application/usecases/contract-rental-details-usecases";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

const instructions: Record<keyof typeof conditionLabels, string> = {
  paymentTerms: "Metodi, scadenze, preautorizzazione o incasso della cauzione e tempi di svincolo.",
  insuranceSummary: "Riferimenti di polizza, garanzie incluse, limiti, esclusioni e criteri per le franchigie.",
  fuelPolicy: "Livello da ripristinare, calcolo dei consumi e costi di servizio, anche per la ricarica.",
  territory: "Paesi ammessi e procedura per richiedere l’estensione della copertura.",
  assistance: "Recapiti, orari, soccorso stradale e istruzioni in caso di guasto, furto o sinistro.",
  cancellation: "Canali, termini, gestione dell’acconto e tempi di rimborso per ciascuna ipotesi.",
  lateReturn: "Tolleranza, calcolo del supplemento, rientro fuori orario e conferma della proroga.",
  damageProcedure: "Verbali e foto, usura ordinaria, prove dei costi, contestazioni e relativi recapiti."
};

type Props = {
  revision: number;
  saved: CompanyRentalDefaults | null;
  draft: CompanyRentalDraft | null;
  onChange: (draft: CompanyRentalDraft) => void;
};

export function CompanyRentalDefaultsEditor({ revision, saved, draft, onChange }: Props) {
  const id = useId();
  const fields = draft ?? companyRentalDraft(saved);
  return <section className="space-y-4 border-t pt-4 xl:col-span-2" aria-labelledby={id}>
    <div className="space-y-1">
      <h3 id={id} className="font-semibold">Condizioni predefinite di noleggio</h3>
      <p className="text-sm text-muted-foreground">
        {revision ? `Versione aziendale ${revision}. ` : ""}
        Alla creazione di una bozza l’operatore può copiare questi valori nei campi vuoti e adattarli al veicolo.
        I contratti esistenti restano invariati. Lascia in bianco i dati variabili. Evita nomi, targhe e dati dei clienti.
      </p>
    </div>
    <div className="grid gap-3 md:grid-cols-3">
      {Object.entries(amountLabels).map(([key, label]) => <div key={key} className="grid gap-1.5">
        <Label htmlFor={`${id}-${key}`}>{label} (€)</Label>
        <Input id={`${id}-${key}`} inputMode="decimal" maxLength={10} value={fields.amounts[key]}
          placeholder="Da definire" onChange={event => onChange({
            ...fields, amounts: { ...fields.amounts, [key]: event.target.value }
          })} />
      </div>)}
    </div>
    <p className="text-xs text-muted-foreground">Indica zero soltanto se l’importo non è previsto. Non viene effettuato alcun addebito.</p>
    <div className="grid gap-4 xl:grid-cols-2">
      {Object.entries(conditionLabels).map(([key, label]) => <div key={key} className="space-y-1.5">
        <Label htmlFor={`${id}-${key}`}>{label}</Label>
        <Textarea id={`${id}-${key}`} rows={4} maxLength={4000} value={fields.conditions[key]}
          aria-describedby={`${id}-${key}-help`} onChange={event => onChange({
            ...fields, conditions: { ...fields.conditions, [key]: event.target.value }
          })} />
        <p id={`${id}-${key}-help`} className="text-xs text-muted-foreground">{instructions[key as keyof typeof instructions]}</p>
      </div>)}
    </div>
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-annexes`}>Documenti richiamati</Label>
      <Textarea id={`${id}-annexes`} rows={3} value={fields.annexes}
        aria-describedby={`${id}-annexes-help`} onChange={event => onChange({ ...fields, annexes: event.target.value })} />
      <p id={`${id}-annexes-help`} className="text-xs text-muted-foreground">
        Massimo 12 titoli, uno per riga, fino a 200 caratteri ciascuno. I file e le prove di consegna restano separati.
      </p>
    </div>
  </section>;
}
