export function getPublicHomeHref(): string {
  return typeof window !== "undefined" && window.location.hostname === "app.fleetum.it"
    ? "https://fleetum.it/"
    : "/";
}

// Forward only a single public plan code. Never carry login, invitation or campaign parameters.
export function getDemoHref(search = ""): string {
  const values = new URLSearchParams(search).getAll("plan");
  const plan = values.length === 1 ? values[0] : "";
  const suffix = ["starter", "pro", "enterprise"].includes(plan) ? "?plan=" + plan : "";
  return getPublicHomeHref() + "demo" + suffix;
}
