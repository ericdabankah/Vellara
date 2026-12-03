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
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: "user-123", email: "owner@example.test", phone: null } });
    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://vellara-test.supabase.co/auth/v1/user");
    expect(new Headers(init.headers).get("apikey")).toBe("test-publishable-key");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-token");
  });

  it("reads organizations using the caller JWT and RLS", async () => {
    const upstream = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-123" }), { status: 200 });
      }
      return new Response(JSON.stringify([{ id: "org-123", name: "Test Hotel", status: "active" }]), {
        status: 200,
        headers: { "content-range": "0-0/1" },
      });
    });
    vi.stubGlobal("fetch", upstream);

    const response = await exports.default.fetch(new Request("https://api.example.test/v1/organizations?limit=10", {
      headers: { Authorization: "Bearer user-jwt" },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: [{ id: "org-123", name: "Test Hotel", status: "active" }],
      pagination: { limit: 10, offset: 0, total: 1, has_more: false },
    });
    expect(upstream).toHaveBeenCalledTimes(2);

    const [authUrl, authInit] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(authUrl)).toBe("https://vellara-test.supabase.co/auth/v1/user");
    expect(new Headers(authInit.headers).get("authorization")).toBe("Bearer user-jwt");

    const [dataUrl, dataInit] = upstream.mock.calls[1] as unknown as [URL, RequestInit];
    expect(String(dataUrl)).toContain("/rest/v1/organizations?");
    expect(dataUrl.searchParams.get("select")).toBe("id,name,status,created_at");
    expect(new Headers(dataInit.headers).get("authorization")).toBe("Bearer user-jwt");
    expect(new Headers(dataInit.headers).get("range")).toBe("0-9");
    expect(new Headers(dataInit.headers).get("apikey")).toBe("test-publishable-key");
  });

  it("rejects malformed resource IDs before querying Supabase", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await exports.default.fetch(new Request("https://api.example.test/v1/organizations/not-a-uuid/properties", {
      headers: { Authorization: "Bearer user-jwt" },
    }));
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["/v1/organizations/11111111-1111-4111-8111-111111111111/profile", "business_profiles", "organization_id", "11111111-1111-4111-8111-111111111111"],
    ["/v1/organizations/11111111-1111-4111-8111-111111111111/properties", "properties", "organization_id", "11111111-1111-4111-8111-111111111111"],
    ["/v1/organizations/11111111-1111-4111-8111-111111111111/guests", "guests", "organization_id", "11111111-1111-4111-8111-111111111111"],
    ["/v1/properties/22222222-2222-4222-8222-222222222222/rooms", "rooms", "property_id", "22222222-2222-4222-8222-222222222222"],
    ["/v1/properties/22222222-2222-4222-8222-222222222222/reservations", "reservations", "property_id", "22222222-2222-4222-8222-222222222222"],
  ])("uses the fixed RLS-scoped query for %s", async (path, table, filterColumn, filterId) => {
    const upstream = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-123" }), { status: 200 });
      }
      return new Response("[]", { status: 200, headers: { "content-range": "0-0/0" } });
    });
    vi.stubGlobal("fetch", upstream);

    const response = await exports.default.fetch(new Request("https://api.example.test" + path, {
      headers: { Authorization: "Bearer user-jwt" },
    }));

    expect(response.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
    const [dataUrl, dataInit] = upstream.mock.calls[1] as unknown as [URL, RequestInit];
    expect(String(dataUrl)).toContain("/rest/v1/" + table + "?");
    expect(dataUrl.searchParams.get(filterColumn as string)).toBe("eq." + filterId);
    expect(new Headers(dataInit.headers).get("authorization")).toBe("Bearer user-jwt");
  });

  it("bounds pagination parameters", async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify({ id: "user-123" }), { status: 200 }));
    vi.stubGlobal("fetch", upstream);
    const response = await exports.default.fetch(new Request("https://api.example.test/v1/organizations?limit=500", {
      headers: { Authorization: "Bearer user-jwt" },
    }));
    expect(response.status).toBe(400);
    expect(upstream).toHaveBeenCalledOnce();
  });
});
