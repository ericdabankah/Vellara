import { createMnotifyAdapter } from "./sms-providers/mnotify.ts";
import { createTwilioAdapter } from "./sms-providers/twilio.ts";
import { SmsProviderError, type SmsSendRequest } from "./sms-provider.ts";

const request: SmsSendRequest = {
  to: "+233501234567",
  from: "VELLARA",
  text: "Your booking request was received.",
  idempotencyKey: "sms-adapter-test-0001",
};
const testAccountSid = "AC" + "1".repeat(32);

Deno.test("MNotify maps Ghana E.164 to local format and normalizes accepted campaign", async () => {
  let capturedUrl = "";
  let capturedBody: Record<string, unknown> = {};
  const adapter = createMnotifyAdapter(async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body));
    return Response.json({ status: "success", code: "2000", summary: { _id: "mnotify-campaign-123" } });
  });
  const result = await adapter.send(request, { api_key: "test-api-key" });
  if (Array.isArray(capturedBody.recipient) && capturedBody.recipient[0] !== "0501234567") {
    throw new Error("MNotify recipient was not converted to local Ghana format.");
  }
  if (!capturedUrl.includes("key=test-api-key")) throw new Error("MNotify API key was not passed as documented.");
  if (result.providerMessageId !== "mnotify-campaign-123") throw new Error("MNotify campaign ID was not normalized.");
});

Deno.test("MNotify rejects non-Ghana destinations rather than silently dropping them", async () => {
  const adapter = createMnotifyAdapter(async () => Response.json({ status: "success", code: "2000" }));
  let caught: unknown;
  try { await adapter.send({ ...request, to: "+2348012345678" }, { api_key: "test" }); }
  catch (error) { caught = error; }
  if (!(caught instanceof SmsProviderError) || caught.retryable) throw new Error("Unsupported destination was not rejected safely.");
});

Deno.test("MNotify treats ambiguous network outcome as non-retryable", async () => {
  const adapter = createMnotifyAdapter(async () => { throw new Error("socket timeout"); });
  let caught: unknown;
  try { await adapter.send(request, { api_key: "test" }); } catch (error) { caught = error; }
  if (!(caught instanceof SmsProviderError) || caught.retryable || caught.outcome !== "unknown") throw new Error("Ambiguous send was not marked unknown and non-retryable.");
});

Deno.test("Twilio sends normalized form request and returns message SID", async () => {
  let capturedAuthorization = "";
  let capturedBody = "";
  const adapter = createTwilioAdapter(async (_input, init) => {
    capturedAuthorization = new Headers(init?.headers).get("Authorization") || "";
    capturedBody = String(init?.body);
    return Response.json({ sid: "SM-test-message", status: "queued" });
  });
  const result = await adapter.send(request, { account_sid: testAccountSid, auth_token: "test-auth-token" });
  if (!capturedAuthorization.startsWith("Basic ")) throw new Error("Twilio Basic authentication missing.");
  const params = new URLSearchParams(capturedBody);
  if (params.get("To") !== request.to || params.get("From") !== request.from || params.get("Body") !== request.text) {
    throw new Error("Twilio message fields were not mapped correctly.");
  }
  if (result.providerMessageId !== "SM-test-message" || result.providerStatus !== "queued") {
    throw new Error("Twilio response was not normalized.");
  }
});

Deno.test("Twilio classifies rate limits as retryable", async () => {
  const adapter = createTwilioAdapter(async () => Response.json({ message: "Rate limited" }, { status: 429 }));
  let caught: unknown;
  try { await adapter.send(request, { account_sid: testAccountSid, auth_token: "test" }); }
  catch (error) { caught = error; }
  if (!(caught instanceof SmsProviderError) || !caught.retryable) throw new Error("Twilio 429 was not retryable.");
});

Deno.test("Twilio classifies invalid requests as permanent", async () => {
  const adapter = createTwilioAdapter(async () => Response.json({ message: "Invalid sender" }, { status: 400 }));
  let caught: unknown;
  try { await adapter.send(request, { account_sid: testAccountSid, auth_token: "test" }); }
  catch (error) { caught = error; }
  if (!(caught instanceof SmsProviderError) || caught.retryable) throw new Error("Twilio 400 was incorrectly marked retryable.");
});

Deno.test("Twilio accepts E.164 sender numbers", async () => {
  const adapter = createTwilioAdapter(async () => Response.json({ sid: "SM-phone-sender", status: "queued" }));
  const result = await adapter.send({ ...request, from: "+15557122661" }, {
    account_sid: "AC" + "1".repeat(32),
    auth_token: "test",
  });
  if (result.providerMessageId !== "SM-phone-sender") throw new Error("E.164 sender number was rejected.");
});

Deno.test("Twilio sends StatusCallback when a secure callback URL is supplied", async () => {
  let capturedBody = "";
  const adapter = createTwilioAdapter(async (_input, init) => {
    capturedBody = String(init?.body);
    return Response.json({ sid: "SM-callback", status: "queued" });
  });
  await adapter.send({ ...request, statusCallbackUrl: "https://example.supabase.co/functions/v1/engine-sms-webhook?outbox_id=123" }, {
    account_sid: testAccountSid, auth_token: "test",
  });
  if (new URLSearchParams(capturedBody).get("StatusCallback") !== "https://example.supabase.co/functions/v1/engine-sms-webhook?outbox_id=123") {
    throw new Error("Twilio status callback URL was not included.");
  }
});
