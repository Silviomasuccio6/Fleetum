/** The choice has already taken effect. Only its visual transition runs here. */
export function animateCookieMagnet(panel: HTMLElement, trigger: HTMLButtonElement, finish: () => void) {
  const panelBox = panel.getBoundingClientRect();
  const biscuit = trigger.querySelector<HTMLElement>(".cookie-biscuit")!;
  const target = biscuit.getBoundingClientRect();
  const dx = target.left + target.width / 2 - panelBox.left - panelBox.width / 2;
  const dy = target.top + target.height / 2 - panelBox.top - panelBox.height / 2;
  const sx = 31 / panelBox.width;
  const sy = 28 / panelBox.height;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const transform = (x: number, y: number, width: number, height: number) =>
    `translate(${x}px, ${y}px) scale(${width}, ${height})`;

  const animations = Array.from(panel.children, (child) =>
    child.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 78, easing: "ease-in", fill: "both" }),
  );
  animations.push(panel.animate([
    { transform: "none", borderRadius: getComputedStyle(panel).borderRadius, opacity: 1 },
    { offset: 0.34, transform: transform(dx * 0.09, dy * 0.16, 0.45, 0.48), borderRadius: "64px", opacity: 1 },
    { offset: 0.64, transform: transform(dx * 0.43, dy * 0.67, sx * 1.14, sy * 1.05), borderRadius: "50%", opacity: 1 },
    { transform: transform(dx, dy, sx, sy), borderRadius: "50%", opacity: 0 },
  ], { duration: 390, easing: "cubic-bezier(.34,.04,.22,1)", fill: "both" }));

  const arrival = trigger.animate([
    { transform: "translateX(6px)", opacity: 0 },
    { transform: "translateX(0)", opacity: 1 },
  ], { duration: 106, delay: 288, easing: "ease-out", fill: "both" });
  animations.push(arrival);
  arrival.onfinish = finish;
  window.addEventListener("resize", finish);
  reduced.addEventListener("change", finish);

  return () => {
    window.removeEventListener("resize", finish);
    reduced.removeEventListener("change", finish);
    arrival.onfinish = null;
    animations.forEach((animation) => animation.cancel());
  };
}
