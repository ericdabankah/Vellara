export interface EventWorkerEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface ClaimedReceptionistEvent {
  event_id: string;
  organization_id: string;
  phone_number_id: string;
  channel: "voice" | "whatsapp";
  provider: "retell" | "meta";
  provider_event_id: string;
  receptionist_instance_id: string | null;
  event_type: string;
  normalized_payload: Record<string, unknown>;
  correlation_id: string;
  lease_token: string;
  attempt_count: number;
  lease_expires_at: string;
}

export interface EventProcessorContext {
  signal: AbortSignal;
}

export type ReceptionistEventProcessor = (
  event: ClaimedReceptionistEvent,
  context: EventProcessorContext,
) => Promise<void>;

export interface EventWorkerOptions {
  batchSize?: number;
  leaseSeconds?: number;
}

export interface EventWorkerSummary {
  claimed: number;
  completed: number;
  retryScheduled: number;
  deadLettered: number;
  leaseLost: number;
  workerErrors: number;
}

type RpcName =
  | "claim_receptionist_provider_events"
  | "renew_receptionist_provider_event_lease"
  | "complete_receptionist_provider_event"
  | "fail_receptionist_provider_event";

function supabaseBase(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid Supabase service URL.");
  }
  return url;
}

async function callRpc<T>(env: EventWorkerEnv, name: RpcName, body: Record<string, unknown>): Promise<T> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Event worker is not configured.");
  const base = supabaseBase(env.SUPABASE_URL);
  const response = await fetch(new URL("/rest/v1/rpc/" + name, base), {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Event worker database RPC failed.");
  return await response.json() as T;
}

function isClaimedEvent(value: unknown): value is ClaimedReceptionistEvent {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.event_id === "string"
    && typeof item.organization_id === "string"
    && typeof item.phone_number_id === "string"
    && (item.channel === "voice" || item.channel === "whatsapp")
    && (item.provider === "retell" || item.provider === "meta")
    && typeof item.provider_event_id === "string"
    && (typeof item.receptionist_instance_id === "string" || item.receptionist_instance_id === null)
    && typeof item.event_type === "string"
    && typeof item.normalized_payload === "object"
    && item.normalized_payload !== null
    && !Array.isArray(item.normalized_payload)
    && typeof item.correlation_id === "string"
    && typeof item.lease_token === "string"
    && typeof item.attempt_count === "number"
    && typeof item.lease_expires_at === "string";
}

function safeErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code)) return code;
  }
  return "PROCESSOR_FAILED";
}

async function renewLease(
  env: EventWorkerEnv,
  event: ClaimedReceptionistEvent,
  leaseSeconds: number,
): Promise<boolean> {
  return callRpc<boolean>(env, "renew_receptionist_provider_event_lease", {
    p_event_id: event.event_id,
    p_lease_token: event.lease_token,
    p_lease_seconds: leaseSeconds,
  });
}

async function processOne(
  env: EventWorkerEnv,
  event: ClaimedReceptionistEvent,
  processor: ReceptionistEventProcessor,
  leaseSeconds: number,
): Promise<keyof Omit<EventWorkerSummary, "claimed">> {
  const controller = new AbortController();
  let leaseLost = false;
  let renewalInFlight = false;
  let consecutiveRenewalFailures = 0;
  const heartbeatMs = Math.max(5000, Math.floor((leaseSeconds * 1000) / 3));

  const heartbeat = setInterval(() => {
    if (renewalInFlight || leaseLost) return;
    renewalInFlight = true;
    void renewLease(env, event, leaseSeconds)
      .then((renewed) => {
        consecutiveRenewalFailures = renewed ? 0 : consecutiveRenewalFailures + 1;
        if (!renewed || consecutiveRenewalFailures >= 2) {
          leaseLost = true;
          controller.abort();
        }
      })
      .catch(() => {
        consecutiveRenewalFailures += 1;
        if (consecutiveRenewalFailures >= 2) {
          leaseLost = true;
          controller.abort();
        }
      })
      .finally(() => {
        renewalInFlight = false;
      });
  }, heartbeatMs);

  let processingError: unknown = null;
  try {
    await processor(event, { signal: controller.signal });
  } catch (error) {
    processingError = error;
  } finally {
    clearInterval(heartbeat);
  }

  if (leaseLost) return "leaseLost";

  if (processingError !== null) {
    try {
      const state = await callRpc<string>(env, "fail_receptionist_provider_event", {
        p_event_id: event.event_id,
        p_lease_token: event.lease_token,
        p_error_code: safeErrorCode(processingError),
      });
      if (state === "retryable_failed") return "retryScheduled";
      if (state === "dead_letter") return "deadLettered";
      if (state === "lease_lost") return "leaseLost";
      return "workerErrors";
    } catch {
      return "workerErrors";
    }
  }

  try {
    const completed = await callRpc<boolean>(env, "complete_receptionist_provider_event", {
      p_event_id: event.event_id,
      p_lease_token: event.lease_token,
    });
    return completed ? "completed" : "leaseLost";
  } catch {
    // The database lease expires and is recovered if completion cannot be confirmed.
    return "workerErrors";
  }
}

export async function runReceptionistEventBatch(
  env: EventWorkerEnv,
  processor: ReceptionistEventProcessor,
  options: EventWorkerOptions = {},
): Promise<EventWorkerSummary> {
  const batchSize = options.batchSize ?? 10;
  const leaseSeconds = options.leaseSeconds ?? 90;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 50) {
    throw new Error("batchSize must be an integer from 1 to 50.");
  }
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 15 || leaseSeconds > 300) {
    throw new Error("leaseSeconds must be an integer from 15 to 300.");
  }

  const claimed = await callRpc<unknown>(env, "claim_receptionist_provider_events", {
    p_batch_size: batchSize,
    p_lease_seconds: leaseSeconds,
  });
  if (!Array.isArray(claimed) || !claimed.every(isClaimedEvent)) {
    throw new Error("Event worker received an invalid claim response.");
  }

  const summary: EventWorkerSummary = {
    claimed: claimed.length,
    completed: 0,
    retryScheduled: 0,
    deadLettered: 0,
    leaseLost: 0,
    workerErrors: 0,
  };

  const results = await Promise.all(
    claimed.map((event) => processOne(env, event, processor, leaseSeconds)),
  );
  for (const result of results) summary[result] += 1;
  return summary;
}
