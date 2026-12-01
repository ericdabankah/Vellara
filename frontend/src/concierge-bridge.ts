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

// The prototype's local call simulator is not an operational control surface.
// Real call state is rendered from Supabase by desk-runtime.ts.
const controls = document.getElementById("ac");
if (controls) {
  controls.setAttribute("aria-hidden", "true");
  controls.style.display = "none";
}

void import("./desk-runtime");
