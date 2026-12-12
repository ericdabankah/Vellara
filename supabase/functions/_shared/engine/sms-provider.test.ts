import { assertSmsRequest, SmsProviderError, SmsProviderRegistry, sendSms, type SmsProviderAdapter } from "./sms-provider.ts";

Deno.test("SMS registry supports multiple independent providers", () => {
  const adapter = (code: string): SmsProviderAdapter => ({
    code,
    validateCredentials: () => {},
    send: async () => ({ providerMessageId: code + "-message", acceptedAt: new Date(0).toISOString() }),
  });
  const registry = new SmsProviderRegistry().register(adapter("mnotify")).register(adapter("twilio"));
  if (registry.list().join(",") !== "mnotify,twilio") throw new Error("Provider registry did not retain both adapters.");
});

Deno.test("SMS dispatcher uses selected adapter without engine-specific branching", async () => {
  const registry = new SmsProviderRegistry().register({
    code: "test-provider",
    validateCredentials: (credentials) => {
      if (!credentials.api_key) throw new Error("Missing API key.");
    },
    send: async (request) => ({
      providerMessageId: "test-" + request.idempotencyKey,
      acceptedAt: new Date(0).toISOString(),
    }),
  });
  const result = await sendSms(registry, "test-provider", {
    to: "+233501234567",
    from: "VELLARA",
    text: "Your booking request was received.",
    idempotencyKey: "sms-test-0001",
  }, { api_key: "test" });
  if (result.providerMessageId !== "test-sms-test-0001") throw new Error("Unexpected provider result.");
});

Deno.test("SMS request validation rejects non-E.164 recipient", () => {
  let rejected = false;
  try {
    assertSmsRequest({ to: "0501234567", from: "VELLARA", text: "Hello", idempotencyKey: "sms-test-0002" });
  } catch { rejected = true; }
  if (!rejected) throw new Error("Invalid phone number was accepted.");
});

Deno.test("unknown SMS providers fail closed", () => {
  const registry = new SmsProviderRegistry();
  let error: unknown;
  try { registry.get("unregistered-provider"); } catch (caught) { error = caught; }
  if (!(error instanceof SmsProviderError) || error.retryable) throw new Error("Unknown provider did not fail closed.");
});
