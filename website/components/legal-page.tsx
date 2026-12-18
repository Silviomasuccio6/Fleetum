import type { legalDocuments } from "../lib/site-data";
import { Breadcrumbs } from "./breadcrumbs";
import { SiteFooter, SiteHeader } from "./site-chrome";

type Document = (typeof legalDocuments)[keyof typeof legalDocuments];

export function LegalPage({ document }: { document: Document }) {
  const path = `/${document.eyebrow.toLowerCase()}`;
  const revised = "revision" in document;
  const sections: ReadonlyArray<readonly [string, string, string?]> = document.items;

  return (
    <>
      <SiteHeader />
      <main id="main-content" className="detail-page">
        <section className="detail-hero legal-hero">
          <div className="detail-inner">
            <Breadcrumbs items={[{ label: document.eyebrow, href: path }]} />
            <span className="kicker">{document.eyebrow}</span>
            <h1>{document.title}</h1>
            <p>{document.intro}</p>
            <strong className="version-pill">
              {revised ? `Versione ${document.revision} · In revisione` : "Bozza tecnica · aggiornata 2026-07-28"}
            </strong>
          </div>
        </section>

        <section className="detail-scene legal-scene">
          <div className="detail-inner">
            {revised && <p className="legal-contact">Contatto privacy · <a href="mailto:info@fleetum.it">info@fleetum.it</a></p>}
            <div className="legal-grid">
              {sections.map(([title, copy, id], index) => (
                <article key={title} id={id} className={id ? "legal-section-target" : undefined}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <h2>{title}</h2>
                  <p>{copy}</p>
                  {id === "trasferimenti" && <p><a href="https://resend.com/legal/dpa" rel="noreferrer">Accordo sul trattamento dei dati di Resend</a></p>}
                  {id === "fornitori-cookie" && <p><a href="/privacy#destinatari">Destinatari e trasferimenti</a></p>}
                  {id === "diritti" && <p><a href="https://www.garanteprivacy.it/i-miei-diritti">Come esercitare i diritti e presentare un reclamo</a></p>}
                  {id === "sicurezza-statistiche" && <p><a href="/cookie">Leggi come gestire le preferenze cookie</a></p>}
                  {id === "eventi" && <p><a href="/privacy#diritti">Diritti e contatto del titolare</a></p>}
                </article>
              ))}
            </div>
            {!revised && <aside className="legal-note">
              <strong>Nota importante</strong>
              <p>
                Questi documenti sono predisposizioni operative. Per pieno
                valore legale servono revisione professionale, dati societari
                definitivi, elenco subfornitori e versionamento approvato.
              </p>
            </aside>}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
