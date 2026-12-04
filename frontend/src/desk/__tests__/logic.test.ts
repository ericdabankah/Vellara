import { describe, expect, it } from "vitest";
import { addDays, availableRooms, buildIndex, callStats, computeBalance, folioTotal, formatDuration, guestStats, isAtRisk, isMissedCall, isTransferred, mapDeskError, matchGuestByPhone, nightsBetween, propertyStats, revenueSummary, segmentOf, timelineBars, withTag } from "../logic";
import type { CallRow, DeskData, FolioItemRow, GuestRow, PaymentRow, PropertyRow, ReservationRow, RoomRow } from "../types";

const guest = (id: string, tags: string[] = []): GuestRow => ({ id, guest_code: id, full_name: `Guest ${id}`, phone_e164: null, email: null, notes: null, tags, source: "owner_desk", created_at: "2026-01-01T00:00:00Z", last_seen_at: null });
const room = (id: string, over: Partial<RoomRow> = {}): RoomRow => ({ id, property_id: "p", room_number: id, room_type: null, capacity: 2, status: "available", nightly_rate_minor: 50000, currency: "GHS", ...over });
const res = (id: string, over: Partial<ReservationRow> = {}): ReservationRow => ({ id, guest_id: "g1", room_id: "r1", property_id: "p", confirmation_code: `VLR-${id}`, status: "confirmed", source: "website", arrival_date: "2026-12-02", departure_date: "2026-12-04", adults: 1, children: 0, total_amount_minor: 100000, discount_amount_minor: 0, discount_reason: null, currency: "GHS", created_at: "2026-11-01T00:00:00Z", ...over });
const item = (folio_id: string, amount: number, item_type = "charge"): FolioItemRow => ({ id: `${folio_id}-${amount}-${item_type}`, folio_id, label: null, amount, item_type });
const pay = (folio_id: string, amount: number, status = "paid", method = "desk"): PaymentRow => ({ id: `${folio_id}-${amount}-${status}`, folio_id, method, amount, status, provider: null, created_at: "2026-12-02T09:00:00Z" });
const data = (over: Partial<DeskData>): DeskData => ({ organizationId: "o", guests: [], rooms: [], reservations: [], folios: [], items: [], payments: [], receipts: [], deliveries: [], events: [], errors: {}, truncated: [], ...over });

describe("dates", () => {
  it("adds days and counts nights across month ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(nightsBetween("2026-12-02", "2026-12-05")).toBe(3);
  });
});

describe("folio and balance (mirrors checkout_finalize_stay)", () => {
  it("counts discount items as negative regardless of sign", () => {
    expect(folioTotal([item("f", 1000), item("f", 100, "discount"), item("f", -50, "discount")])).toBe(850);
  });
  it("only paid payments and the deposit reduce the balance", () => {
    const r = res("a"), folio = { id: "f", stay_id: "a", status: "open", currency: "GHS", deposit_held: 100 };
    const b = computeBalance(r, folio, [item("f", 1000)], [pay("f", 400), pay("f", 300, "pending"), pay("f", 200, "failed")]);
    expect(b).toEqual({ total: 1000, paid: 500, due: 500, hasFolio: true });
  });
  it("reports a credit as a negative balance", () => {
    const folio = { id: "f", stay_id: "a", status: "open", currency: "GHS", deposit_held: 0 };
    expect(computeBalance(res("a"), folio, [item("f", 100)], [pay("f", 150)]).due).toBe(-50);
  });
  it("uses the reservation total (minor units) when there is no folio, and 0 when not billable", () => {
    expect(computeBalance(res("a"), undefined, [], [])).toEqual({ total: 1000, paid: 0, due: 0, hasFolio: false });
    expect(computeBalance(res("a", { status: "cancelled" }), undefined, [], []).total).toBe(0);
  });
});

describe("revenue counts only paid payments", () => {
  it("excludes pending and failed payments and groups by method and source", () => {
    const stay = res("a", { source: "walk_in" }), other = res("b", { source: "website" });
    const map = new Map([["f1", stay], ["f2", other]]);
    const r = revenueSummary([pay("f1", 300), pay("f1", 999, "pending"), pay("f2", 100, "paid", "momo"), pay("f2", 50, "failed")], map, "2026-12-02");
    expect(r.total).toBe(400);
    expect(r.count).toBe(2);
    expect(r.excluded).toBe(2);
    expect(r.todayTotal).toBe(400);
    expect(r.walkInShare).toBeCloseTo(0.75);
    expect(r.byMethod).toEqual([["desk", 300], ["momo", 100]]);
    expect(r.last7).toHaveLength(7);
  });
  it("handles an empty ledger", () => {
    const r = revenueSummary([], new Map(), "2026-12-02");
    expect(r.total).toBe(0);
    expect(r.walkInShare).toBe(0);
  });
});

describe("availability and timeline", () => {
  const rooms = [room("r1"), room("r2", { status: "maintenance" }), room("r3", { capacity: 1 })];
  it("blocks overlapping held reservations but not back-to-back ones", () => {
    const held = [res("a", { room_id: "r1", arrival_date: "2026-12-02", departure_date: "2026-12-04" })];
    expect(availableRooms(rooms, held, "2026-12-03", "2026-12-05").map((r) => r.id)).toEqual(["r3"]);
    expect(availableRooms(rooms, held, "2026-12-04", "2026-12-06").map((r) => r.id)).toEqual(["r1", "r3"]);
  });
  it("ignores cancelled and checked-out stays, maintenance rooms and too-small rooms", () => {
    const old = [res("a", { room_id: "r1", status: "cancelled" }), res("b", { room_id: "r1", status: "checked_out" })];
    expect(availableRooms(rooms, old, "2026-12-02", "2026-12-04", 2).map((r) => r.id)).toEqual(["r1"]);
  });
  it("never offers occupied, cleaning, maintenance or out-of-service rooms", () => {
    const inventory = [room("available"), room("occupied", { status: "occupied" }), room("cleaning", { status: "cleaning" }), room("maintenance", { status: "maintenance" }), room("out", { status: "out_of_service" })];
    expect(availableRooms(inventory, [], "2026-12-02", "2026-12-04").map((r) => r.id)).toEqual(["available"]);
  });
  it("clips timeline bars to the seven-day window", () => {
    const bars = timelineBars([res("a", { arrival_date: "2026-11-30", departure_date: "2026-12-04" }), res("b", { arrival_date: "2026-12-06", departure_date: "2026-12-12" }), res("c", { arrival_date: "2026-12-20", departure_date: "2026-12-22" }), res("d", { status: "cancelled" })], "2026-12-02", 7);
    expect(bars.map((b) => [b.reservation.id, b.startCol, b.span])).toEqual([["a", 0, 2], ["b", 4, 3]]);
  });
});

describe("guest segments", () => {
  const d = data({
    guests: [guest("g1", ["VIP"]), guest("g2"), guest("g3"), guest("g4")],
    reservations: [res("a", { guest_id: "g2", status: "checked_out", arrival_date: "2026-01-01", departure_date: "2026-01-03" }), res("b", { guest_id: "g2", status: "checked_out", arrival_date: "2026-02-01", departure_date: "2026-02-03" }), res("c", { guest_id: "g3", status: "checked_out", arrival_date: "2026-01-01", departure_date: "2026-01-03" }), res("d", { guest_id: "g4", status: "cancelled" })],
    folios: [{ id: "f1", stay_id: "a", status: "closed", currency: "GHS", deposit_held: 0 }],
    items: [item("f1", 1000)], payments: [pay("f1", 1000)],
  });
  const idx = buildIndex(d), today = "2026-12-02";
  const stats = (id: string) => guestStats(d.guests.find((g) => g.id === id) as GuestRow, idx, today);
  it("treats the vip tag case-insensitively and counts only real stays", () => {
    expect(segmentOf(d.guests[0], stats("g1"))).toBe("vip");
    expect(segmentOf(d.guests[1], stats("g2"))).toBe("returning");
    expect(segmentOf(d.guests[2], stats("g3"))).toBe("new");
    expect(stats("g4").stays).toBe(0);
  });
  it("sums paid spend per guest from paid payments", () => { expect(stats("g2").paid).toBe(1000); expect(stats("g3").paid).toBe(0); });
  it("flags at-risk guests only when they have stayed before and nothing is booked", () => {
    expect(isAtRisk(stats("g2"), today)).toBe(true);
    expect(isAtRisk(stats("g4"), today)).toBe(false);
    expect(isAtRisk(stats("g2"), "2026-02-10")).toBe(false);
  });
  it("adds and removes the vip tag without touching other tags", () => {
    expect(withTag(["late"], "vip", true)).toEqual(["late", "vip"]);
    expect(withTag(["VIP", "late"], "vip", false)).toEqual(["late"]);
    expect(withTag(null, "vip", true)).toEqual(["vip"]);
  });
});

describe("error mapping", () => {
  it("turns database and network failures into plain language", () => {
    expect(mapDeskError({ code: "42501", message: "new row violates row-level security policy" })).toMatch(/role does not allow/);
    expect(mapDeskError({ message: "JWT expired" })).toMatch(/Sign in again/);
    expect(mapDeskError({ code: "23505", message: "duplicate" })).toMatch(/already exists/);
    expect(mapDeskError(new Error("Failed to fetch"))).toMatch(/connection/);
    expect(mapDeskError({ code: "55000", message: "The folio still has an unpaid balance of 20 GHS" })).toMatch(/unpaid balance/);
    expect(mapDeskError(undefined, "fallback")).toBe("fallback");
  });
});

const call = (id: string, over: Partial<CallRow> = {}): CallRow => ({ id, direction: "inbound", status: "completed", caller_e164: "+233244123381", called_e164: null, guest_name: null, started_at: "2026-12-02T10:00:00", answered_at: "2026-12-02T10:00:05", ended_at: null, duration_seconds: 120, outcome: null, summary: null, ...over });

describe("calls", () => {
  it("classifies missed, failed and transferred calls", () => {
    expect(isMissedCall(call("a", { status: "no_answer" }))).toBe(true);
    expect(isMissedCall(call("b", { status: "Failed" }))).toBe(true);
    expect(isMissedCall(call("c"))).toBe(false);
    expect(isTransferred(call("d", { status: "transferred" }))).toBe(true);
    expect(isTransferred(call("e", { outcome: "Escalated to human" }))).toBe(true);
  });
  it("summarises counts, answer rate, average length and the 14-day series", () => {
    const stats = callStats([call("a"), call("b", { status: "missed", answered_at: null, duration_seconds: null }), call("c", { direction: "outbound", duration_seconds: 60 }), call("d", { started_at: "2026-11-30T09:00:00" })], "2026-12-02");
    expect(stats.total).toBe(4);
    expect(stats.missed).toBe(1);
    expect(stats.today).toBe(3);
    expect(stats.outbound).toBe(1);
    expect(stats.answeredRate).toBeCloseTo(0.75);
    expect(stats.avgSeconds).toBe(100);
    expect(stats.perDay).toHaveLength(14);
    expect(stats.perDay.find((d) => d.date === "2026-11-30")?.count).toBe(1);
  });
  it("handles no calls without dividing by zero", () => {
    const stats = callStats([], "2026-12-02");
    expect(stats.answeredRate).toBeNull();
    expect(stats.avgSeconds).toBeNull();
  });
  it("formats durations", () => { expect(formatDuration(null)).toBe("—"); expect(formatDuration(45)).toBe("45s"); expect(formatDuration(125)).toBe("2m 05s"); });
  it("matches a caller to a guest whether the number starts with +233 or 0", () => {
    const guests = [guest("g1"), { ...guest("g2"), phone_e164: "+233200445519" }];
    expect(matchGuestByPhone(guests, "0200445519")?.id).toBe("g2");
    expect(matchGuestByPhone(guests, "+233200445519")?.id).toBe("g2");
    expect(matchGuestByPhone(guests, "123")).toBeUndefined();
    expect(matchGuestByPhone(guests, null)).toBeUndefined();
  });
});

describe("property stats", () => {
  const property = { id: "p", name: "Sample", vertical: null, property_type: null, listing_type: null, status: "active", city: null, region: null, is_available: true, nightly_price_minor: null, guest_capacity: null, bedrooms: null, bathrooms: null } as PropertyRow;
  const rooms = [room("r1"), room("r2"), room("r3", { status: "maintenance" }), room("rx", { property_id: "other" })];
  it("measures occupancy against sellable rooms only", () => {
    const s = propertyStats(property, rooms, [res("a", { status: "checked_in", room_id: "r1" })], [], "2026-12-02");
    expect(s.rooms).toBe(3);
    expect(s.sellable).toBe(2);
    expect(s.occupied).toBe(1);
    expect(s.occupancy).toBeCloseTo(0.5);
  });
  it("sums only paid payments from the last seven days for this property", () => {
    const mine = (amount: number, status: string, created_at: string, property_id = "p"): PaymentRow => ({ ...pay("f", amount, status), property_id, created_at });
    const s = propertyStats(property, rooms, [], [mine(100, "paid", "2026-12-02T10:00:00"), mine(50, "pending", "2026-12-02T10:00:00"), mine(70, "paid", "2026-11-20T10:00:00"), mine(30, "paid", "2026-12-01T10:00:00", "other")], "2026-12-02");
    expect(s.weekRevenue).toBe(100);
  });
  it("averages the nightly rate from counted stays and reports no rate when there are none", () => {
    const stays = [res("a", { status: "checked_out", arrival_date: "2026-11-28", departure_date: "2026-12-01", total_amount_minor: 30000 }), res("b", { status: "cancelled", total_amount_minor: 999999 })];
    expect(propertyStats(property, rooms, stays, [], "2026-12-02").avgRate).toBe(100);
    expect(propertyStats(property, rooms, [], [], "2026-12-02").avgRate).toBeNull();
    expect(propertyStats(property, [], [], [], "2026-12-02").occupancy).toBeNull();
  });
});