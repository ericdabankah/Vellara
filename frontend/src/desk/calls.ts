import { esc, fmtDate, fmtDateTime, initials, weekday } from "./format";
import { callStats, formatDuration, isMissedCall, isTransferred, isoDate, label, matchGuestByPhone } from "./logic";
import type { CallRow, GuestRow } from "./types";
import { navigate } from "./route";
import { focusGuest } from "./guests";
import { getCallPageData } from "./store";
import { dataNotes, empty, keepFocus, mountDeskPage } from "./ui";

type Loaded = { organizationId: string; calls: CallRow[]; guests: GuestRow[]; errors: Record<string, string>; truncated: string[] };
const S: { q: string; f: string; sel: string } = { q: "", f: "all", sel: "" };
const STATUS_LABEL: Record<string, string> = { completed: "Completed", answered: "Answered", missed: "Missed", no_answer: "No answer", failed: "Failed", transferred: "Transferred", escalated: "Escalated", human_required: "Needs a person", live: "Live" };
const kpis = (items: Array<[string, string | number, string]>) =>
  `<div class="vp-k">${items.map(([a, b, c]) => `<div class="card"><small>${esc(a)}</small><b class="serif">${esc(b)}</b><i>${esc(c)}</i></div>`).join("")}</div>`;
const who = (c: CallRow) => c.guest_name || c.caller_e164 || "Unknown caller";
const pill = (c: CallRow) => `<span class="vp-t ${isMissedCall(c) ? "bad" : isTransferred(c) ? "ai" : ""}">${esc(label(STATUS_LABEL, String(c.status).toLowerCase()))}</span>`;
const callbackNumber = (c: CallRow) => (c.direction === "outbound" ? c.called_e164 : c.caller_e164) || "";

export function mountCalls(el: HTMLElement): void {
  mountDeskPage<Loaded>(el, {
    page: "calls",
    sub: (tab) => ({ log: "Every conversation the receptionist and your team handled", missed: "Callers who still need a follow-up", insights: "How many calls came in, how long they ran and how they ended" })[tab] ?? "",
    actions: () => `<button type="button" class="btn o">Export</button>`,
    load: getCallPageData,
    render: (tab, body, data) => {
      if (!data) return;
      const today = isoDate(new Date()), stats = callStats(data.calls, today);
      const notes = dataNotes(data, ["calls"]);
      if (tab === "insights") return insights(body, data.calls, stats, notes);
      if (tab === "missed") return missed(body, data.calls, data.guests, notes);
      return log(body, data.calls, data.guests, stats, notes);
    },
  });
}

function callActions(c: CallRow, guests: GuestRow[]): string {
  const number = callbackNumber(c), guest = matchGuestByPhone(guests, c.direction === "outbound" ? c.called_e164 : c.caller_e164);
  return `<div class="vp-ac">${number ? `<a class="btn" href="tel:${esc(number)}">Call back</a>` : `<span class="vp-t q">No number recorded</span>`}${guest ? `<button type="button" class="btn o" data-guest="${esc(guest.id)}">Open guest</button>` : ""}</div>`;
}
function openGuest(body: HTMLElement): void {
  body.addEventListener("click", (event) => {
    const b = (event.target as HTMLElement).closest<HTMLElement>("[data-guest]");
    if (b) { focusGuest(b.dataset.guest || ""); navigate("guests", "directory"); }
  });
}

function log(body: HTMLElement, calls: CallRow[], guests: GuestRow[], stats: ReturnType<typeof callStats>, notes: string): void {
  const FILTERS: Array<[string, string]> = [["all", "All"], ["completed", "Completed"], ["missed", "Missed"], ["transferred", "Transferred"]];
  const paint = () => {
    const list = calls.filter((c) => (S.f === "all" || (S.f === "missed" ? isMissedCall(c) : S.f === "transferred" ? isTransferred(c) : String(c.status).toLowerCase() === "completed"))
      && (!S.q || [c.guest_name, c.caller_e164, c.summary, c.outcome].some((v) => (v ?? "").toLowerCase().includes(S.q))));
    if (!list.some((c) => c.id === S.sel)) S.sel = list[0]?.id ?? "";
    const c = list.find((x) => x.id === S.sel);
    body.innerHTML = notes + kpis([
      ["Calls today", stats.today, "Saved call records"], ["Completed", stats.completed, "Marked completed"],
      ["Missed or failed", stats.missed, stats.missed ? "Need a follow-up" : "Nothing waiting"], ["Average length", formatDuration(stats.avgSeconds), stats.avgSeconds ? "From recorded durations" : "Not recorded yet"],
    ]) + `<div class="vp-tb"><input class="vp-q" data-q type="search" placeholder="Search callers or topics" aria-label="Search calls" value="${esc(S.q)}"><div class="vp-seg" role="group" aria-label="Filter calls">${FILTERS.map(([k, l]) => `<button type="button" data-f="${k}" class="${k === S.f ? "a" : ""}" aria-pressed="${k === S.f}">${esc(l)}</button>`).join("")}</div></div>`
      + (calls.length ? `<div class="dk-split"><div class="card dk-list">${list.map((x) => `<button type="button" class="vp-r ${x.id === S.sel ? "s" : ""}" data-c="${esc(x.id)}"><span class="vp-av">${esc(initials(who(x)))}</span><span><b>${esc(who(x))}</b><small>${esc(x.summary || x.outcome || "No summary recorded")}</small></span><span class="e">${esc(fmtDateTime(x.started_at))}<br>${pill(x)}</span></button>`).join("") || "<small>No calls match.</small>"}</div>${c ? detail(c) : `<div class="card">${empty("Nothing selected", "Pick a call to see its details.")}</div>`}</div>`
        : empty("No call records yet", "Completed and missed calls will appear here once the receptionist takes its first call."));
  };
  const detail = (c: CallRow) => `<div class="card"><div class="vp-dh"><div class="vp-av">${esc(initials(who(c)))}</div><div><b>${esc(who(c))}</b><small>${esc(c.caller_e164 ?? "Number not recorded")} · ${esc(c.direction === "outbound" ? "Outbound" : "Inbound")}</small></div>${pill(c)}</div>
    <div class="vp-kv"><div><b>${esc(fmtDateTime(c.started_at))}</b><small>Started</small></div><div><b>${esc(formatDuration(c.duration_seconds))}</b><small>Length</small></div><div><b>${c.answered_at ? "Yes" : "No"}</b><small>Answered</small></div></div>
    <p class="dk-sub" style="margin:0 0 4px">Outcome: ${esc(c.outcome || "Not recorded")}</p><h3 class="dk-h3">Summary</h3><p style="margin:0;font-size:14px;line-height:1.55">${esc(c.summary || "No summary was recorded for this call.")}</p>${callActions(c, guests)}</div>`;
  body.onclick = (event) => {
    const t = event.target as HTMLElement, row = t.closest<HTMLElement>("[data-c]"), f = t.closest<HTMLElement>("[data-f]");
    if (row) { S.sel = row.dataset.c || ""; paint(); } else if (f) { S.f = f.dataset.f || "all"; paint(); }
  };
  body.oninput = (event) => { const t = event.target as HTMLInputElement; if (t.matches("[data-q]")) { S.q = t.value.trim().toLowerCase(); keepFocus(body, "[data-q]", paint); } };
  openGuest(body);
  paint();
}

function missed(body: HTMLElement, calls: CallRow[], guests: GuestRow[], notes: string): void {
  const rows = calls.filter(isMissedCall);
  body.innerHTML = notes + (rows.length ? `<div class="card">${rows.map((c) => `<div class="dk-row"><div style="min-width:0"><b>${esc(who(c))}</b><small>${esc(fmtDateTime(c.started_at))} · ${esc(c.summary || c.outcome || "No summary recorded")}</small></div><div class="e">${pill(c)}${callActions(c, guests).replace('class="vp-ac"', 'class="vp-ac" style="margin:8px 0 0;padding:0;border:0;justify-content:flex-end"')}</div></div>`).join("")}</div>`
    : empty("No missed calls", "Calls that were missed or failed are listed here so nobody is forgotten."));
  openGuest(body);
}

function insights(body: HTMLElement, calls: CallRow[], stats: ReturnType<typeof callStats>, notes: string): void {
  if (!calls.length) { body.innerHTML = notes + empty("No call records yet", "Insights appear after the first calls are saved."); return; }
  const max = Math.max(...stats.perDay.map((d) => d.count), 1);
  body.innerHTML = notes + kpis([
    ["All records", stats.total, "Most recent 500 at most"], ["Answered", stats.answeredRate === null ? "—" : `${Math.round(stats.answeredRate * 100)}%`, "Calls with an answer time"],
    ["Inbound", stats.inbound, `${stats.outbound} outbound`], ["Handed to a person", stats.transferred, "Transferred or escalated"],
  ]) + `<div class="card"><h3>Calls per day</h3><div class="dk-spark" role="img" aria-label="Calls per day for the last 14 days">${stats.perDay.map((d) => `<div title="${esc(`${fmtDate(d.date)}: ${d.count}`)}"><i style="height:${d.count ? Math.max(4, Math.round((d.count / max) * 72)) : 3}px"></i><span>${esc(weekday(d.date).slice(0, 2))}</span></div>`).join("")}</div></div>
  <div class="card" style="margin-top:18px"><h3>How calls ended</h3>${stats.byStatus.map(([k, v]) => `<div class="dk-row"><div style="flex:1"><b>${esc(label(STATUS_LABEL, k))}</b><div class="dk-bar" aria-hidden="true"><i style="width:${(v / stats.total) * 100}%"></i></div></div><b>${v}</b></div>`).join("")}<p class="dk-sub" style="margin:12px 0 0">Calls answered by the receptionist versus a person are not tracked in call records yet.</p></div>`;
}