// @ts-expect-error Browser-side page module exposes its API through window.VP.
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

const settingsButton = document.createElement("button");
settingsButton.type = "button";
settingsButton.className = "vellara-settings-nav";
settingsButton.title = "Settings";
settingsButton.setAttribute("aria-label", "Settings");
settingsButton.dataset.deskTab = "settings";
settingsButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10" cy="10" r="3"/><path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4m8.8 8.8 1.4 1.4m0-11.6-1.4 1.4m-8.8 8.8-1.4 1.4"/></svg>';
nav.append(settingsButton);

const conciergeStyle = document.createElement("style");
conciergeStyle.textContent = `
  .rail{position:relative}
  .rail .vellara-settings-nav{margin-top:auto}
  .rail button:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
  .rail button[aria-current="page"]{color:var(--gold);background:var(--s1)}
  @media(max-width:720px){
    .app{grid-template-columns:1fr}
    .rail{display:flex!important;position:fixed;z-index:50;left:12px;right:12px;bottom:12px;top:auto;height:62px;width:auto;flex-direction:row;justify-content:space-around;align-items:center;padding:6px 10px;border:1px solid var(--line);border-radius:18px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(18px);box-shadow:var(--sh)}
    .rail .logo{display:none}
    .rail .vellara-settings-nav{margin-top:0}
    main{padding-bottom:92px!important}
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
