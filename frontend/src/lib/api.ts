import { supabase } from "./supabase";

const baseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "");
const pendingMutationKeys = new Map<string, string>();

type ApiErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    request_id?: string;
  };
};

export class ApiNotConfiguredError extends Error {
  constructor() {
    super("The VELLARA API base URL has not been configured.");
    this.name = "ApiNotConfiguredError";
  }
}

export class ApiRequestError extends Error {
  readonly code: string;
  readonly requestId: string | null;
  readonly status: number;

  constructor(message: string, code: string, status: number, requestId: string | null) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

function newIdempotencyKey(): string {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("This browser cannot create a secure idempotency key.");
  }
  return globalThis.crypto.randomUUID();
}

/**
 * Authenticated Owner Desk API client.
 * Supabase remains the identity provider. The Worker verifies every access token
 * and the caller's JWT continues to enforce RLS for tenant-scoped database access.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!baseUrl) throw new ApiNotConfiguredError();
  if (!supabase) throw new Error("Supabase authentication is not configured.");

  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error("Your session could not be loaded. Sign in again.");
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Your session has expired. Sign in again.");

  const headers = new Headers(init.headers);
  headers.set("authorization", "Bearer " + accessToken);
  headers.set("accept", "application/json");
  if (init.body) headers.set("content-type", "application/json");

  const method = (init.method ?? "GET").toUpperCase();
  const isMutation = ["POST", "PATCH", "PUT", "DELETE"].includes(method);
  const operationFingerprint = method + ":" + path + ":" + (typeof init.body === "string" ? init.body : "");
  const managedIdempotencyKey = isMutation && !headers.has("Idempotency-Key");
  if (managedIdempotencyKey) {
    const key = pendingMutationKeys.get(operationFingerprint) ?? newIdempotencyKey();
    pendingMutationKeys.set(operationFingerprint, key);
    headers.set("Idempotency-Key", key);
  }

  let response: Response;
  try {
    response = await fetch(baseUrl + path, {
      ...init,
      method,
      headers,
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new Error("VELLARA could not reach the API. Check your connection and try again.");
  }

  const payload = await response.json().catch(() => null) as (T & ApiErrorPayload) | null;
  if (managedIdempotencyKey && !response.ok && response.status < 500) {
    pendingMutationKeys.delete(operationFingerprint);
  }
  if (!response.ok) {
    const message = payload && typeof payload.error?.message === "string"
      ? payload.error.message
      : "The requested operation could not be completed.";
    const code = payload && typeof payload.error?.code === "string" ? payload.error.code : "API_ERROR";
    const requestId = payload && typeof payload.error?.request_id === "string" ? payload.error.request_id : null;
    throw new ApiRequestError(message, code, response.status, requestId);
  }
  if (payload === null) throw new Error("VELLARA returned an empty or invalid API response.");
  if (managedIdempotencyKey) pendingMutationKeys.delete(operationFingerprint);
  return payload as T;
}


export async function verifyPublicPayment(reference: string): Promise<{
  verified: boolean;
  payment_status?: string;
  reservation_confirmed?: boolean;
  review_required?: boolean;
  retry_allowed?: boolean;
  message?: string;
}> {
  if (!baseUrl) throw new ApiNotConfiguredError();
  const response = await fetch(
    baseUrl + "/v1/payments/verify?reference=" + encodeURIComponent(reference),
    { method: "GET", headers: { accept: "application/json" }, cache: "no-store", redirect: "error" },
  );
  const payload = await response.json().catch(() => null) as ({
    verified?: boolean;
    payment_status?: string;
    reservation_confirmed?: boolean;
    review_required?: boolean;
    retry_allowed?: boolean;
    message?: string;
  } & ApiErrorPayload) | null;
  if (!response.ok || payload === null) {
    const message = payload && typeof payload.error?.message === "string"
      ? payload.error.message
      : "Payment status is temporarily unavailable. Please check again.";
    throw new Error(message);
  }
  if (typeof payload.verified !== "boolean") {
    throw new Error("VELLARA returned an invalid payment verification response.");
  }
  return { ...payload, verified: payload.verified };
}

export type GuestCommandInput = {
  full_name: string;
  phone_e164?: string | null;
  email?: string | null;
  notes?: string;
};

export type RoomCommandInput = {
  room_number: string;
  room_type_id: string;
  floor_label?: string | null;
  capacity?: number;
  nightly_rate_minor?: number | null;
  notes?: string;
};

export type RoomTypeCommandInput = {
  name: string;
  description: string;
  default_capacity: number;
  bed_configuration: Record<string, number>;
  amenities: string[];
  default_nightly_rate_minor: number | null;
};

export type ReservationEnquiryInput = {
  guest_id?: string | null;
  arrival_date: string;
  departure_date: string;
  adults: number;
  children: number;
  special_requests?: string;
};

export type StatusTransitionInput = {
  status: string;
  expected_updated_at: string;
};

export const ownerDeskApi = {
  createGuest(organizationId: string, guest: GuestCommandInput) {
    return apiRequest<{ guest: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/guests",
      { method: "POST", body: JSON.stringify(guest) },
    );
  },

  updateGuest(organizationId: string, guestId: string, guest: Partial<GuestCommandInput>, updatedAt: string) {
    return apiRequest<{ guest: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/guests/" + encodeURIComponent(guestId),
      {
        method: "PATCH",
        headers: { "X-Expected-Updated-At": updatedAt },
        body: JSON.stringify(guest),
      },
    );
  },

  updateBusinessProfile(organizationId: string, fields: Record<string, string | null>) {
    return apiRequest<{ business_profile: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/business-profile",
      { method: "PATCH", body: JSON.stringify(fields) },
    );
  },

  updateProperty(organizationId: string, propertyId: string, fields: Record<string, string | null>, updatedAt: string) {
    return apiRequest<{ property: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/metadata",
      {
        method: "PATCH",
        headers: { "X-Expected-Updated-At": updatedAt },
        body: JSON.stringify(fields),
      },
    );
  },

  createRoomType(organizationId: string, propertyId: string, roomType: RoomTypeCommandInput) {
    return apiRequest<{ room_type: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/room-types",
      { method: "POST", body: JSON.stringify(roomType) },
    );
  },

  updateRoomType(organizationId: string, propertyId: string, roomTypeId: string, roomType: RoomTypeCommandInput, updatedAt: string) {
    return apiRequest<{ room_type: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/room-types/" + encodeURIComponent(roomTypeId),
      {
        method: "PATCH",
        headers: { "X-Expected-Updated-At": updatedAt },
        body: JSON.stringify(roomType),
      },
    );
  },

  archiveRoomType(organizationId: string, propertyId: string, roomTypeId: string, updatedAt: string) {
    return apiRequest<{ room_type: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/room-types/" + encodeURIComponent(roomTypeId) + "/archive",
      {
        method: "POST",
        body: JSON.stringify({ status: "archive", expected_updated_at: updatedAt }),
      },
    );
  },

  assignRoomType(organizationId: string, propertyId: string, roomId: string, roomTypeId: string, updatedAt: string) {
    return apiRequest<{ room: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/rooms/" + encodeURIComponent(roomId) + "/room-type",
      { method: "POST", body: JSON.stringify({ room_type_id: roomTypeId, expected_updated_at: updatedAt }) },
    );
  },

  createRoom(organizationId: string, propertyId: string, room: RoomCommandInput) {
    return apiRequest<{ room: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/rooms",
      { method: "POST", body: JSON.stringify(room) },
    );
  },

  transitionRoom(organizationId: string, roomId: string, transition: StatusTransitionInput) {
    return apiRequest<{ room: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/rooms/" + encodeURIComponent(roomId) + "/status",
      { method: "POST", body: JSON.stringify(transition) },
    );
  },

  createReservationEnquiry(organizationId: string, propertyId: string, enquiry: ReservationEnquiryInput) {
    return apiRequest<{ reservation: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservation-enquiries",
      { method: "POST", body: JSON.stringify(enquiry) },
    );
  },

  holdReservationRoom(organizationId: string, propertyId: string, reservationId: string, roomId: string, expectedUpdatedAt: string, holdMinutes = 15) {
    return apiRequest<{ hold: { id: string; reservation_id: string; room_id: string; status: string; expires_at: string } }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservations/" + encodeURIComponent(reservationId) + "/inventory-hold",
      { method: "POST", body: JSON.stringify({ room_id: roomId, hold_minutes: holdMinutes, expected_updated_at: expectedUpdatedAt }) },
    );
  },

  allocateHeldRoom(organizationId: string, propertyId: string, reservationId: string, holdId: string, expectedUpdatedAt: string) {
    return apiRequest<{ reservation: { id: string; room_id: string; status: string; updated_at: string }; hold: { id: string; status: string } }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservations/" + encodeURIComponent(reservationId) + "/inventory-allocation",
      { method: "POST", body: JSON.stringify({ hold_id: holdId, expected_updated_at: expectedUpdatedAt }) },
    );
  },

  releaseReservationHold(organizationId: string, propertyId: string, reservationId: string, holdId: string) {
    return apiRequest<{ hold: { id: string; status: string } }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservations/" + encodeURIComponent(reservationId) + "/inventory-holds/" + encodeURIComponent(holdId) + "/release",
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  setReservationQuote(organizationId: string, propertyId: string, reservationId: string, amountMinor: number, expectedUpdatedAt: string) {
    return apiRequest<{ reservation: { id: string; total_amount_minor: number; currency: string; updated_at: string } }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservations/" + encodeURIComponent(reservationId) + "/quote",
      { method: "POST", body: JSON.stringify({ amount_minor: amountMinor, expected_updated_at: expectedUpdatedAt }) },
    );
  },

  requestReservationPayment(organizationId: string, propertyId: string, reservationId: string, expectedUpdatedAt: string) {
    return apiRequest<{ payment: { id: string; reference: string; status: string; authorization_url: string; access_code: string; amount_minor: number; currency: string } }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/properties/" + encodeURIComponent(propertyId) + "/reservations/" + encodeURIComponent(reservationId) + "/payments",
      { method: "POST", body: JSON.stringify({ expected_updated_at: expectedUpdatedAt }) },
    );
  },

  transitionReservation(organizationId: string, reservationId: string, transition: StatusTransitionInput) {
    return apiRequest<{ reservation: Record<string, unknown> }>(
      "/v1/organizations/" + encodeURIComponent(organizationId) + "/reservations/" + encodeURIComponent(reservationId) + "/status",
      { method: "POST", body: JSON.stringify(transition) },
    );
  },
};
