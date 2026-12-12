import {
  commitWhatsAppBookingTurn,
  loadWhatsAppBookingSession,
} from "./whatsapp-booking-session-store.ts";

const session = {
  version: 1 as const,
  phase: "collecting" as const,
  propertyId: null,
  arrivalDate: null,
  departureDate: null,
  adults: null,
  children: null,
  guestName: null,
  selectedRoomId: null,
  availableRooms: [],
  lastProviderEventId: null,
};

function fakeClient(data: unknown, error: unknown = null) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  return {
    calls,
    client: {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { data, error };
      },
    } as never,
  };
}

Deno.test("booking session load uses the server-only RPC and returns revision", async () => {
  const fake = fakeClient([{
    current_revision: 4,
    current_session_state: session,
    expires_at: "2099-01-01T00:00:00.000Z",
  }]);
  const loaded = await loadWhatsAppBookingSession(fake.client, "org-1", "conversation-1");
  if (loaded.revision !== 4 || loaded.session?.phase !== "collecting") {
    throw new Error("Expected authoritative booking session state.");
  }
  if (fake.calls[0]?.name !== "get_whatsapp_booking_session") {
    throw new Error("Expected the server-only session read RPC.");
  }
});

Deno.test("booking session commit preserves conflict outcome for reducer retry", async () => {
  const fake = fakeClient([{
    outcome: "conflict",
    current_revision: 5,
    current_session_state: session,
  }]);
  const result = await commitWhatsAppBookingTurn({
    client: fake.client,
    organizationId: "org-1",
    conversationId: "conversation-1",
    providerEventId: "wamid.concurrent",
    expectedRevision: 4,
    session,
  });
  if (result.outcome !== "conflict" || result.revision !== 5) {
    throw new Error("A stale booking turn must return the latest revision.");
  }
});

Deno.test("booking session commit identifies duplicate provider events", async () => {
  const fake = fakeClient([{
    outcome: "duplicate",
    current_revision: 5,
    current_session_state: session,
  }]);
  const result = await commitWhatsAppBookingTurn({
    client: fake.client,
    organizationId: "org-1",
    conversationId: "conversation-1",
    providerEventId: "wamid.duplicate",
    expectedRevision: 5,
    session,
  });
  if (result.outcome !== "duplicate") {
    throw new Error("Duplicate provider event must not be committed twice.");
  }
});

Deno.test("booking session commit rejects invalid session state before RPC", async () => {
  const fake = fakeClient([]);
  let rejected = false;
  try {
    await commitWhatsAppBookingTurn({
      client: fake.client,
      organizationId: "org-1",
      conversationId: "conversation-1",
      providerEventId: "wamid.invalid",
      expectedRevision: 0,
      session: { ...session, phase: "unknown" } as never,
    });
  } catch {
    rejected = true;
  }
  if (!rejected || fake.calls.length !== 0) {
    throw new Error("Invalid session state must be rejected before database access.");
  }
});
