import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";

type DbClient = SupabaseClient<any, "public", any>;

export type CustomerAvailabilityRequest = {
  organizationId: string;
  propertyId: string;
  arrivalDate: string;
  departureDate: string;
  adults: number;
  children: number;
};

export type AvailableRoom = {
  room_id: string;
  room_number: string;
  room_type: string;
  capacity: number;
  nightly_rate_minor: number;
  total_amount_minor: number;
  currency: string;
  property_name: string;
};

export type CustomerReservationRequest = CustomerAvailabilityRequest & {
  roomId: string;
  guestName: string;
  guestPhoneE164: string;
  providerEventId: string;
};

export type CustomerReservation = {
  reservation_id: string;
  confirmation_code: string;
  reservation_status: "pending";
  total_amount_minor: number;
  currency: string;
  property_name: string;
  room_number: string;
  arrival_date: string;
  departure_date: string;
};

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateStay(input: CustomerAvailabilityRequest): void {
  if (!input.organizationId || !input.propertyId) throw new Error("A verified business and property are required.");
  if (!validDate(input.arrivalDate) || !validDate(input.departureDate)) {
    throw new Error("Arrival and departure must be valid calendar dates.");
  }
  if (input.departureDate <= input.arrivalDate) throw new Error("Departure must be after arrival.");
  if (!Number.isInteger(input.adults) || input.adults < 1 || input.adults > 30 ||
      !Number.isInteger(input.children) || input.children < 0 || input.children > 30) {
    throw new Error("Guest count is outside the supported range.");
  }
}

function rows<T>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value as T[];
}

/**
 * Server-only customer reservation adapter.
 * Construct with the service-role client only after a provider signature has been
 * verified and tenant context has been resolved from the registered channel route.
 */
export function createCustomerReservationService(serviceClient: DbClient) {
  return {
    async listAvailability(input: CustomerAvailabilityRequest): Promise<AvailableRoom[]> {
      validateStay(input);
      const { data, error } = await serviceClient.rpc("list_whatsapp_room_availability", {
        p_organization_id: input.organizationId,
        p_property_id: input.propertyId,
        p_arrival_date: input.arrivalDate,
        p_departure_date: input.departureDate,
        p_adults: input.adults,
        p_children: input.children,
      });
      if (error) throw new Error("Live room availability could not be checked.");
      return rows<AvailableRoom>(data).filter((room) =>
        typeof room.room_id === "string" &&
        typeof room.room_number === "string" &&
        Number.isSafeInteger(Number(room.total_amount_minor)) &&
        Number(room.total_amount_minor) > 0
      );
    },

    async createReservation(input: CustomerReservationRequest): Promise<CustomerReservation> {
      validateStay(input);
      const guestName = input.guestName.trim();
      const phone = input.guestPhoneE164.trim();
      const eventId = input.providerEventId.trim();
      if (guestName.length < 2 || guestName.length > 160) {
        throw new Error("Guest name must contain between 2 and 160 characters.");
      }
      if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) throw new Error("Guest phone must be a valid E.164 number.");
      if (!input.roomId || !eventId || eventId.length > 255) {
        throw new Error("A selected room and provider message ID are required.");
      }

      const { data, error } = await serviceClient.rpc("create_whatsapp_reservation", {
        p_organization_id: input.organizationId,
        p_property_id: input.propertyId,
        p_room_id: input.roomId,
        p_guest_name: guestName,
        p_guest_phone_e164: phone,
        p_arrival_date: input.arrivalDate,
        p_departure_date: input.departureDate,
        p_adults: input.adults,
        p_children: input.children,
        p_provider_event_id: eventId,
      });
      if (error) {
        if (error.code === "23P01" || error.code === "23514" || error.code === "P0002") {
          throw new Error("That room is no longer available for the selected dates. Check availability again.");
        }
        throw new Error("The reservation could not be created.");
      }

      const reservation = rows<CustomerReservation>(data)[0];
      if (!reservation?.reservation_id || !reservation.confirmation_code ||
          reservation.reservation_status !== "pending") {
        throw new Error("The reservation service returned an incomplete result.");
      }
      return reservation;
    },
  };
}
