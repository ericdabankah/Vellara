import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("VELLARA API foundation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("serves a public liveness endpoint", async () => {
    const response = await exports.default.fetch(new Request("https://api.example.test/health"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", service: "vellara-api", version: "v1" });
  });

  it("rejects unapproved browser origins", async () => {
    const response = await exports.default.fetch(new Request("https://api.example.test/health", { headers: { Origin: "https://attacker.example" } }));
    expect(response.status).toBe(403);
  });

  it("requires a bearer token for identity", async () => {
    const response = await exports.default.fetch(new Request("https://api.example.test/v1/me"));
    expect(response.status).toBe(401);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("UNAUTHORIZED");
  });

  it("validates the bearer token against Supabase Auth", async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify({ id: "user-123", email: "owner@example.test" }), { status: 200 }));
    vi.stubGlobal("fetch", upstream);
    const response = await exports.default.fetch(
      new Request("https://api.example.test/v1/me", { headers: { Authorization: "Bearer test-token" } }),
      {
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
        WEB_ORIGINS: "https://desk.example.test",
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: "user-123", email: "owner@example.test", phone: null } });
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://project.supabase.co/auth/v1/user");
    expect(new Headers(init.headers).get("apikey")).toBe("test-publishable-key");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-token");
  });
});
