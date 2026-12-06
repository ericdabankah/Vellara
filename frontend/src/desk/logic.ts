import { minorToAmount, round2, toNumber } from "./money";
import type { CallRow, DeskData, FolioItemRow, FolioRow, GuestRow, PaymentRow, PropertyRow, ReservationRow, RoomRow } from "./types";

/* ---------- dates (all ISO yyyy-mm-dd, calendar arithmetic in UTC so DST never shifts a day) ---------- */
export function isoDate(date: Date): string {
  const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, "0"), d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, (m || 1) - 1, d || 1); };
export function addDays(iso: string, n: number): string { return new Date(utc(iso) + n * 864e5).toISOString().slice(0, 10); }
export function nightsBetween(from: string, to: string): number { return Math.round((utc(to) - utc(from)) / 864e5); }

/* ---------- status vocabulary ---------- */
export const HOLDS_ROOM = new Set(["pending", "confirmed", "checked_in"]);
export const NON_BILLABLE = new Set(["inquiry", "cancelled", "canceled", "rejected", "no_show"]);
export const COUNTED_STAY = new Set(["confirmed", "checked_in", "checked_out"]);
export const STATUS_LABEL: Record<string, string> = {
  inquiry: "Inquiry", pending: "Pending", confirmed: "Confirmed", checked_in: "In house", checked_out: "Checked out",
  cancelled: "Cancelled", canceled: "Cancelled", rejected: "Rejected", no_show: "No show",
};
export const SOURCE_LABEL: Record<string, string> = {
  walk_in: "Walk-in", whatsapp: "WhatsApp", voice: "Phone call", website: "Mini website", owner_desk: "Owner desk", other: "Other",
};
export const METHOD_LABEL: Record<string, string> = { desk: "Desk (cash)", cash: "Desk (cash)", momo: "Mobile money", card: "Card", paystack: "Paystack" };
export const label = (map: Record<string, string>, key: string | null | undefined, fallback = "Unknown") =>
  key ? map[key] ?? key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()) : fallback;

/* ---------- folio, payments, balance (mirrors checkout_finalize_stay) ---------- */
/** Discount items count as negative, every other item at its amount. */
export function folioTotal(items: FolioItemRow[]): number {
  return round2(items.reduce((sum, item) => {
    const amount = toNumber(item.amount);
    return sum + (item.item_type === "discount" ? -Math.abs(amount) : amount);
  }, 0));
}
/** Revenue and "paid" only ever count payments whose status is exactly "paid". */
export const isPaid = (p: PaymentRow) => p.status === "paid";
export const paidTotal = (payments: PaymentRow[]) => round2(payments.filter(isPaid).reduce((s, p) => s + toNumber(p.amount), 0));

export interface Balance { total: number; paid: number; due: number; hasFolio: boolean }
export function computeBalance(res: ReservationRow, folio: FolioRow | undefined, items: FolioItemRow[], payments: PaymentRow[]): Balance {
  if (!folio) {
    return { total: NON_BILLABLE.has(res.status) ? 0 : minorToAmount(res.total_amount_minor), paid: 0, due: 0, hasFolio: false };
  }
  const total = folioTotal(items);
  const paid = round2(toNumber(folio.deposit_held) + paidTotal(payments));
  return { total, paid, due: round2(total - paid), hasFolio: true };
}

export interface Index {
  guestById: Map<string, GuestRow>; roomById: Map<string, RoomRow>; resById: Map<string, ReservationRow>;
  folioByStay: Map<string, FolioRow>; stayByFolio: Map<string, ReservationRow>;
  balance: Map<string, Balance>; resByGuest: Map<string, ReservationRow[]>; payments: Map<string, PaymentRow[]>;
}
export function buildIndex(data: DeskData): Index {
  const guestById = new Map(data.guests.map((g) => [g.id, g]));
  const roomById = new Map(data.rooms.map((r) => [r.id, r]));
  const resById = new Map(data.reservations.map((r) => [r.id, r]));
  const folioByStay = new Map(data.folios.map((f) => [f.stay_id, f]));
  const stayByFolio = new Map<string, ReservationRow>();
  data.folios.forEach((f) => { const r = resById.get(f.stay_id); if (r) stayByFolio.set(f.id, r); });
  const itemsByFolio = new Map<string, FolioItemRow[]>();
  data.items.forEach((i) => itemsByFolio.set(i.folio_id, [...(itemsByFolio.get(i.folio_id) ?? []), i]));
  const payments = new Map<string, PaymentRow[]>();
  data.payments.forEach((p) => payments.set(p.folio_id, [...(payments.get(p.folio_id) ?? []), p]));
  const balance = new Map<string, Balance>();
  const resByGuest = new Map<string, ReservationRow[]>();
  data.reservations.forEach((r) => {
    const folio = folioByStay.get(r.id);
    balance.set(r.id, computeBalance(r, folio, folio ? itemsByFolio.get(folio.id) ?? [] : [], folio ? payments.get(folio.id) ?? [] : []));
    if (r.guest_id) resByGuest.set(r.guest_id, [...(resByGuest.get(r.guest_id) ?? []), r]);
  });
  return { guestById, roomById, resById, folioByStay, stayByFolio, balance, resByGuest, payments };
}

/* ---------- guests ---------- */
export interface GuestStats { stays: number; completed: number; active: number; upcoming: number; paid: number; outstanding: number; lastDeparture: string | null }
export function guestStats(guest: GuestRow, index: Index, today: string): GuestStats {
  const rows = index.resByGuest.get(guest.id) ?? [];
  let paid = 0, outstanding = 0, last: string | null = null;
  rows.forEach((r) => {
    const folio = index.folioByStay.get(r.id);
    if (folio) paid += paidTotal(index.payments.get(folio.id) ?? []);
    const b = index.balance.get(r.id);
    if (b?.hasFolio && b.due > 0 && !NON_BILLABLE.has(r.status)) outstanding += b.due;
    if (COUNTED_STAY.has(r.status) && (!last || r.departure_date > last)) last = r.departure_date;
  });
  return {
    stays: rows.filter((r) => COUNTED_STAY.has(r.status)).length,
    completed: rows.filter((r) => r.status === "checked_out").length,
    active: rows.filter((r) => r.status === "checked_in").length,
    upcoming: rows.filter((r) => ["confirmed", "pending"].includes(r.status) && r.arrival_date > today).length,
    paid: round2(paid), outstanding: round2(outstanding), lastDeparture: last,
  };
}
export const isVip = (g: GuestRow) => (g.tags ?? []).some((t) => t.toLowerCase() === "vip");
export type Segment = "vip" | "returning" | "new";
export function segmentOf(g: GuestRow, s: GuestStats): Segment { return isVip(g) ? "vip" : s.stays >= 2 ? "returning" : "new"; }
/** At risk: has stayed before, nothing in house or upcoming, last departure more than `days` ago. */
export function isAtRisk(s: GuestStats, today: string, days = 90): boolean {
  return s.stays > 0 && s.active === 0 && s.upcoming === 0 && !!s.lastDeparture && nightsBetween(s.lastDeparture, today) > days;
}
export function withTag(tags: string[] | null | undefined, tag: string, on: boolean): string[] {
  const rest = (tags ?? []).filter((t) => t.toLowerCase() !== tag.toLowerCase());
  return on ? [...rest, tag] : rest;
}

/* ---------- rooms ---------- */
export function availableRooms(rooms: RoomRow[], reservations: ReservationRow[], from: string, to: string, guests = 1): RoomRow[] {
  return rooms.filter((room) => {
    if (room.status === "maintenance" || room.status === "out_of_service") return false;
    if ((room.capacity ?? 0) < guests) return false;
    return !reservations.some((r) => r.room_id === room.id && HOLDS_ROOM.has(r.status) && r.arrival_date < to && r.departure_date > from);
  });
}
export interface Bar { reservation: ReservationRow; roomId: string; startCol: number; span: number }
export function timelineBars(reservations: ReservationRow[], start: string, days = 7): Bar[] {
  const bars: Bar[] = [];
  reservations.forEach((r) => {
    if (!r.room_id || !HOLDS_ROOM.has(r.status)) return;
    const s = Math.max(0, nightsBetween(start, r.arrival_date)), e = Math.min(days, nightsBetween(start, r.departure_date));
    if (e <= 0 || s >= days || e <= s) return;
    bars.push({ reservation: r, roomId: r.room_id, startCol: s, span: e - s });
  });
  return bars;
}

/* ---------- revenue: only payments with status "paid" ---------- */
export interface Revenue {
  todayTotal: number; total: number; count: number; excluded: number;
  byMethod: Array<[string, number]>; bySource: Array<[string, number]>; walkInShare: number; last7: Array<{ date: string; amount: number }>;
}
const dayOf = (iso: string) => isoDate(new Date(iso));
const bump = (m: Map<string, number>, k: string, v: number) => m.set(k, round2((m.get(k) ?? 0) + v));
export function revenueSummary(payments: PaymentRow[], stayByFolio: Map<string, ReservationRow>, today: string): Revenue {
  const paid = payments.filter(isPaid);
  const method = new Map<string, number>(), source = new Map<string, number>(), perDay = new Map<string, number>();
  let total = 0, todayTotal = 0, walkIn = 0;
  paid.forEach((p) => {
    const amount = toNumber(p.amount);
    total += amount;
    const day = dayOf(p.created_at);
    if (day === today) todayTotal += amount;
    bump(perDay, day, amount);
    bump(method, p.method ?? "other", amount);
    const src = stayByFolio.get(p.folio_id)?.source ?? "other";
    bump(source, src, amount);
    if (src === "walk_in") walkIn += amount;
  });
  const sorted = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  return {
    todayTotal: round2(todayTotal), total: round2(total), count: paid.length, excluded: payments.length - paid.length,
    byMethod: sorted(method), bySource: sorted(source), walkInShare: total > 0 ? walkIn / total : 0,
    last7: Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, amount: perDay.get(date) ?? 0 }; }),
  };
}

/* ---------- errors ---------- */
export function mapDeskError(error: unknown, fallback = "Something went wrong. Try again."): string {
  const e = (error ?? {}) as { message?: string; code?: string; status?: number; details?: string };
  const text = String(e.message ?? (typeof error === "string" ? error : "")).trim();
  const code = String(e.code ?? "");
  if (code === "42501" || /row-level security|permission denied|not allowed|forbidden/i.test(text) || e.status === 403)
    return "Your role does not allow this action.";
  if (code === "PGRST301" || /jwt|not authenticated|sign in/i.test(text) || e.status === 401) return "Your session has expired. Sign in again.";
  if (code === "23505") return "That record already exists.";
  if (/failed to fetch|network|load failed/i.test(text)) return "Could not reach the server. Check your connection and try again.";
  if (e.status === 409 || code === "55000") return text || "This changed on the server. Refresh and try again.";
  return text && text.length < 200 ? text : fallback;
}

/* ---------- calls ---------- */
export const MISSED_CALL = new Set(["missed", "no_answer", "failed"]);
const callStatus = (c: CallRow) => String(c.status ?? "").toLowerCase();
export const isMissedCall = (c: CallRow) => MISSED_CALL.has(callStatus(c));
export const isTransferred = (c: CallRow) => ["transferred", "escalated", "human_required"].includes(callStatus(c)) || /transfer|escalat|human/i.test(c.outcome ?? "");
export const isCompletedCall = (c: CallRow) => ["completed", "answered"].includes(callStatus(c));
export function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(toNumber(seconds)));
  if (!s) return "—";
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}
export interface CallStats {
  total: number; completed: number; missed: number; transferred: number; today: number;
  answeredRate: number | null; avgSeconds: number | null; inbound: number; outbound: number;
  perDay: Array<{ date: string; count: number }>; byStatus: Array<[string, number]>;
}
export function callStats(calls: CallRow[], today: string, days = 14): CallStats {
  const perDay = new Map<string, number>(), byStatus = new Map<string, number>();
  let answered = 0, durationSum = 0, durationN = 0, todayCount = 0, inbound = 0, outbound = 0;
  calls.forEach((c) => {
    const day = c.started_at ? isoDate(new Date(c.started_at)) : "";
    if (day) perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (day === today) todayCount++;
    byStatus.set(callStatus(c) || "unknown", (byStatus.get(callStatus(c) || "unknown") ?? 0) + 1);
    if (c.answered_at) answered++;
    if (toNumber(c.duration_seconds) > 0) { durationSum += toNumber(c.duration_seconds); durationN++; }
    if (c.direction === "outbound") outbound++; else inbound++;
  });
  return {
    total: calls.length, completed: calls.filter(isCompletedCall).length, missed: calls.filter(isMissedCall).length, transferred: calls.filter(isTransferred).length,
    today: todayCount, answeredRate: calls.length ? answered / calls.length : null, avgSeconds: durationN ? Math.round(durationSum / durationN) : null, inbound, outbound,
    perDay: Array.from({ length: days }, (_, i) => { const date = addDays(today, i - (days - 1)); return { date, count: perDay.get(date) ?? 0 }; }),
    byStatus: [...byStatus.entries()].sort((a, b) => b[1] - a[1]),
  };
}
/** Match a caller number to a saved guest by the last 9 digits, so +233 and 0 prefixes both match. */
export function matchGuestByPhone(guests: GuestRow[], phone: string | null | undefined): GuestRow | undefined {
  const tail = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "").slice(-9);
  const want = tail(phone);
  return want.length === 9 ? guests.find((g) => tail(g.phone_e164) === want) : undefined;
}

/* ---------- properties ---------- */
export interface PropertyStats { rooms: number; sellable: number; occupied: number; occupancy: number | null; weekRevenue: number; avgRate: number | null }
export function propertyStats(property: PropertyRow, rooms: RoomRow[], reservations: ReservationRow[], payments: PaymentRow[], today: string): PropertyStats {
  const mine = rooms.filter((r) => r.property_id === property.id);
  const sellable = mine.filter((r) => r.status !== "maintenance" && r.status !== "out_of_service").length;
  const occupiedRooms = new Set(reservations.filter((r) => r.property_id === property.id && r.status === "checked_in" && r.room_id).map((r) => r.room_id));
  const since = addDays(today, -6);
  const weekRevenue = round2(payments.filter((p) => isPaid(p) && p.property_id === property.id && isoDate(new Date(p.created_at)) >= since).reduce((s, p) => s + toNumber(p.amount), 0));
  const rated = reservations.filter((r) => r.property_id === property.id && COUNTED_STAY.has(r.status) && r.departure_date >= addDays(today, -30) && nightsBetween(r.arrival_date, r.departure_date) > 0);
  const avgRate = rated.length ? round2(rated.reduce((s, r) => s + minorToAmount(r.total_amount_minor) / nightsBetween(r.arrival_date, r.departure_date), 0) / rated.length) : null;
  return { rooms: mine.length, sellable, occupied: occupiedRooms.size, occupancy: sellable ? Math.min(1, occupiedRooms.size / sellable) : null, weekRevenue, avgRate };
}
export const LANGUAGES: Array<[string, string]> = [["en", "English"], ["tw", "Twi"], ["gaa", "Ga"]];