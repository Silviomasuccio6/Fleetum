import { ArrowLeft } from "lucide-react";
import { getPublicHomeHref } from "../../../presentation/routes/public-home";

export const AuthBackToWebsite = () => {
  return (
    <a
      className="premium-login-back-link"
      href={getPublicHomeHref()}
      data-cursor="hover"
      aria-label="Torna al sito Fleetum"
    >
      <ArrowLeft aria-hidden="true" strokeWidth={2} />
      <span>Torna al sito</span>
    </a>
  );
};
