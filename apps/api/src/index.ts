interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  WEB_ORIGINS: string;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const output = new Headers(JSON_HEADERS);
  new Headers(headers).forEach((value, key) => output.set(key, value));
  return new Response(JSON.stringify(data), { status, headers: output });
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

async function getAuthenticatedUser(request: Request, env: Env): Promise<Response> {
  const match = request.headers.get("Authorization")?.match(/^Bearer\s+([^\s]+)$/i);
  const token = match?.[1];
  if (!token || token.length > 8192) return json({ error: { code: "UNAUTHORIZED", message: "A valid bearer token is required." } }, 401);

  const base = validSupabaseUrl(env.SUPABASE_URL);
  if (!base || !env.SUPABASE_PUBLISHABLE_KEY) {
    return json({ error: { code: "INTERNAL_ERROR", message: "Identity service is not configured." } }, 500);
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
    return json({ error: { code: "UPSTREAM_ERROR", message: "Identity verification is temporarily unavailable." } }, 502);
  }

  if (response.status === 401 || response.status === 403) {
    return json({ error: { code: "UNAUTHORIZED", message: "Your session is invalid or has expired." } }, 401);
  }
  if (!response.ok) return json({ error: { code: "UPSTREAM_ERROR", message: "Identity verification failed." } }, 502);

  const user = await response.json() as { id?: unknown; email?: unknown; phone?: unknown };
  if (typeof user.id !== "string" || !user.id) {
    return json({ error: { code: "UPSTREAM_ERROR", message: "Identity service returned an invalid user." } }, 502);
  }
  return json({ data: { id: user.id, email: typeof user.email === "string" ? user.email : null, phone: typeof user.phone === "string" ? user.phone : null } });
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
    } else if (url.pathname === "/v1/me" && request.method === "GET") {
      response = await getAuthenticatedUser(request, env);
    } else {
      response = json({ error: { code: "NOT_FOUND", message: "Route not found.", request_id: requestId } }, 404);
    }

    const headers = new Headers(response.headers);
    cors.forEach((value, key) => headers.set(key, value));
    headers.set("x-request-id", requestId);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
