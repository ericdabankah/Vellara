import { esc, fmtDate, initials } from "./format";
import { isoDate, label, propertyStats } from "./logic";
import { formatAmount, formatMinor } from "./money";
import { navigate } from "./route";
import { getBoth } from "./store";
import type { DeskData, PropertyRow, SetupData } from "./types";
import { dataNotes, empty, mountDeskPage } from "./ui";

type Loaded = { setup: SetupData; desk: DeskData };
const S = { prop: "all", status: "all" };
const ROOM_STATUS: Record<string, string> = { available: "Available", occupied: "Occupied", cleaning: "Cleaning", maintenance: "Maintenance", out_of_service: "Out of service", reserved: "Reserved" };
const place = (p: PropertyRow) => [p.property_type ?? p.vertical, [p.city, p.region].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "Details not added yet";

export function mountProperties(el: HTMLElement): void {
  mountDeskPage<Loaded>(el, {
    page: "properties",
    sub: (tab) => ({ portfolio: "Occupancy, revenue and rates for each property", rooms: "Every room, its status and who is in it now" })[tab] ?? "",
    actions: () => `<button type="button" class="btn o">+ Add property</button>`,
    load: getBoth,
    render: (tab, body, data) => {
      if (!data) return;
      const { setup, desk } = data, today = isoDate(new Date());
      const notes = dataNotes(setup, ["properties"]) + dataNotes(desk, ["rooms", "reservations", "payments"]);
      if (!setup.properties.length) { body.innerHTML = notes + empty("No properties yet", "Add your first property to see occupancy, revenue and rooms here."); return; }
      if (tab === "rooms") return rooms(body, setup, desk, notes);
      portfolio(body, setup, desk, notes, today);
    },
  });
}

function portfolio(body: HTMLElement, setup: SetupData, desk: DeskData, notes: string, today: string): void {
  const C = 2 * Math.PI * 30;
  body.innerHTML = notes + `<div class="vp-pg2">${setup.properties.map((p) => {
    const s = propertyStats(p, desk.rooms, desk.reservations, desk.payments, today), pct = s.occupancy === null ? null : Math.round(s.occupancy * 100);
    const live = p.is_available !== false && (p.status ?? "active") === "active";
    return `<button type="button" class="card vp-pc dk-link" data-prop="${esc(p.id)}" aria-label="Open rooms for ${esc(p.name)}"><div class="vp-cv"><b class="serif">${esc(p.name)}</b><span>${esc(place(p))}</span></div><div class="vp-bd">
      <div class="vp-oc"><svg class="r" viewBox="0 0 78 78" aria-hidden="true"><circle cx="39" cy="39" r="30" fill="none" stroke="var(--line)" stroke-width="7"/>${pct ? `<circle cx="39" cy="39" r="30" fill="none" stroke="var(--g2)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C * (pct / 100)} ${C}" transform="rotate(-90 39 39)"/>` : ""}</svg><div style="flex:1"><b class="serif">${pct === null ? "—" : `${pct}%`}</b><small>${pct === null ? "No rooms to measure yet" : `${s.occupied} of ${s.sellable} rooms in house`}</small></div><span class="vp-t ${live ? "" : "q"}">${live ? "Live" : "Not available"}</span></div>
      <div class="vp-g3"><div><b>${esc(formatAmount(s.weekRevenue))}</b><small>Paid, last 7 days</small></div><div><b>${s.avgRate === null ? "—" : esc(formatAmount(s.avgRate))}</b><small>Avg rate / night</small></div><div><b>${s.rooms}</b><small>Rooms</small></div></div></div></button>`;
  }).join("")}</div>`;
  body.onclick = (event) => { const b = (event.target as HTMLElement).closest<HTMLElement>("[data-prop]"); if (b) { S.prop = b.dataset.prop || "all"; S.status = "all"; navigate("properties", "rooms"); } };
}

function rooms(body: HTMLElement, setup: SetupData, desk: DeskData, notes: string): void {
  const paint = () => {
    const inHouse = new Map(desk.reservations.filter((r) => r.status === "checked_in" && r.room_id).map((r) => [r.room_id as string, r]));
    const guestName = (id: string | null) => desk.guests.find((g) => g.id === id)?.full_name;
    const propName = new Map(setup.properties.map((p) => [p.id, p.name]));
    const list = desk.rooms.filter((r) => (S.prop === "all" || r.property_id === S.prop) && (S.status === "all" || r.status === S.status));
    const statuses = [...new Set(desk.rooms.map((r) => r.status ?? "available"))];
    body.innerHTML = notes + `<div class="vp-tb">${setup.properties.length > 1 ? `<select class="dk-in" style="max-width:260px" data-prop-filter aria-label="Property"><option value="all">All properties</option>${setup.properties.map((p) => `<option value="${esc(p.id)}" ${p.id === S.prop ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>` : "<span></span>"}<div class="vp-seg" role="group" aria-label="Filter by room status">${[["all", "All"], ...statuses.map((s) => [s, label(ROOM_STATUS, s)])].map(([k, l]) => `<button type="button" data-s="${esc(k)}" class="${k === S.status ? "a" : ""}" aria-pressed="${k === S.status}">${esc(l)}</button>`).join("")}</div></div>`
      + (desk.rooms.length ? `<div class="card">${list.map((r) => {
        const stay = inHouse.get(r.id), who = stay ? guestName(stay.guest_id) : undefined;
        return `<div class="dk-row"><span class="vp-av">${esc(initials(r.room_number))}</span><div style="flex:1;min-width:0"><b>Room ${esc(r.room_number)}</b><small>${esc([r.room_type, r.capacity ? `sleeps ${r.capacity}` : "", setup.properties.length > 1 ? propName.get(r.property_id ?? "") : ""].filter(Boolean).join(" · "))}</small></div><div class="e"><span class="vp-t ${r.status === "maintenance" || r.status === "out_of_service" ? "bad" : r.status === "occupied" ? "" : "q"}">${esc(label(ROOM_STATUS, r.status, "Available"))}</span><br><small>${esc(formatMinor(r.nightly_rate_minor, r.currency ?? "GHS"))} a night${who ? ` · ${esc(who)} until ${fmtDate(stay?.departure_date)}` : ""}</small></div></div>`;
      }).join("") || "<small>No rooms match.</small>"}</div>` : empty(desk.errors.rooms ? "Rooms could not be loaded" : "No rooms to show", desk.errors.rooms ? "Refresh to try again." : "Your role may not see room inventory, or no rooms have been added yet."));
  };
  body.onclick = (event) => { const b = (event.target as HTMLElement).closest<HTMLElement>("[data-s]"); if (b) { S.status = b.dataset.s || "all"; paint(); } };
  body.onchange = (event) => { const t = event.target as HTMLSelectElement; if (t.matches("[data-prop-filter]")) { S.prop = t.value; paint(); } };
  paint();
}