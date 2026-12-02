import type { Metadata } from "next";
import { Breadcrumbs } from "../../components/breadcrumbs";
import { JsonLd } from "../../components/json-ld";
import {
  PageCta,
  SiteFooter,
  SiteHeader,
} from "../../components/site-chrome";
import { PricingExperience } from "../../components/pricing-experience";
import { RoiCalculator } from "../../components/roi-calculator";
import { WebPageJsonLd } from "../../components/web-page-json-ld";
import { faqs, plans, publicOrigin } from "../../lib/site-data";
import { buildMetadata } from "../../lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Prezzi software autonoleggio",
  description:
    "Confronta i piani Fleetum Starter, Pro ed Enterprise. Consulta i prezzi IVA inclusa e richiedi informazioni sul piano che ti interessa.",
  path: "/prezzi",
});

export default function PricingPage() {
  return (
    <>
      <WebPageJsonLd
        name="Prezzi software autonoleggio Fleetum"
        description="Confronta i piani Fleetum Starter, Pro ed Enterprise, i prezzi IVA inclusa e richiedi informazioni sul piano che ti interessa."
        path="/prezzi"
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Fleetum",
          description: "Software per autonoleggi e gestione flotta.",
          url: `${publicOrigin}/prezzi`,
          offers: plans.map((plan) => ({
            "@type": "Offer",
            name: plan.name,
            price: plan.price,
            priceCurrency: "EUR",
            url: `${publicOrigin}/prezzi`,
            priceSpecification: {
              "@type": "UnitPriceSpecification",
              price: plan.price,
              priceCurrency: "EUR",
              billingDuration: "P1M",
              valueAddedTaxIncluded: true,
            },
          })),
        }}
      />
      <SiteHeader />
      <main id="main-content" className="detail-page">
        <section className="detail-hero pricing-page-hero">
          <div className="detail-inner detail-hero-copy">
            <Breadcrumbs items={[{ label: "Prezzi", href: "/prezzi" }]} />
            <span className="kicker">Starter · Pro · Enterprise</span>
            <h1>Confronta prezzi, funzioni e condizioni.</h1>
            <p>
              Confronta funzionalità e prezzi IVA inclusa, poi scegli il piano
              per cui vuoi essere ricontattato.
            </p>
            <div className="price-preview-row">
              {plans.map((plan) => (
                <a
                  key={plan.name}
                  href={`/demo?plan=${plan.name.toLowerCase()}`}
                  data-track="plan_select"
                  data-plan={plan.name.toLowerCase()}
                  data-location="pricing_hero"
                >
                  <span>{plan.name}</span>
                  <strong>{plan.price} €</strong>
                  <small>/mese · Richiedi informazioni</small>
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="detail-scene plans-scene">
          <div className="detail-inner">
            <div className="detail-heading centered-heading">
              <span className="kicker">Prezzi IVA inclusa</span>
              <h2>Scegli il piano adatto alla tua struttura.</h2>
              <p>
                Scegli il piano che ti interessa e inviaci una richiesta. Ti
                ricontatteremo per parlarne.
              </p>
            </div>
            <PricingExperience />
          </div>
        </section>

        <section className="detail-scene roi-scene" id="roi">
          <div className="detail-inner">
            <RoiCalculator />
          </div>
        </section>

        <section className="detail-scene activation-scene">
          <div className="detail-inner activation-layout">
            <div className="detail-heading">
              <h2>Come funziona la richiesta.</h2>
            </div>
            <div className="activation-steps">
              {[
                ["01", "Confronta", "Livello operativo e funzioni necessarie."],
                ["02", "Scegli", "Piano e ciclo di fatturazione."],
                ["03", "Invia la richiesta", "Lascia i tuoi recapiti nel modulo."],
                ["04", "Parla con Fleetum", "Ti ricontatteremo per approfondire."],
              ].map(([number, title, copy]) => (
                <article key={number}>
                  <span>{number}</span>
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="detail-scene faq-page-scene">
          <div className="detail-inner faq-layout">
            <div className="detail-heading">
              <span className="kicker">Domande frequenti</span>
              <h2>Prima di scegliere un piano.</h2>
            </div>
            <div className="faq-list">
              {faqs.map((faq, index) => (
                <details key={faq.question} open={index === 0}>
                  <summary>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    {faq.question}
                  </summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <PageCta title="Valutiamo insieme il piano giusto." />
      </main>
      <SiteFooter />
    </>
  );
}
