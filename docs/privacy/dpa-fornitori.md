# Fornitori e sub-responsabili di Fleetum

Revisione 1.2 del 17 dicembre 2026 · **Bozza tecnica da validare** · Referenti proposti per la verifica sono gestore, responsabile tecnico e consulente privacy.

## 1. Come usare il registro

Per il sito, l'acquisizione dei contatti e la gestione commerciale delle proprie utenze, il gestore determina le finalità proprie. Per i dati dei noleggi trattati su istruzioni dell'autonoleggio, di norma quest'ultimo è titolare e Fleetum è responsabile. Lo stesso servizio tecnico può quindi essere responsabile diretto o sub-responsabile a seconda del flusso. Verificare separatamente obblighi propri dei fornitori e destinazioni che operano come titolari autonomi. [Guida EDPB](https://www.edpb.europa.eu/sme/learn-the-basics/data-controller-or-data-processor_it).

Prima dei dati reali, collegare ogni riga alla finalità nel [registro dei trattamenti](ropa.md), al contratto applicabile e alla [procedura di conservazione](data-retention-deletion-policy.md). Conservare in un fascicolo riservato le copie datate e l'evidenza di adesione. In questo documento riportare solo riferimenti pubblici. Una condizione online può essere vincolante in forma elettronica. La sua pubblicazione da sola non prova quale versione sia stata accettata dall'utenza.

## 2. Mappa dei servizi

Prima ricognizione il 14 dicembre 2026, riscontri integrati il 17 dicembre. **Parziale** significa che il flusso è documentato e manca una prova riferita al rapporto effettivo. **Da verificare** indica che presenza del codice, configurazione ed effettiva attivazione vanno ancora distinte.

| Servizio e dati | Ruolo da convalidare e area di trattamento | Riscontro e condizione di chiusura |
|---|---|---|
| OVHcloud, VPS e volumi con database PostgreSQL, allegati, log e copie locali | Responsabile o sub-responsabile per l'hosting. PostgreSQL è qui software gestito sul server. | **Parziale**. Regione del server e ordine identificati. [DPA](https://contract.eu.ovhapis.com/1.0/pdf/OVH_Data_Protection_Agreement-it.pdf) riscontrato nell’elenco contrattuale. Collegare al singolo ordine le condizioni delle copie, le repliche e gli accessi di supporto. Verificare il recupero su una destinazione isolata. |
| OVHcloud, posta Zimbra con richieste, risposte e avvisi | Responsabile della casella per conto del gestore. [Offerta europea](https://www.ovhcloud.com/it/emails/). | **Parziale**. Ordine e condizioni Starter individuati. La [guida Zimbra](https://docs.ovhcloud.com/it/guides/web-cloud/email-and-collaborative-solutions/zimbra/email-zimbra) indica una finestra di recupero di 30 giorni dopo la rimozione dal cestino. Per la casella attiva, verificare separatamente Paese, copie, regola sulle sottocartelle, periodicità e data usata per i messaggi importati. Mantenere il controllo manuale. |
| Amazon Web Services, S3 per copie del database e degli allegati | Responsabile o sub-responsabile. Regione comunicata per le copie eu-north-1, Stoccolma. | **Parziale**. Collegati fornitore e regione delle copie. Consultare [termini AWS](https://aws.amazon.com/service-terms/) e [subfornitori](https://aws.amazon.com/compliance/sub-processors/). Verificare accessi di assistenza, garanzie e ricezione del primo avviso. Ripetere il recupero isolato con allegati attivi e verificare la rotazione anche dopo errori di invio. |
| Resend, destinatari, contenuti di email operative, inviti, OTP, avvisi e metadati di consegna | Responsabile o sub-responsabile per il recapito. Trattamento negli Stati Uniti, distinto dalla casella finale. | **Parziale**. Dominio, piano e DPA individuati. Invio da Irlanda e archiviazione negli Stati Uniti. [Resend](https://resend.com/security/gdpr/) dichiara 30 giorni per email e registri sul piano utilizzato. Verificare anche la finestra per le variazioni di subfornitori e i limiti relativi agli incidenti nei punti 4 e 8 del [DPA Resend](https://resend.com/legal/dpa). Documentare garanzia applicabile, [subfornitori](https://resend.com/legal/subprocessors), istruzioni, gestione degli incidenti e categorie di dati ammesse prima di inviare documenti di terzi. |
| Google, accesso facoltativo | [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) con openid, email e profile. Il login può creare un profilo. | **Da verificare**. Documentare progetto, attributi effettivamente conservati, ruolo e paesi per l'identità, revoche e cancellazione. Il consenso alle statistiche non abilita l'accesso Google. |
| Google Calendar, collegamento distinto dall'accesso | Permessi [calendar.events](https://developers.google.com/workspace/calendar/api/auth) e userinfo.email. Possono transitare titolo, orari, luogo, descrizione e identificativi tecnici. | **Da verificare prima del collegamento**. Confermare che l'autonoleggio autorizzi la sincronizzazione, minimizzare i campi, documentare revoca, disconnessione e sorte degli eventi. Applicare le [norme API](https://developers.google.com/terms/api-services-user-data-policy) e controllare termini, paesi e ruolo effettivi. Evitare di estendere automaticamente a queste API un accordo Workspace. |
| Stripe, sottoscrizioni del servizio Fleetum | Dati di fatturazione, identificatori cliente e abbonamento, eventi. Stripe distingue scopi da responsabile e scopi propri da titolare. | **Da verificare prima dell'incasso**. Identificare esercente e controparte, servizio e paesi, [accordo](https://stripe.com/it/legal/dpa) e [subfornitori](https://stripe.com/it/legal/service-providers). Una richiesta commerciale del sito non è un acquisto. |
| Stripe, pagamenti, registrazione del metodo e cauzioni dell'autonoleggio | Dati e riferimenti di pagamento per il noleggio. Esercente, beneficiario, ruolo e destinazioni da accertare distintamente. | **Da verificare prima dell'uso**. Il codice impiega una configurazione globale anche per questi flussi. Una configurazione presente non attesta titolarità dell'incasso o corretta separazione. Provare autorizzazione, acquisizione, rilascio, rimborsi ed eventi con merchant e dati di prova. |
| CARGOS, collegamenti WhatsApp, eventuale OCR, antivirus esterno, diagnostica e altre integrazioni facoltative | Distinguere autorità destinatarie, aperture di link, software solo locale e trasferimenti effettivi a terzi. | **Da verificare per singola attivazione**. Censire finalità, invio, dati, destinatario, basi, territori, contratto pertinente e prova di disattivazione prima dell'uso. |

### Perimetro della raccolta di informazioni

Il contatto non richiede una carta. I test su Stripe non dimostrano l’abilitazione a incassi reali. Riesaminare il venditore dell’abbonamento e l’esercente del noleggio separatamente. Prima di aprire il servizio a dati di terzi distinguere anche Google Calendar, CARGOS ed eventuali canali facoltativi dal semplice accesso al sito.

### Riscontri sul codice

Riferimenti nel backend nella revisione esaminata e nel candidato locale.

- [Invio email](../../backend/src/infrastructure/email/email-sender.ts) e [copie esterne](../../deploy/backup/lib.sh). Il canale di consegna ha tempi distinti dalla coda, dalla casella e dai backup.
- [Login federato](../../backend/src/application/services/social-oauth-service.ts) e [sincronizzazione eventi](../../backend/src/interfaces/http/controllers/stoppages-controller.ts).
- [Abbonamenti](../../backend/src/application/services/billing-service.ts), [incassi noleggio](../../backend/src/application/services/rental-payment-service.ts) e [stato tecnico del servizio](../../backend/src/application/services/rental-payment-availability.ts).
- [Testi pubblici condivisi](../../website/lib/public-notices.ts) per contatto e creazione profilo. Per collegamenti del gestionale, aggiornare i documenti del singolo flusso prima dell'abilitazione.

## 3. Prove contrattuali da conservare

Per ogni rapporto con un responsabile verificare oggetto, durata, natura, finalità, dati, interessati, istruzioni, riservatezza, sicurezza, ricorso ai sub-responsabili, assistenza sui diritti e sugli incidenti, cancellazione o restituzione, audit e informazioni necessarie al controllo. In caso di sub-responsabili verificare autorizzazione preventiva specifica o generale, preavviso delle variazioni e gestione delle obiezioni. Per le attività da titolare autonomo indicare invece il destinatario, le finalità proprie e l'informazione da fornire.

Per ogni trasferimento o accesso da un paese terzo identificare entità, località, dati e presupposto applicabile. Per il quadro UE–USA verificare soggetto esatto, validità e copertura nel [registro ufficiale](https://www.dataprivacyframework.gov/list). Se si usano clausole standard, identificare modulo e allegati e valutare efficacia e misure supplementari. [Commissione europea](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_it) · [Garante](https://www.garanteprivacy.it/temi/trasferimento-di-dati-all-estero) · [GDPR, artt. 13, 28, 32 e 44–49](https://eur-lex.europa.eu/eli/reg/2016/679/oj/ita).

## 4. Verifica e riesame

1. Il gestore archivia ordine e versione applicabile dell'accordo, data di adesione, entità contrattuale, elenco dei subfornitori e modalità di aggiornamento. Registra eventuali lacune per servizio.
2. Il referente tecnico registra località, repliche e supporto, autorizzazioni minime, autenticazione a più fattori, cifratura, tracciamento, scadenze e prova di recupero. Verifica che una cancellazione resti efficace anche dopo un recupero.
3. Il consulente privacy verifica ruoli, trasferimenti e documenti applicabili. Il gestore registra decisione, limitazioni, versione delle informative e data del prossimo controllo. Coinvolgere il responsabile della protezione dei dati se designato.
4. Riesaminare prima di cambiare fornitore, area, prodotto, sub-responsabile o finalità e dopo incidenti. Distinguere prova sintetica e verifica con la configurazione effettiva. Finché restano prove aperte mantenere lo stato di bozza.

Scheda minima per il fascicolo riservato

| Servizio | Finalità e ruolo | Entità e paese | Ordine e versione DPA | Subfornitori e trasferimenti | Conservazione e prova | Responsabile, data, esito e riesame |
|---|---|---|---|---|---|---|
| Da compilare per singolo rapporto | | | | | | |

## Verifiche prima di abilitare i flussi, aggiornamento del 16 dicembre 2026

| Uso | Verifica e prova da conservare nel fascicolo privato |
|---|---|
| Server e casella | Distinguere le due offerte OVHcloud. Collegare ordine e [allegato sul trattamento](https://www.ovhcloud.com/it/personal-data-protection/faq/) a ciascun servizio. Provare la scadenza su una sola cartella di prova confrontata con un campione di controllo. |
| Copie esterne | Registrare applicabilità dell’[accordo AWS](https://aws.amazon.com/compliance/gdpr-center/), accessi, località e regole del deposito. Confrontare giorni coperti, impronte e rotazione per database e allegati separatamente. La soglia dipende dal successo dell’invio. |
| Email operative | Separare regione di invio, archivio, registri e casella finale. Per [Resend](https://resend.com/security/gdpr/) esaminare le garanzie per i trasferimenti negli USA, la gestione dei subfornitori e i tempi di segnalazione degli incidenti nel [DPA](https://resend.com/static/documents/resend-dpa-signed.pdf). |
| Identità e calendario | Verificare che l’informativa preceda il pulsante di registrazione con Google. Il collegamento Calendar richiede istruzioni e verifica specifiche. |
| Abbonamenti e garanzie | Riesaminare per ciascuna finalità ruolo, dati, account di incasso, condizioni [Stripe](https://stripe.com/it/legal/dpa) e prova in ambiente dedicato prima dell’attivazione. Una configurazione condivisa non costituisce una verifica di entrambi gli usi. |
