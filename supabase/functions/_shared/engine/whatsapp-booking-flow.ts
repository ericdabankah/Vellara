/**
 * Deterministic WhatsApp hotel-booking conversation state machine.
 *
 * This module is intentionally side-effect free. The webhook must supply
 * tenant/property context resolved from the verified inbound route, and must
 * persist state with an atomic per-conversation transition before wiring this
 * reducer into live message handling.
 */
export type BookingProperty = {
  id: string;
  name: string;
  vertical: string;
  status: string;
};

export type BookingRoom = {
  room_id: string;
  room_number: string;
  room_type: string;
  capacity: number;
  nightly_rate_minor: number;
  total_amount_minor: number;
  currency: string;
  property_name: string;
};

export type BookingSession = {
  version: 1;
  phase: "collecting" | "choosing_room" | "awaiting_confirmation" | "submitting" | "completed";
  propertyId: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
  adults: number | null;
  children: number | null;
  guestName: string | null;
  selectedRoomId: string | null;
  availableRooms: BookingRoom[];
  lastProviderEventId: string | null;
};

export type BookingTurn =
  | { type: "start" }
  | { type: "cancel" }
  | { type: "property"; propertyId: string }
  | { type: "dates"; arrivalDate: string; departureDate: string }
  | { type: "guests"; adults: number; children: number }
  | { type: "guest_name"; guestName: string }
  | { type: "room"; roomId: string }
  | { type: "confirm"; confirmed: boolean }
  | { type: "unknown" };

export type BookingEffect =
  | { type: "check_availability"; propertyId: string; arrivalDate: string; departureDate: string; adults: number; children: number }
  | { type: "create_reservation"; propertyId: string; roomId: string; arrivalDate: string; departureDate: string; adults: number; children: number; guestName: string; providerEventId: string };

export type BookingTransition = {
  session: BookingSession | null;
  reply: string;
  effect?: BookingEffect;
};

export function emptyBookingSession(): BookingSession {
  return {
    version: 1, phase: "collecting", propertyId: null, arrivalDate: null,
    departureDate: null, adults: null, children: null, guestName: null,
    selectedRoomId: null, availableRooms: [], lastProviderEventId: null,
  };
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function stayNights(arrival: string, departure: string): number {
  return (Date.parse(departure + "T00:00:00Z") - Date.parse(arrival + "T00:00:00Z")) / 86400000;
}

export function advanceBooking(
  current: BookingSession | null,
  turn: BookingTurn,
  context: { properties: BookingProperty[]; rooms?: BookingRoom[]; providerEventId: string },
): BookingTransition {
  if (turn.type === "cancel") return { session: null, reply: "No problem. I've stopped the booking request. Message me whenever you'd like to start again." };
  if (turn.type === "start") return {
    session: emptyBookingSession(),
    reply: context.properties.filter(p => p.status === "active" && p.vertical === "hospitality").length
      ? "Certainly. Which hotel would you like to stay at?"
      : "I can't take a hotel booking here yet because no active hotel property is connected.",
  };

  const session = current ? { ...current, availableRooms: [...current.availableRooms] } : emptyBookingSession();
  if (session.phase === "completed") return { session: null, reply: "That booking request is already complete. Would you like to make another booking?" };
  if (session.phase === "submitting") return { session, reply: "Your booking request is already being submitted. Please wait for the result." };

  if (turn.type === "property") {
    const property = context.properties.find(p => p.id === turn.propertyId && p.status === "active" && p.vertical === "hospitality");
    if (!property) return { session, reply: "I couldn't match that to an active hotel. Please choose one of the hotels listed here." };
    session.propertyId = property.id;
    session.arrivalDate = null; session.departureDate = null;
    session.adults = null; session.children = null; session.guestName = null;
    session.selectedRoomId = null; session.availableRooms = [];
    return { session, reply: "What are your check-in and check-out dates? Please use YYYY-MM-DD for both." };
  }

  if (turn.type === "dates") {
    if (!session.propertyId) return { session, reply: "First, please choose the hotel you'd like to stay at." };
    if (!validDate(turn.arrivalDate) || !validDate(turn.departureDate) || turn.departureDate <= turn.arrivalDate) {
      return { session, reply: "Those dates don't look valid. Please send a valid check-in and check-out date, with check-out after check-in." };
    }
    session.arrivalDate = turn.arrivalDate; session.departureDate = turn.departureDate;
    session.adults = null; session.children = null; session.guestName = null;
    session.selectedRoomId = null; session.availableRooms = []; session.phase = "collecting";
    return { session, reply: "How many adults and children will be staying?" };
  }

  if (turn.type === "guests") {
    if (!session.propertyId || !session.arrivalDate || !session.departureDate) {
      return { session, reply: "Please choose a hotel and provide your check-in and check-out dates first." };
    }
    if (!Number.isInteger(turn.adults) || turn.adults < 1 || turn.adults > 30 ||
        !Number.isInteger(turn.children) || turn.children < 0 || turn.children > 30) {
      return { session, reply: "Please provide at least one adult and a valid number of children (0 to 30)." };
    }
    session.adults = turn.adults; session.children = turn.children;
    session.guestName = null; session.selectedRoomId = null; session.availableRooms = [];
    session.phase = "collecting";
    return { session, reply: "What name should I put on the booking request?" };
  }

  if (turn.type === "guest_name") {
    const name = turn.guestName.trim().replace(/\s+/g, " ");
    if (!session.propertyId || !session.arrivalDate || !session.departureDate || session.adults === null || session.children === null) {
      return { session, reply: "I still need the hotel, stay dates and number of guests before taking the name." };
    }
    if (name.length < 2 || name.length > 160) return { session, reply: "Please send a name between 2 and 160 characters." };
    session.guestName = name;
    session.phase = "choosing_room";
    return {
      session,
      reply: "Thanks. I'll check live room availability for " + name + ".",
      effect: {
        type: "check_availability", propertyId: session.propertyId,
        arrivalDate: session.arrivalDate, departureDate: session.departureDate,
        adults: session.adults, children: session.children,
      },
    };
  }

  if (turn.type === "room") {
    const room = session.availableRooms.find(r => r.room_id === turn.roomId);
    if (!room || session.phase !== "choosing_room") return { session, reply: "Please choose one of the currently available rooms I listed." };
    session.selectedRoomId = room.room_id;
    session.phase = "awaiting_confirmation";
    const nights = stayNights(session.arrivalDate!, session.departureDate!);
    const total = (room.total_amount_minor / 100).toFixed(2);
    return {
      session,
      reply: "Please review your request:\n" + room.property_name + " · " + room.room_type + " (" + room.room_number + ")\n" +
        session.arrivalDate + " to " + session.departureDate + " · " + nights + " night(s)\n" +
        session.adults + " adult(s), " + session.children + " child(ren)\n" +
        "Guest: " + session.guestName + "\nEstimated total: " + room.currency + " " + total +
        "\n\nReply YES to submit this request, or NO to cancel. The room is not held yet. After submission, it is held for up to 15 minutes while the property reviews the request.",
    };
  }

  if (turn.type === "confirm") {
    if (session.phase !== "awaiting_confirmation" || !session.propertyId || !session.selectedRoomId ||
        !session.arrivalDate || !session.departureDate || session.adults === null ||
        session.children === null || !session.guestName) {
      return { session, reply: "There isn't a complete room request ready to confirm yet." };
    }
    if (!turn.confirmed) return { session: null, reply: "Understood. I've cancelled this booking request." };
    if (!context.providerEventId.trim()) return { session, reply: "I couldn't safely submit this request. Please try again." };
    session.phase = "submitting";
    session.lastProviderEventId = context.providerEventId;
    return {
      session,
      reply: "Thank you. I'm submitting your booking request now.",
      effect: {
        type: "create_reservation", propertyId: session.propertyId,
        roomId: session.selectedRoomId, arrivalDate: session.arrivalDate,
        departureDate: session.departureDate, adults: session.adults,
        children: session.children, guestName: session.guestName,
        providerEventId: context.providerEventId,
      },
    };
  }

  if (turn.type === "unknown") {
    if (!session.propertyId) return { session, reply: "Please choose one of the listed hotels by name or number." };
    if (!session.arrivalDate || !session.departureDate) return { session, reply: "Please send both check-in and check-out dates in YYYY-MM-DD format." };
    if (session.adults === null || session.children === null) return { session, reply: "Please tell me how many adults and children will be staying, for example: 2 adults and 1 child." };
    if (!session.guestName) return { session, reply: "What name should I put on the booking request?" };
    if (session.phase === "choosing_room") return { session, reply: session.availableRooms.length ? "Please choose a room number from the list I sent." : "There are no rooms available for those details. Would you like to try different dates or guest numbers?" };
    if (session.phase === "awaiting_confirmation") return { session, reply: "Please reply YES to submit this booking request or NO to cancel." };
  }
  return { session, reply: "I can help with a hotel booking. Let's continue with the next missing detail." };
}

export function completeReservationSubmission(
  session: BookingSession,
  reservation: { confirmation_code: string; reservation_status: "pending" },
): BookingTransition {
  if (session.phase !== "submitting" || reservation.reservation_status !== "pending" || !reservation.confirmation_code) {
    return { session, reply: "Your request is still being processed. Please wait while the property checks it." };
  }
  session.phase = "completed";
  return { session, reply: "Your booking request has been submitted. Reference: " + reservation.confirmation_code + ". Status: pending property approval. The room is held for 15 minutes from submission. If the property does not approve it within that time, the request expires and the room is released. This is not yet a confirmed booking, and no payment has been taken." };
}

export function attachAvailability(session: BookingSession, rooms: BookingRoom[]): BookingTransition {
  if (session.phase !== "choosing_room") return { session, reply: "This availability result is no longer needed." };
  const safeRooms = rooms.filter(r => r.room_id && r.room_number && Number.isSafeInteger(r.total_amount_minor) &&
    r.total_amount_minor > 0 && Number.isInteger(r.capacity) && r.capacity >= (session.adults ?? 1) + (session.children ?? 0));
  session.availableRooms = safeRooms.slice(0, 5);
  if (!safeRooms.length) return { session, reply: "I couldn't find an available room for those dates and guest numbers. Would you like to try different dates or guest numbers?" };
  const lines = safeRooms.slice(0, 5).map((r, i) =>
    (i + 1) + ". " + r.room_type + " · " + r.room_number + " · " + r.currency + " " + (r.total_amount_minor / 100).toFixed(2) + " total"
  );
  return {
    session,
    reply: [
      "These rooms are currently available:",
      ...lines,
      "Please reply with the room number from this list. Availability can change until the property processes your request.",
    ].join("\n"),
  };
}
