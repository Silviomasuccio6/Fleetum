import { Link, useLocation } from "react-router-dom";
import { AccessShell } from "../../components/layout/access-shell";
import { getDemoHref } from "../../routes/public-home";
import { getAccessLoginPath } from "./access-flow";

// Keep old links useful without posting any data, starting OAuth or resuming a session.
export const SignupPage = () => {
  const { search } = useLocation();
  return (
    <AccessShell title="Accesso su invito" description="Per creare il tuo profilo, apri il collegamento nell’email di invito.">
      <div className="access-form">
        <p className="access-hint">
          Vuoi conoscere Fleetum? Raccontaci come gestisci la tua flotta. Ti ricontatteremo per una demo.
        </p>
        <div className="access-actions">
          <a className="inline-flex items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            href={getDemoHref(search)} referrerPolicy="no-referrer">
            Richiedi informazioni
          </a>
          <Link className="access-link" to={getAccessLoginPath(search)}>Torna al login</Link>
        </div>
      </div>
    </AccessShell>
  );
};
