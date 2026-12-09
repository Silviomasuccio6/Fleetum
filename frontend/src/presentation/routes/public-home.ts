export function getPublicHomeHref(): string {
  return typeof window !== "undefined" && window.location.hostname === "app.fleetum.it"
    ? "https://fleetum.it/"
    : "/";
}
