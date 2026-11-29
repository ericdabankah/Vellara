import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("VELLARA API edge behavior", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("exposes a public liveness response without requiring a Supabase session", async () => {
    const response = await exports.default.fetch(new Request("https://api.example.test/health"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      status: "ok",
      service: "vellara-api",
      version: "v1",
    });
  });

  it("allows only the exact configured browser origin", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/health", {
        headers: { Origin: "http://localhost:5173" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(response.headers.get("vary")).toContain("Origin");
  });

  it("rejects an unapproved browser origin before route handling", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/health", {
        headers: { Origin: "https://attacker.example" },
      }),
    );

    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    const payload = await response.json() as { error?: { code?: string } };
    expect(payload.error?.code).toBe("FORBIDDEN");
  });

  it("rejects protected routes without a bearer token using a stable error envelope", async () => {
    const response = await exports.default.fetch(new Request("https://api.example.test/v1/me"));

    expect(response.status).toBe(401);
    expect(response.headers.get("x-request-id")).toBeTruthy();
    const payload = await response.json() as { error?: { code?: string; request_id?: string } };
    expect(payload.error?.code).toBe("UNAUTHORIZED");
    expect(payload.error?.request_id).toBe(response.headers.get("x-request-id"));
  });

  it("exposes the Paystack webhook without bearer authentication but rejects unsigned events", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/webhooks/paystack", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event: "charge.success", data: { reference: "fake-ref", id: 123 } }),
      }),
    );

    expect(response.status).toBe(401);
    const payload = await response.json() as { error?: { code?: string } };
    expect(payload.error?.code).toBe("UNAUTHORIZED");
  });

  it("rejects a malformed Paystack legacy signature", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/webhooks/paystack", {
        method: "POST",
        headers: { "content-type": "application/json", "x-paystack-signature": "not-a-signature" },
        body: JSON.stringify({ event: "charge.success", data: { reference: "fake-ref", id: 123 } }),
      }),
    );

    expect(response.status).toBe(401);
  });

  it("verifies successful Paystack returns and applies the exact provider transaction ID", async () => {
    const reference = "vrl-0123456789abcdef0123456789abcdef";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockedFetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes("/rpc/owner_desk_paystack_payment_context")) {
        return new Response(JSON.stringify({
          id: "payment-id",
          organization_id: "organization-id",
          property_id: "property-id",
          reservation_id: "reservation-id",
          reference,
          amount_minor: 125000,
          currency: "GHS",
          status: "pending",
        }), { status: 200 });
      }
      if (url === "https://api.paystack.co/transaction/verify/" + reference) {
        return new Response(
          '{"status":true,"data":{"id":9223372036854775807,"status":"success","reference":"' + reference + '","amount":125000,"currency":"GHS","paid_at":"2026-11-29T12:00:00.000Z","channel":"card"}}',
          { status: 200 },
        );
      }
      if (url.includes("/rpc/owner_desk_apply_paystack_reservation_payment")) {
        return new Response(JSON.stringify({
          reservation_confirmed: true,
          fulfillment_status: "applied",
        }), { status: 200 });
      }
      throw new Error("Unexpected mocked fetch: " + url);
    });
    vi.stubGlobal("fetch", mockedFetch);

    const env = {
      SUPABASE_URL: "https://test-project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      PAYSTACK_SECRET_KEY: "sk_test_vellara",
      WEB_ORIGINS: "http://localhost:5173",
    } as Parameters<typeof exports.default.fetch>[1];
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/payments/verify?reference=" + reference),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verified: true,
      payment_status: "success",
      reservation_confirmed: true,
      fulfillment_status: "applied",
    });
    expect(calls).toHaveLength(3);
    expect(calls[1].init?.headers).toMatchObject({
      authorization: "Bearer sk_test_vellara",
    });
    const applyArgs = JSON.parse(String(calls[2].init?.body)) as {
      p_transaction_id?: string;
      p_amount_minor?: number;
      p_currency?: string;
    };
    expect(applyArgs).toMatchObject({
      p_transaction_id: "9223372036854775807",
      p_amount_minor: 125000,
      p_currency: "GHS",
    });
  });

  it("records only provider-verified failed or abandoned checkout attempts as retryable", async () => {
    const reference = "vrl-abcdef0123456789abcdef0123456789";
    const calls: string[] = [];
    const mockedFetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/rpc/owner_desk_paystack_payment_context")) {
        return new Response(JSON.stringify({ id: "payment-id", reference }), { status: 200 });
      }
      if (url === "https://api.paystack.co/transaction/verify/" + reference) {
        return new Response(JSON.stringify({
          status: true,
          data: { id: 321, status: "failed", reference, amount: 125000, currency: "GHS" },
        }), { status: 200 });
      }
      if (url.includes("/rpc/owner_desk_resolve_paystack_reservation_payment")) {
        const args = JSON.parse(String(init?.body)) as { p_provider_status?: string };
        expect(args.p_provider_status).toBe("failed");
        return new Response(JSON.stringify({
          status: "failed",
          fulfillment_status: "not_applicable",
          retry_allowed: true,
        }), { status: 200 });
      }
      throw new Error("Unexpected mocked fetch: " + url);
    });
    vi.stubGlobal("fetch", mockedFetch);

    const env = {
      SUPABASE_URL: "https://test-project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      PAYSTACK_SECRET_KEY: "sk_test_vellara",
    } as Parameters<typeof exports.default.fetch>[1];
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/payments/verify?reference=" + reference),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verified: true,
      payment_status: "failed",
      retry_allowed: true,
      reservation_confirmed: false,
    });
    expect(calls).toHaveLength(3);
  });

  it("does not mutate payment records while Paystack still reports an ongoing transaction", async () => {
    const reference = "vrl-0123456789abcdef0123456789abcdef";
    const calls: string[] = [];
    const mockedFetch = vi.fn(async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/rpc/owner_desk_paystack_payment_context")) {
        return new Response(JSON.stringify({ id: "payment-id", reference }), { status: 200 });
      }
      if (url === "https://api.paystack.co/transaction/verify/" + reference) {
        return new Response(JSON.stringify({
          status: true,
          data: { id: 321, status: "ongoing", reference, amount: 125000, currency: "GHS" },
        }), { status: 200 });
      }
      throw new Error("Unexpected mocked fetch: " + url);
    });
    vi.stubGlobal("fetch", mockedFetch);

    const env = {
      SUPABASE_URL: "https://test-project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      PAYSTACK_SECRET_KEY: "sk_test_vellara",
    } as Parameters<typeof exports.default.fetch>[1];
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/payments/verify?reference=" + reference),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verified: true,
      payment_status: "ongoing",
      reservation_confirmed: false,
    });
    expect(calls).toHaveLength(2);
    expect(calls.some((url) => url.includes("/rpc/owner_desk_apply_paystack_reservation_payment"))).toBe(false);
    expect(calls.some((url) => url.includes("/rpc/owner_desk_resolve_paystack_reservation_payment"))).toBe(false);
  });

  it("rejects malformed public payment references before contacting Paystack", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/payments/verify?reference=not-a-reference"),
    );

    expect(response.status).toBe(400);
    const payload = await response.json() as { error?: { code?: string } };
    expect(payload.error?.code).toBe("VALIDATION_ERROR");
  });

  it("rejects unsupported methods with a stable method error", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/me", { method: "DELETE" }),
    );

    expect(response.status).toBe(405);
    const payload = await response.json() as { error?: { code?: string } };
    expect(payload.error?.code).toBe("METHOD_NOT_ALLOWED");
  });

  it("answers an allowed CORS preflight without attempting authentication", async () => {
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/organizations", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });
});
