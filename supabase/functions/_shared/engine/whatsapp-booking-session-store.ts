/**
 * Atomic persistence adapter for the WhatsApp booking reducer.
 *
 * Construct and call only inside engine-whatsapp-webhook after Meta signature
 * verification and resolveInboundTenantContext have established the tenant.
 * Never expose this service-role adapter to browser/client code.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";
import type { BookingSession } from "./whatsapp-booking-flow.ts";

type DbClient = SupabaseClient<any, "public", any>;

export type StoredBookingSession = {
  revision: number;
  session: BookingSession | null;
};

export type BookingTurnCommit =
  | { outcome: "committed"; revision: number; session: BookingSession | null }
  | { outcome: "conflict"; revision: number; session: BookingSession | null }
  | { outcome: "duplicate"; revision: number; session: BookingSession | null };

type SessionRow = {
  session_state: BookingSession | null;
  revision: number;
  expires_at: string;
};

function isBookingSession(value: unknown): value is BookingSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  return session.version === 1 &&
    ["collecting", "choosing_room", "awaiting_confirmation", "submitting", "completed"].includes(String(session.phase)) &&
    Array.isArray(session.availableRooms);
}

export async function loadWhatsAppBookingSession(
  client: DbClient,
  organizationId: string,
  conversationId: string,
): Promise<StoredBookingSession> {
  const { data, error } = await client
    .schema("private")
    .from("whatsapp_booking_sessions")
    .select("session_state,revision,expires_at")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .maybeSingle();

  if (error) throw new Error("WhatsApp booking session could not be loaded.");
  if (!data) return { revision: 0, session: null };

  const row = data as SessionRow;
  const active = Date.parse(row.expires_at) > Date.now();
  if (row.session_state !== null && !isBookingSession(row.session_state)) {
    throw new Error("Stored WhatsApp booking session has an invalid shape.");
  }
  return {
    revision: Number(row.revision),
    session: active ? row.session_state : null,
  };
}

export async function commitWhatsAppBookingTurn(input: {
  client: DbClient;
  organizationId: string;
  conversationId: string;
  providerEventId: string;
  expectedRevision: number;
  session: BookingSession | null;
}): Promise<BookingTurnCommit> {
  if (!input.organizationId || !input.conversationId ||
      !input.providerEventId || input.providerEventId.length > 255 ||
      !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 ||
      (input.session !== null && !isBookingSession(input.session))) {
    throw new Error("Invalid WhatsApp booking session commit.");
  }

  const { data, error } = await input.client.rpc("commit_whatsapp_booking_turn", {
    p_organization_id: input.organizationId,
    p_conversation_id: input.conversationId,
    p_provider_event_id: input.providerEventId,
    p_expected_revision: input.expectedRevision,
    p_session_state: input.session,
  });
  if (error) throw new Error("WhatsApp booking session could not be committed.");

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !["committed", "conflict", "duplicate"].includes(row.outcome)) {
    throw new Error("WhatsApp booking session returned an invalid commit result.");
  }
  const revision = Number(row.current_revision);
  const session = row.current_session_state ?? null;
  if (!Number.isSafeInteger(revision) || revision < 0 ||
      (session !== null && !isBookingSession(session))) {
    throw new Error("WhatsApp booking session returned invalid state.");
  }

  return {
    outcome: row.outcome,
    revision,
    session,
  } as BookingTurnCommit;
}
