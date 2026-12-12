const encoder = new TextEncoder();

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function fromHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeEncryptionKey(value: string): Uint8Array {
  const key = decodeBase64(value.trim());
  if (key.length !== 32) {
    throw new Error("Provider credential encryption key must decode to exactly 32 bytes.");
  }
  return key;
}

/** Verify Meta's X-Hub-Signature-256 against the exact raw request bytes. */
export async function verifyMetaWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(encoder.encode(appSecret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, asArrayBuffer(rawBody)));
  const supplied = fromHex(match[1]);
  if (!supplied || supplied.length !== digest.length) return false;

  let difference = 0;
  for (let i = 0; i < digest.length; i++) difference |= digest[i] ^ supplied[i];
  return difference === 0;
}

/**
 * Encrypts one tenant's provider access token. Store only the returned
 * ciphertext in phone_number_channels.credentials_ciphertext.
 */
export async function encryptProviderCredential(
  plaintext: string,
  base64Key: string,
  channel: "whatsapp" | "sms" = "whatsapp",
): Promise<string> {
  if (!plaintext.trim()) throw new Error("Provider credential is required.");
  const keyBytes = decodeEncryptionKey(base64Key);
  const key = await crypto.subtle.importKey("raw", asArrayBuffer(keyBytes), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: asArrayBuffer(iv), additionalData: asArrayBuffer(encoder.encode("vellara:" + channel + ":credential:v1")) },
    key,
    asArrayBuffer(encoder.encode(plaintext)),
  ));
  return "v1." + encodeBase64(iv) + "." + encodeBase64(ciphertext);
}

/** Decrypts a tenant credential only inside a trusted server-side function. */
export async function decryptProviderCredential(
  serialized: string,
  base64Key: string,
  channel: "whatsapp" | "sms" = "whatsapp",
): Promise<string> {
  const parts = serialized.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new Error("Unsupported provider credential ciphertext format.");
  }
  const keyBytes = decodeEncryptionKey(base64Key);
  const iv = decodeBase64(parts[1]);
  const ciphertext = decodeBase64(parts[2]);
  if (iv.length !== 12 || ciphertext.length < 17) {
    throw new Error("Provider credential ciphertext is malformed.");
  }
  const key = await crypto.subtle.importKey("raw", asArrayBuffer(keyBytes), "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: asArrayBuffer(iv), additionalData: asArrayBuffer(encoder.encode("vellara:" + channel + ":credential:v1")) },
    key,
    asArrayBuffer(ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}

/** Convert Meta's display_phone_number to E.164 without guessing a country code. */
export function normalizeMetaDisplayNumber(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("+")) return null;
  const normalized = "+" + trimmed.slice(1).replace(/[\s().-]/g, "");
  return /^\+[1-9][0-9]{7,14}$/.test(normalized) ? normalized : null;
}


export type VerifiedMetaWebhookBody =
  | { ok: true; rawBody: Uint8Array; body: unknown }
  | { ok: false; status: 400 | 401; error: string };

/**
 * Read and authenticate a Meta webhook request using the exact raw bytes.
 * Parsing happens only after the HMAC has been verified.
 */
export async function readVerifiedMetaWebhookBody(
  request: Request,
  appSecret: string,
): Promise<VerifiedMetaWebhookBody> {
  const rawBody = new Uint8Array(await request.arrayBuffer());
  const validSignature = await verifyMetaWebhookSignature(
    rawBody,
    request.headers.get("X-Hub-Signature-256"),
    appSecret,
  );
  if (!validSignature) {
    return { ok: false, status: 401, error: "Invalid webhook signature." };
  }
  try {
    return {
      ok: true,
      rawBody,
      body: JSON.parse(new TextDecoder().decode(rawBody)),
    };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }
}
