import { handleMetaWebhook, handleRetellWebhook } from "./receptionist/provider-ingress";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  WEB_ORIGINS: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RETELL_WEBHOOK_API_KEY?: string;
  META_APP_SECRET?: string;
  META_VERIFY_TOKEN?: string;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

type ReadRoute = {
  table: string;
  select: string;
  filter: string;
  order: string;
};

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const output = new Headers(JSON_HEADERS);
  new Headers(headers).forEach((value, key) => output.set(key, value));
  return new Response(JSON.stringify(data), { status, headers: output });
}

function error(code: string, message: string, status: number): Response {
  return json({ error: { code, message } }, status);
}

function corsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers({
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, x-request-id",
    "access-control-max-age": "600",
    vary: "Origin",
  });
  const origin = request.headers.get("Origin");
  const allowed = new Set((env.WEB_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean));
  if (origin && allowed.has(origin)) headers.set("access-control-allow-origin", origin);
  return headers;
}

function validSupabaseUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

function bearerToken(request: Request): string | null {
  const match = request.headers.get("Authorization")?.match(/^Bearer\s+([^\s]+)$/i);
  const token = match?.[1];
  return token && token.length <= 8192 ? token : null;
}

async function getAuthenticatedUser(request: Request, env: Env): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return error("UNAUTHORIZED", "A valid bearer token is required.", 401);

  const base = validSupabaseUrl(env.SUPABASE_URL);
  if (!base || !env.SUPABASE_PUBLISHABLE_KEY) {
    return error("INTERNAL_ERROR", "Identity service is not configured.", 500);
  }

  let response: Response;
  try {
    response = await fetch(new URL("/auth/v1/user", base), {
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        authorization: "Bearer " + token,
        accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return error("UPSTREAM_ERROR", "Identity verification is temporarily unavailable.", 502);
  }

  if (response.status === 401 || response.status === 403) {
    return error("UNAUTHORIZED", "Your session is invalid or has expired.", 401);
  }
  if (!response.ok) return error("UPSTREAM_ERROR", "Identity verification failed.", 502);

  const user = await response.json() as { id?: unknown; email?: unknown; phone?: unknown };
  if (typeof user.id !== "string" || !user.id) {
    return error("UPSTREAM_ERROR", "Identity service returned an invalid user.", 502);
  }
  return json({
    data: {
      id: user.id,
      email: typeof user.email === "string" ? user.email : null,
      phone: typeof user.phone === "string" ? user.phone : null,
    },
  });
}

function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function resolveReadRoute(pathname: string): ReadRoute | null | "bad_request" {
  if (pathname === "/v1/organizations") {
    return {
      table: "organizations",
      select: "id,name,status,created_at",
      filter: "",
      order: "created_at.asc",
    };
  }

  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 4 && parts[0] === "v1" && parts[1] === "organizations" && parts[3] === "profile") {
    if (!isUuid(parts[2])) return "bad_request";
    return {
      table: "business_profiles",
      select: "organization_id,business_type,display_name,legal_name,description,contact_email,contact_phone_e164,website_url,country_code,timezone,currency,address_line_1,address_line_2,city,region,postal_code,created_at,updated_at",
      filter: "organization_id=eq." + parts[2],
      order: "created_at.asc",
    };
  }

  if (parts.length === 4 && parts[0] === "v1" && parts[1] === "organizations" && parts[3] === "properties") {
    if (!isUuid(parts[2])) return "bad_request";
    return {
      table: "properties",
      select: "id,organization_id,vertical,name,slug,description,status,address_line_1,address_line_2,city,region,postal_code,country_code,timezone_override,currency_override,created_at,updated_at,property_type,listing_type,nightly_price_minor,guest_capacity,bedrooms,bathrooms,size_sqm,amenities,is_available",
      filter: "organization_id=eq." + parts[2],
      order: "created_at.desc",
    };
  }

  if (parts.length === 4 && parts[0] === "v1" && parts[1] === "properties" && parts[3] === "rooms") {
    if (!isUuid(parts[2])) return "bad_request";
    return {
      table: "rooms",
      select: "id,organization_id,property_id,room_type_id,room_number,room_type,floor_label,capacity,status,nightly_rate_minor,currency,created_at,updated_at",
      filter: "property_id=eq." + parts[2],
      order: "room_number.asc",
    };
  }

  if (parts.length === 4 && parts[0] === "v1" && parts[1] === "organizations" && parts[3] === "guests") {
    if (!isUuid(parts[2])) return "bad_request";
    return {
      table: "guests",
      select: "id,organization_id,full_name,phone_e164,email,source,last_seen_at,created_at,updated_at,guest_code",
      filter: "organization_id=eq." + parts[2],
      order: "created_at.desc",
    };
  }

  if (parts.length === 4 && parts[0] === "v1" && parts[1] === "properties" && parts[3] === "reservations") {
    if (!isUuid(parts[2])) return "bad_request";
    return {
      table: "reservations",
      select: "id,organization_id,property_id,guest_id,room_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,total_amount_minor,currency,special_requests,created_by,created_at,updated_at,discount_amount_minor,discount_reason",
      filter: "property_id=eq." + parts[2],
      order: "arrival_date.desc",
    };
  }

  return null;
}

async function readSupabaseRows(request: Request, env: Env, route: ReadRoute): Promise<Response> {
  const token = bearerToken(request);
  const base = validSupabaseUrl(env.SUPABASE_URL);
  if (!token) return error("UNAUTHORIZED", "A valid bearer token is required.", 401);
  if (!base || !env.SUPABASE_PUBLISHABLE_KEY) return error("INTERNAL_ERROR", "Database service is not configured.", 500);

  const url = new URL("/rest/v1/" + route.table, base);
  url.searchParams.set("select", route.select);
  if (route.filter) {
    const [column, value] = route.filter.split("=");
    url.searchParams.set(column, value);
  }
  url.searchParams.set("order", route.order);

  const requestedLimit = Number(new URL(request.url).searchParams.get("limit") ?? "50");
  const requestedOffset = Number(new URL(request.url).searchParams.get("offset") ?? "0");
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
    return error("VALIDATION_ERROR", "limit must be an integer between 1 and 100.", 400);
  }
  if (!Number.isInteger(requestedOffset) || requestedOffset < 0 || requestedOffset > 100000) {
    return error("VALIDATION_ERROR", "offset must be an integer between 0 and 100000.", 400);
  }

  try {
    const upstream = await fetch(url, {
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        authorization: "Bearer " + token,
        accept: "application/json",
        "range-unit": "items",
        range: requestedOffset + "-" + (requestedOffset + requestedLimit - 1),
        prefer: "count=exact",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });

    if (upstream.status === 401 || upstream.status === 403) {
      return error("FORBIDDEN", "You do not have access to this resource.", 403);
    }
    if (!upstream.ok) {
      return error("UPSTREAM_ERROR", "The requested records could not be loaded.", 502);
    }

    const data: unknown = await upstream.json();
    const contentRange = upstream.headers.get("content-range");
    const totalMatch = contentRange?.match(/\/(\d+)$/);
    const total = totalMatch ? Number(totalMatch[1]) : null;
    return json({
      data,
      pagination: {
        limit: requestedLimit,
        offset: requestedOffset,
        total,
        has_more: total === null ? null : requestedOffset + requestedLimit < total,
      },
    });
  } catch {
    return error("UPSTREAM_ERROR", "The database service is temporarily unavailable.", 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = crypto.randomUUID();
    const cors = corsHeaders(request, env);
    const origin = request.headers.get("Origin");
    if (origin && !cors.has("access-control-allow-origin")) {
      return json({ error: { code: "FORBIDDEN", message: "This browser origin is not allowed.", request_id: requestId } }, 403, { "x-request-id": requestId, vary: "Origin" });
    }
    if (request.method === "OPTIONS") {
      const preflightHeaders = new Headers(cors);
      preflightHeaders.set("x-request-id", requestId);
      return new Response(null, { status: 204, headers: preflightHeaders });
    }

    const url = new URL(request.url);
    let response: Response;
    if (url.pathname === "/health" && request.method === "GET") {
      response = json({ status: "ok", service: "vellara-api", version: "v1" });
    } else if (url.pathname === "/v1/webhooks/retell") {
      response = await handleRetellWebhook(request, env);
    } else if (url.pathname === "/v1/webhooks/meta") {
      response = await handleMetaWebhook(request, env);
    } else if (url.pathname === "/v1/me" && request.method === "GET") {
      response = await getAuthenticatedUser(request, env);
    } else if (request.method === "GET") {
      const route = resolveReadRoute(url.pathname);
      if (route === "bad_request") {
        response = error("VALIDATION_ERROR", "A valid resource ID is required.", 400);
      } else if (!route) {
        response = error("NOT_FOUND", "Route not found.", 404);
      } else {
        const identity = await getAuthenticatedUser(request, env);
        response = identity.status === 200 ? await readSupabaseRows(request, env, route) : identity;
      }
    } else {
      response = error("METHOD_NOT_ALLOWED", "Only GET and OPTIONS are supported.", 405);
    }

    const headers = new Headers(response.headers);
    cors.forEach((value, key) => headers.set(key, value));
    headers.set("x-request-id", requestId);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
