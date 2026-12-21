import "./owner-pages";
import "./lib/supabase";

const fragment = document.querySelector<HTMLElement>("#owner-desk[data-vellara-console-fragment]");
const app = fragment
  ? fragment.querySelector<HTMLElement>(".app")
  : document.querySelector<HTMLElement>(".app");
const root = fragment ?? app;
const main = app?.querySelector<HTMLElement>("main");
const nav = app?.querySelector<HTMLElement>(".rail");
const fragmentMode = Boolean(fragment);

if (!root || !app || !main || !nav) {
  throw new Error("VELLARA Concierge layout could not be prepared for its live workspace.");
}

// In production-shell mode, only the Console content is mounted here. The
// supplied shell owns the visible header, navigation, dock and theme control.
root.id = "owner-desk";
root.dataset.conciergeNative = "true";
main.id = "command-main";
nav.id = "tabs";

const pagesApi = (window as any).VP;
const pagesRoot = document.getElementById("vp-root");
if (pagesApi && pagesRoot && !pagesRoot.querySelector(".vp-pg")) {
  pagesApi.mount(pagesRoot);
}

const tabForLabel: Record<string, string> = {
  console: "command",
  calls: "calls",
  guests: "inbox",
  "guest inbox": "inbox",
  bookings: "bookings",
  "front desk": "frontdesk",
  properties: "properties",
  settings: "settings",
};
nav.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
  button.type = "button";
  const label = (button.title || button.getAttribute("aria-label") || button.textContent || "").trim().toLowerCase();
  const tab = tabForLabel[label];
  if (tab) button.dataset.deskTab = tab;
  else button.removeAttribute("data-desk-tab");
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
addWorkflowNav("knowledge", "AI Knowledge", '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16M8 7h8M8 11h8M8 15h5"/></svg>');


let settingsButton = nav.querySelector<HTMLButtonElement>('button[title="Settings"], button[aria-label="Settings"]');
if (!settingsButton) {
  settingsButton = document.createElement("button");
  settingsButton.type = "button";
  settingsButton.title = "Settings";
  settingsButton.setAttribute("aria-label", "Settings");
  settingsButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"/><path d="m19.4 15 .06.06a1.8 1.8 0 0 1-2.55 2.55l-.06-.06a1.8 1.8 0 0 0-3.07 1.27v.18a1.8 1.8 0 0 1-3.6 0v-.09a1.8 1.8 0 0 0-3.07-1.27l-.06.06a1.8 1.8 0 1 1-2.55-2.55l.06-.06a1.8 1.8 0 0 0-1.27-3.07h-.18a1.8 1.8 0 0 1 0-3.6h.09a1.8 1.8 0 0 0 1.27-3.07l-.06-.06a1.8 1.8 0 1 1 2.55-2.55l.06.06a1.8 1.8 0 0 0 3.07-1.27v-.18a1.8 1.8 0 0 1 3.6 0v.09a1.8 1.8 0 0 0 3.07 1.27l.06-.06a1.8 1.8 0 1 1 2.55 2.55l-.06.06a1.8 1.8 0 0 0 1.27 3.07h.18a1.8 1.8 0 0 1 0 3.6h-.09A1.8 1.8 0 0 0 19.4 15Z"/></svg>';
  nav.append(settingsButton);
}
settingsButton.classList.add("vellara-settings-nav");
settingsButton.dataset.deskTab = "settings";

const conciergeStyle = document.createElement("style");
conciergeStyle.textContent = fragmentMode ? `
  #owner-desk .app{display:block!important;grid-template-columns:minmax(0,1fr)!important;min-height:0!important;width:100%!important}
  #owner-desk .rail{display:none!important}
  #owner-desk main{display:block!important;grid-column:1!important;grid-row:1!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
  #owner-desk .hero[hidden],#owner-desk .grid[hidden],#owner-desk .vellara-workspace[hidden],#owner-desk .vp[hidden]{display:none!important}
  #owner-desk #vp-root.vp{grid-column:1/-1;width:100%;max-width:none;min-width:0;margin:0;padding:24px clamp(24px,3vw,52px) 80px;box-sizing:border-box}
  #owner-desk #vp-root .vp-pg{width:100%;min-width:0}
  #owner-desk #vp-root .vp-k{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
  #owner-desk #vp-root .vp-k .card{min-height:128px;padding:22px 24px}
  #owner-desk #vp-root .vp-k b{font-size:34px}
  #owner-desk #vp-root .vp-ms{grid-template-columns:minmax(0,1.2fr) minmax(340px,1fr);gap:22px}
  #owner-desk #vp-root .vp-pg2{grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:22px}
  #owner-desk #vp-root .vp-bl{grid-template-columns:minmax(0,2fr) minmax(300px,.9fr);gap:22px}
  @media(max-width:1000px){#owner-desk #vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}#owner-desk #vp-root .vp-ms,#owner-desk #vp-root .vp-bl{grid-template-columns:1fr}}
  @media(max-width:720px){#owner-desk #vp-root.vp{padding:18px 0 24px}#owner-desk #vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}#owner-desk #vp-root .vp-ms,#owner-desk #vp-root .vp-bl,#owner-desk #vp-root .vp-sl{grid-template-columns:1fr}}
` : `
  .app{grid-template-columns:84px minmax(0,1fr);align-items:start}
  .rail{position:fixed!important;inset:0 auto 0 0;width:84px;height:100vh;min-height:100vh;z-index:60;overflow-y:auto;overscroll-behavior:contain}
  main{grid-column:2;min-width:0;max-width:none;width:100%;box-sizing:border-box}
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
  @media(max-width:1000px){#vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}#vp-root .vp-ms,#vp-root .vp-bl{grid-template-columns:1fr}}
  @media(max-width:720px){.app{grid-template-columns:1fr}.rail{display:flex!important;position:fixed!important;z-index:60;left:12px;right:12px;bottom:12px;top:auto;inset:auto 12px 12px;height:62px;min-height:62px;width:auto;flex-direction:row;justify-content:flex-start;align-items:center;gap:2px;padding:6px 8px;border:1px solid var(--line);border-radius:18px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(18px);box-shadow:var(--sh);overflow-x:auto;overflow-y:hidden;scrollbar-width:none}.rail .logo{display:none}.rail .vellara-settings-nav{margin-top:0;margin-left:auto;flex:0 0 40px}.rail button{flex:0 0 40px;width:40px;height:44px}main{grid-column:1;padding:16px 16px 92px!important}#vp-root.vp{padding:18px 0 96px}#vp-root .vp-k{grid-template-columns:repeat(2,minmax(0,1fr))}#vp-root .vp-ms,#vp-root .vp-bl,#vp-root .vp-sl{grid-template-columns:1fr}}
`;
document.head.append(conciergeStyle);

if (fragmentMode) {
  const syncTheme = () => { root.dataset.theme = document.documentElement.dataset.theme || "light"; };
  syncTheme();
  new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // Route every production-shell navigation surface into the single live Console state.
  const shellTabMap: Record<string, string> = {
    console: "command", dashboard: "command", calls: "calls",
    "ai calls & records": "calls", "ai call records": "calls",
    guests: "inbox", "guest inbox": "inbox", bookings: "bookings",
    "front desk": "frontdesk", properties: "properties", settings: "settings",
  };
  const routeShellControl = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>("button");
    if (!button) return;
    const label = (button.title || button.getAttribute("aria-label") || button.textContent || "").trim().toLowerCase().replace(/\s+/g, " ");
    const tab = shellTabMap[label];
    if (!tab) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    nav.querySelector<HTMLButtonElement>('[data-desk-tab="' + tab + '"]')?.click();
    if (shellOperations?.contains(button)) shellOperations.classList.remove("on");
  };
  const shellRail = document.querySelector<HTMLElement>("body > .app > .rail, .app > .rail");
  const shellDock = document.getElementById("dock");
  const shellOperations = document.getElementById("opm");
  const shellSlim = document.getElementById("sx");
  [shellRail, shellDock, shellOperations, shellSlim].forEach((surface) => {
    surface?.addEventListener("click", routeShellControl, true);
  });
  const syncShellActiveState = () => {
    const active = nav.querySelector<HTMLButtonElement>("[data-desk-tab].on")?.dataset.deskTab || "";
    const labels: Record<string, string> = { command: "console", calls: "calls", inbox: "guests", bookings: "bookings", frontdesk: "front desk", properties: "properties", settings: "settings" };
    const activeLabel = labels[active] || "";
    [shellRail, shellDock, shellOperations, shellSlim].forEach((surface) => {
      surface?.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
        const label = (button.title || button.getAttribute("aria-label") || button.textContent || "").trim().toLowerCase().replace(/\s+/g, " ");
        button.classList.toggle("on", label === activeLabel || (active === "calls" && label === "ai calls & records") || (active === "inbox" && label === "guest inbox"));
      });
    });
  };
  nav.addEventListener("click", (event) => {
    if ((event.target as Element | null)?.closest("button[data-desk-tab]")) requestAnimationFrame(syncShellActiveState);
  });
  new MutationObserver(syncShellActiveState).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] });
  syncShellActiveState();
} else {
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
}

const heroChip = root.querySelector<HTMLElement>("#chip");
if (heroChip) heroChip.textContent = "LOADING WORKSPACE";
const heroTitle = root.querySelector<HTMLElement>("#h1");
if (heroTitle) heroTitle.textContent = "Preparing your desk";
const heroSubtitle = root.querySelector<HTMLElement>("#h2");
if (heroSubtitle) heroSubtitle.textContent = "";
const heroCaption = root.querySelector<HTMLElement>("#mt");
if (heroCaption) heroCaption.textContent = "Connecting to your live workspace records";
const heroTimerLabel = root.querySelector<HTMLElement>("#tl");
if (heroTimerLabel) heroTimerLabel.textContent = "Checking workspace";
const arrivalsList = root.querySelector<HTMLElement>(".arr");
if (arrivalsList) {
  arrivalsList.id = "arrivals";
  arrivalsList.replaceChildren();
}
for (const id of ["lines", "need", "recs", "chart"]) root.querySelector(`#${id}`)?.replaceChildren();
for (const id of ["ln", "nn", "cvn"]) {
  const node = root.querySelector<HTMLElement>(`#${id}`);
  if (node) node.textContent = "";
}
root.querySelectorAll<HTMLElement>(".kp .dl, .kp svg").forEach((node) => node.remove());

const occupancyRate = root.querySelector<HTMLElement>(".gauge .v");
if (occupancyRate) { occupancyRate.id = "occupancy-rate"; occupancyRate.textContent = "—"; }
const occupancyStats = root.querySelectorAll<HTMLElement>(".gs b");
if (occupancyStats[0]) { occupancyStats[0].id = "occupancy-rooms"; occupancyStats[0].textContent = "—"; }
if (occupancyStats[1]) { occupancyStats[1].id = "occupancy-adr"; occupancyStats[1].textContent = "—"; }
if (occupancyStats[2]) { occupancyStats[2].id = "occupancy-arrivals"; occupancyStats[2].textContent = "0"; }

// The prototype's local call simulator is not an operational control surface.
// Real call state is rendered from Supabase by desk-runtime.ts.
const controls = root.querySelector<HTMLElement>("#ac");
if (controls) {
  controls.setAttribute("aria-hidden", "true");
  controls.style.display = "none";
}

void import("./desk-runtime");
