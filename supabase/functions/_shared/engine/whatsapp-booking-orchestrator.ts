/**
 * Deterministic orchestration for WhatsApp hotel booking conversations.
 *
 * This module is invoked only after the webhook signature is verified, the
 * inbound tenant route is resolved, and the guest/conversation are persisted.
 * It never accepts organization/property/guest-phone identity from model output.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";
import {
  advanceBooking,
  attachAvailability,
  completeReservationSubmission,
  emptyBookingSession,
  type BookingProperty,
  type BookingRoom,
  type BookingSession,
  type BookingTurn,
  type BookingTransition,
} from "./whatsapp-booking-flow.ts";
import {
  commitWhatsAppBookingTurn,
  loadWhatsAppBookingSession,
} from "./whatsapp-booking-session-store.ts";
import { createCustomerReservationService } from "./customer-reservation-service.ts";

type DbClient = SupabaseClient<any, "public", any>;
type PersistedSession = BookingSession & {
  lastReply?: string | null;
  lastProviderTimestamp?: number | null;
  availabilityChecked?: boolean;
};

type PropertyRecord = Record<string, unknown>;
type BookingContext = {
  organizationId: string;
  properties: PropertyRecord[];
};

type OrchestrateArgs = {
  client: DbClient;
  context: BookingContext;
  organizationId: string;
  conversationId: string;
  propertyId: string | null;
  providerEventId: string;
  providerTimestamp: string | undefined;
  guestPhoneE164: string;
  text: string;
};

const HOTEL_INTENT = /\b(hotel|check[- ]?in|check[- ]?out|accommodation)\b/i;
const STAY_INTENT = /\b(stay|overnight|nights?)\b/i;
const ROOM_BOOKING_INTENT = /\b(room availability|available rooms|(?:book|reserve|find) (?:me )?(?:a )?room|room booking)\b/i;
const GENERIC_BOOKING_INTENT = /\b(book|booking|reserve|reservation)\b/i;
const VIEWING_INTENT = /\b(viewing|property tour|inspection|view a property|apartment|house|flat|real estate)\b/i;
const YES = /^(yes|y|confirm|confirmed|okay|ok|go ahead|submit)$/i;
const NO = /^(no|n|cancel|stop|don't|do not)$/i;

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g, " ").trim();
}

function activeProperties(context: BookingContext, routePropertyId: string | null): BookingProperty[] {
  return context.properties
    .filter((p) => p.status === "active" && p.vertical === "hospitality" &&
      (!routePropertyId || p.id === routePropertyId))
    .map((p) => ({
      id: String(p.id ?? ""),
      name: String(p.name ?? p.display_name ?? "Hotel"),
      vertical: String(p.vertical ?? ""),
      status: String(p.status ?? ""),
    }))
    .filter((p) => p.id);
}

function parseDates(text: string): { arrivalDate: string; departureDate: string } | null {
  const matches = text.match(/\b\d{4}-\d{2}-\d{2}\b/g);
  if (!matches || matches.length < 2) return null;
  return { arrivalDate: matches[0], departureDate: matches[1] };
}

export function parseGuestCounts(text: string): { adults: number; children: number } | null {
  const normalized = text.toLowerCase();
  const adultMatch = normalized.match(/(\d+)\s*(?:adult|adults|person|persons|people|guest|guests)\b/);
  const childMatch = normalized.match(/(\d+)\s*(?:child|children|kid|kids)\b/);
  if (adultMatch) {
    return { adults: Number(adultMatch[1]), children: childMatch ? Number(childMatch[1]) : 0 };
  }
  const peopleMatch = normalized.match(/\b(\d+)\s*(?:of us|people|persons)\b/);
  if (peopleMatch) return { adults: Number(peopleMatch[1]), children: 0 };
  return null;
}

function propertyTurn(
  text: string,
  properties: BookingProperty[],
): BookingTurn | null {
  const key = normalize(text);
  const numbered = key.match(/^(?:hotel\s*)?(\d{1,2})$/);
  if (numbered) {
    const property = properties[Number(numbered[1]) - 1];
    return property ? { type: "property", propertyId: property.id } : null;
  }
  const property = properties.find((p) => normalize(p.name) === key);
  return property ? { type: "property", propertyId: property.id } : null;
}

function roomTurn(text: string, rooms: BookingRoom[]): BookingTurn | null {
  const key = normalize(text);
  const room = rooms.find((r) => normalize(r.room_number) === key);
  if (room) return { type: "room", roomId: room.room_id };
  const number = key.match(/^(?:room\s*)?(\d{1,2})$/);
  if (number) {
    const selected = rooms[Number(number[1]) - 1];
    if (selected) return { type: "room", roomId: selected.room_id };
  }
  return null;
}

function turnFor(
  session: PersistedSession,
  text: string,
  properties: BookingProperty[],
): BookingTurn {
  const trimmed = text.trim();
  if (/^(cancel|stop|never mind|nevermind)$/i.test(trimmed)) return { type: "cancel" };

  if (!session.propertyId) {
    return propertyTurn(trimmed, properties) ?? { type: "unknown" };
  }
  const revisedDates = parseDates(trimmed);
  if (revisedDates) return { type: "dates", ...revisedDates };
  const revisedCounts = parseGuestCounts(trimmed);
  if (revisedCounts) return { type: "guests", ...revisedCounts };
  if (!session.arrivalDate || !session.departureDate) return { type: "unknown" };
  if (session.adults === null || session.children === null) return { type: "unknown" };
  if (!session.guestName) {
    const name = trimmed.replace(/^(?:my name is|name is|i am|i'm)\s+/i, "").trim();
    return { type: "guest_name", guestName: name };
  }
  if (session.phase === "choosing_room") {
    return roomTurn(trimmed, session.availableRooms) ?? { type: "unknown" };
  }
  if (session.phase === "awaiting_confirmation") {
    if (YES.test(trimmed)) return { type: "confirm", confirmed: true };
    if (NO.test(trimmed)) return { type: "confirm", confirmed: false };
  }
  return { type: "unknown" };
}

export function isBookingIntent(text: string, properties: BookingProperty[]): boolean {
  if (VIEWING_INTENT.test(text) && !/\b(hotel room|guest room)\b/i.test(text)) return false;
  return HOTEL_INTENT.test(text) || ROOM_BOOKING_INTENT.test(text) ||
    (properties.length > 0 && (GENERIC_BOOKING_INTENT.test(text) || STAY_INTENT.test(text)));
}

function propertyListReply(properties: BookingProperty[]): string {
  if (!properties.length) return "I can't take a hotel booking here yet because no active hotel property is connected.";
  return [
    "Certainly. Which hotel would you like to book?",
    ...properties.map((property, index) => (index + 1) + ". " + property.name),
    "Reply with the hotel name or its number.",
  ].join("\n");
}

async function commitState(args: {
  client: DbClient;
  organizationId: string;
  conversationId: string;
  eventId: string;
  expectedRevision: number;
  session: PersistedSession | null;
}) {
  return await commitWhatsAppBookingTurn({
    client: args.client,
    organizationId: args.organizationId,
    conversationId: args.conversationId,
    providerEventId: args.eventId,
    expectedRevision: args.expectedRevision,
    session: args.session,
  });
}

async function finishEffect(args: {
  client: DbClient;
  organizationId: string;
  conversationId: string;
  originalEventId: string;
  effectName: "availability" | "reservation" | "reservation_conflict";
  transition: BookingTransition;
  revision: number;
}): Promise<string> {
  let nextSession = args.transition.session as PersistedSession | null;
  if (nextSession) {
    nextSession.lastReply = args.transition.reply;
    if (args.effectName === "availability" || args.effectName === "reservation_conflict") nextSession.availabilityChecked = true;
  }
  const effectEventId = args.effectName + ":" + args.originalEventId;
  if (effectEventId.length > 255) throw new Error("WhatsApp provider event ID is too long.");

  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await commitState({
      client: args.client,
      organizationId: args.organizationId,
      conversationId: args.conversationId,
      eventId: effectEventId,
      expectedRevision: args.revision,
      session: nextSession,
    });
    if (result.outcome === "committed") return args.transition.reply;
    if (result.outcome === "duplicate") {
      const latest = result.session as PersistedSession | null;
      return latest?.lastReply ?? args.transition.reply;
    }

    const latest = await loadWhatsAppBookingSession(args.client, args.organizationId, args.conversationId);
    const latestSession = latest.session as PersistedSession | null;
    if (!latestSession || latestSession.lastProviderEventId !== args.originalEventId) {
      return "Your booking request is still being processed. Please send your last reply again in a moment.";
    }
    args.revision = latest.revision;
    nextSession = { ...(args.transition.session as PersistedSession), lastReply: args.transition.reply };
  }
  throw new Error("WhatsApp booking result could not be saved after concurrent updates.");
}

async function runPendingEffect(args: {
  client: DbClient;
  organizationId: string;
  conversationId: string;
  providerEventId: string;
  guestPhoneE164: string;
  session: PersistedSession;
  revision: number;
}): Promise<string> {
  const service = createCustomerReservationService(args.client);
  if (args.session.phase === "choosing_room" && !args.session.availabilityChecked) {
    if (!args.session.propertyId || !args.session.arrivalDate || !args.session.departureDate ||
        args.session.adults === null || args.session.children === null) {
      return "I need a little more information before checking room availability.";
    }
    const rooms = await service.listAvailability({
      organizationId: args.organizationId,
      propertyId: args.session.propertyId,
      arrivalDate: args.session.arrivalDate,
      departureDate: args.session.departureDate,
      adults: args.session.adults,
      children: args.session.children,
    });
    const transition = attachAvailability(args.session, rooms);
    return await finishEffect({
      client: args.client,
      organizationId: args.organizationId,
      conversationId: args.conversationId,
      originalEventId: args.providerEventId,
      effectName: "availability",
      transition,
      revision: args.revision,
    });
  }

  if (args.session.phase === "submitting" && args.session.lastProviderEventId === args.providerEventId) {
    if (!args.session.propertyId || !args.session.selectedRoomId || !args.session.arrivalDate ||
        !args.session.departureDate || args.session.adults === null || args.session.children === null ||
        !args.session.guestName) {
      return "I couldn't safely submit that request. Please contact the property team.";
    }
    let reservation;
    try {
      reservation = await service.createReservation({
        organizationId: args.organizationId,
        propertyId: args.session.propertyId,
        roomId: args.session.selectedRoomId,
        arrivalDate: args.session.arrivalDate,
        departureDate: args.session.departureDate,
        adults: args.session.adults,
        children: args.session.children,
        guestName: args.session.guestName,
        guestPhoneE164: args.guestPhoneE164,
        providerEventId: args.providerEventId,
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("no longer available")) throw error;
      // Availability may change between the list and explicit confirmation.
      // Recover to room selection instead of leaving the conversation stuck in submitting.
      const retrySession: PersistedSession = {
        ...args.session,
        phase: "choosing_room",
        selectedRoomId: null,
        availableRooms: [],
        availabilityChecked: false,
      };
      const refreshedRooms = await service.listAvailability({
        organizationId: args.organizationId,
        propertyId: retrySession.propertyId!,
        arrivalDate: retrySession.arrivalDate!,
        departureDate: retrySession.departureDate!,
        adults: retrySession.adults!,
        children: retrySession.children!,
      });
      const refreshed = attachAvailability(retrySession, refreshedRooms);
      return await finishEffect({
        client: args.client,
        organizationId: args.organizationId,
        conversationId: args.conversationId,
        originalEventId: args.providerEventId,
        effectName: "reservation_conflict",
        transition: refreshed,
        revision: args.revision,
      });
    }
    const transition = completeReservationSubmission(args.session, reservation);
    return await finishEffect({
      client: args.client,
      organizationId: args.organizationId,
      conversationId: args.conversationId,
      originalEventId: args.providerEventId,
      effectName: "reservation",
      transition,
      revision: args.revision,
    });
  }

  return args.session.lastReply ?? "Let's continue with your hotel booking.";
}

export async function handleWhatsAppBookingTurn(args: OrchestrateArgs): Promise<string | null> {
  const properties = activeProperties(args.context, args.propertyId);
  let stored = await loadWhatsAppBookingSession(args.client, args.organizationId, args.conversationId);
  let current = stored.session as PersistedSession | null;

  if (current?.phase === "completed") {
    if (!isBookingIntent(args.text, properties)) return null;
    current = null;
  }
  if (!current && !isBookingIntent(args.text, properties)) return null;

  const incomingTimestamp = args.providerTimestamp ? Number(args.providerTimestamp) : 0;
  const isOlderThanStoredTurn = (session: PersistedSession | null) =>
    Boolean(incomingTimestamp && session?.lastProviderTimestamp &&
      incomingTimestamp < session.lastProviderTimestamp);
  if (isOlderThanStoredTurn(current)) {
    return "I received that booking detail after a newer message. Please send your latest booking detail again.";
  }
  if (current?.phase === "submitting" && current.lastProviderEventId !== args.providerEventId) {
    return "Your booking request is already being submitted. Please wait for the result.";
  }
  if (current?.phase === "choosing_room" && !current.availabilityChecked &&
      current.lastProviderEventId !== args.providerEventId) {
    return "I'm checking live room availability for your dates. Please wait a moment.";
  }

  // Re-delivery after a state commit resumes any pending deterministic effect,
  // or reuses the already-computed reply. It never reinterprets the same text.
  if (current?.lastProviderEventId === args.providerEventId) {
    if ((current.phase === "submitting") ||
        (current.phase === "choosing_room" && !current.availabilityChecked)) {
      return await runPendingEffect({
        client: args.client,
        organizationId: args.organizationId,
        conversationId: args.conversationId,
        providerEventId: args.providerEventId,
        guestPhoneE164: args.guestPhoneE164,
        session: current,
        revision: stored.revision,
      });
    }
    return current.lastReply ?? "Your booking request has been received.";
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    let transition: BookingTransition;
    if (!current) {
      transition = advanceBooking(null, { type: "start" }, {
        properties, providerEventId: args.providerEventId,
      });
      if (args.propertyId && properties.length === 1) {
        const session = emptyBookingSession();
        session.propertyId = properties[0].id;
        transition = {
          session,
          reply: "Great. You're booking at " + properties[0].name + ". What are your check-in and check-out dates? Please use YYYY-MM-DD for both.",
        };
      } else {
        transition = { ...transition, reply: propertyListReply(properties) };
      }
    } else {
      const turn = turnFor(current, args.text, properties);
      transition = advanceBooking(current, turn, { properties, providerEventId: args.providerEventId });
      if (turn.type === "unknown" && !current.propertyId) {
        transition = { ...transition, reply: propertyListReply(properties) };
      }
    }

    const candidate = transition.session as PersistedSession | null;
    if (candidate) {
      if (transition.effect?.type === "check_availability") candidate.availabilityChecked = false;
      candidate.lastProviderEventId = args.providerEventId;
      candidate.lastProviderTimestamp = args.providerTimestamp ? Number(args.providerTimestamp) || null : null;
      candidate.lastReply = transition.reply;
    }

    const committed = await commitState({
      client: args.client,
      organizationId: args.organizationId,
      conversationId: args.conversationId,
      eventId: args.providerEventId,
      expectedRevision: stored.revision,
      session: candidate,
    });

    if (committed.outcome === "conflict") {
      stored = await loadWhatsAppBookingSession(args.client, args.organizationId, args.conversationId);
      current = stored.session as PersistedSession | null;
      if (isOlderThanStoredTurn(current)) {
        return "I received that booking detail after a newer message. Please send your latest booking detail again.";
      }
      continue;
    }

    if (committed.outcome === "duplicate") {
      const latest = committed.session as PersistedSession | null;
      if (latest?.lastProviderEventId === args.providerEventId &&
          ((latest.phase === "submitting") || (latest.phase === "choosing_room" && !latest.availabilityChecked))) {
        return await runPendingEffect({
          client: args.client,
          organizationId: args.organizationId,
          conversationId: args.conversationId,
          providerEventId: args.providerEventId,
          guestPhoneE164: args.guestPhoneE164,
          session: latest,
          revision: committed.revision,
        });
      }
      return latest?.lastReply ?? transition.reply;
    }

    if (transition.effect && candidate) {
      return await runPendingEffect({
        client: args.client,
        organizationId: args.organizationId,
        conversationId: args.conversationId,
        providerEventId: args.providerEventId,
        guestPhoneE164: args.guestPhoneE164,
        session: candidate,
        revision: committed.revision,
      });
    }
    return transition.reply;
  }

  return "I'm receiving several messages at once. Please send that last booking detail again.";
}
