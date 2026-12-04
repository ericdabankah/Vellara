import { setGuestVip } from "./deskApi";
import { esc, fmtDate, initials } from "./format";
import { buildIndex, guestStats, isAtRisk, isVip, isoDate, label, segmentOf, SOURCE_LABEL, STATUS_LABEL } from "./logic";
import type { GuestStats, Index, Segment } from "./logic";
import { formatAmount, formatMinor, round2 } from "./money";
import { navigate } from "./route";
import { selectOnArrival, invalidate } from "./store";
import type { DeskData, GuestRow } from "./types";
import { dataNotes, empty, keepFocus, mountDeskPage, toast } from "./ui";

type Filter = "all" | Segment;
const S: { q: string; seg: Filter; sel: string } = { q: "", seg: "all", sel: "" };
/** Used by Calls to open a caller's guest profile. */
export function focusGuest(id: string): void { S.sel = id; S.q = ""; S.seg = "all"; }
const SEG_LABEL: Record<Segment, string> = { vip: "VIP", returning: "Returning", new: "New" };

const kpis = (items: Array<[string, string | number, string]>) =>
  `<div class="vp-k">${items.map(([a, b, c]) => `<div class="card"><small>${esc(a)}</small><b class="serif">${esc(b)}</b><i>${esc(c)}</i></div>`).join("")}</div>`;
const segButtons = (items: Array<[string, string]>, cur: string) =>
  `<div class="vp-seg" role="group" aria-label="Filter guests">${items.map(([k, l]) => `<button type="button" data-f="${k}" class="${k === cur ? "a" : ""}" aria-pressed="${k === cur}">${esc(l)}</button>`).join("")}</div>`;

export function mountGuests(el: HTMLElement): void {
  mountDeskPage(el, {
    page: "guests",
    sub: (tab) => ({ directory: "Who stays with you, what they have paid and what is outstanding", segments: "Groups of guests and how much each is worth", value: "Guests ranked by what they have paid" })[tab] ?? "",
    actions: () => `<button type="button" class="btn" data-add-guest>+ Register guest</button>`,
    render: (tab, body, data) => {
      if (!data) return;
      const idx = buildIndex(data), today = isoDate(new Date());
      const stats = new Map(data.guests.map((g) => [g.id, guestStats(g, idx, today)]));
      const notes = dataNotes(data, ["guests", "reservations", "payments", "folios"]);
      if (tab === "segments") return segments(body, data, stats, notes, today);
      if (tab === "value") return value(body, data, stats, notes);
      return directory(body, data, idx, stats, notes);
    },
  });
}

const matches = (g: GuestRow, q: string) => !q || [g.full_name, g.phone_e164, g.email, g.guest_code].some((v) => (v ?? "").toLowerCase().includes(q));

function directory(body: HTMLElement, data: DeskData, idx: Index, stats: Map<string, GuestStats>, notes: string): void {
  const money = !data.errors.payments;
  const paid = round2([...stats.values()].reduce((s, x) => s + x.paid, 0));
  const seg = (g: GuestRow) => segmentOf(g, stats.get(g.id) as GuestStats);
  let busy = false, error = "";

  const paint = () => {
    const list = data.guests.filter((g) => (S.seg === "all" || seg(g) === S.seg) && matches(g, S.q));
    if (!list.some((g) => g.id === S.sel)) S.sel = list[0]?.id ?? "";
    const g = data.guests.find((x) => x.id === S.sel);
    body.innerHTML = notes + kpis([
      ["Guests", data.guests.length, "Saved profiles"],
      ["VIP", data.guests.filter(isVip).length, "Tagged vip"],
      ["Returning", data.guests.filter((x) => seg(x) === "returning").length, "2 or more stays"],
      ["Paid spend", money ? formatAmount(paid) : "—", money ? "Paid payments only" : "Not available for your role"],
    ])
    + `<div class="vp-tb"><input class="vp-q" data-q type="search" placeholder="Search name, phone or guest ID" aria-label="Search guests" value="${esc(S.q)}">${segButtons([["all", "All"], ["vip", "VIP"], ["returning", "Returning"], ["new", "New"]], S.seg)}</div>`
    + (data.guests.length ? `<div class="dk-split"><div class="card dk-list">${list.map((x) => {
      const s = stats.get(x.id) as GuestStats, sg = seg(x);
      return `<button type="button" class="vp-r ${x.id === S.sel ? "s" : ""}" data-g="${esc(x.id)}"><span class="vp-av ${sg === "vip" ? "vip" : ""}">${esc(initials(x.full_name))}</span><span><b>${esc(x.full_name)}</b><small>${s.stays} stay${s.stays === 1 ? "" : "s"} · ${esc(label(SOURCE_LABEL, x.source, "Desk"))}</small></span><span class="vp-t ${sg === "vip" ? "" : "q"}">${SEG_LABEL[sg]}</span></button>`;
    }).join("") || `<small>No guests match this search.</small>`}</div>${g ? detail(g) : `<div class="card">${empty("No guest selected", "Pick a guest to see their history.")}</div>`}</div>`
      : empty("No guest profiles yet", "Guests appear here when the receptionist captures one, a booking is made, or you register a guest."));
  };

  const detail = (g: GuestRow) => {
    const s = stats.get(g.id) as GuestStats, sg = seg(g), rows = (idx.resByGuest.get(g.id) ?? []).slice(0, 8);
    const contact = [g.phone_e164, g.email].filter(Boolean).map(esc).join(" · ") || "No contact saved";
    return `<div class="card"><div class="vp-dh"><div class="vp-av ${sg === "vip" ? "vip" : ""}">${esc(initials(g.full_name))}</div><div><b>${esc(g.full_name)}</b><small>${esc(g.guest_code ?? "Guest ID pending")} · ${contact}</small></div><span class="vp-t ${sg === "vip" ? "" : "q"}">${SEG_LABEL[sg]}</span></div>
    <div class="vp-kv"><div><b>${s.stays}</b><small>Stays</small></div><div><b>${money ? formatAmount(s.paid) : "—"}</b><small>Paid</small></div><div><b>${s.outstanding > 0 ? formatAmount(s.outstanding) : "None"}</b><small>Outstanding</small></div></div>
    <div class="vp-kv"><div><b>${s.completed}</b><small>Completed</small></div><div><b>${s.active}</b><small>In house</small></div><div><b>${s.upcoming}</b><small>Upcoming</small></div></div>
    ${g.notes ? `<p class="dk-sub">Notes: ${esc(g.notes)}</p>` : ""}
    <div class="vp-ac" style="margin-top:0"><button type="button" class="btn o" data-vip="${esc(g.id)}" ${busy ? "disabled" : ""}>${busy ? "Saving…" : isVip(g) ? "Remove VIP tag" : "Mark as VIP"}</button></div>
    ${error ? `<div class="dk-note bad" role="alert" style="margin-top:12px">${esc(error)}</div>` : ""}
    <h3 class="dk-h3">Reservations</h3>${rows.map((r) => {
      const room = idx.roomById.get(r.room_id ?? ""), b = idx.balance.get(r.id);
      return `<div class="dk-hist"><button type="button" data-open-res="${esc(r.id)}"><b>${esc(room ? `Room ${room.room_number}` : "Room not shown")} · ${fmtDate(r.arrival_date)} to ${fmtDate(r.departure_date)} · ${esc(formatMinor(r.total_amount_minor, r.currency ?? "GHS"))}</b><small>${esc(r.confirmation_code ?? "No code")} · ${esc(label(STATUS_LABEL, r.status))}${b?.hasFolio && b.due > 0 ? ` · owes ${esc(formatAmount(b.due))}` : ""}</small></button></div>`;
    }).join("") || `<small class="dk-sub">No reservations linked to this guest yet.</small>`}</div>`;
  };

  body.onclick = async (event) => {
    const t = event.target as HTMLElement;
    const row = t.closest<HTMLElement>("[data-g]"), f = t.closest<HTMLElement>("[data-f]"), res = t.closest<HTMLElement>("[data-open-res]"), vip = t.closest<HTMLButtonElement>("[data-vip]");
    if (row) { S.sel = row.dataset.g || ""; error = ""; return paint(); }
    if (f) { S.seg = (f.dataset.f || "all") as Filter; return paint(); }
    if (res) { selectOnArrival("bookings", res.dataset.openRes || ""); return navigate("bookings", "all"); }
    if (vip && !busy) {
      const g = data.guests.find((x) => x.id === vip.dataset.vip); if (!g) return;
      busy = true; error = ""; paint();
      try { const tags = await setGuestVip(g, !isVip(g)); g.tags = tags; invalidate(); toast(isVip(g) ? "Marked as VIP" : "VIP tag removed"); }
      catch (e) { error = e instanceof Error ? e.message : "The VIP tag could not be saved."; }
      busy = false; paint();
    }
  };
  body.oninput = (event) => {
    const t = event.target as HTMLInputElement;
    if (t.matches("[data-q]")) { S.q = t.value.trim().toLowerCase(); keepFocus(body, "[data-q]", paint); }
  };
  paint();
}

const DRAFTS: Record<string, string> = {
  vip: "Hello {name}, thank you for being such a valued guest. We would be glad to welcome you again. Reply here with your dates and we will take care of the rest.",
  returning: "Hello {name}, it is always a pleasure to host you. If you are planning another stay, reply with your dates and we will look after you.",
  new: "Hello {name}, thank you for staying with us. We hope you enjoyed your visit. If you would like to come back, reply here and we will help you book.",
  risk: "Hello {name}, it has been a while since your last stay and we would love to see you again. Reply here if you would like us to check availability for you.",
};
function openDraft(key: string, title: string): void {
  const dialog = document.createElement("dialog");
  dialog.className = "dk-dialog";
  dialog.innerHTML = `<form method="dialog"><h2>${esc(title)} message</h2><p class="dk-sub" style="margin:0">A draft to copy. Nothing is sent from the desk, and {name} is replaced with each guest’s name when you send it.</p><textarea class="dk-ta" rows="6" aria-label="Message draft">${esc(DRAFTS[key] ?? "")}</textarea><div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn o" data-close>Close</button><button type="button" class="btn" data-copy>Copy draft</button></div></form>`;
  dialog.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
  dialog.querySelector("[data-copy]")?.addEventListener("click", async () => {
    const ta = dialog.querySelector("textarea") as HTMLTextAreaElement;
    try { await navigator.clipboard.writeText(ta.value); toast("Draft copied"); } catch { ta.select(); toast("Press Ctrl+C to copy"); }
  });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog); dialog.showModal();
}

function segments(body: HTMLElement, data: DeskData, stats: Map<string, GuestStats>, notes: string, today: string): void {
  const all = data.guests, total = [...stats.values()].reduce((s, x) => s + x.paid, 0);
  const groups: Array<[string, string, string, GuestRow[]]> = [
    ["vip", "VIP", "Guests tagged vip", all.filter(isVip)],
    ["returning", "Returning", "Two or more stays", all.filter((g) => segmentOf(g, stats.get(g.id) as GuestStats) === "returning")],
    ["new", "New", "Fewer than two stays", all.filter((g) => segmentOf(g, stats.get(g.id) as GuestStats) === "new")],
    ["risk", "At risk", "Stayed before, nothing booked, last stay over 90 days ago", all.filter((g) => isAtRisk(stats.get(g.id) as GuestStats, today))],
  ];
  body.innerHTML = notes + (all.length ? `<div class="dk-grid">${groups.map(([key, name, desc, members]) => {
    const spend = round2(members.reduce((s, g) => s + (stats.get(g.id)?.paid ?? 0), 0)), pct = total > 0 ? Math.round((spend / total) * 100) : 0;
    return `<div class="card"><h3>${esc(name)}</h3><p class="dk-sub" style="margin-top:-6px">${esc(desc)}</p><b class="serif" style="font-size:34px">${members.length}</b> <small style="color:var(--mut)">guest${members.length === 1 ? "" : "s"}</small><div class="dk-bar" role="img" aria-label="${pct}% of paid revenue"><i style="width:${pct}%"></i></div><small style="color:var(--mut)">${pct}% of paid revenue · ${esc(formatAmount(spend))}</small><div class="vp-ac"><button type="button" class="btn o" data-draft="${key}" data-title="${esc(name)}">Draft a message</button></div></div>`;
  }).join("")}</div>` : empty("No guests to group yet", "Segments fill in once guests are saved."));
  body.onclick = (event) => { const b = (event.target as HTMLElement).closest<HTMLElement>("[data-draft]"); if (b) openDraft(b.dataset.draft || "", b.dataset.title || "Guest"); };
}

function value(body: HTMLElement, data: DeskData, stats: Map<string, GuestStats>, notes: string): void {
  const ranked = data.guests.map((g) => ({ g, s: stats.get(g.id) as GuestStats })).sort((a, b) => b.s.paid - a.s.paid), max = ranked[0]?.s.paid || 1;
  body.innerHTML = notes + (ranked.length ? `<div class="card">${ranked.map(({ g, s }, i) => `<div class="dk-row"><span class="serif" style="font-size:22px;width:28px">${i + 1}</span><div style="flex:1;min-width:0"><b>${esc(g.full_name)}</b><div class="dk-bar" aria-hidden="true"><i style="width:${s.paid > 0 ? Math.max(3, (s.paid / max) * 100) : 0}%"></i></div></div><div class="e"><b>${esc(formatAmount(s.paid))}</b><small>${s.stays ? `${esc(formatAmount(s.paid / s.stays))} per stay` : "No stays yet"}</small></div></div>`).join("")}</div>` : empty("No guests ranked yet", "Guests appear here ranked by paid spend."));
}