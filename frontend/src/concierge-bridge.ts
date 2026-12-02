import "./owner-pages";
import "./lib/supabase";

const root = document.querySelector<HTMLElement>(".app");
const main = document.querySelector<HTMLElement>("main");
const nav = document.querySelector<HTMLElement>(".rail");

if (!root || !main || !nav) {
  throw new Error("VELLARA Concierge layout could not be prepared for its live workspace.");
}

// The uploaded Concierge HTML remains untouched in public/. This bridge maps
// its native elements to the stable hooks expected by the existing desk runtime.
root.id = "owner-desk";
root.dataset.conciergeNative = "true";
main.id = "command-main";
nav.id = "tabs";

const destinations = ["command", "calls", "inbox", "bookings", "properties"];
nav.querySelectorAll<HTMLButtonElement>("button").forEach((button, index) => {
  button.type = "button";
  button.dataset.deskTab = destinations[index] ?? "command";
});

const addWorkflowNav = (tab: string, label: string, svg: string) => {
  const button = document.createElement("button");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.dataset.deskTab = tab;
  button.innerHTML = svg;
  nav.append(button);
};
addWorkflowNav("checkin", "Check-in", '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14"/><path d="M8 8h8M8 12h5M9 19v-3h6v3M3 19h18"/></svg>');
addWorkflowNav("checkout", "Check-out", '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M7 3v4m10-4v4M5 7v13h14V7"/><path d="m9 14 2 2 4-4"/></svg>');
addWorkflowNav("receipts", "Receipts", '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>');

const settingsButton = document.createElement("button");
settingsButton.type = "button";
settingsButton.className = "vellara-settings-nav";
settingsButton.title = "Settings";
settingsButton.setAttribute("aria-label", "Settings");
settingsButton.dataset.deskTab = "settings";
settingsButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"/><path d="m19.4 15 .06.06a1.8 1.8 0 0 1-2.55 2.55l-.06-.06a1.8 1.8 0 0 0-3.07 1.27v.18a1.8 1.8 0 0 1-3.6 0v-.09a1.8 1.8 0 0 0-3.07-1.27l-.06.06a1.8 1.8 0 1 1-2.55-2.55l.06-.06a1.8 1.8 0 0 0-1.27-3.07h-.18a1.8 1.8 0 0 1 0-3.6h.09a1.8 1.8 0 0 0 1.27-3.07l-.06-.06a1.8 1.8 0 1 1 2.55-2.55l.06.06a1.8 1.8 0 0 0 3.07-1.27v-.18a1.8 1.8 0 0 1 3.6 0v.09a1.8 1.8 0 0 0 3.07 1.27l.06-.06a1.8 1.8 0 1 1 2.55 2.55l-.06.06a1.8 1.8 0 0 0 1.27 3.07h.18a1.8 1.8 0 0 1 0 3.6h-.09A1.8 1.8 0 0 0 19.4 15Z"/></svg>';
nav.append(settingsButton);

const conciergeStyle = document.createElement("style");
conciergeStyle.textContent = `
  /* Keep the existing rail visually unchanged while anchoring it to the viewport. */
  .app{grid-template-columns:84px minmax(0,1fr);align-items:start}
  .rail{position:fixed!important;inset:0 auto 0 0;width:84px;height:100vh;min-height:100vh;z-index:60;overflow-y:auto;overscroll-behavior:contain}
  main{grid-column:2;min-width:0;max-width:none;width:100%;box-sizing:border-box}
  /* Native hidden attributes must win over the desk's display:grid/flex rules. */
  .hero[hidden],.grid[hidden],.vellara-workspace[hidden],.vp[hidden]{display:none!important}
  #vp-root.vp{grid-column:1/-1;width:100%;max-width:none;min-width:0;margin:0;padding:24px clamp(24px,3vw,52px) 80px;box-sizing:border-box}
  #vp-root .vp-pg{width:100%;min-width:0}
  #vp-root .vp-k{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
  #vp-root .vp-k .card{min-height:128px;padding:22px 24px}
  #vp-root .vp-k b{font-size:34px}
  #vp-root .vp-ms{grid-template-columns:minmax(0,1.2fr) minmax(340px,1fr);gap:22px}
  #vp-root .vp-pg2{grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:22px}
  #vp-root .vp-bl{grid-template-columns:minmax(0,2fr) minmax(300px,.9fr);gap:22px}
  #vp-root .vp-sg>.card{padding:24px 28px}
  .rail .vellara-settings-nav{margin-top:auto}
  .rail button:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
  .rail button[aria-current="page"]{color:var(--gold);background:var(--s1)}
  @media(max-width:1000px){
    #vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}
    #vp-root .vp-ms,#vp-root .vp-bl{grid-template-columns:1fr}
  }
  @media(max-width:720px){
    .app{grid-template-columns:1fr}
    .rail{display:flex!important;position:fixed!important;z-index:60;left:12px;right:12px;bottom:12px;top:auto;inset:auto 12px 12px;height:62px;min-height:62px;width:auto;flex-direction:row;justify-content:flex-start;align-items:center;gap:2px;padding:6px 8px;border:1px solid var(--line);border-radius:18px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(18px);box-shadow:var(--sh);overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
    .rail .logo{display:none}
    .rail .vellara-settings-nav{margin-top:0;margin-left:auto;flex:0 0 40px}.rail button{flex:0 0 40px;width:40px;height:44px}
    main{grid-column:1;padding:16px 16px 92px!important}
    #vp-root.vp{padding:18px 0 96px}
    #vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}
    #vp-root .vp-ms,#vp-root .vp-bl,#vp-root .vp-sl{grid-template-columns:1fr}
  }
`;
document.head.append(conciergeStyle);

const themeButton = document.getElementById("th");
themeButton?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { window.localStorage.setItem("vl-theme", next); } catch { /* Storage can be unavailable in private contexts. */ }
});
try {
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", (event) => {
    if (!window.localStorage.getItem("vl-theme")) document.documentElement.dataset.theme = event.matches ? "light" : "dark";
  });
} catch { /* Older browsers may not support media-query change listeners. */ }

const workspaceTitle = document.querySelector<HTMLElement>(".top h2");
if (workspaceTitle) workspaceTitle.textContent = "Your workspace";
const receptionistStatus = document.querySelector<HTMLElement>(".top .tr > .pill:last-child");
if (receptionistStatus) receptionistStatus.hidden = true;

const heroChip = document.getElementById("chip");
if (heroChip) heroChip.textContent = "LOADING WORKSPACE";
const heroTitle = document.getElementById("h1");
if (heroTitle) heroTitle.textContent = "Preparing your desk";
const heroSubtitle = document.getElementById("h2");
if (heroSubtitle) heroSubtitle.textContent = "";
const heroCaption = document.getElementById("mt");
if (heroCaption) heroCaption.textContent = "Connecting to your live workspace records";
const heroTimerLabel = document.getElementById("tl");
if (heroTimerLabel) heroTimerLabel.textContent = "Checking workspace";
const arrivalsList = document.querySelector<HTMLElement>(".arr");
if (arrivalsList) {
  arrivalsList.id = "arrivals";
  arrivalsList.replaceChildren();
}
for (const id of ["lines", "need", "recs", "chart"]) {
  document.getElementById(id)?.replaceChildren();
}
for (const id of ["ln", "nn", "cvn"]) {
  const node = document.getElementById(id);
  if (node) node.textContent = "";
}
document.querySelectorAll<HTMLElement>(".kp .dl, .kp svg").forEach((node) => node.remove());

const occupancyRate = document.querySelector<HTMLElement>(".gauge .v");
if (occupancyRate) { occupancyRate.id = "occupancy-rate"; occupancyRate.textContent = "—"; }
const occupancyStats = document.querySelectorAll<HTMLElement>(".gs b");
if (occupancyStats[0]) { occupancyStats[0].id = "occupancy-rooms"; occupancyStats[0].textContent = "—"; }
if (occupancyStats[1]) { occupancyStats[1].id = "occupancy-adr"; occupancyStats[1].textContent = "—"; }
if (occupancyStats[2]) { occupancyStats[2].id = "occupancy-arrivals"; occupancyStats[2].textContent = "0"; }


// The prototype's local call simulator is not an operational control surface.
// Real call state is rendered from Supabase by desk-runtime.ts.
const controls = document.getElementById("ac");
if (controls) {
  controls.setAttribute("aria-hidden", "true");
  controls.style.display = "none";
}

void import("./desk-runtime");
