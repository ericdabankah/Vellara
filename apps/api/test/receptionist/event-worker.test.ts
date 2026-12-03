import { afterEach, describe, expect, it, vi } from "vitest";
import {
  runReceptionistEventBatch,
  type ClaimedReceptionistEvent,
  type EventWorkerEnv,
} from "../../src/receptionist/event-worker";

const env: EventWorkerEnv = {
  SUPABASE_URL: "https://vellara-test.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-service-role-secret",
};

const event: ClaimedReceptionistEvent = {
  event_id: "8e4c13f0-7dd6-4f27-9a14-0b06b9e2b7d0",
  organization_id: "f3f6b7a2-9a2a-4d84-9b3d-55aee3a6f610",
  phone_number_id: "5f7c9e28-2d77-45a2-a6e5-bbf3c9f9ab12",
  channel: "whatsapp",
  provider: "meta",
  provider_event_id: "wamid.test-123",
  receptionist_instance_id: "b84a42e6-0d25-4e7b-9b83-3a1c8f8c1c24",
  event_type: "message_text",
  normalized_payload: { content: { kind: "text", text: "Hello" } },
  correlation_id: "3cc87b6f-2bde-4a77-9a5c-f2ad1b7d4a11",
  lease_token: "f97c6a7b-4b2d-4a7d-8c6b-8a9e2f6c4d11",
  attempt_count: 1,
  lease_expires_at: "2026-12-03T12:00:00.000Z",
};

describe("receptionist event worker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("claims an event, invokes the processor, and completes with its lease token", async () => {
    const processor = vi.fn(async () => undefined);
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ path: url.pathname, body: JSON.parse(String(init?.body ?? "{}")) });
      if (url.pathname.endsWith("/claim_receptionist_provider_events")) {
        return new Response(JSON.stringify([event]), { status: 200 });
      }
      if (url.pathname.endsWith("/complete_receptionist_provider_event")) {
        return new Response("true", { status: 200 });
      }
      throw new Error("Unexpected RPC");
    }));

    const summary = await runReceptionistEventBatch(env, processor);

    expect(processor).toHaveBeenCalledOnce();
    expect(processor).toHaveBeenCalledWith(event, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(summary).toEqual({
      claimed: 1,
      completed: 1,
      retryScheduled: 0,
      deadLettered: 0,
      leaseLost: 0,
      workerErrors: 0,
    });
    expect(calls.map((call) => call.path.split("/").at(-1))).toEqual([
      "claim_receptionist_provider_events",
      "complete_receptionist_provider_event",
    ]);
    expect(calls[1].body).toEqual({
      p_event_id: event.event_id,
      p_lease_token: event.lease_token,
    });
  });

  it("stores only a safe error code and schedules a retry when processing fails", async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({ path: url.pathname, body });
      if (url.pathname.endsWith("/claim_receptionist_provider_events")) {
        return new Response(JSON.stringify([event]), { status: 200 });
      }
      if (url.pathname.endsWith("/fail_receptionist_provider_event")) {
        return new Response(JSON.stringify("retryable_failed"), { status: 200 });
      }
      throw new Error("Unexpected RPC");
    }));

    const processor = async () => {
      throw Object.assign(new Error("Do not persist customer phone 0241234567"), { code: "MODEL_TIMEOUT" });
    };
    const summary = await runReceptionistEventBatch(env, processor);

    expect(summary.retryScheduled).toBe(1);
    const failureCall = calls.find((call) => call.path.endsWith("/fail_receptionist_provider_event"));
    expect(failureCall?.body.p_error_code).toBe("MODEL_TIMEOUT");
    expect(JSON.stringify(failureCall?.body)).not.toContain("0241234567");
  });

  it("does not complete an event after its lease has been lost", async () => {
    const processor = vi.fn(async () => undefined);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/claim_receptionist_provider_events")) {
        return new Response(JSON.stringify([event]), { status: 200 });
      }
      if (url.pathname.endsWith("/complete_receptionist_provider_event")) {
        return new Response("false", { status: 200 });
      }
      throw new Error("Unexpected RPC");
    }));

    const summary = await runReceptionistEventBatch(env, processor);
    expect(summary.leaseLost).toBe(1);
    expect(summary.completed).toBe(0);
  });

  it("renews the lease while a processor is still running", async () => {
    vi.useFakeTimers();
    const paths: string[] = [];
    let resolveRenewal!: () => void;
    const renewalObserved = new Promise<void>((resolve) => {
      resolveRenewal = resolve;
    });
    let resolveStarted!: () => void;
    const processorStarted = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      if (url.pathname.endsWith("/claim_receptionist_provider_events")) {
        return new Response(JSON.stringify([event]), { status: 200 });
      }
      if (url.pathname.endsWith("/renew_receptionist_provider_event_lease")) {
        resolveRenewal();
        return new Response("true", { status: 200 });
      }
      if (url.pathname.endsWith("/complete_receptionist_provider_event")) {
        return new Response("true", { status: 200 });
      }
      throw new Error("Unexpected RPC");
    }));

    let releaseProcessor!: () => void;
    const processorGate = new Promise<void>((resolve) => {
      releaseProcessor = resolve;
    });
    const run = runReceptionistEventBatch(
      env,
      async () => {
        resolveStarted();
        await processorGate;
      },
      { leaseSeconds: 15 },
    );

    await processorStarted;
    await vi.advanceTimersByTimeAsync(5000);
    await renewalObserved;
    releaseProcessor();
    const summary = await run;

    expect(summary.completed).toBe(1);
    expect(paths.some((path) => path.endsWith("/renew_receptionist_provider_event_lease"))).toBe(true);
  });

  it("rejects invalid claim limits before contacting the database", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    await expect(runReceptionistEventBatch(env, async () => undefined, { batchSize: 51 }))
      .rejects.toThrow("batchSize must be an integer from 1 to 50.");
    expect(upstream).not.toHaveBeenCalled();
  });
});
