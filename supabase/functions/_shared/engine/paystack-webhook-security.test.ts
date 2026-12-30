import { verifyPaystackWebhookSignature } from "./paystack-webhook-security.ts";

async function signature(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("Paystack modern timestamped signature accepts exact fresh body", async () => {
  const now = 1_800_000_000_000;
  const timestamp = String(now / 1000);
  const body = '{"event":"charge.success"}';
  const digest = await signature("webhook-secret", timestamp + "." + body);
  const header = "t=" + timestamp + ",v1=" + digest;
  if (!await verifyPaystackWebhookSignature(header, null, body, "webhook-secret", "legacy-secret", now)) {
    throw new Error("Expected valid fresh modern signature to pass.");
  }
});

Deno.test("Paystack modern signature rejects stale, altered, malformed and wrong-secret requests", async () => {
  const now = 1_800_000_000_000;
  const timestamp = String(now / 1000);
  const body = '{"event":"charge.success"}';
  const digest = await signature("webhook-secret", timestamp + "." + body);
  const header = "t=" + timestamp + ",v1=" + digest;
  const cases: Array<[string, string, string | null]> = [
    [header, body + " ", "webhook-secret"],
    ["t=1700000000,v1=" + digest, body, "webhook-secret"],
    ["t=bad,v1=" + digest, body, "webhook-secret"],
    [header, body, null],
    [header, body, "wrong-secret"],
  ];
  for (const [candidateHeader, candidateBody, secret] of cases) {
    if (await verifyPaystackWebhookSignature(candidateHeader, null, candidateBody, secret, "legacy-secret", now)) {
      throw new Error("Invalid modern signature case unexpectedly passed.");
    }
  }
});

Deno.test("Paystack legacy signature accepts exact body and rejects tampering", async () => {
  const body = '{"event":"charge.success","data":{"id":123}}';
  const digest = await signature("legacy-secret", body);
  if (!await verifyPaystackWebhookSignature(null, digest, body, null, "legacy-secret")) {
    throw new Error("Expected valid legacy signature to pass.");
  }
  if (await verifyPaystackWebhookSignature(null, digest, body + " ", null, "legacy-secret")) {
    throw new Error("Altered legacy payload must fail.");
  }
  if (await verifyPaystackWebhookSignature(null, "not-a-signature", body, null, "legacy-secret")) {
    throw new Error("Malformed legacy signature must fail.");
  }
});

Deno.test("Paystack modern header takes precedence and fails closed when its secret is missing", async () => {
  const body = "{}";
  const legacy = await signature("legacy-secret", body);
  if (await verifyPaystackWebhookSignature("t=1800000000,v1=" + legacy, legacy, body, null, "legacy-secret", 1_800_000_000_000)) {
    throw new Error("A present but invalid modern signature must not fall back to legacy.");
  }
});
