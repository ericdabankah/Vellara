import { isBookingIntent, parseGuestCounts } from "./whatsapp-booking-orchestrator.ts";
import { advanceBooking, emptyBookingSession } from "./whatsapp-booking-flow.ts";

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(label + ": expected " + JSON.stringify(expected) + ", received " + JSON.stringify(actual));
  }
}

Deno.test("WhatsApp booking parser reads adult and child counts", () => {
  equal(parseGuestCounts("2 adults and 1 child"), { adults: 2, children: 1 }, "mixed guest counts");
  equal(parseGuestCounts("1 adult"), { adults: 1, children: 0 }, "adult-only guest count");
  equal(parseGuestCounts("4 people"), { adults: 4, children: 0 }, "people guest count");
  equal(parseGuestCounts("a couple"), null, "ambiguous guest count");
});

Deno.test("unrecognized booking reply preserves selected hotel and collected dates", () => {
  const properties = [{ id: "hotel-1", name: "Test Hotel", vertical: "hospitality", status: "active" }];
  let session = emptyBookingSession();
  session = advanceBooking(session, { type: "property", propertyId: "hotel-1" }, {
    properties, providerEventId: "wamid.property",
  }).session!;
  session = advanceBooking(session, { type: "dates", arrivalDate: "2027-02-10", departureDate: "2027-02-12" }, {
    properties, providerEventId: "wamid.dates",
  }).session!;
  const result = advanceBooking(session, { type: "unknown" }, {
    properties, providerEventId: "wamid.unclear",
  });
  equal(result.session?.propertyId, "hotel-1", "selected hotel");
  equal(result.session?.arrivalDate, "2027-02-10", "arrival date");
  equal(result.session?.departureDate, "2027-02-12", "departure date");
  if (!result.reply.includes("adults and children")) throw new Error("Expected a guest-count clarification.");
});

Deno.test("hotel booking intent does not capture real-estate viewings", () => {
  const hotels = [{ id: "hotel-1", name: "Hotel One", vertical: "hospitality", status: "active" }];
  const realEstateOnly: Array<{ id: string; name: string; vertical: string; status: string }> = [];
  if (!isBookingIntent("I want to book a room", hotels)) {
    throw new Error("Explicit hotel room booking should enter the booking flow.");
  }
  if (isBookingIntent("I want to book a viewing", realEstateOnly)) {
    throw new Error("Real-estate viewing should remain on the general receptionist path.");
  }
  if (isBookingIntent("Please reserve a viewing appointment", hotels)) {
    throw new Error("Viewing intent should not be misrouted to hotel booking.");
  }
  if (isBookingIntent("How many rooms does the apartment have?", realEstateOnly)) {
    throw new Error("Ordinary real-estate room questions should not enter hotel booking.");
  }
  if (isBookingIntent("I want to stay for two nights", realEstateOnly)) {
    throw new Error("Generic stay language without hotel inventory should not enter hotel booking.");
  }
});
