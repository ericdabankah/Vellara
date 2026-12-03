import { describe, expect, it } from "vitest";
import { normalizeMetaWebhook, normalizeRetellWebhook } from "../../src/receptionist/provider-adapters";

describe("provider webhook normalization", () => {
  it("normalizes Retell call events without trusting a tenant identifier", () => {
    const event = normalizeRetellWebhook({
      event: "call_ended",
      call: {
        call_id: "call_123",
        agent_id: "agent_456",
        direction: "inbound",
        from_number: "+233241234567",
        start_timestamp: 1796300000000,
      },
    });

    expect(event.provider).toBe("retell");
    expect(event.providerConnectionId).toBe("agent_456");
    expect(event.providerEventId).toBe("call_123:call_ended");
    expect(event.payload).toMatchObject({
      provider: "retell",
      channel: "voice",
      providerConversationId: "call_123",
      direction: "inbound",
      participant: { addressE164: "+233241234567" },
      content: { kind: "call_control", action: "call_ended" },
    });
    expect(event.payload).not.toHaveProperty("organizationId");
  });

  it("normalizes Meta inbound text messages using the business phone number ID", () => {
    const events = normalizeMetaWebhook({
      object: "whatsapp_business_account",
      entry: [{
        id: "waba_1",
        changes: [{
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { phone_number_id: "meta_phone_123" },
            contacts: [{ profile: { name: "Test Guest" }, wa_id: "233241234567" }],
            messages: [{
              from: "233241234567",
              id: "wamid.abc123",
              timestamp: "1796300000",
              type: "text",
              text: { body: "Hello VELLARA" },
            }],
          },
        }],
      }],
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      provider: "meta",
      providerConnectionId: "meta_phone_123",
      providerEventId: "wamid.abc123",
      eventType: "message_text",
      payload: {
        channel: "whatsapp",
        providerConversationId: "233241234567",
        direction: "inbound",
        participant: { addressE164: "+233241234567", displayName: "Test Guest" },
        content: { kind: "text", text: "Hello VELLARA" },
      },
    });
  });

  it("normalizes Meta media references without fetching media URLs", () => {
    const events = normalizeMetaWebhook({
      object: "whatsapp_business_account",
      entry: [{
        changes: [{
          field: "messages",
          value: {
            metadata: { phone_number_id: "meta_phone_123" },
            messages: [{
              from: "233241234567",
              id: "wamid.media1",
              timestamp: "1796300000",
              type: "image",
              image: { id: "media_opaque_123", mime_type: "image/jpeg" },
            }],
          },
        }],
      }],
    });

    expect(events[0].payload.content).toEqual({
      kind: "media_reference",
      mediaType: "image",
      opaqueReference: "media_opaque_123",
    });
  });

  it("normalizes Meta message status updates as system events", () => {
    const events = normalizeMetaWebhook({
      object: "whatsapp_business_account",
      entry: [{
        changes: [{
          field: "messages",
          value: {
            metadata: { phone_number_id: "meta_phone_123" },
            statuses: [{
              id: "wamid.sent1",
              status: "delivered",
              recipient_id: "233241234567",
              timestamp: "1796300000",
            }],
          },
        }],
      }],
    });

    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe("message_status_delivered");
    expect(events[0].payload).toMatchObject({
      direction: "system",
      content: { kind: "call_control", action: "message_status_delivered" },
    });
  });

  it("rejects provider envelopes without a provider-owned connection identifier", () => {
    expect(() => normalizeRetellWebhook({
      event: "call_started",
      call: { call_id: "call_123" },
    })).toThrow();
  });
});
