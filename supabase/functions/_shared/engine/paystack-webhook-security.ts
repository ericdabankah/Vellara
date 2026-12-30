/** Paystack webhook HMAC verification, isolated for deterministic unit tests. */
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

function equal(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

export async function verifyPaystackWebhookSignature(
  modernHeader: string | null,
  legacyHeader: string | null,
  rawBody: string,
  webhookSecret: string | null,
  secretKey: string,
  nowMs = Date.now(),
): Promise<boolean> {
  if (modernHeader) {
    if (!webhookSecret) return false;
    const parts = modernHeader.split(",").map((part) => part.trim());
    const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
    if (!timestamp || !/^\\d{10,13}$/.test(timestamp)) return false;
    const seconds = Number(timestamp.length === 13 ? Math.floor(Number(timestamp) / 1000) : timestamp);
    if (!Number.isFinite(seconds) || Math.abs(nowMs / 1000 - seconds) > 300) return false;
    const expected = await hmac(webhookSecret, timestamp + "." + rawBody);
    return parts.filter((part) => part.startsWith("v1=")).some((part) => {
      const value = part.slice(3);
      const colon = value.indexOf(":");
      const signature = colon >= 0 ? value.slice(colon + 1) : value;
      return /^[0-9a-f]{128}$/.test(signature) && equal(expected, signature);
    });
  }
  if (!legacyHeader) return false;
  return /^[0-9a-f]{128}$/i.test(legacyHeader) &&
    equal(await hmac(secretKey, rawBody), legacyHeader.toLowerCase());
}
