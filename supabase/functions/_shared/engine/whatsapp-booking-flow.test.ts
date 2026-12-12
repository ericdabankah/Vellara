import { advanceBooking, attachAvailability, completeReservationSubmission, emptyBookingSession } from "./whatsapp-booking-flow.ts";

function assertEquals(actual: unknown, expected: unknown) {\n  if (actual !== expected) throw new Error("Expected " + String(expected) + ", received " + String(actual));\n}\n\nconst context = {
  properties: [{ id: "hotel-1", name: "Test Hotel", vertical: "hotel", status: "active" }],
  providerEventId: "wamid.test-confirm",
};
const room = {
  room_id: "room-1", room_number: "R1", room_type: "Standard", capacity: 2,
  nightly_rate_minor: 10000, total_amount_minor: 20000, currency: "GHS", property_name: "Test Hotel",
};

Deno.test("booking flow requires verified-context property and valid dates", () => {
  let state = emptyBookingSession();
  let result = advanceBooking(state, { type: "property", propertyId: "not-ours" }, context);
  assertEquals(result.session?.propertyId, null);
  result = advanceBooking(state, { type: "property", propertyId: "hotel-1" }, context);
  state = result.session!;
  result = advanceBooking(state, { type: "dates", arrivalDate: "2026-02-30", departureDate: "2026-03-02" }, context);
  assertEquals(result.session?.arrivalDate, null);
});

Deno.test("availability and room selection require a live returned room", () => {
  let state = emptyBookingSession();
  state = advanceBooking(state, { type: "property", propertyId: "hotel-1" }, context).session!;
  state = advanceBooking(state, { type: "dates", arrivalDate: "2027-01-10", departureDate: "2027-01-12" }, context).session!;
  state = advanceBooking(state, { type: "guests", adults: 2, children: 0 }, context).session!;
  const name = advanceBooking(state, { type: "guest_name", guestName: "Guest One" }, context);
  state = name.session!;
  assertEquals(name.effect?.type, "check_availability");
  state = attachAvailability(state, [room]).session!;
  const selected = advanceBooking(state, { type: "room", roomId: "not-returned" }, context);
  assertEquals(selected.session?.selectedRoomId, null);
  const valid = advanceBooking(state, { type: "room", roomId: "room-1" }, context);
  assertEquals(valid.session?.phase, "awaiting_confirmation");
});

Deno.test("reservation effect only follows explicit confirmation", () => {
  let state = emptyBookingSession();
  state = advanceBooking(state, { type: "property", propertyId: "hotel-1" }, context).session!;
  state = advanceBooking(state, { type: "dates", arrivalDate: "2027-01-10", departureDate: "2027-01-12" }, context).session!;
  state = advanceBooking(state, { type: "guests", adults: 1, children: 0 }, context).session!;
  state = advanceBooking(state, { type: "guest_name", guestName: "Guest One" }, context).session!;
  state = attachAvailability(state, [room]).session!;
  state = advanceBooking(state, { type: "room", roomId: "room-1" }, context).session!;
  const no = advanceBooking(state, { type: "confirm", confirmed: false }, context);
  assertEquals(no.effect, undefined);
  const yes = advanceBooking(state, { type: "confirm", confirmed: true }, context);
  assertEquals(yes.effect?.type, "create_reservation");
  assertEquals(yes.session?.phase, "submitting");\n  const completed = completeReservationSubmission(yes.session!, { confirmation_code: "VL-TEST", reservation_status: "pending" });\n  assertEquals(completed.session?.phase, "completed");\n  assertEquals(completed.reply.includes("pending property approval"), true);
});
