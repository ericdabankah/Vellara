import { handleWhatsAppBookingTurn } from "./whatsapp-booking-orchestrator.ts";

const HOTEL = {
  id: "hotel-1",
  name: "Test Hotel",
  vertical: "hospitality",
  status: "active",
};
const ROOM = {
  room_id: "room-1",
  room_number: "R1",
  room_type: "Standard",
  capacity: 3,
  nightly_rate_minor: 10000,
  total_amount_minor: 20000,
  currency: "GHS",
  property_name: "Test Hotel",
};

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function createHarness(options: { conflictOnce?: boolean } = {}) {
  let revision = 0;
  let session: Record<string, unknown> | null = null;
  const committedEvents = new Set<string>();
  let createCalls = 0;
  let availabilityCalls = 0;
  let conflictOnce = options.conflictOnce ?? false;

  const client = {
    async rpc(name: string, args: Record<string, unknown>) {
      if (name === "get_whatsapp_booking_session") {
        return {
          data: [{
            current_revision: revision,
            current_session_state: session,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          }],
          error: null,
        };
      }
      if (name === "commit_whatsapp_booking_turn") {
        const eventId = String(args.p_provider_event_id);
        if (committedEvents.has(eventId)) {
          return {
            data: [{ outcome: "duplicate", current_revision: revision, current_session_state: session }],
            error: null,
          };
        }
        if (Number(args.p_expected_revision) !== revision) {
          return {
            data: [{ outcome: "conflict", current_revision: revision, current_session_state: session }],
            error: null,
          };
        }
        revision += 1;
        session = args.p_session_state as Record<string, unknown> | null;
        committedEvents.add(eventId);
        return {
          data: [{ outcome: "committed", current_revision: revision, current_session_state: session }],
          error: null,
        };
      }
      if (name === "list_whatsapp_room_availability") {
        availabilityCalls += 1;
        return { data: [ROOM], error: null };
      }
      if (name === "create_whatsapp_reservation") {
        createCalls += 1;
        if (conflictOnce) {
          conflictOnce = false;
          return { data: null, error: { code: "23P01", message: "room no longer available" } };
        }
        return {
          data: [{
            reservation_id: "reservation-1",
            confirmation_code: "VL-TEST123",
            reservation_status: "pending",
            total_amount_minor: 20000,
            currency: "GHS",
            property_name: "Test Hotel",
            room_number: "R1",
            arrival_date: "2027-03-10",
            departure_date: "2027-03-12",
          }],
          error: null,
        };
      }
      throw new Error("Unexpected RPC in WhatsApp booking test: " + name);
    },
  };

  const base = {
    client: client as never,
    context: { organizationId: "org-1", properties: [HOTEL] },
    organizationId: "org-1",
    conversationId: "conversation-1",
    propertyId: null,
    guestPhoneE164: "+233201234567",
  };
  const turn = (providerEventId: string, providerTimestamp: string, text: string) =>
    handleWhatsAppBookingTurn({ ...base, providerEventId, providerTimestamp, text });

  return {
    turn,
    get createCalls() { return createCalls; },
    get availabilityCalls() { return availabilityCalls; },
    get session() { return session; },
  };
}

Deno.test("webhook booking orchestration completes a pending hotel request end to end", async () => {
  const h = createHarness();
  const first = await h.turn("wamid-1", "100", "I want to book a room");
  assert(first?.includes("Test Hotel"), "should list the tenant's active hotel");
  await h.turn("wamid-2", "110", "1");
  await h.turn("wamid-3", "120", "2027-03-10 to 2027-03-12");
  await h.turn("wamid-4", "130", "2 adults and 1 child");
  const availability = await h.turn("wamid-5", "140", "Eric Dabankah");
  assert(availability?.includes("R1"), "should return live room options");
  assert(h.availabilityCalls === 1, "availability should be queried once");

  // Replaying the same inbound event must reuse the saved reply, not re-run the RPC.
  const replay = await h.turn("wamid-5", "140", "Eric Dabankah");
  assert(replay === availability, "duplicate event should return the previously committed reply");
  assert(h.availabilityCalls === 1, "duplicate event must not re-check availability");

  const room = await h.turn("wamid-6", "150", "R1");
  assert(room?.includes("Reply YES"), "room selection must request explicit confirmation");
  const submitted = await h.turn("wamid-7", "160", "YES");
  assert(submitted?.includes("VL-TEST123"), "successful submission should return its reference");
  assert(submitted?.includes("pending property approval"), "customer copy must say pending, not confirmed");
  assert(submitted?.includes("no payment has been taken"), "customer copy must not imply payment");
  assert(h.createCalls === 1, "one reservation should be created");
  assert((h.session as Record<string, unknown>).phase === "completed", "session should complete");
});

Deno.test("older WhatsApp messages cannot overwrite a newer booking turn", async () => {
  const h = createHarness();
  await h.turn("wamid-1", "200", "I want to book a room");
  await h.turn("wamid-2", "210", "1");
  await h.turn("wamid-3", "300", "2027-03-10 to 2027-03-12");
  const stale = await h.turn("wamid-old", "250", "1 adult");
  assert(stale?.includes("after a newer message"), "stale message should be rejected");
  assert((h.session as Record<string, unknown>).adults === null, "stale message must not change guest counts");
});

Deno.test("real-estate viewing requests remain outside the hotel reservation flow", async () => {
  const h = createHarness();
  const reply = await h.turn("wamid-view", "100", "I want to book a viewing for an apartment");
  assert(reply === null, "viewing request should fall through to the general receptionist");
  assert(h.session === null, "viewing request must not create a hotel booking session");
  assert(h.availabilityCalls === 0 && h.createCalls === 0, "viewing request must not query hotel inventory");
});

Deno.test("cancellation clears the active booking session without creating a reservation", async () => {
  const h = createHarness();
  await h.turn("wamid-1", "100", "I want to book a room");
  await h.turn("wamid-2", "110", "1");
  const cancelled = await h.turn("wamid-3", "120", "cancel");
  assert(cancelled?.toLowerCase().includes("stopped"), "cancellation should be acknowledged");
  assert(h.session === null, "cancellation should clear the persisted session");
  assert(h.createCalls === 0, "cancellation must not create a reservation");
});

Deno.test("room conflict refreshes availability instead of confirming an unavailable room", async () => {
  const h = createHarness({ conflictOnce: true });
  await h.turn("wamid-1", "100", "I want to book a room");
  await h.turn("wamid-2", "110", "1");
  await h.turn("wamid-3", "120", "2027-03-10 to 2027-03-12");
  await h.turn("wamid-4", "130", "2 adults");
  await h.turn("wamid-5", "140", "Eric Dabankah");
  await h.turn("wamid-6", "150", "R1");
  const refreshed = await h.turn("wamid-7", "160", "YES");
  assert(refreshed?.includes("currently available"), "room conflict should return refreshed availability");
  assert((h.session as Record<string, unknown>).phase === "choosing_room", "flow should return to room selection");
  assert(h.createCalls === 1, "the stale room should be attempted only once");
  assert(h.availabilityCalls === 2, "availability should be refreshed after the conflict");
});
