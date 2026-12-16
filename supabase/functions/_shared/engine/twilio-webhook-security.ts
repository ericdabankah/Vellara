/** Twilio's documented form-webhook signature validation (HMAC-SHA1). */
export async function validateTwilioFormSignature(
  authToken: string,
  signature: string | null,
  exactRequestUrl: string,
  params: URLSearchParams,
): Promise<boolean> {
  if (!authToken || !signature || !exactRequestUrl) return false;
  const keys = [...new Set([...params.keys()])].sort();
  let signed = exactRequestUrl;
  for (const key of keys) {
    const values = params.getAll(key).sort();
    for (const value of values) signed += key + value;
  }
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(signed),
  ));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  const expected = btoa(binary);
  const left = new TextEncoder().encode(expected);
  const right = new TextEncoder().encode(signature.trim());
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

export function normalizeSmsE164(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9][0-9]{7,14}$/.test(normalized) ? normalized : null;
}

export function normalizeMnotifyRecipient(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (/^\+[1-9][0-9]{7,14}$/.test(value.trim())) return value.trim().slice(1);
  if (/^0[0-9]{9}$/.test(value.trim())) return "233" + value.trim().slice(1);
  if (/^233[0-9]{9}$/.test(digits)) return digits;
  return null;
}

export function mapTwilioDeliveryStatus(status: string): "sent" | "delivered" | "failed" | null {
  switch (status.trim().toLowerCase()) {
    case "queued":
    case "accepted":
    case "sending":
    case "sent":
      return "sent";
    case "delivered":
      return "delivered";
    case "failed":
    case "undelivered":
    case "canceled":
      return "failed";
    default:
      return null;
  }
}
