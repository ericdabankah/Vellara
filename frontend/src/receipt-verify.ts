import { supabase, isSupabaseConfigured } from "./lib/supabase";

const el = (id: string) => document.getElementById(id)!;
const put = (id: string, value: unknown) => { el(id).textContent = String(value ?? "—"); };
const money = (value: unknown, currency = "GHS") => currency + " " + Number(value || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function line(label: unknown, amount: unknown, currency: string): HTMLElement {
  const row = document.createElement("div"); row.className = "line";
  const name = document.createElement("span"); name.textContent = String(label ?? "Charge");
  const value = document.createElement("b"); value.textContent = money(amount, currency);
  row.append(name, value); return row;
}
async function load(): Promise<void> {
  const status = el("status");
  const token = new URLSearchParams(location.search).get("token") || "";
  if (!/^[0-9a-f]{64}$/i.test(token)) { status.textContent = "This receipt link is invalid."; return; }
  if (!isSupabaseConfigured || !supabase) { status.textContent = "Receipt verification is temporarily unavailable."; return; }
  try {
    const { data, error } = await supabase.functions.invoke("receipt-verify", { body: { token } });
    if (error || !data?.receipt?.snapshot || !data.receipt.seal) throw new Error(data?.error || error?.message || "Receipt verification failed.");
    const receipt = data.receipt, snap = receipt.snapshot;
    const currency = String(snap.currency || "GHS");
    put("number", receipt.number); put("issued", "Issued " + new Date(receipt.issuedAt).toLocaleString());
    put("guest", snap.guest?.name); put("property", snap.property?.name);
    put("room", snap.room?.name); put("checkin", snap.check_in); put("checkout", snap.check_out);
    put("method", snap.payment_method); put("total", money(snap.total_paid, currency)); put("seal", receipt.seal);
    const items = el("items"); items.replaceChildren();
    for (const item of Array.isArray(snap.items) ? snap.items : []) items.append(line(item.label, item.amount, currency));
    if (snap.deposit_held) items.append(line("Deposit held", -Number(snap.deposit_held), currency));
    status.textContent = "Verified · Paid · Completed";
    status.style.color = "var(--ok)";
    el("receipt").hidden = false;
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "This receipt could not be verified.";
  }
}
void load();
