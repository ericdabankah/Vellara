import { NOT_CONNECTED } from "./deskApi";
import { esc, fmtDate, initials, weekday } from "./format";
import { addDays, availableRooms, buildIndex, isoDate, label, METHOD_LABEL, nightsBetween, revenueSummary, SOURCE_LABEL, STATUS_LABEL, timelineBars } from "./logic";
import type { Index } from "./logic";
import { formatAmount, formatMinor, minorToAmount } from "./money";
import { navigate } from "./route";
import { invalidate, selectOnArrival, takeSelection } from "./store";
import type { DeskData, ReservationRow } from "./types";
import { dataNotes, empty, keepFocus, mountDeskPage, toast } from "./ui";
import { mountWalkinBooking } from "../walkin-runtime";

const S: { q: string; f: string; sel: string } = { q: "", f: "all", sel: "" };
const kpis = (items: Array<[string, string | number, string]>) =>
  `<div class="vp-k">${items.map(([a, b, c]) => `<div class="card"><small>${esc(a)}</small><b class="serif">${esc(b)}</b><i>${esc(c)}</i></div>`).join("")}</div>`;
const statusPill = (status: string) => `<span class="vp-t ${["cancelled", "canceled", "rejected", "no_show"].includes(status) ? "bad" : status === "pending" || status === "inquiry" ? "q" : ""}">${esc(label(STATUS_LABEL, status))}</span>`;

export function mountBookings(el: HTMLElement): void {
  mountDeskPage(el, {
    page: "bookings",
    sub: (tab) => ({ timeline: "Seven days by room, and what needs attention", walkin: "Book a guest who is at the desk now", all: "Every reservation, searchable by guest, code or room", revenue: "Only payments with status paid count as revenue" })[tab] ?? "",
    actions: (tab) => tab === "walkin" ? "" : `<button type="button" class="btn" data-dk-nav="bookings/walkin">+ Walk-in booking</button>`,
    needsData: (tab) => tab !== "walkin",
    render: (tab, body, data) => {
      if (tab === "walkin") {
        body.innerHTML = `<div class="dk-embed" data-walkin-host></div>`;
        void mountWalkinBooking(body.querySelector("[data-walkin-host]") as HTMLElement, () => { invalidate(); toast("Walk-in saved"); });
        return;
      }
      if (!data) return;
      const idx = buildIndex(data), today = isoDate(new Date());
      if (tab === "all") return allBookings(body, data, idx);
      if (tab === "revenue") return revenue(body, data, idx, today);
      return timeline(body, data, idx, today);
    },
  });
}

function timeline(body: HTMLElement, data: DeskData, idx: Index, today: string): void {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const live = data.reservations.filter((r) => ["pending", "confirmed", "checked_in"].includes(r.status));
  const unpaid = live.filter((r) => { const b = idx.balance.get(r.id); return b?.hasFolio && b.due > 0; });
  const unpaidSum = unpaid.reduce((s, r) => s + (idx.balance.get(r.id)?.due ?? 0), 0);
  const money = !data.errors.payments, roomsKnown = data.rooms.length > 0;
  const paidToday = data.payments.filter((p) => p.status === "paid" && isoDate(new Date(p.created_at)) === today).reduce((s, p) => s + Number(p.amount), 0);
  const free = availableRooms(data.rooms, data.reservations, today, addDays(today, 1)).length;
  const bars = timelineBars(data.reservations, today, 7);
  const attention = live.filter((r) => r.status === "pending" || (idx.balance.get(r.id)?.due ?? 0) > 0 || (r.arrival_date === today && r.status === "confirmed"));
  const rooms = data.rooms;
  body.innerHTML = dataNotes(data, ["reservations", "rooms", "payments", "folios"]) + kpis([
    ["Revenue today", money ? formatAmount(paidToday) : "—", "Paid payments only"],
    ["Rooms free tonight", roomsKnown ? `${free} of ${rooms.length}` : "—", roomsKnown ? "Not held by a reservation" : "Room inventory not visible"],
    ["Arrivals today", live.filter((r) => r.arrival_date === today && r.status !== "checked_in").length, "Confirmed or pending"],
    ["Unpaid balances", unpaid.length, unpaid.length ? formatAmount(unpaidSum) : "Nothing outstanding"],
  ]) + `<div class="vp-bl"><div class="card">${roomsKnown ? `<div class="dk-scroll"><div class="dk-gt" role="grid" aria-label="Room timeline for the next seven days"><span></span>${days.map((d, i) => `<span class="d ${i ? "" : "t"}">${esc(weekday(d))}</span>`).join("")}${rooms.map((room, i) => `<span class="rn" style="grid-row:${i + 2}" title="${esc(room.room_type ?? "")}">${esc(room.room_number)}</span>${days.map((_, k) => `<span class="c ${k ? "" : "t"}" style="grid-row:${i + 2};grid-column:${k + 2}"></span>`).join("")}${bars.filter((b) => b.roomId === room.id).map((b) => {
    const r = b.reservation, g = idx.guestById.get(r.guest_id ?? ""), bal = idx.balance.get(r.id), dashed = r.status === "pending" || (bal?.hasFolio && bal.due > 0);
    return `<button type="button" class="bk ${r.source === "walk_in" ? "w" : ""} ${dashed ? "p" : ""}" data-res="${esc(r.id)}" title="${esc(`${g?.full_name ?? "Guest"} · ${fmtDate(r.arrival_date)} to ${fmtDate(r.departure_date)}`)}" style="grid-row:${i + 2};grid-column:${b.startCol + 2}/span ${b.span}">${esc(g?.full_name ?? "Guest")}</button>`;
  }).join("")}`).join("")}</div></div><div class="dk-lg"><span><i></i>Reservation</span><span><i class="w"></i>Walk-in</span><span><i class="p"></i>Pending or unpaid</span></div>` : empty(data.errors.rooms ? "Rooms could not be loaded" : "No rooms to show", data.errors.rooms ? "Refresh to try again." : "Your role may not see room inventory, or no rooms have been added yet.")}</div><div class="card"><h3>Needs attention</h3>${attention.map((r) => {
    const g = idx.guestById.get(r.guest_id ?? ""), room = idx.roomById.get(r.room_id ?? ""), b = idx.balance.get(r.id);
    const why = r.status === "pending" ? "Pending, not yet confirmed" : b?.hasFolio && b.due > 0 ? `Balance due ${formatAmount(b.due)}` : "Arrives today";
    return `<button type="button" class="dk-link" data-res="${esc(r.id)}"><div class="dk-row"><div><b>${esc(g?.full_name ?? "Guest")}${room ? ` · ${esc(room.room_number)}` : ""}</b><small>${esc(why)}</small></div></div></button>`;
  }).join("") || `<small class="dk-sub">Nothing needs attention.</small>`}</div></div>`;
  body.onclick = (event) => { const b = (event.target as HTMLElement).closest<HTMLElement>("[data-res]"); if (b) { selectOnArrival("bookings", b.dataset.res || ""); navigate("bookings", "all"); } };
}

function allBookings(body: HTMLElement, data: DeskData, idx: Index): void {
  const arrived = takeSelection("bookings"); if (arrived) { S.sel = arrived; S.q = ""; S.f = "all"; }
  const FILTERS: Array<[string, string]> = [["all", "All"], ["pending", "Pending"], ["confirmed", "Confirmed"], ["checked_in", "In house"], ["checked_out", "Checked out"], ["cancelled", "Cancelled"]];
  const paint = () => {
    const q = S.q;
    const list = data.reservations.filter((r) => (S.f === "all" || r.status === S.f || (S.f === "cancelled" && r.status === "canceled"))
      && (!q || [idx.guestById.get(r.guest_id ?? "")?.full_name, r.confirmation_code, idx.roomById.get(r.room_id ?? "")?.room_number].some((v) => (v ?? "").toLowerCase().includes(q))))
      .sort((a, b) => b.arrival_date.localeCompare(a.arrival_date));
    if (!list.some((r) => r.id === S.sel)) S.sel = list[0]?.id ?? "";
    const r = list.find((x) => x.id === S.sel);
    body.innerHTML = dataNotes(data, ["reservations", "folios", "payments"]) + `<div class="vp-tb"><input class="vp-q" data-q type="search" placeholder="Search guest, code or room" aria-label="Search reservations" value="${esc(S.q)}"><div class="vp-seg" role="group" aria-label="Filter by status">${FILTERS.map(([k, l]) => `<button type="button" data-f="${k}" class="${k === S.f ? "a" : ""}" aria-pressed="${k === S.f}">${esc(l)}</button>`).join("")}</div></div>`
      + (data.reservations.length ? `<div class="dk-split"><div class="card dk-list">${list.map((x) => {
        const g = idx.guestById.get(x.guest_id ?? ""), room = idx.roomById.get(x.room_id ?? "");
        return `<button type="button" class="vp-r ${x.id === S.sel ? "s" : ""}" data-r="${esc(x.id)}"><span class="vp-av">${esc(initials(g?.full_name ?? "Guest"))}</span><span><b>${esc(g?.full_name ?? "Guest")}</b><small>${esc(room ? room.room_number : "No room")} · ${fmtDate(x.arrival_date)} to ${fmtDate(x.departure_date)} · ${esc(x.confirmation_code ?? "")}</small></span><span class="e">${statusPill(x.status)}<br><small>${esc(formatMinor(x.total_amount_minor, x.currency ?? "GHS"))}</small></span></button>`;
      }).join("") || `<small>No reservations match.</small>`}</div>${r ? detail(r) : `<div class="card">${empty("Nothing selected", "Pick a reservation to see its details.")}</div>`}</div>` : empty("No reservations yet", "Reservations appear here when a guest books or the team records a walk-in."));
  };
  const detail = (r: ReservationRow) => {
    const g = idx.guestById.get(r.guest_id ?? ""), room = idx.roomById.get(r.room_id ?? ""), b = idx.balance.get(r.id), cur = r.currency ?? "GHS";
    const paid = b?.hasFolio ? formatAmount(b.paid, cur) : "No folio yet", due = !b?.hasFolio ? "Not billed yet" : b.due > 0 ? formatAmount(b.due, cur) : b.due < 0 ? `Credit ${formatAmount(-b.due, cur)}` : "None";
    return `<div class="card"><div class="vp-dh"><div class="vp-av">${esc(initials(g?.full_name ?? "Guest"))}</div><div><b>${esc(g?.full_name ?? "Guest details unavailable")}</b><small>${esc(r.confirmation_code ?? "No code")} · ${esc(label(SOURCE_LABEL, r.source))}</small></div>${statusPill(r.status)}</div>
    <div class="vp-kv"><div><b>${esc(room ? room.room_number : "Not shown")}</b><small>Room</small></div><div><b>${nightsBetween(r.arrival_date, r.departure_date)} nights</b><small>${fmtDate(r.arrival_date)} to ${fmtDate(r.departure_date)}</small></div><div><b>${esc(formatMinor(r.total_amount_minor, cur))}</b><small>Total</small></div></div>
    <div class="vp-kv"><div><b>${esc(paid)}</b><small>Paid</small></div><div><b>${esc(due)}</b><small>Outstanding</small></div><div><b>${(r.discount_amount_minor ?? 0) > 0 ? esc(formatAmount(minorToAmount(r.discount_amount_minor), cur)) : "None"}</b><small>Discount</small></div></div>
    <p class="dk-sub" style="margin:0 0 4px">${(r.adults ?? 0)} adult${r.adults === 1 ? "" : "s"}, ${r.children ?? 0} child${r.children === 1 ? "" : "ren"}${r.discount_reason ? ` · Discount reason: ${esc(r.discount_reason)}` : ""}</p>
    <div class="vp-ac"><button type="button" class="btn o" data-nc>Cancel reservation</button><button type="button" class="btn o" data-nc>Edit dates</button></div></div>`;
  };
  body.onclick = (event) => {
    const t = event.target as HTMLElement;
    const row = t.closest<HTMLElement>("[data-r]"), f = t.closest<HTMLElement>("[data-f]");
    if (row) { S.sel = row.dataset.r || ""; return paint(); }
    if (f) { S.f = f.dataset.f || "all"; return paint(); }
    if (t.closest("[data-nc]")) toast(NOT_CONNECTED);
  };
  body.oninput = (event) => { const t = event.target as HTMLInputElement; if (t.matches("[data-q]")) { S.q = t.value.trim().toLowerCase(); keepFocus(body, "[data-q]", paint); } };
  paint();
}

function revenue(body: HTMLElement, data: DeskData, idx: Index, today: string): void {
  const notes = dataNotes(data, ["payments", "folios", "reservations"]);
  if (data.errors.payments) { body.innerHTML = notes || `<div class="dk-note bad">Payments could not be loaded.</div>`; return; }
  const rev = revenueSummary(data.payments, idx.stayByFolio, today);
  if (!data.payments.length) { body.innerHTML = notes + empty("No payments recorded yet", "Revenue counts only payments with status paid. Your role may also not include payment records."); return; }
  const max = Math.max(...rev.last7.map((d) => d.amount), 1);
  const owing = data.reservations.filter((r) => { const b = idx.balance.get(r.id); return b?.hasFolio && b.due > 0 && ["pending", "confirmed", "checked_in"].includes(r.status); }).length;
  const list = (rows: Array<[string, number]>, names: Record<string, string>) => rows.map(([k, v]) => `<div class="dk-row"><div style="flex:1"><b>${esc(label(names, k))}</b><div class="dk-bar" aria-hidden="true"><i style="width:${rev.total ? (v / rev.total) * 100 : 0}%"></i></div></div><b>${esc(formatAmount(v))}</b></div>`).join("");
  body.innerHTML = notes + kpis([
    ["Today", formatAmount(rev.todayTotal), "Paid"], ["All paid", formatAmount(rev.total), `${rev.count} payment${rev.count === 1 ? "" : "s"}`],
    ["Walk-in share", `${Math.round(rev.walkInShare * 100)}%`, "Of paid revenue"], ["Not counted", rev.excluded + owing, "Unpaid, pending or failed"],
  ]) + `<div class="dk-split"><div class="card"><h3>By method</h3>${list(rev.byMethod, METHOD_LABEL)}</div><div class="card"><h3>By booking source</h3>${list(rev.bySource, SOURCE_LABEL)}</div></div>
  <div class="card" style="margin-top:18px"><h3>Last 7 days</h3><div class="dk-spark" role="img" aria-label="Paid revenue for the last seven days">${rev.last7.map((d) => `<div title="${esc(`${fmtDate(d.date)}: ${formatAmount(d.amount)}`)}"><i style="height:${d.amount > 0 ? Math.max(4, Math.round((d.amount / max) * 72)) : 3}px"></i><span>${esc(weekday(d.date).slice(0, 3))}</span></div>`).join("")}</div></div>
  <div class="card" style="margin-top:18px"><h3>Payments</h3>${data.payments.slice(0, 30).map((p) => {
    const stay = idx.stayByFolio.get(p.folio_id), g = idx.guestById.get(stay?.guest_id ?? "");
    return `<div class="dk-row"><div><b>${esc(g?.full_name ?? "Guest")}</b><small>${esc(stay?.confirmation_code ?? "")} · ${esc(label(METHOD_LABEL, p.method))}${p.status === "paid" ? "" : ` · <span class="dk-warn">${esc(p.status)}, not counted</span>`}</small></div><div class="e"><b>${esc(formatAmount(p.amount))}</b><small>${fmtDate(p.created_at)}</small></div></div>`;
  }).join("")}</div>`;
}