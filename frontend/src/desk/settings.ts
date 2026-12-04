import { esc } from "./format";
import { LANGUAGES, label } from "./logic";
import { getSetup } from "./store";
import type { ReceptionistRow, SetupData } from "./types";
import { dataNotes, empty, mountDeskPage } from "./ui";

const kv = (rows: Array<[string, string | null | undefined]>) => rows.map(([k, v]) => `<div class="dk-row"><div><b>${esc(k)}</b></div><div class="e"><span>${esc(v || "Not set")}</span></div></div>`).join("");
const statusPill = (s: string | null) => `<span class="vp-t ${s === "active" || !s ? "" : "q"}">${esc(label({ active: "Active", paused: "Paused", disabled: "Disabled", draft: "Draft" }, s, "Active"))}</span>`;

export function mountSettings(el: HTMLElement): void {
  mountDeskPage<SetupData>(el, {
    page: "settings",
    sub: (tab) => ({ receptionist: "Who answers your phone and how it is set up", voice: "The greeting guests hear and the language it is spoken in", numbers: "The numbers your receptionist answers", business: "How your business is described", handover: "When the receptionist passes a call to you" })[tab] ?? "",
    load: () => getSetup(),
    render: (tab, body, setup) => {
      if (!setup) return;
      const notes = dataNotes(setup, ["receptionists", "phone_numbers", "number_routes", "business_profile"]), r = setup.receptionists[0];
      if (tab === "voice") return voice(body, r, notes);
      if (tab === "numbers") return numbers(body, setup, notes);
      if (tab === "business") return business(body, setup, notes);
      if (tab === "handover") return handover(body, notes);
      body.innerHTML = notes + (r ? `<div class="card"><div class="vp-dh"><div class="vp-av">AI</div><div><b>${esc(r.display_name)}</b><small>${esc(r.description || "Your AI receptionist")}</small></div>${statusPill(r.status)}</div>${kv([["Language", label(Object.fromEntries(LANGUAGES), r.language_code, "English")], ["Time zone", r.timezone], ["Numbers answered", String(setup.routes.filter((x) => x.receptionist_instance_id === r.id && x.is_enabled).length)]])}<p class="dk-sub" style="margin:14px 0 0">Change the greeting and language on the Voice and language tab.</p></div>` : empty("No receptionist yet", "A receptionist is created when your workspace setup is finished."));
    },
  });
}

/** Read-only until greeting/language updates have a verified server-side operation and RLS policy. */
function voice(body: HTMLElement, r: ReceptionistRow | undefined, notes: string): void {
  if (!r) { body.innerHTML = notes + empty("No receptionist yet", "A receptionist is created when your workspace setup is finished."); return; }
  body.innerHTML = notes + `<div class="card"><h3>Voice and language</h3>
    <div class="dk-row"><div><b>Voice style</b><small>Voice styles are not stored in the current settings schema.</small></div><div class="e"><span class="vp-t q">Not configured</span></div></div>
    <div class="dk-row"><div><b>Language</b><small>Current receptionist language</small></div><div class="e"><span>${esc(label(Object.fromEntries(LANGUAGES), r.language_code, "English"))}</span></div></div>
    <div style="padding-top:14px;border-top:1px solid var(--line)"><b>Greeting</b><p style="margin:8px 0 0;white-space:pre-wrap">${esc(r.greeting || "No greeting saved")}</p></div>
    <p class="dk-sub" style="margin:14px 0 0">Editing is temporarily read-only until the server-side permission path is verified.</p></div>`;
}
function numbers(body: HTMLElement, setup: SetupData, notes: string): void {
  const name = new Map(setup.receptionists.map((r) => [r.id, r.display_name]));
  body.innerHTML = notes + (setup.phoneNumbers.length ? `<div class="card"><h3>Phone numbers</h3>${setup.phoneNumbers.map((n) => {
    const routes = setup.routes.filter((x) => x.phone_number_id === n.id);
    return `<div class="dk-row"><div style="min-width:0"><b>${esc(n.phone_e164)}</b><small>${esc(n.label || "No label")} · ${routes.length ? routes.map((x) => `${esc(name.get(x.receptionist_instance_id) ?? "Receptionist")} (${esc(x.channel ?? "voice")}${x.is_enabled ? "" : ", off"})`).join(", ") : "Not routed to a receptionist"}</small></div><div class="e"><span class="vp-t ${n.verification_status === "verified" ? "" : "q"}">${esc(label({ verified: "Verified", pending: "Pending", failed: "Failed" }, n.verification_status, "Not verified"))}</span><br><small>${esc(n.status ?? "")}</small></div></div>`;
  }).join("")}<p class="dk-sub" style="margin:14px 0 0">Numbers and routing are shown here for reference. Adding or changing a number is not connected to this page yet.</p></div>` : empty("No phone numbers yet", "Add and verify a number during workspace setup so the receptionist can answer it."));
}

function business(body: HTMLElement, setup: SetupData, notes: string): void {
  const b = setup.business;
  body.innerHTML = notes + (b ? `<div class="card"><h3>${esc(b.display_name || "Your business")}</h3><p class="dk-sub" style="margin-top:0">${esc(b.description || "No description added yet.")}</p>${kv([["Legal name", b.legal_name], ["Business type", b.business_type?.replaceAll("_", " ")], ["Contact email", b.contact_email], ["Contact phone", b.contact_phone_e164], ["Website", b.website_url], ["Location", [b.city, b.region, b.country_code].filter(Boolean).join(", ")], ["Time zone", b.timezone], ["Currency", b.currency]])}<p class="dk-sub" style="margin:14px 0 0">Editing the business profile is not connected to this page yet.</p></div>` : empty("No business profile yet", "Your business profile is created during workspace setup."));
}

function handover(body: HTMLElement, notes: string): void {
  const items: Array<[string, string, string]> = [
    ["Handover rules", "When the receptionist should pass a call to a person, and who it goes to.", "A settings table for handover rules and a routing target."],
    ["Desk hours", "The hours your front desk is staffed, so calls outside them are handled differently.", "Opening hours per day in the receptionist settings."],
    ["Notifications", "How you are told about missed calls, new bookings and unpaid balances.", "Notification preferences per user and a delivery channel."],
  ];
  body.innerHTML = notes + `<div class="dk-note">These are not connected yet. Your current settings have no place to store them, so nothing here can be switched on. See docs/proposed-backend.md.</div><div class="dk-grid">${items.map(([t, d, n]) => `<div class="card"><h3>${esc(t)}</h3><p class="dk-sub" style="margin-top:-6px">${esc(d)}</p><span class="vp-t q">Not connected yet</span><p class="dk-sub" style="margin:12px 0 0">Needs: ${esc(n)}</p></div>`).join("")}</div>`;
}