import { isSupabaseConfigured, supabase } from "./lib/supabase";

type ReceiptRow = {
  id: string; receipt_no: string; snapshot: Record<string, any>; seal_hash: string;
  issued_at: string; stay_id: string; property_id: string;
};
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c] || c));
const value = (obj: any, ...keys: string[]) => {
  for (const key of keys) {
    const v = key.split(".").reduce((a, b) => a?.[b], obj);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return "—";
};
const fmtMoney = (n: unknown, currency = "GHS") => currency + " " + Number(n || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function sealSvg(hash: string): string {
  const h = String(hash || "").replace(/[^0-9a-f]/gi, "").padEnd(64, "0");
  const n = (i: number) => parseInt(h.slice((i * 2) % 62, (i * 2) % 62 + 2), 16) || 0;
  const ellipses = Array.from({ length: 6 }, (_, i) => '<ellipse cx="60" cy="60" rx="' + (31 + n(i) % 8) + '" ry="' + (10 + n(i + 6) % 6) + '" transform="rotate(' + (i * 30 + n(i + 12) % 12) + ' 60 60)"/>').join("");
  const dash = [0,1,2,3,4,5].map(i => 2 + n(i + 14) % 10).join(" ");
  return '<svg viewBox="0 0 120 120" role="img" aria-label="Velara receipt seal" class="vr-seal"><circle cx="60" cy="60" r="57"/><circle cx="60" cy="60" r="51" stroke-dasharray="' + dash + '"/><circle cx="60" cy="60" r="44" stroke-dasharray="' + dash + '"/><g class="vr-loops">' + ellipses + '</g><circle class="vr-core" cx="60" cy="60" r="8"/></svg>';
}
function ensureQrCode(): Promise<void> {
  if ((window as any).qrcode) return Promise.resolve();
  return new Promise(resolve => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
}
function addStyles(): void {
  if (document.getElementById("vlr-receipt-style")) return;
  const style = document.createElement("style");
  style.id = "vlr-receipt-style";
  style.textContent = [
    '.vlr-receipts{--vr-paper:#07090A;--vr-ink:#F1ECE0;--vr-muted:#8C9088;--vr-gold:#D6B06A;display:grid;grid-template-columns:minmax(240px,.72fr) minmax(0,1.45fr);gap:22px;padding:8px 0 28px;color:var(--tx,#F1ECE0);min-width:0}',
    '.vlr-receipts[data-theme="light"]{--vr-paper:#EEE8DA;--vr-ink:#15130E;--vr-muted:#6A6457;--vr-gold:#7A5516}',
    '.vlr-receipts *{box-sizing:border-box}',
    '.vlr-receipt-list,.vlr-receipt-stage{border:1px solid var(--line,rgba(255,255,255,.09));border-radius:18px;background:var(--s1,rgba(255,255,255,.04));min-width:0;overflow:hidden}',
    '.vlr-receipt-list{padding:18px}',
    '.vlr-receipt-eyebrow{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:var(--vr-gold);font-weight:800}',
    '.vlr-receipt-heading{font:400 32px/1.1 "Instrument Serif",Georgia,serif;margin:8px 0 5px;color:var(--tx,#F1ECE0)}',
    '.vlr-receipt-sub{font-size:12px;color:var(--mut,#8C9088);line-height:1.55}',
    '.vlr-receipt-list-items{display:grid;gap:7px;margin-top:18px}',
    '.vlr-receipt-row{width:100%;text-align:left;border:1px solid transparent;border-radius:12px;padding:13px;background:transparent;color:inherit;display:grid;gap:5px;cursor:pointer;min-height:62px}',
    '.vlr-receipt-row:hover,.vlr-receipt-row[aria-pressed="true"]{background:var(--s0,rgba(255,255,255,.03));border-color:var(--vr-gold)}',
    '.vlr-receipt-row strong{font-size:12px}.vlr-receipt-row small{font-size:10px;color:var(--mut,#8C9088)}',
    '.vlr-receipt-stage{padding:22px;display:flex;justify-content:center;align-items:flex-start}',
    '.vlr-receipt-empty{width:100%;min-height:420px;display:grid;place-content:center;text-align:center;gap:8px;color:var(--mut,#8C9088)}',
    '.vlr-receipt-paper{width:min(100%,560px);background:var(--vr-paper);color:var(--vr-ink);border:1px solid color-mix(in srgb,var(--vr-gold) 40%,transparent);box-shadow:0 18px 48px rgba(0,0,0,.18);padding:28px;display:grid;gap:18px;font:500 12px/1.55 Manrope,system-ui,sans-serif}',
    '.vlr-receipt-paper-top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;border-bottom:1px solid color-mix(in srgb,var(--vr-gold) 45%,transparent);padding-bottom:16px}',
    '.vlr-receipt-wordmark{font:400 28px/1 "Instrument Serif",Georgia,serif;letter-spacing:.02em}',
    '.vlr-receipt-state{border:1px solid var(--vr-gold);color:var(--vr-gold);padding:5px 9px;font-size:9px;letter-spacing:.13em;text-transform:uppercase}',
    '.vlr-receipt-no{font:400 25px/1.1 "Instrument Serif",Georgia,serif;margin-top:5px;overflow-wrap:anywhere}',
    '.vlr-receipt-data{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.vlr-receipt-field{display:grid;gap:3px;min-width:0}.vlr-receipt-field span{font-size:9px;letter-spacing:.13em;text-transform:uppercase;color:var(--vr-muted)}.vlr-receipt-field b{font-size:11px;font-weight:700;overflow-wrap:anywhere}',
    '.vlr-receipt-lines{border-top:1px dashed color-mix(in srgb,var(--vr-muted) 60%,transparent);border-bottom:1px dashed color-mix(in srgb,var(--vr-muted) 60%,transparent);padding:10px 0;display:grid;gap:8px}',
    '.vlr-receipt-line{display:flex;justify-content:space-between;gap:12px}.vlr-receipt-line span:first-child{color:var(--vr-muted)}',
    '.vlr-receipt-total{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:4px 0 12px;border-bottom:1px dashed color-mix(in srgb,var(--vr-muted) 60%,transparent);font-size:10px;letter-spacing:.12em}',
    '.vlr-receipt-total strong{font:400 30px/1 "Instrument Serif",Georgia,serif;letter-spacing:0}',
    '.vlr-receipt-auth{display:flex;justify-content:space-between;align-items:center;gap:14px}',
    '.vr-seal{width:118px;height:118px;fill:none;stroke:var(--vr-gold);stroke-width:1.5;flex:0 0 auto}.vr-seal circle:nth-child(2){stroke:var(--vr-ink);stroke-width:2.4}.vr-seal circle:nth-child(3){stroke-dasharray:3 5 9 3}.vr-loops{stroke:var(--vr-ink);stroke-width:1}.vr-core{fill:var(--vr-gold);stroke:none}',
    '.vlr-receipt-qr{width:118px;height:118px;background:#fff;padding:5px;display:grid;place-items:center;overflow:hidden}.vlr-receipt-qr svg{width:100%;height:100%}',
    '.vlr-receipt-footer{font-size:10px;color:var(--vr-muted);line-height:1.6;border-top:1px solid color-mix(in srgb,var(--vr-gold) 40%,transparent);padding-top:12px}',
    '.vlr-receipt-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.vlr-receipt-actions button{min-height:44px;border:1px solid var(--line);border-radius:10px;padding:0 14px;background:var(--s0);color:var(--tx);font:600 11px Manrope,system-ui,sans-serif;cursor:pointer}.vlr-receipt-actions button:hover{border-color:var(--vr-gold)}',
    '.vlr-receipt-delivery{font-size:10px;color:var(--vr-muted);margin-top:12px;line-height:1.5}.vlr-receipt-error{color:#D9776B;padding:12px;font-size:12px}',
    '@media(max-width:980px){.vlr-receipts{grid-template-columns:1fr}.vlr-receipt-list-items{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:560px){.vlr-receipt-stage{padding:10px}.vlr-receipt-paper{padding:18px}.vlr-receipt-data{grid-template-columns:1fr 1fr}.vlr-receipt-list-items{grid-template-columns:1fr}}',
    '@media print{.vlr-receipt-list,.vlr-receipt-actions{display:none!important}.vlr-receipts{display:block;padding:0}.vlr-receipt-stage{border:0;padding:0;background:white}.vlr-receipt-paper{box-shadow:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}}'
  ].join("\n");
  document.head.append(style);
}
export function mountReceiptPage(host: HTMLElement): void {
  addStyles();
  if (host.dataset.receiptsMounted !== "true") {
    host.innerHTML = '<div class="vlr-receipts" data-theme="dark"><aside class="vlr-receipt-list"><div class="vlr-receipt-eyebrow">Finance · Records</div><h1 class="vlr-receipt-heading">Receipts</h1><p class="vlr-receipt-sub">Issued receipts are immutable snapshots of the completed stay and its final folio.</p><div class="vlr-receipt-list-items" data-receipt-list><p class="vlr-receipt-sub">Loading issued receipts…</p></div></aside><section class="vlr-receipt-stage" aria-live="polite"><div class="vlr-receipt-empty">Select an issued receipt to view its frozen record.</div></section></div>';
    host.dataset.receiptsMounted = "true";
    const root = host.querySelector<HTMLElement>(".vlr-receipts")!;
    const observer = new MutationObserver(() => { root.dataset.theme = document.documentElement.dataset.theme || "dark"; });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  void loadReceipts(host);
}
async function loadReceipts(host: HTMLElement): Promise<void> {
  const list = host.querySelector<HTMLElement>("[data-receipt-list]");
  if (!list) return;
  const orgId = localStorage.getItem("vellara.activeWorkspaceId") || "";
  if (!orgId || !isSupabaseConfigured || !supabase) {
    list.innerHTML = '<p class="vlr-receipt-error">Connect to an active VELLARA workspace to load receipts.</p>';
    return;
  }
  const db: any = supabase;
  const { data, error } = await db.from("receipts").select("id,receipt_no,snapshot,seal_hash,issued_at,stay_id,property_id")
    .eq("organization_id", orgId).order("issued_at", { ascending: false }).limit(30);
  if (error) { list.innerHTML = '<p class="vlr-receipt-error">' + esc(error.message) + '</p>'; return; }
  const rows = (data || []) as ReceiptRow[];
  if (!rows.length) { list.innerHTML = '<p class="vlr-receipt-sub">No receipts have been issued for this workspace yet.</p>'; return; }
  list.innerHTML = rows.map(row => '<button class="vlr-receipt-row" type="button" data-receipt-id="' + esc(row.id) + '" aria-pressed="false"><strong>' + esc(row.receipt_no) + '</strong><small>' + esc(new Date(row.issued_at).toLocaleString()) + '</small><small>' + esc(value(row.snapshot, "guest.name", "guest_name", "guest")) + '</small></button>').join("");
  list.querySelectorAll<HTMLButtonElement>("[data-receipt-id]").forEach(button => button.addEventListener("click", () => {
    list.querySelectorAll("[data-receipt-id]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    const row = rows.find(item => item.id === button.dataset.receiptId);
    if (row) void renderReceipt(host, row);
  }));
  void renderReceipt(host, rows[0]);
  list.querySelector<HTMLButtonElement>("[data-receipt-id]")?.setAttribute("aria-pressed", "true");
}
async function renderReceipt(host: HTMLElement, row: ReceiptRow): Promise<void> {
  const stage = host.querySelector<HTMLElement>(".vlr-receipt-stage");
  if (!stage) return;
  const snap = row.snapshot || {};
  const rawCurrency = value(snap, "currency");
  const currency = rawCurrency === "—" ? "GHS" : String(rawCurrency);
  const guest = value(snap, "guest.name", "guest_name", "guest");
  const property = value(snap, "property.name", "property_name", "business_name");
  const room = value(snap, "room.name", "unit", "room_name");
  const checkIn = value(snap, "check_in", "checkIn", "arrival_date");
  const checkOut = value(snap, "check_out", "checkOut", "departure_date");
  const paidVia = value(snap, "payment_method", "paid_via", "payment.method");
  const total = value(snap, "total_paid", "total", "amount_paid", "payment.total");
  const items = (snap.items || snap.line_items || snap.folio?.items || []) as any[];
  let link = "";
  try { link = sessionStorage.getItem("vellara.receipt.url." + row.stay_id) || ""; } catch { /* session storage is optional */ }
  const db: any = supabase;
  if (!link && db) {
    const { data: linkResult, error: linkError } = await db.functions.invoke("receipt-link-issue", { body: { receiptId: row.id } });
    if (!linkError && typeof linkResult?.url === "string") {
      link = linkResult.url;
      try { sessionStorage.setItem("vellara.receipt.url." + row.stay_id, link); } catch { /* optional session storage */ }
    }
  }
  const deliveryResult = await db.from("receipt_deliveries").select("channel,status,sent_at,delivered_at,opened_at")
    .eq("receipt_id", row.id).order("created_at", { ascending: false }).limit(10);
  const deliveries = deliveryResult?.data || [];
  const itemRows = items.map(item => {
    const label = Array.isArray(item) ? item[0] : item.label || item.description || "Charge";
    const amount = Array.isArray(item) ? item[1] : item.amount || 0;
    return '<div class="vlr-receipt-line"><span>' + esc(label) + '</span><b>' + esc(fmtMoney(amount, currency)) + '</b></div>';
  }).join("");
  await ensureQrCode();
  let qr = "";
  if (link && (window as any).qrcode) {
    try { const q = (window as any).qrcode(0, "M"); q.addData(link); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch { qr = ""; }
  }
  stage.innerHTML =
    '<article class="vlr-receipt-paper">' +
      '<div class="vlr-receipt-paper-top"><div><div class="vlr-receipt-eyebrow">Vellara · Official receipt</div><div class="vlr-receipt-wordmark">Vellara</div><div class="vlr-receipt-sub">Guest stay settlement</div></div><span class="vlr-receipt-state">Paid · Completed</span></div>' +
      '<div><div class="vlr-receipt-eyebrow">Receipt reference</div><div class="vlr-receipt-no">' + esc(row.receipt_no) + '</div><div class="vlr-receipt-sub">Issued ' + esc(new Date(row.issued_at).toLocaleString()) + '</div></div>' +
      '<div class="vlr-receipt-data">' +
        '<div class="vlr-receipt-field"><span>Guest</span><b>' + esc(guest) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Business / property</span><b>' + esc(property) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Room / unit</span><b>' + esc(room) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Paid via</span><b>' + esc(paidVia) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Check-in</span><b>' + esc(checkIn) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Check-out</span><b>' + esc(checkOut) + '</b></div>' +
        '<div class="vlr-receipt-field"><span>Deposit applied</span><b>' + esc(fmtMoney(value(snap, "deposit_held"), currency)) + '</b></div>' +
      '</div>' +
      '<div class="vlr-receipt-lines">' + (itemRows || '<div class="vlr-receipt-sub">The frozen receipt snapshot contains no line-item breakdown.</div>') + '</div>' +
      '<div class="vlr-receipt-total"><span>TOTAL PAID</span><strong>' + esc(fmtMoney(total === "—" ? 0 : total, currency)) + '</strong></div>' +
      '<div class="vlr-receipt-auth">' + sealSvg(row.seal_hash) + '<div class="vlr-receipt-qr">' + (qr || '<span style="font-size:9px;color:#333;text-align:center">Secure QR link is issued by the receipt service</span>') + '</div></div>' +
      '<div class="vlr-receipt-footer"><b>The Vellara Seal.</b> This seal is drawn from the server-issued receipt fingerprint. The frozen snapshot and seal are not editable after issue. Verify the receipt using its secure QR link.</div>' +
      '<div class="vlr-receipt-actions"><button type="button" data-print>Print receipt</button><button type="button" data-copy>Copy receipt number</button><button type="button" data-copy-link ' + (link ? '' : 'disabled') + '>Copy secure guest link</button></div>' +
      '<div class="vlr-receipt-delivery">' + (deliveries.length ? deliveries.map((d: any) => esc(d.channel) + " · " + esc(d.status)).join(" / ") : "No delivery attempts recorded yet.") + '</div>' +
    '</article>';
  stage.querySelector("[data-print]")?.addEventListener("click", () => window.print());
  stage.querySelector("[data-copy]")?.addEventListener("click", () => navigator.clipboard?.writeText(row.receipt_no));
  stage.querySelector("[data-copy-link]")?.addEventListener("click", () => { if (link) void navigator.clipboard?.writeText(link); });
}
