import {
  ANNUAL_DISCOUNT_PERCENT,
  COMMERCIAL_PLAN_CATALOG,
} from "@fleetum/commercial-plan-catalog";

export const publicOrigin =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://fleetum.it";

export const publicPageUrl = (path: string) => {
  const normalizedPath =
    path === "/" ? "" : `/${path.replace(/^\/+|\/+$/g, "")}`;
  return `${publicOrigin}${normalizedPath}/`;
};

export const appLoginUrl =
  process.env.NEXT_PUBLIC_APP_LOGIN_URL?.trim() || "https://app.fleetum.it/login";

export const isIndexable =
  process.env.NEXT_PUBLIC_SITE_INDEXABLE === "true";

export type PrimaryNavItem = {
  href: string;
  label: string;
  description: string;
  activePaths?: readonly string[];
};

export const primaryNav: PrimaryNavItem[] = [
  {
    href: "/prodotto",
    label: "Prodotto",
    description: "Booking, contratti, flotta e report",
  },
  {
    href: "/moduli",
    label: "Moduli",
    description: "Booking, contratti, flotta e KPI",
  },
  {
    href: "/soluzioni",
    label: "Soluzioni",
    description: "Percorsi dedicati ai processi chiave",
    activePaths: [
      "/booking-noleggi",
      "/contratti-digitali",
      "/gestionale-flotta",
      "/scadenze-manutenzione",
    ],
  },
  {
    href: "/come-funziona",
    label: "Come funziona",
    description: "Analisi, configurazione e adozione",
  },
  {
    href: "/sicurezza",
    label: "Sicurezza",
    description: "Dati, ruoli e continuità",
  },
  {
    href: "/prezzi",
    label: "Prezzi",
    description: "Piani e confronto funzionalità",
  },
  {
    href: "/chi-siamo",
    label: "Chi siamo",
    description: "Il progetto e i principi Fleetum",
  },
];

export const modules = [
  {
    number: "01",
    name: "Booking noleggi",
    copy: "Planner mensile per veicolo, sede e stato operativo.",
    detail:
      "Disponibilità, uscite, rientri e sovrapposizioni restano leggibili nello stesso calendario.",
  },
  {
    number: "02",
    name: "Contratti digitali",
    copy: "PDF brandizzati, firma cliente e invio multicanale.",
    detail:
      "Cliente, guidatori, veicolo, condizioni e firma confluiscono in un documento collegato al booking.",
  },
  {
    number: "03",
    name: "Clienti",
    copy: "Persone e società con documenti, patente e storico.",
    detail:
      "Una scheda ordinata conserva anagrafiche, documenti e attività utili al prossimo noleggio.",
  },
  {
    number: "04",
    name: "Veicoli",
    copy: "Targhe, sedi, disponibilità, revisioni e manutenzione.",
    detail:
      "Ogni mezzo conserva booking, stato, sede e attività tecniche in una scheda consultabile dal team.",
  },
  {
    number: "05",
    name: "Scadenziario",
    copy: "Avvisi su revisioni, chilometri e priorità operative.",
    detail:
      "Le scadenze entrano nella pianificazione prima di trasformarsi in un fermo imprevisto.",
  },
  {
    number: "06",
    name: "Fermi tecnici",
    copy: "Aperture, responsabili, tempi, costi e impatto sui booking.",
    detail:
      "Manutenzione e indisponibilità restano visibili accanto alle prenotazioni interessate.",
  },
  {
    number: "07",
    name: "Listini",
    copy: "Pacchetti km, extra e prezzi sempre coerenti.",
    detail:
      "Regole e condizioni commerciali alimentano preventivi e contratti senza duplicazioni manuali.",
  },
  {
    number: "08",
    name: "Dashboard KPI",
    copy: "Ricavi, occupazione, contratti e rientri in una vista.",
    detail:
      "Le priorità operative vengono prima dei grafici: il team vede subito dove intervenire.",
  },
];

export const moduleSolutionHrefs: Partial<Record<string, string>> = {
  "01": "/booking-noleggi",
  "02": "/contratti-digitali",
  "04": "/gestionale-flotta",
  "05": "/scadenze-manutenzione",
};

export const annualDiscountPercent = ANNUAL_DISCOUNT_PERCENT;

export const plans = [
  {
    code: COMMERCIAL_PLAN_CATALOG.STARTER.code,
    name: "Starter",
    price: String(COMMERCIAL_PLAN_CATALOG.STARTER.monthlyPriceCents / 100),
    annualPrice: COMMERCIAL_PLAN_CATALOG.STARTER.yearlyPriceCents / 100,
    description: "Per piccoli autonoleggi che vogliono uscire da fogli e chat.",
    features: [
      "Booking e flotta",
      "Clienti e contratti",
      "Dashboard operativa",
      "Scadenze principali",
    ],
  },
  {
    code: COMMERCIAL_PLAN_CATALOG.PRO.code,
    name: "Pro",
    price: String(COMMERCIAL_PLAN_CATALOG.PRO.monthlyPriceCents / 100),
    annualPrice: COMMERCIAL_PLAN_CATALOG.PRO.yearlyPriceCents / 100,
    description: "Per team che gestiscono noleggi e contratti ogni giorno.",
    featured: true,
    features: [
      "Flussi contrattuali evoluti",
      "Manutenzioni e listini",
      "Statistiche e alert",
      "Operatività avanzata",
    ],
  },
  {
    code: COMMERCIAL_PLAN_CATALOG.ENTERPRISE.code,
    name: "Enterprise",
    price: String(COMMERCIAL_PLAN_CATALOG.ENTERPRISE.monthlyPriceCents / 100),
    annualPrice: COMMERCIAL_PLAN_CATALOG.ENTERPRISE.yearlyPriceCents / 100,
    description:
      "Per aziende multi-sede con governance e processi complessi.",
    features: [
      "Controllo multi-sede",
      "Governance avanzata",
      "Automazioni e integrazioni",
      "Supporto prioritario",
    ],
  },
];

export const faqs = [
  {
    question: "A chi è rivolto Fleetum?",
    answer:
      "Ad autonoleggi e operatori di flotta che vogliono collegare booking, contratti, clienti, veicoli e scadenze in un unico flusso.",
  },
  {
    question: "Posso vedere Fleetum sul mio processo reale?",
    answer:
      "Sì. La demo parte da sedi, numero di veicoli e modo di lavorare, così il percorso resta concreto e non una presentazione generica.",
  },
  {
    question: "I prezzi includono l’IVA?",
    answer:
      "Sì. I prezzi mensili mostrati per Starter, Pro ed Enterprise includono l’IVA.",
  },
  {
    question: "Come posso chiedere informazioni su un piano?",
    answer:
      "Seleziona Starter, Pro o Enterprise e invia la richiesta di contatto. Il team Fleetum ti ricontatterà per approfondire.",
  },
  {
    question: "Fleetum gestisce più sedi?",
    answer:
      "Il piano Enterprise è pensato per aziende multi-sede che richiedono governance e processi più complessi.",
  },
  {
    question: "Come vengono gestiti ruoli e dati?",
    answer:
      "Fleetum è progettato con workspace separati, ruoli, audit operativo, accesso autenticato e procedure di backup da verificare nel contesto produttivo.",
  },
];

export const securityItems = [
  {
    number: "01",
    title: "Workspace separati",
    copy: "Architettura multi-tenant pensata per isolare aziende e dati.",
  },
  {
    number: "02",
    title: "Ruoli e permessi",
    copy: "Accesso alle funzioni in base al profilo operativo autorizzato.",
  },
  {
    number: "03",
    title: "Audit operativo",
    copy: "Le operazioni sensibili producono evidenze utili alla verifica.",
  },
  {
    number: "04",
    title: "Documenti protetti",
    copy: "Accesso autenticato e gestione privata dei file applicativi.",
  },
  {
    number: "05",
    title: "Backup e continuità",
    copy: "Procedure operative da completare e verificare nell’ambiente produttivo.",
  },
  {
    number: "06",
    title: "Privacy by workflow",
    copy: "Dati, responsabilità e conservazione vengono trattati come parte del processo.",
  },
];

export const legalDocuments = {
  privacy: {
    "eyebrow": "Privacy",
    "title": "Informativa sulla privacy",
    "intro": "Come sono usati i dati quando chiedi informazioni a Fleetum o crei un account. Il titolare per queste attività è Silvio Masuccio, che gestisce personalmente le richieste.",
    "revision": "2026-12-13",
    "items": [
      [
        "Richieste di informazioni e demo",
        "Silvio Masuccio usa nome, email e azienda per rispondere alla tua richiesta. Puoi indicare il piano, la dimensione della flotta, il telefono e un messaggio. Per fissare una demo scegli anche un giorno e una fascia oraria. I campi contrassegnati come obbligatori servono per inviare la richiesta. I dati del modulo vengono trasmessi quando premi il pulsante di invio. La richiesta e la relativa comunicazione email consentono di seguirne l’esito.",
        "richieste-demo"
      ],
      [
        "Creazione e gestione dell’account",
        "Il modulo richiede i dati identificativi e di contatto dell’azienda, sede, dati fiscali e recapito telefonico aziendale. Per l’amministratore richiede nome, cognome, email e password. Per le aziende italiane è richiesta anche la PEC. Il telefono personale dell’amministratore e la visura sono facoltativi. Passare alla schermata successiva non crea un account. I dati compilati restano nella pagina fino all’invio finale o all’abbandono. La visura, se allegata, viene trasmessa dopo la creazione dell’account. Senza i dati richiesti non si completa la registrazione.",
        "creazione-account"
      ],
      [
        "Perché vengono trattati i dati",
        "Per una richiesta fatta per te e per creare o gestire il tuo account, la finalità è dare seguito alla richiesta precontrattuale o al rapporto di servizio (art. 6.1.b GDPR). Quando rappresenti un’impresa, il trattamento dei tuoi recapiti professionali risponde all’interesse legittimo a gestire la relazione con l’impresa (art. 6.1.f). Le comunicazioni di servizio servono a gestire l’accesso e l’assistenza. La richiesta e l’iscrizione non ti iscrivono a comunicazioni promozionali.",
        "finalita"
      ],
      [
        "Accesso con Google",
        "Se scegli Google, vieni indirizzato al suo servizio. In caso di autorizzazione, Fleetum riceve da Google l’identificativo del profilo, l’email e le informazioni identificative previste dal flusso. Il rientro autorizzato può avviare la creazione dell’account anche senza completare il modulo con password.",
        "accesso-google"
      ],
      [
        "Sicurezza e statistiche",
        "Per proteggere moduli, accessi e dati e diagnosticare errori vengono trattati dati tecnici e registri delle operazioni sulla base del legittimo interesse alla sicurezza (art. 6.1.f). Per le statistiche facoltative la base è il tuo consenso (art. 6.1.a). Puoi ritirarlo dalle preferenze cookie del sito o dell’app. La presa visione di questa informativa è distinta dalla scelta sulle statistiche.",
        "sicurezza-statistiche"
      ],
      [
        "Chi riceve i dati",
        "Silvio Masuccio segue personalmente i contatti e le iscrizioni. Servizi tecnici possono trattare dati per ospitare il sito, recapitare email o conservare copie di sicurezza. L’accesso facoltativo con Google coinvolge anche Google. La verifica dei destinatari per ciascun flusso, dei luoghi di trattamento e delle eventuali garanzie per trasferimenti fuori dallo Spazio economico europeo è in corso. Puoi contattare il titolare per informazioni e per richiedere copia delle garanzie applicabili.",
        "destinatari"
      ],
      [
        "Per quanto tempo",
        "Si distinguono la gestione della richiesta, la vita dell’account e le esigenze di sicurezza. Un modulo abbandonato prima dell’invio non crea una richiesta o un account tramite quel modulo. I log tecnici delle visite, le richieste già inviate, gli account creati ma non completati, le email e i backup seguono percorsi diversi. I termini effettivi di conservazione per queste copie sono in corso di definizione.",
        "conservazione"
      ],
      [
        "I tuoi diritti",
        "Puoi chiedere accesso, rettifica, cancellazione e limitazione del trattamento. Nei casi previsti puoi chiedere la portabilità o opporti al trattamento basato sul legittimo interesse. Per le statistiche puoi ritirare il consenso in ogni momento. Il ritiro vale per il futuro. Puoi presentare reclamo al Garante per la protezione dei dati personali.",
        "diritti"
      ],
      [
        "Se sei cliente o conducente di un autonoleggio",
        "Per prenotazione, patente, contratto, firma e gestione del veicolo, rivolgiti all’autonoleggio che ha raccolto i dati e alla sua informativa. L’autonoleggio determina gli scopi del noleggio. Il ruolo e i compiti di Fleetum nel trattamento per suo conto devono essere disciplinati dall’accordo con l’autonoleggio.",
        "noleggio"
      ]
    ]
  },
  termini: {
    eyebrow: "Termini",
    title: "Termini e condizioni del servizio",
    intro:
      "Documento operativo preliminare per l’utilizzo di Fleetum come SaaS B2B. La versione contrattuale finale deve essere approvata legalmente prima della vendita definitiva.",
    items: [
      [
        "Oggetto",
        "Fleetum fornisce strumenti software per booking noleggi, contratti, clienti, flotta, manutenzioni, scadenze e dashboard operative.",
      ],
      [
        "Account aziendale",
        "Ogni azienda cliente opera nel proprio workspace tenant. Gli utenti devono mantenere credenziali sicure e usare ruoli coerenti con le responsabilità interne.",
      ],
      [
        "Piani e pagamenti",
        "L’accesso alle funzionalità dipende dal piano attivo. Mancati pagamenti o uso non conforme possono comportare limitazioni o sospensione del servizio.",
      ],
      [
        "Dati e contenuti",
        "Il cliente resta responsabile della correttezza dei dati inseriti, dei documenti caricati e dell’utilizzo dei contratti generati.",
      ],
      [
        "Disponibilità",
        "Fleetum è progettato per uso professionale, con backup, monitoraggio e procedure operative da completare in ambiente di produzione.",
      ],
    ],
  },
  dpa: {
    eyebrow: "DPA",
    title: "Data Processing Agreement — schema operativo",
    intro:
      "Schema tecnico-organizzativo per disciplinare il trattamento dati tra cliente SaaS e Fleetum. Non sostituisce il DPA legale definitivo.",
    items: [
      [
        "Categorie dati",
        "Clienti noleggio, referenti aziendali, utenti tenant, documenti, contratti, log applicativi e dati relativi a veicoli e operazioni.",
      ],
      [
        "Misure tecniche",
        "Tenant isolation, ruoli, audit log, HTTPS, controlli upload, backup e monitoraggio sono le misure applicative previste o in completamento.",
      ],
      [
        "Subfornitori",
        "Provider cloud, email, pagamento, storage, monitoraggio e servizi infrastrutturali devono essere elencati e mantenuti aggiornati.",
      ],
      [
        "Incidenti",
        "Eventuali incidenti devono essere gestiti con processo di escalation, analisi impatto, mitigazione e comunicazione secondo normativa applicabile.",
      ],
    ],
  },
  cookie: {
    "eyebrow": "Cookie",
    "title": "Cookie e preferenze",
    "intro": "Qui puoi capire cosa viene salvato nel browser sul sito pubblico e nell’app. Puoi chiedere informazioni o registrarti anche mantenendo soltanto gli strumenti necessari.",
    "revision": "2026-12-13",
    "items": [
      [
        "La tua scelta",
        "Alla prima visita, accetta le statistiche, rifiuta quelle facoltative o apri Personalizza. La X conserva solo il necessario al primo ingresso. Se riapri le preferenze, uscire senza salvare conserva la scelta precedente. Sito (fleetum.it) e app (app.fleetum.it) memorizzano le scelte separatamente. Silvio Masuccio è il titolare del trattamento.",
        "preferenze"
      ],
      [
        "Memoria necessaria",
        "Sul sito la preferenza si chiama fleetum-cookie-preferences-v1, sull’app fleetum_cookie_consent_v1. La memoria locale del browser conserva la scelta e la sua versione tra una visita e l’altra, fino a modifica o cancellazione dei dati del sito. Per l’accesso, Fleetum usa separatamente cookie tecnici di sessione, rinnovo e protezione dei moduli. Il rinnovo ha la scadenza della sessione autorizzata.",
        "necessari"
      ],
      [
        "Statistiche facoltative",
        "Dopo il consenso, gli strumenti di Fleetum possono misurare pagine e interazioni, provenienza e campagna. Usano identificativi pseudonimi per distinguere una visita dall’altra. Il servizio può registrare il tipo di dispositivo e browser e impronte derivate dall’indirizzo IP e dalle informazioni tecniche del browser. Se invii una richiesta con le statistiche attive, l’attribuzione e gli identificativi possono accompagnarla. Puoi rifiutare le statistiche e inviare comunque la richiesta. Le categorie pubblicitarie sono inattive.",
        "statistiche"
      ],
      [
        "Identificativi e durata",
        "Il sito usa le chiavi fleetum-public-visitor-v1, fleetum-public-session-v1 e fleetum-public-attribution-v1. Sull’app le chiavi corrispondenti sono fleetum_public_visitor, fleetum_public_session e fleetum_public_attribution. La memoria di sessione conserva anche il collegamento al consenso corrente, così una scheda riaperta non recupera una sessione revocata. L’identificativo visitatore è conservato nella memoria locale senza una scadenza automatica. Sessione e attribuzione sono legate alla sessione della scheda. La revoca rimuove i valori facoltativi dell’origine interessata.",
        "identificativi"
      ],
      [
        "Cambiare idea",
        "Apri la linguetta con il biscotto sul bordo destro, scegli le preferenze desiderate e salvale. Revocare interrompe la nuova raccolta e rimuove gli identificativi facoltativi di quel sito dal browser. Se accetti di nuovo verranno creati identificativi nuovi. Per cambiare la scelta anche sull’altra origine, apri le sue preferenze.",
        "revoca"
      ],
      [
        "Eventi già ricevuti",
        "La rimozione dal browser riguarda i dati sul dispositivo. Gli eventi già ricevuti dal servizio seguono la conservazione sul server, per cui il software prevede 90 giorni come impostazione iniziale. Il periodo effettivamente applicato e i tempi delle copie di sicurezza sono in verifica. Per accesso, cancellazione o ulteriori informazioni puoi scrivere direttamente al titolare.",
        "eventi"
      ]
    ]
  },
} as const;
