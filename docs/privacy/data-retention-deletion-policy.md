# Data Retention e Cancellazione

Stato: BOZZA TECNICA DA VALIDARE

Referenti proposti per la verifica · titolare, consulente privacy e responsabile tecnico

Ultimo aggiornamento 2026-12-17

## 1. Obiettivo

Definire criteri minimi di conservazione, cancellazione, anonimizzazione e prova tecnica per i dati personali/documentali trattati dal gestionale.

## 2. Principi

- Conservare solo ciò che serve.
- Separare dati operativi, contrattuali, fiscali, sicurezza e supporto.
- Limitare le copie documentali ad alto rischio.
- Verificare gli effetti della cancellazione e dell’anonimizzazione.
- Tenere audit della cancellazione senza conservare contenuto personale eccedente.

## 3. Tempi di conservazione e riesame

Il 16 dicembre 2026 il titolare ha adottato due criteri di riesame manuale. Per le demo senza seguito si esamina la necessità di un ulteriore contatto a 180 giorni dalla richiesta o dall’ultima chiusura. Per i profili mai attivati si controllano le eventuali esigenze di assistenza dopo 30 giorni di inattività. Si considerano anche le pratiche già a soglia. Restano escluse le pratiche attive. In presenza di vincoli o dubbi si sospende la cancellazione e si motiva una nuova verifica. La decisione riguarda soltanto il riesame, senza automatismi di cancellazione. Le altre durate della tabella restano da validare.

Per ricevute e contenuto delle email distinguere coda applicativa, provider di invio, caselle, archivi dei dispositivi e copie di sicurezza. Verificare le durate contrattuali nel [registro fornitori](dpa-fornitori.md). Se la copia esterna fallisce, registrare l’eccezione e controllare lo spazio disponibile. Prima di recuperare la rotazione conservare una coppia verificata di database e allegati, esaminare le scadenze arretrate e approvare separatamente eventuali cancellazioni.

| Categoria | Esempi | Termine o criterio | Azione a scadenza | Note |
|---|---|---|---|---|
| Account mai attivati | iscrizione in attesa di attivazione | riesame manuale a 30 giorni di inattività | verifica individuale in sola lettura | escludere attività recenti, rapporti aperti e obblighi pendenti |
| Account utenti attivati | nome, email, ruolo | durata del servizio e riesame degli obblighi residui | anonimizza/disattiva | validare con policy sicurezza |
| Clienti anagrafica | nome, contatti, CF/P.IVA | durata rapporto + obblighi applicabili | anonimizza se non piu necessario | non cancellare se collegato a obbligo legale |
| Documenti identita/patente | scansioni, OCR, numero documento | minimo necessario rispetto al singolo scopo, criterio da approvare | elimina allegato e conserva solo metadati necessari | da validare Legal |
| Contratti PDF | contratto, firma, delivery | da definire con obblighi civilistici/fiscali | conserva o archivia cifrata | spesso serve conservazione pluriennale |
| Fatture/manutenzioni | PDF fatture, costi | secondo obblighi fiscali applicabili | conserva fino a scadenza fiscale | validare fiscalista/Legal |
| Booking operativo | periodo, veicolo, km, cliente | durata rapporto + obblighi contrattuali | anonimizza cliente se possibile | mantenere analytics aggregata |
| Log applicativi | errori, IP, user agent | da fissare per sistema e finalità | verificare rotazione e residui | evitare PII nei log |
| Audit sicurezza | actor, azione, oggetto, esito | da motivare per finalità e vincoli | cancellazione/archiviazione | necessario per incident response |
| Export generati | CSV/XLSX/PDF temporanei | max 7-30 giorni se server-side | elimina file | preferire download diretto non persistente |
| Backup | DB e allegati | 30–90 giorni da approvare per ciascuna destinazione | Verificare rotazione locale, remota e delle versioni | Valore base negli script di 30 giorni. Un errore di copia può interrompere la rotazione. Richiedere prove di cifratura e ripristino. |
| Identificativi statistici facoltativi | browser sito e app | proposta di 180 giorni al massimo dal consenso esplicito, revoca anticipata possibile | rimuovere i valori facoltativi al controllo successivo | il rifiuto resta valido, le due origini sono distinte |
| Eventi statistici con consenso | percorso, attribuzione, identificativi pseudonimi | configurazione di base 90 giorni | verificare rotazione separata prima di dichiararla operativa | il controllo della preferenza nel browser non cancella le registrazioni sul server |
| Richieste demo senza seguito | contatti e richiesta commerciale | riesame manuale a 180 giorni dalla richiesta o ultima chiusura | controllare scheda e corrispondenza, incluse copie e risposte | proteggere pratiche aperte e riaperte |
| Coda email conclusa | destinatario, oggetto, corpo, errore e metadati | default tecnico 30 giorni dopo ultimo aggiornamento | elimina il contenuto, conserva solo stato e riferimenti tecnici ammessi | solo record `SENT`/`FAILED`; configurabile |

## Riesame dei flussi pubblici

Queste soglie vanno motivate in base alla necessità dei dati e riesaminate dal titolare. Il [Garante](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/8981258) descrive il principio di limitazione della conservazione. Il GDPR non stabilisce un termine universale per una registrazione incompleta.

1. Prima della raccolta, riconciliare il testo di [sito e app](../../website/lib/public-notices.ts) con i destinatari, le garanzie per i trasferimenti, i tempi di ogni copia e le procedure realmente attive. Conservare edizione, commit e data di entrata in vigore. Non attribuire una presa visione a un accesso Google o a una pagina precedente che non indicava l’edizione.
2. Assegnare al titolare il riesame delle scadenze. A ogni scadenza verificare le pratiche interessate, con un riferimento interno per volta in ambiente riservato. [Controllo iscrizioni](../../backend/src/scripts/review-pending-signup.ts) legge il riferimento azienda da input standard. Non cancella né modifica nulla. Per i casi PENDING con traccia dell’iscrizione distingue attività recente, stato da proteggere, casi incerti e riesame umano. Una visura o un allegato impongono anche il riesame della necessità del documento. Le verifiche sui rapporti commerciali e sulla posta restano manuali.
3. [Controllo demo](../../backend/src/scripts/review-demo.ts) senza argomenti legge un oggetto JSON con il solo id della scheda. Confrontare data della richiesta o chiusura e modifiche recenti. L’operazione separata di chiusura richiede la revisione invariata, la conferma della verifica della casella e un’autorizzazione specifica. Agisce sulla singola scheda e oscura la relativa notifica finale. Non interviene nelle caselle del gestore, nel recapito esterno e nei backup.
4. Per entrambi gli strumenti, **recent** rinvia il controllo alla nuova scadenza, **protected** protegge il rapporto e richiede valutazione separata, **manual** richiede riconciliazione, **review** consente solo di iniziare la valutazione. Registrare esito, motivo dell’eventuale eccezione, responsabile e nuova scadenza, evitando contatti, documenti o messaggi nei verbali. Valutare senza ritardo le richieste individuali di esercizio dei diritti.
5. Il processo di recupero deve riapplicare le decisioni di cancellazione prima di riattivare dati ripristinati. Verificare anche la cessazione delle copie presso i fornitori. Il solo spostamento in una cartella della webmail non prova la cancellazione.

**Riesame delle demo sempre individuale.** Nel candidato del 17 dicembre la procedura globale esclude le richieste dalle cancellazioni. Il parametro storico di 365 giorni si applica al solo conteggio indicativo per data di creazione, esposto in `manualReview.demoLeadsByCreationDate`. Tale valore comprende anche pratiche attive e non sostituisce il controllo a 180 giorni. I conteggi `candidates.demoLeads` e `deleted.demoLeads` restano a zero. La sola procedura individuale può chiudere una richiesta dopo la revisione.

La procedura globale può ancora rimuovere eventi e oscurare il contenuto delle email concluse. Prima di attivarla verificare separatamente scadenze, impostazioni, esclusioni, copie e approvazioni. Il processo ricontrolla alla scrittura che le email siano concluse, senza elaborazione in corso e ancora oltre soglia. Restano identificativo, stato, tentativi, date e riferimenti operativi ammessi. Corpo, oggetto e destinatario sono oscurati, errori e metadati liberi rimossi.

Per la posta ricevuta e inviata verificare anche la singola conversazione. La recuperabilità dopo la rimozione dal cestino è diversa dalla frequenza di pulizia della cartella. Per la conservazione separata del fornitore di invio vedere il [registro](dpa-fornitori.md).

L'anteprima globale si esegue con `npm run privacy:retention:dry-run -w backend -- --global`. Usarla esclusivamente in un ambiente di verifica isolato. Restituisce solo policy, date limite e conteggi aggregati, senza contenuti personali.

### Verifica prima di applicare i termini

La pulizia di inviti, recuperi e sessioni per singola azienda è indipendente dal trattamento globale di eventi e messaggi. Un’esecuzione riuscita della prima non prova il funzionamento del secondo. Non trasformare i valori iniziali in scadenze garantite. Tenere separati i tempi di Resend, della casella, del server, degli archivi e delle copie.

1. Far motivare al titolare durata, eccezioni e riferimenti da mantenere. Annotare revisione del codice, interruttori effettivi, fuso orario ed esito per singolo archivio, senza copiare messaggi o recapiti.
2. In un ambiente isolato verificare separatamente conteggi oltre soglia, contatti protetti e invii in elaborazione. Provare anche un aggiornamento concorrente, la seconda esecuzione e il ripristino su copie fittizie.
3. Il gruppo di 100 messaggi limita la singola transazione. Una sola esecuzione può trattare tutti i gruppi e rimuovere prima gli eventi. Stimare il carico, provare un limite per esecuzione e stabilire come interrompere il lavoro prima di proporre l’attivazione.
4. Far approvare separatamente intervento sui dati, verifica finale e testo pubblico. Una modifica dell’informativa non fa partire la pulizia. Solo dopo un ciclo osservato e il controllo delle eccezioni si può attestare un termine effettivo.

## Ritorno a una versione precedente

Questo candidato non introduce migrazioni né cambia la pianificazione. Prima di tornare a una versione in cui il processo globale poteva cancellare le demo per anzianità, mantenerlo sospeso e controllare anche le esecuzioni esterne. Verificare sito, app e API della stessa edizione, inclusi rifiuti, ricevute pregresse e richieste in corso. Non riscrivere le ricevute precedenti.

## Migrazione storica della coda email

La migrazione aggiunge a `EmailQueue` una colonna nullable e un indice per individuare i payload ancora da eliminare. Non modifica contratti, fatture, righe fattura, pagamenti o altri record soggetti a obblighi fiscali o civilistici. Prima del deploy va eseguita l'anteprima globale e va valutato il tempo di creazione dell'indice sul volume reale.

Per il rollback strutturale, distribuire prima il codice precedente, eliminare l'indice `EmailQueue_payloadPurgedAt_status_updatedAt_idx` e poi la colonna `payloadPurgedAt`. La rimozione degli eventi, le chiusure individuali e l’oscuramento delle email sono irreversibili nel database primario. Un recupero richiede un backup autorizzato e deve rispettare la stessa policy privacy.

## 4. Workflow cancellazione

1. Ricezione richiesta o trigger retention.
2. Verifica identita/richiesta e vincoli legali.
3. Classificazione dati:
   - cancellabili subito;
   - anonimizzabili;
   - da conservare per obbligo legale;
   - presenti in backup in attesa rotazione.
4. Esecuzione:
   - soft delete record operativo;
   - cancellazione allegati non necessari;
   - anonimizzazione campi personali;
   - revoca link condivisibili;
   - audit evento cancellazione.
5. Conferma completamento.
6. Scadenza naturale backup secondo rotazione.

## 5. Requisiti tecnici da implementare

| Requisito | Priorita | Done quando |
|---|---:|---|
| Job retention schedulato | P0 | esegue in ambiente test e produce report |
| API/admin action cancellazione cliente | P0 | cancella/anonymizza dati secondo policy |
| Cancellazione allegati filesystem/storage | P0 | file fisico non piu accessibile |
| Revoca link contratto/documento | P0 | token invalidato immediatamente |
| Audit cancellazione | P0 | evento consultabile senza PII eccedente |
| Report dati conservati per cliente | P1 | esporta mappa dati per richiesta accesso |
| Retention backup documentata/testata | P1 | restore test + retention evidenziata |

## 6. Evidenze richieste per go-live

- Test automatico o smoke test cancellazione.
- Log/audit evento retention.
- Documentazione backup retention.
- Verifica manuale che allegati cancellati non siano scaricabili.
- Approvazione DPO/Legal sui periodi.

## Separazione del contatto dalle statistiche, candidato del 16 dicembre 2026

Il modulo salva il contatto, la richiesta e il canale di ingresso. Le nuove richieste escludono gli identificativi della visita, il referrer e i parametri di campagna anche quando un vecchio client li invia. Il riepilogo del piano scelto resta parte della richiesta operativa.

Il conteggio facoltativo di un invio usa una richiesta statistica distinta. L’evento conserva tipo, percorso fisso, consenso, versione, ora e chiave tecnica propria. Non contiene riferimenti alla scheda o al visitatore. La misura può sottostimare gli invii se le statistiche sono rifiutate o bloccate. Per gestire le richieste fa fede la scheda operativa. Evitare abbinamenti per orario. La minimizzazione riguarda i nuovi invii e lascia invariati i dati storici.

Prima della pubblicazione verificare sul candidato le diverse scelte di consenso, la revoca, un invio ripetuto e la compatibilità con i moduli precedenti. Al rilascio distinguere la data dell’edizione dalla data di effettiva entrata in vigore. Valutare a parte i dati precedenti e le copie residue. Per la verifica degli archivi usare metadati, impronte e una prova di ripristino isolata con riferimenti e contenuti noti.
