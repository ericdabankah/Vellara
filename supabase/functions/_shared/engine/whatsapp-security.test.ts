import {
  decryptProviderCredential,
  encryptProviderCredential,
  normalizeMetaDisplayNumber,
  verifyMetaWebhookSignature,
} from "./whatsapp-security.ts";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

Deno.test("Meta webhook signature accepts exact raw body and rejects tampering", async () => {
  const body = new TextEncoder().encode('{"object":"whatsapp_business_account"}');
  const secret = "test-meta-app-secret";
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, body));
  const signature = "sha256=" + [...digest].map((v) => v.toString(16).padStart(2, "0")).join("");

  if (!await verifyMetaWebhookSignature(body, signature, secret)) {
    throw new Error("Expected valid signature to pass.");
  }
  const tampered = new TextEncoder().encode('{"object":"not-whatsapp"}');
  if (await verifyMetaWebhookSignature(tampered, signature, secret)) {
    throw new Error("Tampered body must fail signature verification.");
  }
  if (await verifyMetaWebhookSignature(body, null, secret)) {
    throw new Error("Missing signature must fail closed.");
  }
});

Deno.test("provider credentials round-trip with authenticated encryption", async () => {
  const encrypted = await encryptProviderCredential("EAAG-test-token", key);
  if (encrypted.includes("EAAG-test-token")) throw new Error("Ciphertext exposed plaintext.");
  const decrypted = await decryptProviderCredential(encrypted, key);
  if (decrypted !== "EAAG-test-token") throw new Error("Credential did not round-trip.");
  let rejected = false;
  try {
    await decryptProviderCredential(encrypted, btoa(String.fromCharCode(...new Uint8Array(32).fill(8))));
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Wrong encryption key must not decrypt.");

  const smsEncrypted = await encryptProviderCredential(JSON.stringify({ api_key: "tenant-secret" }), key, "sms");
  const smsDecrypted = await decryptProviderCredential(smsEncrypted, key, "sms");
  if (smsDecrypted !== JSON.stringify({ api_key: "tenant-secret" })) throw new Error("SMS credential did not round-trip.");
  let crossChannelRejected = false;
  try { await decryptProviderCredential(smsEncrypted, key, "whatsapp"); } catch { crossChannelRejected = true; }
  if (!crossChannelRejected) throw new Error("SMS ciphertext must not decrypt in the WhatsApp context.");
});

Deno.test("Meta display number normalization requires explicit international prefix", () => {
  if (normalizeMetaDisplayNumber("+233 24 123 4567") !== "+233241234567") {
    throw new Error("Expected E.164 normalization.");
  }
  if (normalizeMetaDisplayNumber("0241234567") !== null) {
    throw new Error("Do not guess a country code.");
  }
});


Deno.test("Meta webhook rejects malformed and wrong-secret signatures", async () => {
  const body = new TextEncoder().encode('{"object":"whatsapp_business_account","entry":[]}');
  const secret = "local-test-app-secret";
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, body));
  const signature = "sha256=" + [...digest].map((v) => v.toString(16).padStart(2, "0")).join("");
  const invalid: Array<[string | null, string]> = [
    ["sha256=not-a-digest", secret],
    ["sha256=" + "0".repeat(64), secret],
    [signature, ""],
    [signature, "different-secret"],
  ];
  for (const [header, appSecret] of invalid) {
    if (await verifyMetaWebhookSignature(body, header, appSecret)) {
      throw new Error("Malformed or wrong-secret signature must fail closed.");
    }
  }
});

Deno.test("Meta webhook accepts uppercase hexadecimal HMAC digits", async () => {
  const body = new TextEncoder().encode('{"object":"whatsapp_business_account","entry":[]}');
  const secret = "local-test-app-secret";
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, body));
  const signature = "sha256=" + [...digest].map((v) => v.toString(16).padStart(2, "0")).join("");
  const uppercase = signature.slice(0, 7) + signature.slice(7).toUpperCase();
  if (!await verifyMetaWebhookSignature(body, uppercase, secret)) {
    throw new Error("Hexadecimal HMAC comparison should be case-insensitive.");
  }
});
