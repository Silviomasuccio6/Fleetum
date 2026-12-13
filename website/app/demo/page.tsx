import type { Metadata } from "next";
import { Breadcrumbs } from "../../components/breadcrumbs";
import { DemoForm } from "../../components/demo-form";
import { SiteFooter, SiteHeader } from "../../components/site-chrome";
import { WebPageJsonLd } from "../../components/web-page-json-ld";
import { buildMetadata } from "../../lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Demo gestionale autonoleggio",
  description:
    "Chiedi informazioni sui piani Fleetum o richiedi una demo personalizzata per il tuo autonoleggio.",
  path: "/demo",
});

export default function DemoPage() {
  return (
    <>
      <WebPageJsonLd
        name="Demo gestionale autonoleggio Fleetum"
        description="Chiedi informazioni sui piani Fleetum o richiedi una demo personalizzata per il tuo autonoleggio."
        path="/demo"
      />
      <SiteHeader />
      <main id="main-content" className="detail-page">
        <section className="demo-page">
          <div className="detail-inner demo-layout">
            <div className="demo-copy">
              <Breadcrumbs items={[{ label: "Demo", href: "/demo" }]} />
              <span className="kicker">Contatti Fleetum</span>
              <h1>Parliamo del tuo autonoleggio.</h1>
              <p>
                Chiedi informazioni su un piano o richiedi una demo
                personalizzata di 20 minuti.
              </p>
              <a className="demo-tour-link" href="/tour" data-track="hero_cta_click" data-location="demo_intro" data-target="tour">
                Preferisci vedere prima il prodotto? Apri la demo interattiva.
              </a>
              <div className="demo-steps">
                <article>
                  <span>01</span>
                  <div>
                    <strong>Indica i tuoi recapiti</strong>
                    <p>Nome ed email di lavoro. Puoi indicare anche la dimensione della flotta.</p>
                  </div>
                </article>
                <article>
                  <span>02</span>
                  <div>
                    <strong>Scegli una preferenza</strong>
                    <p>Indica il piano che ti interessa o quando preferisci fare la demo.</p>
                  </div>
                </article>
                <article>
                  <span>03</span>
                  <div>
                    <strong>Ricevi una risposta</strong>
                    <p>
                      Ti ricontatteremo per rispondere alla richiesta o
                      confermare l’appuntamento.
                    </p>
                  </div>
                </article>
              </div>
            </div>
            <DemoForm />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
