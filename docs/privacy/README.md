# Privacy Pack

Stato: BOZZA TECNICA VERSIONATA

Ultimo aggiornamento 2026-12-17

## Scopo

Questa cartella contiene il pacchetto privacy D13 del gestionale.

Per la raccolta di richieste usare l’[informativa di sito e app](../../website/lib/public-notices.ts), il [registro fornitori](dpa-fornitori.md) e i [criteri di conservazione](data-retention-deletion-policy.md). L’edizione del 17 dicembre è una proposta locale da riesaminare con il titolare e il consulente. Le tre scelte di piano conducono al modulo di contatto. L’accesso Google e la creazione di un account sono trattamenti distinti dalla richiesta demo.

La vendita di abbonamenti e il trattamento dei dati di noleggio per conto di terzi richiedono una decisione separata. Il fascicolo privato, le prove di adesione e i numeri delle pratiche di assistenza restano fuori dal repository.

## Struttura

| File | Uso |
|---|---|
| `ropa.md` | Registro trattamenti / RoPA operativo |
| `dpia.md` | DPIA tecnica preliminare |
| `informativa-privacy-template.md` | Template informativa da personalizzare |
| `informativa-privacy.md` | Bozza informativa estesa, se usata dal team |
| `dpa-fornitori-template.md` | Template DPA fornitori |
| [Registro fornitori](dpa-fornitori.md) | Flussi, paesi, prove contrattuali e condizioni di attivazione |
| `data-retention-deletion-policy.md` | Policy retention/cancellazione tecnica |
| `retention-cancellazione.md` | Bozza retention estesa, se usata dal team |
| `privacy-technical-controls.md` | Controlli tecnici privacy-by-design |
| `misure-tecniche-organizzative.md` | TOM / misure tecniche e organizzative |

## Regola di utilizzo

- I file `*-template.md` sono modelli riutilizzabili.
- I file senza `template` possono essere usati come documenti operativi del tenant/azienda.
- Ogni documento approvato deve riportare versione, data, owner e stato.
- Ogni modifica rilevante va collegata al piano remediation privacy.

## Gate prima della produzione

Prima del go-live servono:

1. validazione del gestore con il consulente privacy e il DPO se designato
2. accordi applicabili ai responsabili documentati, inclusa adesione elettronica, con verifica dei trasferimenti
3. retention tecnica implementata e testata;
4. cancellazione/anonymizzazione verificata;
5. storage allegati governato, privato e cifrato;
6. test tenant isolation e RBAC su dati personali;
7. audit download/export documenti.

