import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("VELLARA API edge behavior", () => {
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
