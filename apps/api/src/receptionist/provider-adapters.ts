import type { ProviderEventCandidate } from "./contracts";
import { validateProviderEventCandidate } from "./validate-event";

export interface NormalizedProviderEvent {
  provider: "retell" | "meta";
  providerConnectionId: string;
  providerEventId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function timestampFromMilliseconds(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
}

function timestampFromSeconds(value: unknown): string {
  if (typeof value === "string" && /^\d{1,12}$/.test(value)) {
    const date = new Date(Number(value) * 1000);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
}

function candidatePayload(candidate: ProviderEventCandidate): Record<string, unknown> {
  return {
    provider: candidate.provider,
    channel: candidate.channel,
    providerEventId: candidate.providerEventId,
    providerConnectionId: candidate.providerConnectionId,
    providerConversationId: candidate.providerConversationId,
    providerMessageId: candidate.providerMessageId ?? null,
    occurredAt: candidate.occurredAt,
    direction: candidate.direction,
    participant: candidate.participant,
    content: candidate.content,
  };
}

function toCandidate(input: unknown): ProviderEventCandidate {
  return validateProviderEventCandidate(input);
}

export function normalizeRetellWebhook(input: unknown): NormalizedProviderEvent {
  if (!record(input) || !record(input.call)) throw new Error("Invalid Retell webhook envelope.");
  const eventType = nonEmpty(input.event);
  const call = input.call;
  const callId = nonEmpty(call.call_id);
  const agentId = nonEmpty(call.agent_id);

  if (!eventType || !["call_started", "call_ended", "call_analyzed"].includes(eventType)) {
    throw new Error("Unsupported Retell event type.");
  }
  if (!callId || !agentId) throw new Error("Retell event is missing its call or agent identifier.");

  const direction = call.direction === "outbound" ? "outbound" : "inbound";
  const participantNumber = direction === "inbound"
    ? nonEmpty(call.from_number)
    : nonEmpty(call.to_number);
  const timestamp = timestampFromMilliseconds(
    call.start_timestamp ?? call.end_timestamp ?? input.timestamp,
  );

  const candidate = toCandidate({
    provider: "retell",
    channel: "voice",
    providerEventId: callId + ":" + eventType,
    providerConnectionId: agentId,
    providerConversationId: callId,
    occurredAt: timestamp,
    direction,
    participant: {
      ...(participantNumber ? { addressE164: participantNumber } : {}),
    },
    content: { kind: "call_control", action: eventType },
  });

  const payload = candidatePayload(candidate);
  payload.providerMetadata = {
    callStatus: nonEmpty(call.call_status),
    callType: nonEmpty(call.call_type),
    disconnectionReason: nonEmpty(call.disconnection_reason),
  };

  return {
    provider: "retell",
    providerConnectionId: agentId,
    providerEventId: candidate.providerEventId,
    eventType,
    payload,
  };
}

function normalizeMetaMessage(
  message: Record<string, unknown>,
  phoneNumberId: string,
  contactName?: string,
): NormalizedProviderEvent {
  const id = nonEmpty(message.id);
  const from = nonEmpty(message.from);
  const type = nonEmpty(message.type);
  if (!id || !from || !type) throw new Error("Meta message is missing a required identifier.");

  let content: Record<string, unknown>;
  if (type === "text" && record(message.text)) {
    const text = nonEmpty(message.text.body);
    if (!text) throw new Error("Meta text message is empty.");
    content = { kind: "text", text };
  } else if (["image", "audio", "video", "document", "sticker"].includes(type) && record(message[type])) {
    const mediaId = nonEmpty(message[type].id);
    if (!mediaId) throw new Error("Meta media message is missing its media identifier.");
    content = { kind: "media_reference", mediaType: type, opaqueReference: mediaId };
  } else if (type === "button" && record(message.button)) {
    const buttonText = nonEmpty(message.button.text) ?? nonEmpty(message.button.payload);
    if (!buttonText) throw new Error("Meta button message is empty.");
    content = { kind: "text", text: buttonText };
  } else if (type === "interactive" && record(message.interactive)) {
    const interactiveType = nonEmpty(message.interactive.type) ?? "unknown";
    content = { kind: "call_control", action: "interactive_" + interactiveType };
  } else {
    content = { kind: "call_control", action: "unsupported_message_type_" + type };
  }

  const candidate = toCandidate({
    provider: "meta",
    channel: "whatsapp",
    providerEventId: id,
    providerConnectionId: phoneNumberId,
    providerConversationId: from,
    providerMessageId: id,
    occurredAt: timestampFromSeconds(message.timestamp),
    direction: "inbound",
    participant: {
      ...(/^[1-9][0-9]{7,14}$/.test(from.replace(/^\+/, ""))
        ? { addressE164: "+" + from.replace(/^\+/, "") }
        : { providerParticipantId: from }),
      ...(contactName ? { displayName: contactName } : {}),
    },
    content,
  });

  return {
    provider: "meta",
    providerConnectionId: phoneNumberId,
    providerEventId: id,
    eventType: "message_" + type,
    payload: candidatePayload(candidate),
  };
}

function normalizeMetaStatus(
  status: Record<string, unknown>,
  phoneNumberId: string,
): NormalizedProviderEvent {
  const messageId = nonEmpty(status.id);
  const state = nonEmpty(status.status);
  const recipient = nonEmpty(status.recipient_id);
  if (!messageId || !state) throw new Error("Meta status is missing its message identifier or state.");

  const candidate = toCandidate({
    provider: "meta",
    channel: "whatsapp",
    providerEventId: messageId + ":status:" + state + ":" + String(status.timestamp ?? ""),
    providerConnectionId: phoneNumberId,
    providerConversationId: recipient ?? messageId,
    providerMessageId: messageId,
    occurredAt: timestampFromSeconds(status.timestamp),
    direction: "system",
    participant: recipient
      ? (/^[1-9][0-9]{7,14}$/.test(recipient.replace(/^\+/, ""))
        ? { addressE164: "+" + recipient.replace(/^\+/, "") }
        : { providerParticipantId: recipient })
      : {},
    content: { kind: "call_control", action: "message_status_" + state },
  });

  return {
    provider: "meta",
    providerConnectionId: phoneNumberId,
    providerEventId: candidate.providerEventId,
    eventType: "message_status_" + state,
    payload: candidatePayload(candidate),
  };
}

export function normalizeMetaWebhook(input: unknown): NormalizedProviderEvent[] {
  if (!record(input) || input.object !== "whatsapp_business_account" || !Array.isArray(input.entry)) {
    throw new Error("Invalid Meta WhatsApp webhook envelope.");
  }

  const events: NormalizedProviderEvent[] = [];
  for (const entry of input.entry) {
    if (!record(entry) || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (!record(change) || change.field !== "messages" || !record(change.value)) continue;
      const value = change.value;
      if (!record(value.metadata)) continue;
      const phoneNumberId = nonEmpty(value.metadata.phone_number_id);
      if (!phoneNumberId) continue;

      const contact = Array.isArray(value.contacts)
        ? value.contacts.find((item): item is Record<string, unknown> =>
            record(item) && record(item.profile) && nonEmpty(item.profile.name) !== null)
        : undefined;
      const contactProfile = contact && record(contact.profile) ? contact.profile : undefined;
      const contactName = contactProfile ? nonEmpty(contactProfile.name) : null;

      if (Array.isArray(value.messages)) {
        for (const message of value.messages) {
          if (record(message)) events.push(normalizeMetaMessage(message, phoneNumberId, contactName ?? undefined));
        }
      }
      if (Array.isArray(value.statuses)) {
        for (const status of value.statuses) {
          if (record(status)) events.push(normalizeMetaStatus(status, phoneNumberId));
        }
      }
    }
  }

  return events;
}
