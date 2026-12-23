type DeskRow = { id?: string; name?: string; detail?: string; tag?: string; time?: string; button?: string; kind?: string };
type DeskUpdate = {
  kpis?: { calls?: string | number; answered?: string | number; booked?: string | number; pickup?: string | number; trends?: { calls?: number[]; guests?: number[]; bookings?: number[]; pickup?: (number | null)[] } };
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
  if (target) target.textContent = value == null ? "—" : String(value);
};
const element = (tag: string, text: string, className = "") => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
};
const action = (id: string) => document.dispatchEvent(new CustomEvent("vellara:action", { detail: { action: "need.open", id } }));
const makeNavigable = (el: HTMLElement, id?: string) => {
  if (!id) return;
  el.tabIndex = 0; el.setAttribute("role", "button");
  el.addEventListener("click", () => action(id));
  el.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); action(id); }
  });
};
// Keep the approved prototype's .row/.av/.t/.tag/.btn structure.
const makeRow = (item: DeskRow, kind: "live" | "need" | "record") => {
  const row = element("div", "", "row");
  const name = item.name || "Unknown caller";
  const initials = name.trim().split(/[ .]+/).filter(Boolean).map(word => word[0]).slice(0, 2).join("") || "?";
  const avatar = element("div", initials, kind === "live" ? "av" : "av q");
  const copy = element("div", "", "t");
  copy.append(element("b", name), element("small", item.detail || ""));
  row.append(avatar, copy);
  if (kind === "need") {
    const button = document.createElement("button");
    button.type = "button"; button.className = "btn"; button.textContent = item.button || "Open";
    button.disabled = !item.id;
    button.addEventListener("click", () => { if (item.id) action(item.id); });
    row.append(button);
  } else {
    if (item.tag) row.append(element("span", item.tag, /missed|failed|no.answer/i.test(item.tag) ? "tag m" : "tag"));
    makeNavigable(row, item.id);
  }
  return row;
};
const svgEl = (name: string, attrs: Record<string, string | number>) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
};
// Do not draw an unavailable measurement as zero. Split at missing samples.
const drawTrend = (id: string, values?: (number | null)[]) => {
  const svg = node(id);
  if (!svg) return;
  svg.replaceChildren();
  if (!values?.length) return;
  const observed = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!observed.length) return;
  const max = Math.max(1, ...observed), min = Math.min(0, ...observed);
  let d = "", previous = false;
  values.forEach((value, index) => {
    if (value == null || !Number.isFinite(value)) { previous = false; return; }
    const x = values.length === 1 ? 100 : index * 200 / (values.length - 1);
    const y = 32 - ((value - min) / Math.max(1, max - min)) * 28;
    d += (previous ? " L" : " M") + x + " " + y;
    previous = true;
  });
  svg.append(svgEl("path", { d, fill: "none", stroke: "var(--gold)", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
};
let lastVolume: number[] | undefined;
// The approved desk uses a curved SVG area chart, not a replacement bar chart.
const drawVolume = (values?: number[]) => {
  const chart = node("chart");
  if (!chart) return;
  chart.replaceChildren();
  const series = values || [];
  const total = series.reduce((sum, value) => sum + value, 0);
  setText("cvn", series.length ? total + " calls" : "");
  if (!series.length) { chart.append(element("small", "Call volume unavailable")); return; }
  const w = Math.max(220, chart.clientWidth || 700), h = 230;
  const max = Math.max(1, ...series) * 1.15;
  const padded = 18, floor = h - 29;
  const x = (i: number) => padded + i * (w - padded * 2) / Math.max(1, series.length - 1);
  const y = (n: number) => floor - n / max * (h - 55);
  let d = `M${x(0)} ${y(series[0])}`;
  for (let i = 1; i < series.length; i++) {
    const c = (x(i - 1) + x(i)) / 2;
    d += ` C${c} ${y(series[i - 1])} ${c} ${y(series[i])} ${x(i)} ${y(series[i])}`;
  }
  const svg = svgEl("svg", { width: "100%", height: h, viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": `${total} calls today by hour` });
  const defs = svgEl("defs", {});
  const gradient = svgEl("linearGradient", { id: "desk-volume-fill", x1: "0", y1: "0", x2: "0", y2: "1" });
  gradient.append(svgEl("stop", { offset: "0%", "stop-color": "var(--gold)", "stop-opacity": 0.26 }), svgEl("stop", { offset: "100%", "stop-color": "var(--gold)", "stop-opacity": 0.02 }));
  defs.append(gradient); svg.append(defs);
  for (const fraction of [0, 0.33, 0.66, 1]) {
    const gridY = floor - fraction * (h - 55);
    svg.append(svgEl("line", { x1: padded, x2: w - padded, y1: gridY, y2: gridY, stroke: "var(--line)", "stroke-width": 1, "stroke-dasharray": "3 6" }));
  }
  svg.append(svgEl("path", { d: `${d} L${x(series.length - 1)} ${floor} L${padded} ${floor}Z`, fill: "url(#desk-volume-fill)" }));
  const line = svgEl("path", { d, fill: "none", stroke: "var(--gold)", "stroke-width": 2.5, "stroke-linecap": "round" });
  line.style.filter = "drop-shadow(0 0 5px var(--gold))";
  svg.append(line);
  const offset = series.length === 24 ? 0 : 6;
  const stride = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor(w / 62))));
  series.forEach((value, i) => {
    const label = String(i + offset).padStart(2, "0") + ":00";
    if (i % stride === 0 || i === series.length - 1) {
      if (i !== series.length - 1 && i + stride > series.length - 1 && i > 0) return;
      const t = svgEl("text", { x: x(i), y: h - 8, fill: "var(--mut)", "font-size": 10, "text-anchor": i === 0 ? "start" : i === series.length - 1 ? "end" : "middle" });
      t.textContent = label; svg.append(t);
    }
    if (value) {
      const point = svgEl("circle", { cx: x(i), cy: y(value), r: 3, fill: "var(--gold)" });
      const title = svgEl("title", {}); title.textContent = `${label} · ${value} calls`; point.append(title); svg.append(point);
    }
  });
  chart.append(svg);
  if (!total) chart.setAttribute("aria-label", "No calls today");
  else chart.removeAttribute("aria-label");
};
const update = (payload: DeskUpdate = {}) => {
  if (payload.data && window.VP?.setData) window.VP.setData(payload.data);
  if (payload.store) window.VellaraStore = payload.store;
  const k = payload.kpis;
  if (k) {
    setText("kc", k.calls); setText("ka", k.answered); setText("kr", k.booked); setText("kp", k.pickup);
    drawTrend("s1", k.trends?.calls); drawTrend("s2", undefined); drawTrend("s3", undefined); drawTrend("s4", k.trends?.pickup);
  }
  if (payload.occupancy) {
    const o = payload.occupancy;
    const gauge = document.querySelector(".gauge .v");
    if (gauge) gauge.textContent = o.rate == null ? "—" : o.rate + "%";
    node("ga")?.setAttribute("stroke-dashoffset", String(264 * (1 - Math.min(100, Math.max(0, o.rate ?? 0)) / 100)));
    document.querySelectorAll(".gs b").forEach((el, i) => { el.textContent = String([o.rooms, o.adr, o.arrivals][i] ?? "—"); });
  }
  if (payload.volume) { lastVolume = payload.volume; drawVolume(lastVolume); }
  if (payload.live) {
    const host = node("lines");
    if (host) host.replaceChildren(...(payload.live.length ? payload.live.map(item => makeRow(item, "live")) : [element("small", "No active calls")]));
    setText("ln", payload.live.length ? payload.live.length + " active" : "");
  }
  if (payload.need) {
    const host = node("need");
    if (host) host.replaceChildren(...(payload.need.length ? payload.need.map(item => makeRow(item, "need")) : [element("small", "Nothing needs you")]));
    setText("nn", payload.need.length ? payload.need.length + " open" : "");
  }
  if (payload.records) {
    const host = node("recs");
    if (host) host.replaceChildren(...(payload.records.length ? payload.records.slice(0, 4).map(item => makeRow(item, "record")) : [element("small", "No call records yet")]));
  }
  if (payload.arrivals) {
    const host = document.querySelector(".arr");
    if (host) host.replaceChildren(...(payload.arrivals.length ? payload.arrivals.map(item => {
      const card = element("div", "", "ar");
      const tag = item.tag || "Status unavailable";
      const color = tag === "Check payment" ? "m" : tag === "Arriving" ? "" : "q";
      card.append(element("span", tag, "tag " + color), element("div", item.time || "", "h"), element("b", item.name || "Guest arrival"), element("small", item.detail || ""));
      makeNavigable(card, item.id);
      return card;
    }) : [element("small", "No arrivals today")]));
  }
};
window.VellaraDesk = { update };
window.addEventListener("resize", () => { if (lastVolume) drawVolume(lastVolume); });
export function updateVellaraDesk(payload: DeskUpdate) { update(payload); }
