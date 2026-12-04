import { ArrowLeft } from "lucide-react";

export const AuthBackToWebsite = () => {
  const isProductionApp = typeof window !== "undefined" && window.location.hostname === "app.fleetum.it";

  return (
    <a
      className="premium-login-back-link"
      href={isProductionApp ? "https://fleetum.it/" : "/"}
      data-cursor="hover"
      aria-label="Torna al sito Fleetum"
    >
      <ArrowLeft aria-hidden="true" strokeWidth={2} />
      <span>Torna al sito</span>
    </a>
  );
};
