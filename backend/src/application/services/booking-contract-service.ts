import { Parser } from "htmlparser2";
import { formatContractDateTime } from "./contract-date-time.js";

type BookingTemplateContext = {
  booking: {
    code: string;
    pickupAt?: Date | string | null;
    returnAt?: Date | string | null;
    pickupLocation?: string | null;
    returnLocation?: string | null;
    pickupKm?: number | null;
    returnKm?: number | null;
    kmDriven?: number | null;
  };
  customer: {
    type?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    phone?: string | null;
    documentNumber?: string | null;
    drivingLicenseNumber?: string | null;
    taxCode?: string | null;
    residenceAddress?: string | null;
    companyName?: string | null;
    companyVat?: string | null;
    companyTaxCode?: string | null;
    companyAddress?: string | null;
    companyPec?: string | null;
    companySdi?: string | null;
    companyRea?: string | null;
    companyLegalRepFullName?: string | null;
    companyLegalRepTaxCode?: string | null;
  };
  vehicle: {
    plate?: string | null;
    brand?: string | null;
    model?: string | null;
  };
  pricing: {
    expectedTotal?: number | null;
    finalTotal?: number | null;
    priceListName?: string | null;
    pricePackageName?: string | null;
    extraKmPolicyName?: string | null;
    estimatedKm?: number | null;
    actualKm?: number | null;
    includedKmTotal?: number | null;
    extraKmEstimated?: number | null;
    extraKmActual?: number | null;
  };
};

const formatMoney = (value?: number | null) => {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} EUR`;
};

const formatNumber = (value?: number | null, suffix = "") => {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(value)}${suffix}`;
};

const normalize = (value?: string | null) => (value ?? "").trim();

export const buildContractTemplateMap = (context: BookingTemplateContext) => {
  const customerName = [normalize(context.customer.firstName), normalize(context.customer.lastName)].filter(Boolean).join(" ").trim();
  const customerType = normalize(context.customer.type) || "PERSONA_FISICA";
  return {
    "booking.code": context.booking.code,
    "booking.pickupAt": formatContractDateTime(context.booking.pickupAt),
    "booking.returnAt": formatContractDateTime(context.booking.returnAt),
    "booking.pickupLocation": normalize(context.booking.pickupLocation) || "-",
    "booking.returnLocation": normalize(context.booking.returnLocation) || "-",
    "booking.pickupKm": formatNumber(context.booking.pickupKm, " km"),
    "booking.returnKm": formatNumber(context.booking.returnKm, " km"),
    "booking.kmDriven": formatNumber(context.booking.kmDriven, " km"),
    "customer.type": customerType,
    "customer.firstName": normalize(context.customer.firstName) || "-",
    "customer.lastName": normalize(context.customer.lastName) || "-",
    "customer.fullName": customerName || "-",
    "customer.email": normalize(context.customer.email) || "-",
    "customer.phone": normalize(context.customer.phone) || "-",
    "customer.documentNumber": normalize(context.customer.documentNumber) || "-",
    "customer.drivingLicenseNumber": normalize(context.customer.drivingLicenseNumber) || "-",
    "customer.taxCode": normalize(context.customer.taxCode) || "-",
    "customer.residenceAddress": normalize(context.customer.residenceAddress) || "-",
    "company.name": normalize(context.customer.companyName) || "-",
    "company.vat": normalize(context.customer.companyVat) || "-",
    "company.taxCode": normalize(context.customer.companyTaxCode) || "-",
    "company.address": normalize(context.customer.companyAddress) || "-",
    "company.pec": normalize(context.customer.companyPec) || "-",
    "company.sdi": normalize(context.customer.companySdi) || "-",
    "company.rea": normalize(context.customer.companyRea) || "-",
    "company.legalRepFullName": normalize(context.customer.companyLegalRepFullName) || "-",
    "company.legalRepTaxCode": normalize(context.customer.companyLegalRepTaxCode) || "-",
    "vehicle.plate": normalize(context.vehicle.plate) || "-",
    "vehicle.brand": normalize(context.vehicle.brand) || "-",
    "vehicle.model": normalize(context.vehicle.model) || "-",
    "pricing.expectedTotal": formatMoney(context.pricing.expectedTotal),
    "pricing.finalTotal": formatMoney(context.pricing.finalTotal),
    "pricing.priceListName": normalize(context.pricing.priceListName) || "-",
    "pricing.pricePackageName": normalize(context.pricing.pricePackageName) || "-",
    "pricing.extraKmPolicyName": normalize(context.pricing.extraKmPolicyName) || "-",
    "pricing.estimatedKm": formatNumber(context.pricing.estimatedKm, " km"),
    "pricing.actualKm": formatNumber(context.pricing.actualKm, " km"),
    "pricing.includedKmTotal": formatNumber(context.pricing.includedKmTotal, " km"),
    "pricing.extraKmEstimated": formatNumber(context.pricing.extraKmEstimated, " km"),
    "pricing.extraKmActual": formatNumber(context.pricing.extraKmActual, " km")
  } as const;
};

const hiddenElements = new Set(["script", "style", "template", "iframe", "object", "noscript", "svg", "math"]);
const lineElements = new Set(["p", "div", "li", "tr", "br", "hr"]);

// Contracts, mail and PDF all consume plain text. Extract text nodes instead
// of trying to rewrite HTML tags, attributes or URLs with a series of filters.
const contractText = (raw: string) => {
  if (!raw.includes("<")) return raw;
  const parts: string[] = [];
  let hidden = 0;
  const breakLine = () => {
    if (parts.length && !parts.at(-1)?.endsWith("\n")) parts.push("\n");
  };
  const parser = new Parser({
    onopentag(name) {
      // Preserve a contact typed as "Office <address>" in a plain-text footer.
      if (!hidden && name.includes("@")) {
        const address = raw.slice(parser.startIndex + 1, parser.endIndex);
        if (/^[^<>\s@]+@[^<>\s@]+$/.test(address)) parts.push(address);
      }
      if (hiddenElements.has(name)) hidden++;
      if (!hidden && lineElements.has(name)) breakLine();
    },
    onclosetag(name) {
      if (!hidden && lineElements.has(name)) breakLine();
      if (hiddenElements.has(name)) hidden--;
    },
    ontext(text) {
      if (!hidden) parts.push(text);
    }
  }, { decodeEntities: false });
  parser.end(raw);
  return parts.join("");
};

// A data URI has an optional media type and parameters before the comma.
// Preserve the Italian label even in "Data:25/12/2026, ore 19:45".
const activeScheme = /\b(?:javascript|vbscript|data(?=:(?:[a-z][\w!#$&^.+-]*\/[\w!#$&^.+-]+)?(?:;[^\s,]*)?,)):/gi;
export const sanitizeTemplateInput = (raw: string) =>
  contractText(raw).replace(activeScheme, " ").trim();

export const renderContractTemplate = (template: string, dictionary: Record<string, string>) => {
  const safeTemplate = sanitizeTemplateInput(template);
  const fields = new Map<string, string>();
  return safeTemplate.replace(/\{\{([^{}]*)\}\}/g, (_match, token: string) => {
    const key = token.trim();
    if (!Object.hasOwn(dictionary, key)) return "";
    if (!fields.has(key)) fields.set(key, sanitizeTemplateInput(dictionary[key]));
    return fields.get(key)!;
  });
};

// Review copy for the editor. It must not be used by automatic template creation.
export const corsaDraftContent = [
    "CONDIZIONI GENERALI DEL NOLEGGIO SENZA CONDUCENTE",
    "Riferimento prenotazione: {{booking.code}}",
    "",
    "1. PARTI E DOCUMENTI DEL CONTRATTO",
    "Il Locatore concede al Cliente il veicolo indicato nel riepilogo. Per una società firma chi ha il potere di rappresentarla. Il Locatore ne verifica identità, ruolo e poteri. Il Cliente può inviare comunicazioni e reclami ai recapiti del Locatore riportati nel documento, indicando il numero di prenotazione.",
    "Prima che il Cliente si vincoli, il Locatore gli presenta il preventivo, le condizioni generali e quelle specifiche, le garanzie richieste e i documenti applicabili. Le parti chiariscono eventuali divergenze. Le pattuizioni aggiunte prevalgono sulle clausole incompatibili del modulo. Restano salve le norme inderogabili.",
    "",
    "2. CONDUCENTI AUTORIZZATI",
    "Possono guidare le persone indicate nella sezione dedicata. L’intestatario e il legale rappresentante non sono automaticamente autorizzati alla guida. Al ritiro il Locatore controlla gli originali, la validità dei documenti, la categoria della patente, le limitazioni e i requisiti comunicati per veicolo e coperture.",
    "Una sostituzione o aggiunta richiede identificazione, verifica e accordo scritto prima della guida. Chi perde i requisiti interrompe la guida in sicurezza e avvisa il Locatore.",
    "",
    "3. VEICOLO, DURATA E TERRITORIO",
    "Il Locatore consegna il veicolo in buono stato, idoneo all’uso pattuito e con le dotazioni previste. Ne cura la manutenzione a suo carico. Targa, periodo e sedi sono indicati nel riepilogo. Un cambio di mezzo richiede l’accordo delle parti, la registrazione di targa, condizioni e coperture e un nuovo verbale.",
    "Il Cliente custodisce il mezzo e le chiavi e rispetta la legge, la destinazione d’uso e il territorio concordato. Per varcare i confini autorizzati chiede prima conferma scritta di paesi, coperture ed eventuali costi. Sono esclusi gare, subnoleggio, uso illecito e traino non autorizzato.",
    "",
    "4. PREZZO, PAGAMENTI E SPESE",
    "Il riepilogo economico e le condizioni specifiche indicano prezzo, imposte, sconti, prestazioni incluse, modalità e tempi di pagamento. I servizi facoltativi richiedono una scelta espressa. Acconti e rimborsi registrati concorrono al saldo. Un campo vuoto non equivale a zero e va chiarito prima della firma.",
    "Per importi variabili il Locatore comunica prima dell’accordo il criterio di calcolo e poi fornisce il dettaglio. Pedaggi, soste e sanzioni restano a carico dei soggetti tenuti per legge o per l’uso effettuato. Il Locatore documenta le richieste, senza penali automatiche di gestione. Restano salvi i diritti di ricorso.",
    "",
    "5. CAUZIONE, COPERTURE E FRANCHIGIE",
    "La cauzione è distinta dal prezzo. Una preautorizzazione limita la disponibilità sulla carta senza incasso. Un deposito incassato comporta restituzione. Il Locatore avvia lo svincolo o il rimborso nei tempi pattuiti e documenta ogni eventuale trattenuta. I tempi tecnici della banca possono essere diversi.",
    "La responsabilità civile verso terzi è distinta dalle protezioni per danni al veicolo e furto. La scheda richiamata e le condizioni specifiche precisano rischi, territorio, limiti, esclusioni, importi e applicazione per evento. Una franchigia non è un debito automatico. Contano il danno provato, le responsabilità e le coperture applicabili. Non sono dovuti importi duplicati.",
    "",
    "6. CONSEGNA E STATO DEL VEICOLO",
    "Al ritiro le parti verificano targa, data e ora, chilometri, livello di carburante o carica, dotazioni, documenti, chiavi e danni preesistenti. Nel verbale separato riportano posizione e descrizione dei rilievi, riferimenti fotografici, nominativi e osservazioni. Ciascuna parte ne riceve copia.",
    "La sagoma è indicativa. La firma anticipata del contratto non prova il ritiro né esclude difetti non visibili. Il Cliente segnala quelli riscontrati appena possibile e interrompe l’uso se la sicurezza è compromessa.",
    "",
    "7. RICONSEGNA, PROROGHE E DANNI",
    "Il Cliente restituisce mezzo, chiavi e dotazioni nella sede e all’ora previste. Chiede per tempo eventuali proroghe o cambi di sede. Dopo la verifica di disponibilità e copertura, le parti concordano per iscritto scadenza, sede e prezzo. Il semplice invio della richiesta non proroga il noleggio.",
    "Per ritardi e rientri fuori orario valgono le modalità concordate. Il Locatore registra tempi e condizioni del rientro e confronta i verbali con il Cliente, escludendo danni preesistenti e normale usura. Se il Cliente è assente o dissente, ne dà atto e gli trasmette il verbale con le evidenze.",
    "Prima di addebitare un danno, il Locatore comunica rilievi, foto disponibili, stima o fattura, criterio di calcolo e coperture considerate. Lascia tempo ragionevole per osservazioni e prove contrarie, le valuta e motiva l’esito. La firma del verbale attesta le osservazioni riportate e non autorizza da sola un addebito.",
    "",
    "8. CARBURANTE, RICARICA E CHILOMETRI",
    "Il confronto tra le letture iniziali e finali determina la percorrenza. Sul solo eccesso rispetto ai chilometri inclusi si applica la tariffa concordata. Per carburante o energia valgono i livelli, le unità di misura, le tariffe e gli eventuali servizi comunicati e accettati. Il Cliente restituisce i cavi ricevuti. Il Locatore documenta quantità e costi evitando duplicazioni.",
    "",
    "9. INCIDENTI, FURTO E ASSISTENZA",
    "In caso di pericolo il conducente mette al sicuro le persone e chiama i soccorsi. In caso di sinistro, guasto o furto avvisa appena possibile il Locatore e l’assistenza ai recapiti indicati. Rispetta gli obblighi verso le autorità, denuncia il furto e comunica i riferimenti della denuncia.",
    "Quando è sicuro farlo, raccoglie dati delle parti e dei testimoni, foto e documenti utili, compila il modulo di constatazione se possibile e trasmette quanto raccolto nei modi indicati. Concorda soccorso e riparazioni con il Locatore, fatti salvi gli interventi urgenti necessari.",
    "",
    "10. ANNULLAMENTO, MANCATO RITIRO E RECESSO",
    "Le condizioni specifiche distinguono disdetta in tempo utile, disdetta tardiva e mancata presentazione. Indicano canale, termini, sorte dell’acconto, costi e tempi di rimborso. Se il Locatore non può fornire il mezzo e il Cliente non accetta un’alternativa, il Locatore rimborsa le prestazioni non rese, salvi gli ulteriori diritti del Cliente.",
    "Per il consumatore che conclude a distanza o fuori dai locali commerciali un noleggio di autovettura con data o periodo di esecuzione specifici, non è previsto il recesso di 14 giorni ai sensi dell’art. 59, comma 1, lett. n), del Codice del consumo, salve le eccezioni di legge. Il Locatore lo informa prima dell’accordo. Restano le facoltà di annullamento pattuite. Per gli altri casi valgono le regole applicabili al servizio e al canale.",
    "",
    "11. DATI PERSONALI E COMUNICAZIONI",
    "Il Locatore informa separatamente Cliente e conducenti al momento della raccolta diretta o, per dati ottenuti da terzi, nei termini applicabili. L’informativa indica titolare, finalità, basi giuridiche, destinatari, conservazione, diritti e modalità per esercitarli. Descrive anche l’eventuale localizzazione del mezzo.",
    "I recapiti servono per la gestione del noleggio e gli adempimenti dovuti. Il Locatore cura le comunicazioni obbligatorie alle autorità quando previste. La firma non costituisce consenso al marketing.",
    "",
    "12. ALLEGATI, MODIFICHE E RECLAMI",
    "Il Locatore rende disponibili i documenti applicabili nella versione richiamata e ne documenta la consegna. L’elenco da solo non prova che i file siano stati ricevuti. I verbali successivi riportano la propria data e le osservazioni delle parti. Le modifiche concordate sono registrate conservando l’originale.",
    "Il Cliente può presentare reclamo ai recapiti del Locatore e ricorrere ai rimedi disponibili. Restano fermi i diritti inderogabili del consumatore, incluso il foro competente previsto dalla legge.",
    "",
    "13. SOTTOSCRIZIONE E APPROVAZIONI SPECIFICHE",
    "La firma riguarda questa versione. Il Cliente ne riceve copia su supporto conservabile. L’eventuale conferma con codice email è associata all’impronta del PDF e non è descritta come firma qualificata o avanzata.",
    "La firma generale non sostituisce la specifica approvazione scritta eventualmente richiesta dagli artt. 1341 e 1342 c.c. Le relative pattuizioni, identificate per numero e oggetto, sono sottoposte separatamente al Cliente. Restano ferme le tutele contro le clausole abusive."
  ].join("\n");

export const defaultContractTemplate = () => ({
  name: "Template contratto noleggio enterprise",
  content: [
    "CONDIZIONI GENERALI DEL NOLEGGIO SENZA CONDUCENTE",
    "Riferimento prenotazione: {{booking.code}}",
    "",
    "1. PARTI E DOCUMENTI DEL CONTRATTO",
    "Locatore, intestatario, eventuale rappresentante, conducenti, veicolo, periodo e luoghi sono identificati nelle sezioni specifiche di questo documento. Le condizioni economiche concordate e le regole operative riportate nel riepilogo ne fanno parte. Eventuali divergenze devono essere chiarite prima della sottoscrizione.",
    "",
    "2. CONDUCENTI AUTORIZZATI",
    "I conducenti autorizzati sono esclusivamente le persone fisiche identificate nella sezione Conducenti autorizzati. L’intestatario e il legale rappresentante non sono automaticamente autorizzati alla guida. Il Locatore verifica documenti, validità e categoria della patente, nonché i requisiti previsti per il veicolo e dalle coperture concordate, prima della consegna.",
    "L’aggiunta o sostituzione di un conducente richiede identificazione e accordo documentato prima della guida; non modifica retroattivamente un documento già sottoscritto.",
    "",
    "3. VEICOLO, DURATA E TERRITORIO",
    "Il veicolo è concesso temporaneamente senza conducente per il periodo e nei luoghi indicati. Il Cliente lo utilizza con diligenza, nel rispetto del Codice della strada, della destinazione d’uso e del territorio consentito. Gare, subnoleggio, traino non autorizzato, uso illecito e guida senza i requisiti richiesti non sono consentiti.",
    "",
    "4. PREZZO E PAGAMENTO",
    "Importi, IVA, sconti, chilometri inclusi, condizioni degli extra e modalità di pagamento sono quelli espressamente concordati e riportati nel documento e nel preventivo richiamato. Un valore non compilato non equivale a zero. Gli importi consuntivi non ancora determinati devono essere documentati e comunicati prima della relativa richiesta, secondo gli accordi e la normativa applicabile.",
    "",
    "5. CAUZIONE, COPERTURE E FRANCHIGIE",
    "Cauzione, coperture, esclusioni e franchigie sono indicate nelle condizioni specifiche. La cauzione è distinta dal corrispettivo del noleggio; la sua indicazione non attesta un incasso né autorizza di per sé un addebito. Modalità di costituzione, eventuali trattenute motivate e svincolo seguono l’accordo di pagamento e la documentazione dell’evento. Una franchigia non costituisce un addebito automatico.",
    "",
    "6. CONSEGNA E VERBALE",
    "Alla consegna le parti verificano condizioni del veicolo, danni preesistenti, chilometraggio, carburante o carica, dotazioni, chiavi e documenti. Le risultanze e le eventuali contestazioni sono riportate nel verbale e nelle fotografie associate. La firma di questo contratto prima del ritiro non attesta la futura consegna né l’assenza di difetti non ancora verificati.",
    "",
    "7. RICONSEGNA, RITARDI E PROROGHE",
    "Il Cliente riconsegna il veicolo nel luogo e all’orario concordati, con le dotazioni ricevute. Il confronto avviene rispetto al verbale iniziale, tenendo conto della normale usura. Proroghe, rientri in altra sede e ritardi sono gestiti secondo le condizioni specifiche; il Cliente contatta il Locatore prima della scadenza ove possibile. Eventuali differenze sono descritte e documentate, con possibilità di osservazioni del Cliente.",
    "",
    "8. CARBURANTE, RICARICA E CHILOMETRI",
    "Livelli iniziali e finali, chilometri e criteri di rifornimento o ricarica sono rilevati nei verbali. Eccedenze, servizi o differenze possono essere richiesti soltanto secondo le condizioni concordate e con il relativo riscontro, senza duplicare importi già compresi nel prezzo.",
    "",
    "9. SINISTRI, FURTO E ASSISTENZA",
    "In caso di incidente, furto, guasto o anomalia, il Cliente mette in sicurezza le persone e il veicolo, avvisa tempestivamente il Locatore ai contatti di assistenza indicati e segue le istruzioni ricevute, ferme le comunicazioni alle autorità quando richieste. Raccoglie, ove possibile e in sicurezza, dati utili, fotografie e documentazione dell’evento. Responsabilità, coperture ed eventuali esclusioni sono valutate secondo i fatti documentati, gli accordi e la normativa applicabile.",
    "",
    "10. ANNULLAMENTO E MANCATO RITIRO",
    "Condizioni, termini ed eventuali importi applicabili sono quelli specificamente comunicati e concordati prima della prenotazione, riportati nelle condizioni specifiche. Restano fermi i diritti inderogabili del Cliente. Non si applicano importi o termini non espressamente determinati nel relativo accordo.",
    "",
    "11. DATI PERSONALI E COMUNICAZIONI",
    "Il Locatore fornisce separatamente l’informativa sul trattamento dei dati, indicando titolare, finalità, basi giuridiche, destinatari, conservazione e diritti. I recapiti possono essere utilizzati per le comunicazioni necessarie al noleggio e agli adempimenti previsti. Gli eventuali obblighi di pubblica sicurezza sono gestiti dal Locatore. La firma del contratto non costituisce consenso a comunicazioni promozionali.",
    "",
    "12. ALLEGATI E MODIFICHE",
    "L’elenco dei documenti richiamati identifica quelli previsti per la pratica; la loro effettiva consegna e accettazione devono essere verificate separatamente. Un elenco non equivale alla consegna dei file. Modifiche successive e nuovi accordi sono documentati in una nuova versione, mantenendo disponibile quella già sottoscritta.",
    "",
    "13. SOTTOSCRIZIONE E APPROVAZIONI SPECIFICHE",
    "La sottoscrizione riguarda questa esatta versione del documento. La conferma tramite codice email viene registrata insieme all’impronta del PDF; non è descritta come firma qualificata o avanzata. Le clausole che richiedono una specifica approvazione devono essere individuate e gestite separatamente prima dell’utilizzo del modello. Il Cliente può chiedere chiarimenti prima di firmare e riceve copia del documento sottoscritto."
  ].join("\n"),
  emailSubject: "Contratto noleggio {{booking.code}}",
  emailBody: [
    "Gentile {{customer.fullName}},",
    "",
    "in allegato trova il contratto relativo alla prenotazione {{booking.code}}.",
    "",
    "Cordiali saluti,"
  ].join("\n")
});

const escapePdfText = (text: string) =>
  text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export const buildSimplePdfBuffer = (title: string, body: string) => {
  const rawLines = [title, "", ...body.split("\n")].map((line) => line.replace(/\s+/g, " ").trim());
  const wrappedLines: string[] = [];
  const maxCharsPerLine = 96;

  for (const rawLine of rawLines) {
    if (!rawLine) {
      wrappedLines.push("");
      continue;
    }
    if (rawLine.length <= maxCharsPerLine) {
      wrappedLines.push(rawLine);
      continue;
    }

    const words = rawLine.split(" ");
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxCharsPerLine) {
        current = candidate;
      } else {
        wrappedLines.push(current);
        current = word;
      }
    }
    if (current) wrappedLines.push(current);
  }

  const lines = wrappedLines.slice(0, 56);
  const streamText = [
    "BT",
    "/F1 10 Tf",
    "12 TL",
    "48 804 Td",
    ...lines
      .map((line, idx) => `${idx === 0 ? "" : "T* "}( ${escapePdfText(line)} ) Tj`)
      .map((x) => x.trim()),
    "ET"
  ].join("\n");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamText, "utf8")} >>\nstream\n${streamText}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  ];
  const header = "%PDF-1.4\n";
  const offsets: number[] = [];
  let cursor = header.length;
  objects.forEach((obj) => {
    offsets.push(cursor);
    cursor += obj.length;
  });
  const xrefStart = cursor;
  const xref =
    `xref\n0 ${objects.length + 1}\n` +
    "0000000000 65535 f \n" +
    offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(header + objects.join("") + xref + trailer, "utf8");
};
