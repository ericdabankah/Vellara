import { isSupabaseConfigured, supabase } from "./lib/supabase";

export type DeskStay = {
  id: string; code: string; guest: string; room: string; from: string; to: string;
  totalMinor: number | null; currency: string; status: string;
};

export function deskElement<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export const deskInitials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(x => x.charAt(0)).join("").toUpperCase() || "G";
export const deskDate = (value: string) => value ? new Date(value + (value.length === 10 ? "T12:00:00Z" : "")).toLocaleDateString("en-GH", { day: "numeric", month: "short", timeZone: "Africa/Accra" }) : "—";
export const deskMoney = (amount: number | null, currency: string) => amount == null || !Number.isFinite(amount) ? "—" : new Intl.NumberFormat("en-GH", { style: "currency", currency: currency || "GHS" }).format(amount);

// Read the same reservation records as the existing desk, through browser Auth/RLS.
export async function readDeskStays(status: "confirmed" | "checked_in"): Promise<DeskStay[]> {
  if (!supabase || !isSupabaseConfigured) throw new Error("Workspace connection unavailable.");
  const { data: session, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session.session) throw new Error("Sign in to view stays.");
  const org = localStorage.getItem("vellara.activeWorkspaceId") || "";
  if (!org) throw new Error("Select a workspace first.");
  const db: any = supabase;
  let query = db.from("reservations").select("id,confirmation_code,status,arrival_date,departure_date,guest_id,room_id,total_amount_minor,currency").eq("organization_id", org).eq("status", status);
  if (status === "confirmed") query = query.lte("arrival_date", new Date().toISOString().slice(0, 10));
  const result = await query.order("arrival_date", { ascending: true }).limit(500);
  if (result.error) throw result.error;
  const rows: any[] = result.data || [];
  const guestIds = [...new Set(rows.map(row => row.guest_id).filter(Boolean))];
  const roomIds = [...new Set(rows.map(row => row.room_id).filter(Boolean))];
  const [guests, rooms] = await Promise.all([
    guestIds.length ? db.from("guests").select("id,full_name").eq("organization_id", org).in("id", guestIds) : { data: [], error: null },
    roomIds.length ? db.from("rooms").select("id,room_number").eq("organization_id", org).in("id", roomIds) : { data: [], error: null }
  ]);
  if (guests.error) throw guests.error;
  if (rooms.error) throw rooms.error;
  const guestById = new Map<string, string>((guests.data || []).map((row: any) => [String(row.id), String(row.full_name || "Guest")]));
  const roomById = new Map<string, string>((rooms.data || []).map((row: any) => [String(row.id), String(row.room_number || "Room")]));
  if (localStorage.getItem("vellara.activeWorkspaceId") !== org) throw new Error("Workspace changed. Open Front Desk again.");
  return rows.map(row => ({ id: String(row.id), code: String(row.confirmation_code || ""), guest: guestById.get(String(row.guest_id)) || "Guest unavailable", room: roomById.get(String(row.room_id)) || "Room not assigned", from: String(row.arrival_date || ""), to: String(row.departure_date || ""), totalMinor: row.total_amount_minor == null ? null : Number(row.total_amount_minor), currency: String(row.currency || "GHS"), status: String(row.status) }));
}
export function renderDeskStayRow(stay: DeskStay, selected: boolean, label: string, onSelect: () => void): HTMLElement {
  const row = deskElement("div", "", "vp-r" + (selected ? " s" : ""));
  row.setAttribute("role", "button"); row.tabIndex = 0;
  const copy = deskElement("div"); copy.append(deskElement("b", stay.guest), deskElement("small", label));
  row.append(deskElement("div", deskInitials(stay.guest), "vp-av"), copy, deskElement("span", stay.status === "checked_in" ? "In house" : "Confirmed", "vp-t"));
  row.addEventListener("click", onSelect);
  row.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } });
  return row;
}
