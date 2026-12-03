import { normalizeMetaWebhook, normalizeRetellWebhook } from "./provider-adapters";
import {
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  verifyRetellWebhookSignature,
} from "./verify-signature";

export interface ProviderIngressEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RETELL_WEBHOOK_API_KEY?: string;
  META_APP_SECRET?: string;
  META_VERIFY_TOKEN?: string;
}

const MAX_BODY_BYTES = 1_000_000;
const MAX_EVENTS_PER_WEBHOOK = 25;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function readBoundedBody(request: Request): Promise<string | null> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(merged);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validSupabaseUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

async function persistEvent(
  env: ProviderIngressEnv,
  rawHash: string,
  event: ReturnType<typeof normalizeRetellWebhook>,
): Promise<"accepted" | "duplicate" | "ignored" | "unroutable"> {
  const base = validSupabaseUrl(env.SUPABASE_URL);
  if (!base || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Ingress persistence is not configured.");

  const response = await fetch(new URL("/rest/v1/rpc/ingest_receptionist_provider_event", base), {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      p_provider: event.provider,
      p_provider_connection_id: event.providerConnectionId,
      p_provider_event_id: event.providerEventId,
      p_event_type: event.eventType,
      p_normalized_payload: event.payload,
      p_raw_payload_sha256: rawHash,
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(6000),
  });

  if (!response.ok) throw new Error("Ingress persistence failed.");
  const result: unknown = await response.json();
  if (typeof result !== "object" || result === null || !("result" in result)) {
    throw new Error("Ingress persistence returned an invalid response.");
  }
  const state = (result as { result: unknown }).result;
  if (state === "accepted" || state === "duplicate" || state === "ignored" || state === "unroutable") return state;
  throw new Error("Ingress persistence returned an unknown state.");
}

export async function handleRetellWebhook(request: Request, env: ProviderIngressEnv): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.RETELL_WEBHOOK_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: "Webhook endpoint is not configured." }, 503);
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedBody(request);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (rawBody === null) return json({ error: "Request body is too large." }, 413);

  const valid = await verifyRetellWebhookSignature(
    rawBody,
    request.headers.get("X-Retell-Signature"),
    env.RETELL_WEBHOOK_API_KEY,
  );
  if (!valid) return json({ error: "Invalid webhook signature." }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  let event: ReturnType<typeof normalizeRetellWebhook>;
  try {
    event = normalizeRetellWebhook(payload);
  } catch {
    return json({ error: "Invalid Retell event payload." }, 400);
  }
  try {
    const result = await persistEvent(env, await sha256Hex(rawBody), event);
    if (result === "unroutable") return json({ error: "Provider connection is not registered or active." }, 503);
    return json({ status: result }, 200);
  } catch {
    return json({ error: "Event persistence is temporarily unavailable." }, 503);
  }
}

export async function handleMetaWebhook(request: Request, env: ProviderIngressEnv): Promise<Response> {
  if (request.method === "GET") {
    const url = new URL(request.url);
    const challenge = verifyMetaWebhookChallenge(
      url.searchParams.get("hub.mode"),
      url.searchParams.get("hub.challenge"),
      url.searchParams.get("hub.verify_token"),
      env.META_VERIFY_TOKEN ?? "",
    );
    return challenge === null
      ? new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } })
      : new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }

  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.META_APP_SECRET || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: "Webhook endpoint is not configured." }, 503);
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedBody(request);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (rawBody === null) return json({ error: "Request body is too large." }, 413);

  const valid = await verifyMetaWebhookSignature(
    rawBody,
    request.headers.get("X-Hub-Signature-256"),
    env.META_APP_SECRET,
  );
  if (!valid) return json({ error: "Invalid webhook signature." }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  let events: ReturnType<typeof normalizeMetaWebhook>;
  try {
    events = normalizeMetaWebhook(payload);
  } catch {
    return json({ error: "Invalid Meta event payload." }, 400);
  }
  try {
    if (events.length > MAX_EVENTS_PER_WEBHOOK) {
      return json({ error: "Webhook contains too many events." }, 413);
    }
    const rawHash = await sha256Hex(rawBody);
    const results = await Promise.all(events.map((event) => persistEvent(env, rawHash, event)));
    if (results.includes("unroutable")) {
      return json({ error: "Provider connection is not registered or active." }, 503);
    }
    return json({ status: "accepted", received: events.length, results }, 200);
  } catch {
    return json({ error: "Event persistence is temporarily unavailable." }, 503);
  }
}
