# Data Retention e Cancellazione

Stato: BOZZA TECNICA DA VALIDARE

Referenti proposti per la verifica · titolare, consulente privacy e responsabile tecnico

Ultimo aggiornamento 2026-12-18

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
| Account mai attivati | registrazione pregressa o nuovo invito non completato | riesame manuale a 30 giorni di inattività | verifica individuale in sola lettura | escludere attività recenti, rapporti aperti e obblighi pendenti |
| Primo amministratore invitato | utente invitato, azienda inattiva e licenza locale sospesa | collegamento valido 7 giorni, riesame manuale dopo 30 giorni di inattività | verificare separatamente le aziende inattive e il relativo invito | il controllo delle registrazioni Stripe pendenti non copre queste aziende. Verificare anche la pratica e le eccezioni prima di decidere |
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

### Controllo degli archivi dal 18 dicembre 2026

Il 18 dicembre 2026 il titolare ha confermato 90 giorni per gli eventi statistici, 30 per il contenuto delle email concluse e 30 per le copie dei solleciti automatici falliti. Sono termini operativi. L’attivazione per archivio, il recupero dell’arretrato e il riscontro sul primo ciclo vanno documentati separatamente. La durata dei riferimenti tecnici residui richiede una decisione distinta.

Il candidato distingue il lavoro per singola azienda dai tre archivi trasversali. La procedura per azienda mantiene le proprie regole su sessioni, inviti, recupero e file già eliminati. Il solo successo di tale procedura non attesta la pulizia delle comunicazioni.

| Selettore | Dati e scadenza | Cosa resta |
|---|---|---|
| `events` | Rimuove eventi del sito con data di creazione strettamente precedente alla soglia. Valore iniziale di 90 giorni. | Richieste demo, account e ricevute rimangono invariati. |
| `queue` | Oscura copie di email concluse con successo o fallimento definitivo oltre 30 giorni dall’ultimo aggiornamento, salvo diversa configurazione. | Restano stato, date, tentativi e riferimenti tecnici ammessi, compresa la sospensione dei solleciti. Sono esclusi messaggi in attesa, in elaborazione o già oscurati. |
| `failedReminders` | Oscura destinatario, oggetto, corpo ed errore nello storico dei soli solleciti email automatici falliti, oltre il termine esplicito dalla data del tentativo. | Restano relazione al fermo, tipo, esito e data. Esclusi solleciti manuali e riusciti. La coda richiede il selettore separato. |

1. Far motivare al titolare durata, eccezioni e riferimenti da mantenere per ogni archivio. In presenza di un vincolo su righe altrimenti idonee tenere sospeso l’intero archivio interessato fino alla sua gestione. Non sono previste eccezioni legali automatiche per singola riga.
2. In una copia isolata con soli dati sintetici, `npm run privacy:retention:dry-run -w backend -- --global` mostra conteggi, criteri, soglie, stato e limite. Se manca un termine per lo storico dei solleciti, la relativa quantità non è calcolata. Il conteggio per creazione delle demo è soltanto indicativo. Verificare anche la sospensione dei [solleciti](../deployment/reminder-email-security-20260930.md).
3. Configurazione iniziale senza scritture trasversali. La pianificazione richiede sia `PRIVACY_RETENTION_CRON_ENABLED` sia `PRIVACY_RETENTION_GLOBAL_ENABLED`, oltre alla lista esplicita `PRIVACY_RETENTION_TARGETS` separata da virgole. Il solo interruttore globale senza selezione segnala un errore e non tratta questi archivi. `failedReminders` richiede anche `PRIVACY_RETENTION_FAILED_REMINDER_DAYS` da 1 a 3650, senza durata predefinita. Il comando manuale globale in scrittura richiede un solo `--target` esplicito. Non usarlo per una verifica.
4. Ogni esecuzione applica al massimo `PRIVACY_RETENTION_BATCH_SIZE` righe **per archivio** da 1 a 1000, con valore iniziale 500. Un lotto è una transazione. Due processi concorrenti sullo stesso archivio usano un blocco PostgreSQL. Quello che lo trova occupato salta il lotto. Chiamate successive distinte possono avanzare ulteriormente. Programmare un solo responsabile dell’esecuzione. Il fallimento di un archivio non annulla un altro già concluso.
5. Con il processo per azienda attivo, controllare nel riepilogo `global.archives`, `global.remaining`, `globalFailed` e `tenantsFailed`. Le quantità residue sono aggregate anche quando le scritture globali sono disabilitate. `executed: false` indica un blocco occupato, `more: true` segnala altri candidati alla selezione. Verificare i conteggi finali anche in presenza di modifiche concorrenti. Nessuna trasmissione al servizio email.
6. Prima di attivare un archivio verificare backup e recupero isolato, gestione delle eccezioni, limiti, carico e capacità di assorbire i nuovi ingressi. Ripetere le verifiche di interruzione, ripresa e idempotenza. Il primo recupero dell’arretrato richiede un piano distinto. Autorizzare separatamente il trattamento e aggiornare le informative sulla base dei cicli osservati, incluse le altre copie.

## Arresto e ritorno alla versione precedente

Questo candidato non introduce migrazioni. Per fermare i successivi lotti trasversali disabilitare l’interruttore globale nella procedura autorizzata, controllare i processi esterni e verificare la configurazione effettiva di ogni istanza. Un lotto già concluso rimane applicato. Prima di ripristinare il codice precedente mantenere disabilitate le scritture globali perché la versione storica poteva cancellare le demo per anzianità. Un ritorno di versione non recupera i dati rimossi. Ripristinare solo da una copia autorizzata in isolamento, riapplicando le decisioni già prese prima dell’eventuale riapertura. Verificare l’allineamento di sito, app e API, compresi rifiuti, ricevute pregresse e richieste in corso.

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
