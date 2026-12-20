import {
  mapTwilioDeliveryStatus,
  normalizeMnotifyRecipient,
  normalizeSmsE164,
  validateTwilioFormSignature,
} from "./twilio-webhook-security.ts";

async function signature(token: string, url: string, params: URLSearchParams): Promise<string> {
  const keys = [...new Set([...params.keys()])].sort();
  let data = url;
  for (const key of keys) for (const value of params.getAll(key).sort()) data += key + value;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  let binary = ""; for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary);
}

Deno.test("Twilio signature validates every form parameter including evolving fields", async () => {
  const token = "twilio-test-auth-token";
  const url = "https://example.supabase.co/functions/v1/engine-sms-webhook?outbox_id=abc";
  const params = new URLSearchParams({ MessageSid: "SM123", From: "+233501234567", To: "+15551234567", Body: "hello", NewParam: "future" });
  const signed = await signature(token, url, params);
  if (!await validateTwilioFormSignature(token, signed, url, params)) throw new Error("Valid Twilio signature was rejected.");
  params.set("Body", "tampered");
  if (await validateTwilioFormSignature(token, signed, url, params)) throw new Error("Tampered Twilio payload was accepted.");
});

Deno.test("Twilio signature handles duplicate form keys in deterministic order", async () => {
  const token = "token";
  const url = "https://example.com/hook";
  const params = new URLSearchParams();
  params.append("MediaUrl0", "https://media-b");
  params.append("MediaUrl0", "https://media-a");
  params.append("From", "+233501234567");
  const signed = await signature(token, url, params);
  if (!await validateTwilioFormSignature(token, signed, url, params)) throw new Error("Repeated form values were not validated.");
});

Deno.test("delivery statuses preserve provider acceptance separately from delivery", () => {
  if (mapTwilioDeliveryStatus("sent") !== "sent") throw new Error("sent mapping failed");
  if (mapTwilioDeliveryStatus("delivered") !== "delivered") throw new Error("delivered mapping failed");
  if (mapTwilioDeliveryStatus("undelivered") !== "failed") throw new Error("undelivered mapping failed");
  if (mapTwilioDeliveryStatus("read") !== null) throw new Error("unknown status must be ignored");
});

Deno.test("phone normalizers reject malformed or guessed destinations", () => {
  if (normalizeSmsE164("+233 50 123 4567") !== "+233501234567") throw new Error("E.164 normalization failed");
  if (normalizeSmsE164("0501234567") !== null) throw new Error("national format must not be guessed");
  if (normalizeMnotifyRecipient("0501234567") !== "233501234567") throw new Error("MNotify local format failed");
});
