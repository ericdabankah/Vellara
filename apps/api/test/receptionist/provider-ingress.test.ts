import { afterEach, describe, expect, it, vi } from "vitest";
import { handleMetaWebhook, handleRetellWebhook, type ProviderIngressEnv } from "../../src/receptionist/provider-ingress";

const env: ProviderIngressEnv = {
  SUPABASE_URL: "https://vellara-test.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-service-role-secret",
  RETELL_WEBHOOK_API_KEY: "retell-webhook-secret",
  META_APP_SECRET: "meta-app-secret",
  META_VERIFY_TOKEN: "vellara-meta-verify-token",
};

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

describe("provider webhook ingress", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects Retell requests with invalid signatures before persistence", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await handleRetellWebhook(
      new Request("https://api.example.test/v1/webhooks/retell", {
        method: "POST",
        headers: { "X-Retell-Signature": "v=1796300000000,d=" + "0".repeat(64) },
        body: JSON.stringify({ event: "call_started", call: { call_id: "call_1", agent_id: "agent_1" } }),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("verifies Retell signature and persists only normalized data through the trusted RPC", async () => {
    const rawBody = JSON.stringify({
      event: "call_ended",
      call: {
        call_id: "call_123",
        agent_id: "agent_456",
        direction: "inbound",
        from_number: "+233241234567",
        start_timestamp: 1796300000000,
      },
    });
    const timestamp = String(Date.now());
    const digest = await sign(env.RETELL_WEBHOOK_API_KEY!, rawBody + timestamp);
    const upstream = vi.fn(async () => new Response(JSON.stringify({ result: "accepted", event_id: "event-1" }), { status: 200 }));
    vi.stubGlobal("fetch", upstream);

    const response = await handleRetellWebhook(
      new Request("https://api.example.test/v1/webhooks/retell", {
        method: "POST",
        headers: { "X-Retell-Signature": "v=" + timestamp + ",d=" + digest },
        body: rawBody,
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "accepted" });
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://vellara-test.supabase.co/rest/v1/rpc/ingest_receptionist_provider_event");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer " + env.SUPABASE_SERVICE_ROLE_KEY);
    const rpcBody = JSON.parse(String(init.body));
    expect(rpcBody.p_provider).toBe("retell");
    expect(rpcBody.p_provider_connection_id).toBe("agent_456");
    expect(rpcBody.p_provider_event_id).toBe("call_123:call_ended");
    expect(rpcBody.p_normalized_payload).not.toHaveProperty("organizationId");
    expect(rpcBody.p_raw_payload_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(String(init.body)).not.toContain("from_number");
  });

  it("completes Meta's GET subscription challenge only for the configured verify token", async () => {
    const accepted = await handleMetaWebhook(
      new Request("https://api.example.test/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=vellara-meta-verify-token&hub.challenge=challenge-123"),
      env,
    );
    expect(accepted.status).toBe(200);
    expect(await accepted.text()).toBe("challenge-123");

    const rejected = await handleMetaWebhook(
      new Request("https://api.example.test/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123"),
      env,
    );
    expect(rejected.status).toBe(403);
  });

  it("verifies Meta signatures before forwarding normalized messages", async () => {
    const rawBody = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{
        changes: [{
          field: "messages",
          value: {
            metadata: { phone_number_id: "meta-phone-123" },
            messages: [{
              from: "233241234567",
              id: "wamid.123",
              timestamp: "1796300000",
              type: "text",
              text: { body: "Hello" },
            }],
          },
        }],
      }],
    });
    const digest = await sign(env.META_APP_SECRET!, rawBody);
    const upstream = vi.fn(async () => new Response(JSON.stringify({ result: "accepted" }), { status: 200 }));
    vi.stubGlobal("fetch", upstream);

    const response = await handleMetaWebhook(
      new Request("https://api.example.test/v1/webhooks/meta", {
        method: "POST",
        headers: { "X-Hub-Signature-256": "sha256=" + digest },
        body: rawBody,
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "accepted", received: 1, results: ["accepted"] });
    expect(upstream).toHaveBeenCalledOnce();
    const [, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    const rpcBody = JSON.parse(String(init.body));
    expect(rpcBody.p_provider).toBe("meta");
    expect(rpcBody.p_provider_connection_id).toBe("meta-phone-123");
    expect(rpcBody.p_provider_event_id).toBe("wamid.123");
    expect(rpcBody.p_normalized_payload.content).toEqual({ kind: "text", text: "Hello" });
  });

  it("returns a retryable server error when durable persistence is unavailable", async () => {
    const rawBody = JSON.stringify({
      event: "call_started",
      call: { call_id: "call_123", agent_id: "agent_456", start_timestamp: Date.now() },
    });
    const timestamp = String(Date.now());
    const digest = await sign(env.RETELL_WEBHOOK_API_KEY!, rawBody + timestamp);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));

    const response = await handleRetellWebhook(
      new Request("https://api.example.test/v1/webhooks/retell", {
        method: "POST",
        headers: { "X-Retell-Signature": "v=" + timestamp + ",d=" + digest },
        body: rawBody,
      }),
      env,
    );
    expect(response.status).toBe(503);
  });
});
