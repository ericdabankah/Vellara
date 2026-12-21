type DeskRow = { id?: string; name?: string; detail?: string; tag?: string; time?: string; button?: string; kind?: string };
type DeskUpdate = {
  kpis?: { calls?: string | number; answered?: string | number; booked?: string | number; pickup?: string | number; trends?: { calls?: number[]; guests?: number[]; bookings?: number[]; pickup?: number[] } };
  occupancy?: { rate?: number | null; rooms?: string; adr?: string; arrivals?: string | number };
  volume?: number[];
  live?: DeskRow[];
  need?: DeskRow[];
  records?: DeskRow[];
  arrivals?: DeskRow[];
  data?: Record<string, unknown>;
  store?: Record<string, unknown>;
};
type PagesApi = { setData?: (data: Record<string, unknown>) => void; go?: (page: string) => void };
declare global {
  interface Window {
    VellaraDesk?: { update: (payload?: DeskUpdate) => void };
    VellaraStore?: Record<string, unknown>;
    VP?: PagesApi;
  }
}
const node = (id: string) => document.getElementById(id);
const setText = (id: string, value: string | number | null | undefined) => {
  const target = node(id);
  if (target && value !== undefined && value !== null) target.textContent = String(value);
};
const makeRow = (name: string, detail: string, tag = "", id = "") => {
  const row = document.createElement("div"); row.className = "row";
  const copy = document.createElement("div"); copy.className = "t";
  const title = document.createElement("b"); title.textContent = name;
  const sub = document.createElement("small"); sub.textContent = detail;
  copy.append(title, sub); row.append(copy);
  if (tag) { const label = document.createElement("span"); label.className = "tag"; label.textContent = tag; row.append(label); }
  if (id) {
    row.tabIndex = 0; row.setAttribute("role", "button");
    const open = () => document.dispatchEvent(new CustomEvent("vellara:action", { detail: { action: "need.open", id } }));
    row.addEventListener("click", open);
    row.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } });
  }
  return row;
};
const drawTrend = (id: string, values?: number[]) => {
  const svg = node(id) as SVGElement | null;
  if (!svg) return;
  svg.replaceChildren();
  if (!values?.length || !values.some(value => value > 0)) return;
  const max = Math.max(1, ...values), min = Math.min(0, ...values);
  const points = values.map((value, index) => {
    const x = values.length === 1 ? 100 : index * 200 / (values.length - 1);
    const y = 32 - ((value - min) / Math.max(1, max - min)) * 28;
    return x + "," + y;
  }).join(" ");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("points", points); line.setAttribute("fill", "none");
  line.setAttribute("stroke", "var(--gold)"); line.setAttribute("stroke-width", "2.2");
  line.setAttribute("stroke-linecap", "round"); line.setAttribute("stroke-linejoin", "round");
  svg.append(line);
};
const drawVolume = (values?: number[]) => {
  const chart = node("chart");
  if (!chart) return;
  chart.replaceChildren();
  const series = values || [];
  if (!series.length || !series.some(value => value > 0)) {
    const empty = document.createElement("small"); empty.textContent = "No calls today"; chart.append(empty); return;
  }
  const max = Math.max(1, ...series);
  const bars = document.createElement("div"); bars.className = "concierge-bars";
  series.forEach((value, index) => {
    const wrap = document.createElement("div"); wrap.className = "concierge-bar-wrap";
    const bar = document.createElement("span"); bar.className = "concierge-bar";
    bar.style.height = Math.max(3, value / max * 100) + "%";
    bar.style.boxShadow = value ? "0 0 18px var(--glow), 0 0 8px var(--gold)" : "none";
    bar.title = (index + 6) + ":00 · " + value + " calls";
    const label = document.createElement("small"); label.textContent = String(index + 6).padStart(2, "0") + ":00";
    wrap.append(bar, label); bars.append(wrap);
  });
  chart.append(bars);
};
const update = (payload: DeskUpdate = {}) => {
  if (payload.data && window.VP?.setData) window.VP.setData(payload.data);
  if (payload.store) window.VellaraStore = payload.store;
  const k = payload.kpis;
  if (k) {
    setText("kc", k.calls); setText("ka", k.answered); setText("kr", k.booked); setText("kp", k.pickup);
    drawTrend("s1", k.trends?.calls); drawTrend("s2", undefined); drawTrend("s3", undefined); drawTrend("s4", k.trends?.pickup);
  }
  const occupancy = payload.occupancy;
  if (occupancy) {
    if (occupancy.rate !== undefined) {
      setText("occupancy-rate", occupancy.rate === null ? "—" : occupancy.rate + "%");
      const arc = node("ga") as SVGElement | null;
      if (arc) arc.setAttribute("stroke-dashoffset", String(264 * (1 - (occupancy.rate ?? 0) / 100)));
    }
    setText("occupancy-rooms", occupancy.rooms); setText("occupancy-adr", occupancy.adr); setText("occupancy-arrivals", occupancy.arrivals);
  }
  if (payload.volume) drawVolume(payload.volume);
  if (payload.live) {
    const host = node("lines");
    if (host) { host.replaceChildren(); payload.live.length ? payload.live.slice(0, 3).forEach(item => host.append(makeRow(String(item.name || "Unknown caller"), String(item.detail || "Call status unavailable"), String(item.tag || "Recorded"), String(item.id || "")))) : host.append(makeRow("No active calls", "Live call records will appear here")); }
    setText("ln", payload.live.length ? payload.live.length + " active" : "");
  }
  if (payload.need) {
    const host = node("need");
    if (host) { host.replaceChildren(); payload.need.length ? payload.need.slice(0, 5).forEach(item => host.append(makeRow(String(item.name || "Needs review"), String(item.detail || ""), String(item.button || "Open"), String(item.id || "")))) : host.append(makeRow("Nothing needs your attention", "New requests and escalations will appear here")); }
    setText("nn", payload.need.length ? payload.need.length + " open" : "");
  }
  if (payload.records) {
    const host = node("recs");
    if (host) { host.replaceChildren(); payload.records.length ? payload.records.slice(0, 4).forEach(item => host.append(makeRow(String(item.name || "Unknown caller"), String(item.detail || "Call record"), String(item.tag || "Recorded"), String(item.id || "")))) : host.append(makeRow("No call records yet", "Completed and missed calls will appear here")); }
  }
  if (payload.arrivals) {
    const host = document.querySelector(".arr");
    if (host) { host.replaceChildren(); payload.arrivals.length ? payload.arrivals.slice(0, 4).forEach(item => {
      const card = document.createElement("div"); card.className = "ar";
      const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = String(item.tag || "Confirmed");
      const time = document.createElement("div"); time.className = "h"; time.textContent = String(item.time || "");
      const name = document.createElement("b"); name.textContent = String(item.name || "Guest arrival");
      const detail = document.createElement("small"); detail.textContent = String(item.detail || "");
      card.append(tag, time, name, detail);
      if (item.id) { card.tabIndex = 0; card.setAttribute("role", "button"); card.addEventListener("click", () => document.dispatchEvent(new CustomEvent("vellara:action", { detail: { action: "need.open", id: item.id } }))); }
      host.append(card);
    }) : host.append(makeRow("No arrivals today", "Confirmed guest arrivals will appear here")); }
  }
};
window.VellaraDesk = { update };
export function updateVellaraDesk(payload: DeskUpdate) { update(payload); }
