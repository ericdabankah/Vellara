import checkoutSource from "./checkout-source.html?raw";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

const ROOT = ".vlr-checkout";
let activeStayId = "";

function scopeCss(css: string): string {
  const splitSelectors = (value: string) => {
    const parts: string[] = [];
    let start = 0, depth = 0, quote = "";
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (quote) { if (c === quote && value[i - 1] !== "\\") quote = ""; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth--;
      else if (c === "," && depth === 0) { parts.push(value.slice(start, i).trim()); start = i + 1; }
    }
    parts.push(value.slice(start).trim());
    return parts.filter(Boolean);
  };
  const prefix = (selector: string) => {
    const s = selector.trim();
    if (s.startsWith(":root")) return s.replace(/^:root/, ROOT);
    if (/^(html|body)(?=$|[\s.#:[>+~])/.test(s)) return s.replace(/^(html|body)/, ROOT);
    if (s === "*") return ROOT + " *";
    return ROOT + " " + s;
  };
  const matchingBrace = (input: string, open: number) => {
    let depth = 1, quote = "", comment = false;
    for (let i = open + 1; i < input.length; i++) {
      const c = input[i], n = input[i + 1];
      if (comment) { if (c === "*" && n === "/") { comment = false; i++; } continue; }
      if (quote) { if (c === quote && input[i - 1] !== "\\") quote = ""; continue; }
      if (c === "/" && n === "*") { comment = true; i++; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === "{") depth++;
      if (c === "}") { depth--; if (depth === 0) return i; }
    }
    return input.length - 1;
  };
  const parse = (input: string): string => {
    let out = "", i = 0;
    while (i < input.length) {
      const start = i;
      let quote = "", paren = 0, comment = false;
      while (i < input.length) {
        const c = input[i], n = input[i + 1];
        if (comment) { if (c === "*" && n === "/") { comment = false; i += 2; continue; } i++; continue; }
        if (quote) { if (c === quote && input[i - 1] !== "\\") quote = ""; i++; continue; }
        if (c === "/" && n === "*") { comment = true; i += 2; continue; }
        if (c === '"' || c === "'") { quote = c; i++; continue; }
        if (c === "(" || c === "[") paren++;
        if (c === ")" || c === "]") paren--;
        if (paren === 0 && (c === "{" || c === ";")) break;
        i++;
      }
      if (i >= input.length) { out += input.slice(start); break; }
      const prelude = input.slice(start, i);
      if (input[i] === ";") { out += prelude + ";"; i++; continue; }
      const end = matchingBrace(input, i);
      const body = input.slice(i + 1, end);
      const rule = prelude.trim();
      if (/^@(media|supports|container|layer|document)\b/i.test(rule)) out += prelude + "{" + parse(body) + "}";
      else if (rule.startsWith("@")) out += prelude + "{" + body + "}";
      else out += splitSelectors(prelude).map(prefix).join(",") + "{" + body + "}";
      i = end + 1;
    }
    return out;
  };
  return ROOT + "{box-sizing:border-box;min-width:0}" + parse(css);
}

function functionError(name: string, error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error ?? "");
  return new Error(detail || "The secure " + name + " service is unavailable. No client-side success was assumed.");
}

async function invoke<T>(name: string, body: Record<string, unknown>, headers?: Record<string, string>): Promise<T> {
  if (!isSupabaseConfigured || !supabase) throw new Error("VELLARA database connection is unavailable.");
  const { data, error } = await supabase.functions.invoke(name, { body, headers });
  if (error) throw functionError(name, error);
  if (!data) throw new Error("The " + name + " service returned no result.");
  return data as T;
}

export const checkoutApi = {
  async verifyToken(token: string) {
    const value = String(token || "").trim();
    const split = value.lastIndexOf(":");
    const body = split > 0 ? { code: value.slice(0, split), last4: value.slice(split + 1) } : { token: value };
    const result = await invoke<any>("checkout-verify", body);
    if (!result.stay?.id || !result.seal || !Array.isArray(result.checks)) throw new Error("The verification service returned an incomplete pass result.");
    activeStayId = result.stay.id;
    return result;
  },
  async getFolio(stayId: string) {
    if (!supabase || !isSupabaseConfigured) throw new Error("VELLARA database connection is unavailable.");
    const db: any = supabase;
    const { data: folio, error: folioError } = await db.from("folios").select("id,deposit_held,status,currency").eq("stay_id", stayId).maybeSingle();
    if (folioError) throw folioError;
    if (!folio) throw new Error("No folio has been opened for this stay yet.");
    const [itemsResult, paymentsResult] = await Promise.all([
      db.from("folio_items").select("label,amount,item_type").eq("folio_id", folio.id).order("created_at", { ascending: true }),
      db.from("payments").select("amount,status").eq("folio_id", folio.id).eq("status", "paid")
    ]);
    if (itemsResult.error) throw itemsResult.error;
    if (paymentsResult.error) throw paymentsResult.error;
    return {
      items: (itemsResult.data || []).map((item: any) => [String(item.label), String(item.item_type) === "discount" ? -Math.abs(Number(item.amount)) : Number(item.amount)]),
      deposit: Number(folio.deposit_held || 0),
      paid: (paymentsResult.data || []).reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0)
    };
  },
  async startPayment(stayId: string, method: string) {
    const result = await invoke<any>("checkout-payment-start", { stayId, method }, { "Idempotency-Key": crypto.randomUUID() });
    if (!result.ref) throw new Error("The payment service did not return a payment reference.");
    if (result.status === "paid") return { ref: String(result.ref), authorization_url: "", status: "paid" as const };
    if (!result.authorization_url) throw new Error("A previous payment is still pending. Check its status before starting another payment.");
    return { ref: String(result.ref), authorization_url: String(result.authorization_url), status: "pending" as const };
  },
  async pollPayment(ref: string) {
    const result = await invoke<any>("checkout-payment-status", { ref });
    if (!["paid", "pending", "failed"].includes(result.status)) throw new Error("The payment service returned an invalid status.");
    return { status: result.status as "paid" | "pending" | "failed", authorization_url: typeof result.authorization_url === "string" ? result.authorization_url : null };
  },
  async complete(stayId: string, idempotencyKey: string, handback: { keyReturned: boolean; roomChecked: boolean }) {
    const result = await invoke<any>("checkout-complete", { stayId, ...handback }, { "Idempotency-Key": idempotencyKey });
    if (!Array.isArray(result.events) || !result.receipt?.no || !result.receipt?.seal || !result.receipt?.url) throw new Error("The completion service returned an incomplete receipt.");
    try { sessionStorage.setItem("vellara.receipt.url." + stayId, String(result.receipt.url)); } catch { /* optional session-only QR cache */ }
    return result;
  },
  async sendManagerReview(report: string) {
    if (!activeStayId) throw new Error("Verify a guest pass before submitting a room review.");
    return invoke<any>("checkout-manager-review", { stayId: activeStayId, report });
  }
};


export function checkoutIdempotencyKey(stayId: string): string {
  const storageKey = "vellara.checkout.idempotency." + stayId;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing && /^[A-Za-z0-9._:-]{8,120}$/.test(existing)) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    const keys = (checkoutIdempotencyKey as any)._fallback || ((checkoutIdempotencyKey as any)._fallback = {});
    return keys[stayId] || (keys[stayId] = crypto.randomUUID());
  }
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

export function mountCheckoutPage(host: HTMLElement): void {
  if (host.dataset.checkoutMounted === "true") return;
  const parsed = new DOMParser().parseFromString(checkoutSource, "text/html");
  const sourceMain = parsed.querySelector("main");
  const sourceStyle = parsed.querySelector("head style");
  const sourceScript = parsed.querySelector("body script");
  if (!sourceMain || !sourceStyle || !sourceScript) {
    host.textContent = "The supplied Check-out page could not be mounted.";
    return;
  }
  const style = document.createElement("style");
  style.id = "vlr-checkout-scoped-style";
  style.textContent = scopeCss(sourceStyle.textContent || "") + `\n.vlr-checkout{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;margin:0;background:var(--bg);border-radius:20px;overflow:visible}\n.vlr-checkout main{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;padding:22px clamp(14px,2vw,28px) 34px}\n.vlr-checkout .grid{display:grid!important;width:100%!important;max-width:none!important;min-width:0!important;grid-template-columns:minmax(280px,0.38fr) minmax(0,0.62fr)!important;gap:22px!important;align-items:start!important}.vlr-checkout .grid>.card{min-width:0!important;width:100%!important}.vlr-checkout .stage{width:100%!important;max-width:none!important;min-width:0!important;overflow-wrap:anywhere}\n.vlr-checkout #folio{width:100%;table-layout:fixed}\n.vlr-checkout #folio td:first-child{overflow-wrap:anywhere}\n.vlr-checkout #folio td:last-child{white-space:nowrap}\n@media(max-width:1000px){.vlr-checkout .grid{grid-template-columns:minmax(0,1fr)!important;gap:16px!important}}\n@media(max-width:560px){.vlr-checkout main{padding:14px 10px 28px}.vlr-checkout .grid{gap:12px}.vlr-checkout .card{padding:15px}}`;
  document.head.append(style);

  const wrapper = document.createElement("div");
  wrapper.className = "vlr-checkout";
  wrapper.style.width = "100%";
  wrapper.style.minWidth = "0";
  wrapper.dataset.theme = document.documentElement.dataset.theme || "dark";
  const main = document.createElement("main");
  main.style.width = "100%";
  main.style.minWidth = "0";
  main.innerHTML = sourceMain.innerHTML;
  main.querySelector("#menu")?.remove();
  wrapper.append(main);
  const toast = parsed.querySelector("#toast");
  if (toast) wrapper.append(toast.cloneNode(true));
  host.style.width = "100%";
  host.style.maxWidth = "none";
  host.style.minWidth = "0";
  host.style.display = "block";
  host.replaceChildren(wrapper);
  host.dataset.checkoutMounted = "true";
  (window as any).__vellaraCheckoutApi = checkoutApi;
  (window as any).__vellaraCheckoutIdempotencyKey = checkoutIdempotencyKey;

  const themeObserver = new MutationObserver(() => { wrapper.dataset.theme = document.documentElement.dataset.theme || "dark"; });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const routeObserver = new MutationObserver(() => {
    if (!host.classList.contains("on")) {
      const video = wrapper.querySelector<HTMLVideoElement>("#cam");
      const stream = video?.srcObject as MediaStream | null;
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    }
  });
  routeObserver.observe(host, { attributes: true, attributeFilter: ["class"] });

  const scriptText = sourceScript.textContent || "";
  const apiStart = scriptText.indexOf("const api = {");
  const apiEnd = apiStart >= 0 ? scriptText.indexOf("\n};", apiStart) : -1;
  if (apiStart < 0 || apiEnd < 0) {
    host.textContent = "The supplied Check-out data layer could not be safely replaced.";
    return;
  }
  const beforeApi = scriptText.slice(0, apiStart).replace("const DEMO = true;", "const DEMO = false;");
  const wiredScript = beforeApi + "const api = window.__vellaraCheckoutApi;" + scriptText.slice(apiEnd + 3);
  const script = document.createElement("script");
  script.dataset.vellaraCheckoutRuntime = "true";
  script.textContent = wiredScript;
  wrapper.append(script);

  const billButton = wrapper.querySelector<HTMLButtonElement>("#toBill");
  let allowBillClick = false;
  billButton?.addEventListener("click", async event => {
    if (allowBillClick) { allowBillClick = false; return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!activeStayId || !billButton) return;
    billButton.disabled = true;
    try {
      await checkoutApi.getFolio(activeStayId);
      allowBillClick = true;
      billButton.disabled = false;
      billButton.click();
    } catch (error) {
      const message = wrapper.querySelector<HTMLElement>("#err");
      if (message) message.textContent = error instanceof Error ? error.message : "The stay folio could not be loaded.";
      billButton.disabled = false;
    }
  }, true);

  wrapper.querySelector<HTMLButtonElement>("#send")?.addEventListener("click", async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const button = event.currentTarget as HTMLButtonElement;
    const info = wrapper.querySelector<HTMLElement>("#chInfo");
    let url = "";
    try { url = sessionStorage.getItem("vellara.receipt.url." + activeStayId) || ""; } catch { /* optional session storage */ }
    if (!url) { if (info) info.textContent = "The secure receipt link is unavailable in this browser session. Open the issued receipt from the Receipts workspace."; return; }
    button.disabled = true;
    try { await navigator.clipboard.writeText(url); if (info) info.textContent = "Secure receipt link copied. It expires after 365 days."; }
    catch { if (info) info.textContent = "Copy was blocked by this browser. Use the QR code to open the secure receipt."; }
    finally { button.disabled = false; }
  }, true);

  wrapper.querySelector<HTMLButtonElement>("#done")?.addEventListener("click", async event => {
    const damage = wrapper.querySelector<HTMLInputElement>("#dmg");
    if (!damage?.checked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const report = wrapper.querySelector<HTMLTextAreaElement>("#dmgTxt")?.value.trim() || "";
    const button = event.currentTarget as HTMLButtonElement;
    const status = wrapper.querySelector<HTMLElement>("#doneSt");
    if (!report) { if (status) status.textContent = "Describe the damage or missing item before sending it to the manager."; return; }
    button.disabled = true;
    try {
      await checkoutApi.sendManagerReview(report);
      if (status) status.textContent = "Sent to the manager for review. The stay remains open and the room is not released.";
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : "Manager review could not be submitted.";
      button.disabled = false;
    }
  }, true);
  const receiptActions = wrapper.querySelector<HTMLElement>("#p4 .acts");
  if (receiptActions) {
    const openReceipt = document.createElement("button");
    openReceipt.type = "button";
    openReceipt.className = "btn";
    openReceipt.textContent = "Open full receipt";
    openReceipt.addEventListener("click", () => document.querySelector<HTMLButtonElement>('[data-desk-tab="receipts"]')?.click());
    receiptActions.prepend(openReceipt);
  }
  void ensureQrCode();
}
