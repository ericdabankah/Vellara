type AuthenticatedUser = {
  id: string;
  email?: string;
  phone?: string;
};

type ApiErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "METHOD_NOT_ALLOWED"
  | "CONFLICT"
  | "PRECONDITION_FAILED"
  | "IDEMPOTENCY_CONFLICT"
  | "UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function json(data: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  const headers = new Headers(JSON_HEADERS);
  new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return new Response(JSON.stringify(data), { status, headers });
}

function allowedOrigins(env: Env): Set<string> {
  const configuredOrigins = typeof env.WEB_ORIGINS === "string" ? env.WEB_ORIGINS : "";
  return new Set(configuredOrigins.split(",").map((value) => value.trim()).filter(Boolean));
}

function corsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, x-request-id, idempotency-key, x-expected-updated-at",
    "access-control-max-age": "600",
    vary: "Origin",
  });
  const origin = request.headers.get("Origin");
  if (origin && allowedOrigins(env).has(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

function requestId(_request: Request): string {
  // Request identity is server-generated. Caller correlation hints are never trusted as IDs.
  return crypto.randomUUID();
}

const MAX_BEARER_TOKEN_LENGTH = 8_192;
const IDENTITY_REQUEST_TIMEOUT_MS = 8_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function bearerToken(request: Request): string {
  const authorization = request.headers.get("Authorization");
  const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
  const token = match?.[1];

  if (!token || token.length > MAX_BEARER_TOKEN_LENGTH) {
    throw new ApiError(401, "UNAUTHORIZED", "A valid bearer token is required.");
  }

  return token;
}

function supabaseUrl(env: Env, path: string): string {
  let baseUrl: URL;
  try {
    baseUrl = new URL(env.SUPABASE_URL);
  } catch {
    throw new ApiError(500, "INTERNAL_ERROR", "Identity service configuration is invalid.");
  }

  const isLocalHttp =
    baseUrl.protocol === "http:" &&
    (baseUrl.hostname === "localhost" ||
      baseUrl.hostname === "127.0.0.1" ||
      baseUrl.hostname === "[::1]");

  if (
    (baseUrl.protocol !== "https:" && !isLocalHttp) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new ApiError(500, "INTERNAL_ERROR", "Identity service configuration is invalid.");
  }

  return new URL(path, baseUrl).toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function authenticate(token: string, env: Env): Promise<AuthenticatedUser> {
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!publishableKey) {
    throw new ApiError(500, "INTERNAL_ERROR", "Identity service configuration is invalid.");
  }

  const endpoint = supabaseUrl(env, "/auth/v1/user");
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      headers: {
        apikey: publishableKey,
        authorization: "Bearer " + token,
        accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(IDENTITY_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new ApiError(504, "UPSTREAM_ERROR", "Identity verification timed out.");
    }
    throw new ApiError(502, "UPSTREAM_ERROR", "Identity verification is temporarily unavailable.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new ApiError(401, "UNAUTHORIZED", "Your session is invalid or has expired.");
  }
  if (!response.ok) {
    throw new ApiError(502, "UPSTREAM_ERROR", "Identity verification is temporarily unavailable.");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(502, "UPSTREAM_ERROR", "Identity service returned an invalid response.");
  }

  if (
    !isRecord(payload) ||
    typeof payload.id !== "string" ||
    !UUID_PATTERN.test(payload.id) ||
    (payload.email !== undefined && payload.email !== null && typeof payload.email !== "string") ||
    (payload.phone !== undefined && payload.phone !== null && typeof payload.phone !== "string")
  ) {
    throw new ApiError(502, "UPSTREAM_ERROR", "Identity service returned an invalid response.");
  }

  return {
    id: payload.id,
    ...(typeof payload.email === "string" ? { email: payload.email } : {}),
    ...(typeof payload.phone === "string" ? { phone: payload.phone } : {}),
  };
}

async function supabaseUserRequest<T>(
  env: Env,
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("apikey", env.SUPABASE_PUBLISHABLE_KEY);
  headers.set("authorization", "Bearer " + token);
  headers.set("accept", "application/json");
  if (init.body) headers.set("content-type", "application/json");

  let response: Response;
  try {
    response = await fetch(supabaseUrl(env, path), { ...init, headers, redirect: "manual", signal: init.signal ?? AbortSignal.timeout(8_000) });
  } catch {
    throw new ApiError(502, "UPSTREAM_ERROR", "The data service is temporarily unavailable.");
  }

  if (response.status === 401) {
    throw new ApiError(401, "UNAUTHORIZED", "Your session is invalid or has expired.");
  }
  if (response.status === 403) {
    throw new ApiError(403, "FORBIDDEN", "You are not permitted to perform this operation.");
  }
  if (!response.ok) {
    // Inspect only the SQLSTATE/message needed for stable mapping. Never return upstream text.
    const upstream = await response.clone().json().catch(() => null) as { code?: unknown; message?: unknown } | null;
    const code = typeof upstream?.code === "string" ? upstream.code : "";
    const message = typeof upstream?.message === "string" ? upstream.message : "";
    if (response.status === 404 || code === "P0002") {
      throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
    }
    if (code === "42501") {
      throw new ApiError(403, "FORBIDDEN", "You are not permitted to perform this operation.");
    }
    if (code === "40001") {
      throw new ApiError(412, "PRECONDITION_FAILED", "This record changed. Refresh it and try again.");
    }
    if (code === "23505" && message.toLowerCase().includes("idempotency")) {
      throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key was already used for a different request.");
    }
    if (response.status === 409 || code === "23505" || code === "23503" || code === "23514") {
      throw new ApiError(409, "CONFLICT", "The requested operation conflicts with the current record state.");
    }
    if (response.status === 400 && ["22023", "22P02", "22001", "22003", "22007", "22008", "23502"].includes(code)) {
      throw new ApiError(400, "VALIDATION_ERROR", "One or more supplied fields are invalid.");
    }
    throw new ApiError(502, "UPSTREAM_ERROR", "The data service could not complete the request.");
  }
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(502, "UPSTREAM_ERROR", "The data service returned an invalid response.");
  }
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(400, "VALIDATION_ERROR", "Content-Type must be application/json.");
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 16_384) {
    throw new ApiError(413, "VALIDATION_ERROR", "Request body is too large.");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "VALIDATION_ERROR", "Request body is required.");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    totalBytes += part.value.byteLength;
    if (totalBytes > 16_384) {
      await reader.cancel();
      throw new ApiError(413, "VALIDATION_ERROR", "Request body is too large.");
    }
    chunks.push(part.value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Request body must be valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function validateCreateOrganization(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const businessType =
    typeof body.business_type === "string" ? body.business_type.trim().toLowerCase() : "";

  if (name.length < 2 || name.length > 120) {
    throw new ApiError(400, "VALIDATION_ERROR", "Business name must be between 2 and 120 characters.");
  }
  if (!["hotel", "real_estate", "other"].includes(businessType)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Business type must be hotel, real_estate, or other.");
  }

  const timezone = typeof body.timezone === "string" ? body.timezone.trim() : "Africa/Accra";
  const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "GHS";
  if (timezone.length < 1 || timezone.length > 80) {
    throw new ApiError(400, "VALIDATION_ERROR", "Timezone must be between 1 and 80 characters.");
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Currency must be a three-letter code.");
  }

  return { name, business_type: businessType, timezone, currency };
}


const UUID_PATH_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function pathUuid(value: string | undefined, field: string): string {
  if (!value || !UUID_PATH_PATTERN.test(value)) {
    throw new ApiError(400, "VALIDATION_ERROR", field + " must be a valid UUID.");
  }
  return value;
}

function idempotencyKey(request: Request): string {
  const key = request.headers.get("Idempotency-Key")?.trim();
  if (!key || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
    throw new ApiError(400, "VALIDATION_ERROR", "A valid Idempotency-Key header is required.");
  }
  return key;
}

function assertOnlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw new ApiError(400, "VALIDATION_ERROR", "Unsupported field: " + unknown + ".");
}

async function rpcCommand<T>(
  env: Env,
  token: string,
  functionName: string,
  args: Record<string, unknown>,
): Promise<T> {
  return supabaseUserRequest<T>(
    env,
    token,
    "/rest/v1/rpc/" + encodeURIComponent(functionName),
    { method: "POST", body: JSON.stringify(args) },
  );
}

async function supabaseServiceRpc<T>(
  env: Env,
  functionName: string,
  args: Record<string, unknown>,
): Promise<T> {
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) throw new ApiError(500, "INTERNAL_ERROR", "Payment verification service configuration is incomplete.");
  const endpoint = supabaseUrl(env, "/rest/v1/rpc/" + encodeURIComponent(functionName));
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        authorization: "Bearer " + serviceKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(args),
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new ApiError(503, "UPSTREAM_ERROR", "Payment records are temporarily unavailable.");
  }
  if (!response.ok) {
    throw new ApiError(503, "UPSTREAM_ERROR", "Payment records could not be updated.");
  }
  try {
    return await response.json() as T;
  } catch {
    throw new ApiError(503, "UPSTREAM_ERROR", "Payment records returned an invalid response.");
  }
}

function constantTimeHexEqual(expected: Uint8Array, suppliedHex: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(suppliedHex) || expected.length !== 64) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    const supplied = Number.parseInt(suppliedHex.slice(index * 2, index * 2 + 2), 16);
    difference |= expected[index] ^ supplied;
  }
  return difference === 0;
}

async function hmacSha512(secret: string, message: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
}

async function verifyPaystackSignature(request: Request, rawBody: Uint8Array, env: Env): Promise<boolean> {
  const currentSignature = request.headers.get("Paystack-Signature");
  const webhookSecret = env.PAYSTACK_WEBHOOK_SECRET?.trim();
  if (currentSignature && webhookSecret) {
    const fields = currentSignature.split(",").map((value) => value.trim());
    const timestampField = fields.find((value) => value.startsWith("t="));
    const timestamp = timestampField ? Number(timestampField.slice(2)) : NaN;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Number.isInteger(timestamp) && Math.abs(nowSeconds - timestamp) <= 300) {
      const message = new Uint8Array(new TextEncoder().encode(timestamp + ".").length + rawBody.length);
      const prefix = new TextEncoder().encode(timestamp + ".");
      message.set(prefix, 0);
      message.set(rawBody, prefix.length);
      const expected = await hmacSha512(webhookSecret, message);
      const candidates = fields.filter((value) => value.startsWith("v1=") || value.startsWith("v1:"));
      for (const candidate of candidates) {
        const value = candidate.slice(3);
        const signature = value.includes(":") ? value.slice(value.indexOf(":") + 1) : value;
        if (constantTimeHexEqual(expected, signature)) return true;
      }
    }
  }

  // Backward compatibility while the Paystack dashboard still emits the deprecated header.
  const legacySignature = request.headers.get("x-paystack-signature");
  const secretKey = env.PAYSTACK_SECRET_KEY?.trim();
  if (legacySignature && secretKey) {
    const expected = await hmacSha512(secretKey, rawBody);
    if (constantTimeHexEqual(expected, legacySignature.trim())) return true;
  }
  return false;
}

type PaystackVerifyResponse = {
  status?: boolean;
  data?: {
    status?: string;
    reference?: string;
    amount?: number;
    currency?: string;
    paid_at?: string | null;
    channel?: string;
  };
};

function extractPaystackTransactionId(rawResponse: string): string | null {
  const dataKey = rawResponse.indexOf('"data"');
  if (dataKey < 0) return null;
  const objectStart = rawResponse.indexOf("{", dataKey);
  if (objectStart < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectEnd = -1;
  for (let index = objectStart; index < rawResponse.length; index += 1) {
    const character = rawResponse[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) { objectEnd = index; break; }
    }
  }
  if (objectEnd < 0) return null;
  const dataObject = rawResponse.slice(objectStart, objectEnd + 1);
  const idMatch = dataObject.match(/"id"\s*:\s*(?:"([0-9]+)"|([0-9]+))/);
  return idMatch?.[1] ?? idMatch?.[2] ?? null;
}

async function handlePaystackWebhook(request: Request, env: Env): Promise<Response> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 262_144) {
    return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Webhook payload is too large." } }, 413);
  }
  const rawBody = new Uint8Array(await request.arrayBuffer());
  if (rawBody.length === 0 || rawBody.length > 262_144) {
    return json({ error: { code: "VALIDATION_ERROR", message: "Webhook payload is invalid." } }, 400);
  }
  if (!(await verifyPaystackSignature(request, rawBody, env))) {
    return json({ error: { code: "UNAUTHORIZED", message: "Webhook signature is invalid." } }, 401);
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return json({ error: { code: "VALIDATION_ERROR", message: "Webhook payload is invalid." } }, 400);
  }
  if (!isRecord(event) || event.event !== "charge.success" || !isRecord(event.data)) {
    return json({ received: true, ignored: true });
  }

  const reference = typeof event.data.reference === "string" ? event.data.reference : "";
  if (!/^[A-Za-z0-9.=-]{8,100}$/.test(reference)) {
    return json({ error: { code: "VALIDATION_ERROR", message: "Webhook transaction reference is invalid." } }, 400);
  }

  const secretKey = env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    return json({ error: { code: "INTERNAL_ERROR", message: "Payment verification is not configured." } }, 503);
  }

  try {
    const context = await supabaseServiceRpc<{
      id: string;
      organization_id: string;
      property_id: string;
      reservation_id: string;
      reference: string;
      amount_minor: number;
      currency: string;
      status: string;
    } | null>(env, "owner_desk_paystack_payment_context", { p_reference: reference });

    if (!context) return json({ received: true, ignored: true });

    const verifyResponse = await fetch(
      "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
      {
        method: "GET",
        headers: { authorization: "Bearer " + secretKey, accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!verifyResponse.ok) {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack verification is temporarily unavailable." } }, 503);
    }
    const verifyBody = await verifyResponse.text();
    let verified: PaystackVerifyResponse;
    try { verified = JSON.parse(verifyBody) as PaystackVerifyResponse; }
    catch { return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack returned an invalid verification response." } }, 503); }
    const data = verified.data;
    const verifiedTransactionId = extractPaystackTransactionId(verifyBody);
    if (verified.status !== true || !data || data.status !== "success" ||
        data.reference !== reference || !verifiedTransactionId ||
        !Number.isSafeInteger(data.amount) ||
        typeof data.currency !== "string" || !/^[A-Z]{3}$/.test(data.currency)) {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack has not returned a verifiable successful transaction." } }, 503);
    }

    const paidAt = typeof data.paid_at === "string" && Number.isFinite(Date.parse(data.paid_at))
      ? new Date(data.paid_at).toISOString()
      : null;
    const safePayload = {
      event: "charge.success",
      transaction_id: verifiedTransactionId,
      reference,
      amount: data.amount,
      currency: data.currency,
      status: data.status,
      paid_at: paidAt,
      channel: typeof data.channel === "string" ? data.channel.slice(0, 40) : null,
    };
    const applied = await supabaseServiceRpc<Record<string, unknown>>(
      env,
      "owner_desk_apply_paystack_reservation_payment",
      {
        p_event_key: "charge.success:" + reference,
        p_reference: reference,
        p_transaction_id: verifiedTransactionId,
        p_amount_minor: data.amount,
        p_currency: data.currency,
        p_paid_at: paidAt,
        p_event_payload: safePayload,
      },
    );
    return json({ received: true, ...applied });
  } catch (error) {
    console.error(JSON.stringify({
      message: "Paystack reservation webhook processing failed",
      error: error instanceof Error ? error.message : "unknown",
    }));
    return json({ error: { code: "UPSTREAM_ERROR", message: "Payment event could not be processed yet." } }, 503);
  }
}


async function verifyPaystackReference(reference: string, env: Env): Promise<Response> {
  if (!/^vrl-[A-Za-z0-9.=-]{32,96}$/.test(reference)) {
    return json({ error: { code: "VALIDATION_ERROR", message: "Payment reference is invalid." } }, 400);
  }
  const secretKey = env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    return json({ error: { code: "UPSTREAM_ERROR", message: "Payment verification is not configured." } }, 503);
  }

  try {
    const context = await supabaseServiceRpc<{
      id: string;
      organization_id: string;
      property_id: string;
      reservation_id: string;
      reference: string;
      amount_minor: number;
      currency: string;
      status: string;
    } | null>(env, "owner_desk_paystack_payment_context", { p_reference: reference });
    if (!context) return json({ error: { code: "NOT_FOUND", message: "Payment reference was not found." } }, 404);

    const response = await fetch(
      "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
      {
        method: "GET",
        headers: { authorization: "Bearer " + secretKey, accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack verification is temporarily unavailable." } }, 503);
    }
    const raw = await response.text();
    let verified: PaystackVerifyResponse;
    try { verified = JSON.parse(raw) as PaystackVerifyResponse; }
    catch {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack returned an invalid verification response." } }, 503);
    }
    const data = verified.data;
    if (verified.status !== true || !data || data.reference !== reference || typeof data.status !== "string") {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack has not returned a verifiable transaction." } }, 503);
    }

    if (data.status === "failed" || data.status === "abandoned") {
      const resolved = await supabaseServiceRpc<Record<string, unknown>>(
        env,
        "owner_desk_resolve_paystack_reservation_payment",
        {
          p_reference: reference,
          p_provider_status: data.status,
          p_event_key: "verify." + data.status + ":" + reference,
          p_event_payload: {
            event: "transaction.verify",
            reference,
            status: data.status,
            source: "customer_return_verification",
          },
        },
      );
      const resolvedStatus = typeof resolved.status === "string" ? resolved.status : data.status;
      return json({
        verified: true,
        payment_status: resolvedStatus,
        reservation_confirmed: resolved.fulfillment_status === "applied",
        review_required: resolved.fulfillment_status === "review_required",
        retry_allowed: resolved.retry_allowed === true,
        message: resolved.retry_allowed === true
          ? "Paystack verified this attempt as terminal. Property staff can now issue a fresh checkout link."
          : "The provider has not resolved this payment as a retryable terminal attempt.",
      });
    }

    if (data.status !== "success") {
      return json({
        verified: true,
        payment_status: data.status,
        reservation_confirmed: false,
        message: "The provider has not verified a successful payment. Do not submit another payment until the status is resolved.",
      });
    }

    const transactionId = extractPaystackTransactionId(raw);
    if (!transactionId || !Number.isSafeInteger(data.amount) ||
        typeof data.currency !== "string" || !/^[A-Z]{3}$/.test(data.currency)) {
      return json({ error: { code: "UPSTREAM_ERROR", message: "Paystack returned incomplete successful transaction details." } }, 503);
    }
    const paidAt = typeof data.paid_at === "string" && Number.isFinite(Date.parse(data.paid_at))
      ? new Date(data.paid_at).toISOString()
      : null;
    const applied = await supabaseServiceRpc<Record<string, unknown>>(
      env,
      "owner_desk_apply_paystack_reservation_payment",
      {
        p_event_key: "charge.success:" + reference,
        p_reference: reference,
        p_transaction_id: transactionId,
        p_amount_minor: data.amount,
        p_currency: data.currency,
        p_paid_at: paidAt,
        p_event_payload: {
          event: "charge.success",
          transaction_id: transactionId,
          reference,
          amount: data.amount,
          currency: data.currency,
          status: data.status,
          paid_at: paidAt,
          channel: typeof data.channel === "string" ? data.channel.slice(0, 40) : null,
          source: "customer_return_verification",
        },
      },
    );
    return json({
      verified: true,
      payment_status: "success",
      reservation_confirmed: applied.reservation_confirmed === true || applied.fulfillment_status === "applied",
      review_required: applied.review_required === true || applied.fulfillment_status === "review_required",
      ...applied,
    });
  } catch (error) {
    console.error(JSON.stringify({
      message: "Paystack return verification failed",
      error: error instanceof Error ? error.message : "unknown",
    }));
    return json({ error: { code: "UPSTREAM_ERROR", message: "Payment verification could not be completed yet." } }, 503);
  }
}

function validateGuestPayload(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  assertOnlyKeys(body, ["full_name", "phone_e164", "email", "notes", "tags"]);
  if (!partial && typeof body.full_name !== "string") {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest name is required.");
  }
  if (body.full_name !== undefined && (typeof body.full_name !== "string" || body.full_name.trim().length < 2 || body.full_name.trim().length > 160)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest name must contain between 2 and 160 characters.");
  }
  if (body.phone_e164 !== undefined && body.phone_e164 !== null && body.phone_e164 !== "" &&
      (typeof body.phone_e164 !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(body.phone_e164.trim()))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest phone must use E.164 format.");
  }
  if (body.email !== undefined && body.email !== null && body.email !== "" &&
      (typeof body.email !== "string" || body.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest email address is invalid.");
  }
  if (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.length > 4000)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest notes are too long.");
  }
  if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.length > 30 ||
      body.tags.some((tag) => typeof tag !== "string" || tag.length > 80))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest tags must be an array of at most 30 short strings.");
  }
  if (partial && Object.keys(body).length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "At least one guest field is required.");
  }
  return body;
}

function validateBusinessProfile(body: Record<string, unknown>): Record<string, unknown> {
  const allowed = [
    "display_name", "legal_name", "description", "contact_email", "contact_phone_e164",
    "website_url", "country_code", "timezone", "currency", "address_line_1",
    "address_line_2", "city", "region", "postal_code",
  ] as const;
  assertOnlyKeys(body, allowed);
  if (Object.keys(body).length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "At least one business profile field is required.");
  }
  for (const [key, value] of Object.entries(body)) {
    if (value !== null && typeof value !== "string") {
      throw new ApiError(400, "VALIDATION_ERROR", key + " must be a string or null.");
    }
  }
  if (typeof body.display_name === "string" && (body.display_name.trim().length < 2 || body.display_name.trim().length > 120)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Business display name must contain between 2 and 120 characters.");
  }
  if (typeof body.contact_phone_e164 === "string" && body.contact_phone_e164 !== "" && !/^\+[1-9][0-9]{7,14}$/.test(body.contact_phone_e164.trim())) {
    throw new ApiError(400, "VALIDATION_ERROR", "Business phone must use E.164 format.");
  }
  if (typeof body.contact_email === "string" && body.contact_email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.contact_email.trim())) {
    throw new ApiError(400, "VALIDATION_ERROR", "Business email address is invalid.");
  }
  if (typeof body.country_code === "string" && !/^[A-Za-z]{2}$/.test(body.country_code.trim())) {
    throw new ApiError(400, "VALIDATION_ERROR", "Country code must contain two letters.");
  }
  if (typeof body.currency === "string" && !/^[A-Za-z]{3}$/.test(body.currency.trim())) {
    throw new ApiError(400, "VALIDATION_ERROR", "Currency must contain three letters.");
  }
  return body;
}

function validatePropertyFields(body: Record<string, unknown>): Record<string, unknown> {
  const allowed = ["name", "slug", "description", "address_line_1", "city", "region", "status", "timezone_override", "currency_override"] as const;
  assertOnlyKeys(body, allowed);
  if (Object.keys(body).length === 0) throw new ApiError(400, "VALIDATION_ERROR", "At least one property field is required.");
  for (const key of ["name", "slug", "status"] as const) {
    if (Object.prototype.hasOwnProperty.call(body, key) && body[key] === null) {
      throw new ApiError(400, "VALIDATION_ERROR", key + " cannot be null.");
    }
  }
  for (const [key, value] of Object.entries(body)) {
    if (value !== null && typeof value !== "string") throw new ApiError(400, "VALIDATION_ERROR", key + " must be a string or null.");
  }
  if (typeof body.name === "string" && (body.name.trim().length < 2 || body.name.trim().length > 120)) throw new ApiError(400, "VALIDATION_ERROR", "Property name must contain between 2 and 120 characters.");
  if (typeof body.slug === "string" && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(body.slug.trim().toLowerCase())) throw new ApiError(400, "VALIDATION_ERROR", "Property slug is invalid.");
  if (typeof body.description === "string" && body.description.length > 10000) throw new ApiError(400, "VALIDATION_ERROR", "Property description is too long.");
  if (typeof body.status === "string" && !["active", "inactive", "archived"].includes(body.status)) throw new ApiError(400, "VALIDATION_ERROR", "Property status is invalid.");
  if (typeof body.currency_override === "string" && body.currency_override.trim() !== "" && !/^[A-Za-z]{3}$/.test(body.currency_override.trim())) throw new ApiError(400, "VALIDATION_ERROR", "Currency override must contain three letters.");
  if (typeof body.timezone_override === "string" && body.timezone_override.trim().length > 80) throw new ApiError(400, "VALIDATION_ERROR", "Timezone override is too long.");
  for (const key of ["address_line_1", "city", "region"] as const) {
    if (typeof body[key] === "string" && body[key]!.length > 240) throw new ApiError(400, "VALIDATION_ERROR", key + " is too long.");
  }
  return body;
}

function validateRoomPayload(body: Record<string, unknown>): Record<string, unknown> {
  assertOnlyKeys(body, ["room_number", "room_type_id", "floor_label", "capacity", "nightly_rate_minor", "notes"]);
  if (typeof body.room_number !== "string" || body.room_number.trim().length < 1 || body.room_number.trim().length > 32) {
    throw new ApiError(400, "VALIDATION_ERROR", "Room number is required and must be at most 32 characters.");
  }
  if (typeof body.room_type_id !== "string" || !UUID_PATH_PATTERN.test(body.room_type_id)) {
    throw new ApiError(400, "VALIDATION_ERROR", "An active room type is required.");
  }
  if (body.capacity !== undefined && (!Number.isInteger(body.capacity) || Number(body.capacity) < 1 || Number(body.capacity) > 30)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Room capacity must be between 1 and 30.");
  }
  if (body.nightly_rate_minor !== undefined && body.nightly_rate_minor !== null &&
      (!Number.isSafeInteger(body.nightly_rate_minor) || Number(body.nightly_rate_minor) < 0)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Nightly rate must be a non-negative integer in minor currency units.");
  }
  if (body.floor_label !== undefined && body.floor_label !== null && (typeof body.floor_label !== "string" || body.floor_label.length > 80)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Floor label is too long.");
  }
  if (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.length > 2000)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Room notes are too long.");
  }
  return body;
}

function validateRoomTypePayload(body: Record<string, unknown>): Record<string, unknown> {
  assertOnlyKeys(body, ["name", "description", "default_capacity", "bed_configuration", "amenities", "default_nightly_rate_minor"]);
  if (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.trim().length > 80) {
    throw new ApiError(400, "VALIDATION_ERROR", "Room type name must contain between 1 and 80 characters.");
  }
  if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 4000)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Room type description is too long.");
  }
  if (body.default_capacity !== undefined && (!Number.isInteger(body.default_capacity) || Number(body.default_capacity) < 1 || Number(body.default_capacity) > 30)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Default capacity must be a whole number between 1 and 30.");
  }
  if (body.bed_configuration !== undefined) {
    if (!isRecord(body.bed_configuration)) throw new ApiError(400, "VALIDATION_ERROR", "Bed configuration must be an object.");
    assertOnlyKeys(body.bed_configuration, ["king", "queen", "double", "single", "bunk"]);
    for (const [key, value] of Object.entries(body.bed_configuration)) {
      if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 20) {
        throw new ApiError(400, "VALIDATION_ERROR", "Bed counts must be whole numbers between 0 and 20.");
      }
    }
  }
  if (body.amenities !== undefined && (!Array.isArray(body.amenities) || body.amenities.length > 40 ||
      body.amenities.some((value) => typeof value !== "string" || value.trim().length < 1 || value.trim().length > 80))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Amenities must contain at most 40 short, non-empty labels.");
  }
  if (body.default_nightly_rate_minor !== undefined && body.default_nightly_rate_minor !== null &&
      (!Number.isSafeInteger(body.default_nightly_rate_minor) || Number(body.default_nightly_rate_minor) < 0)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Default nightly rate must be a non-negative whole number in minor currency units.");
  }
  return body;
}

function validateReservationEnquiry(body: Record<string, unknown>): Record<string, unknown> {
  assertOnlyKeys(body, ["guest_id", "arrival_date", "departure_date", "adults", "children", "special_requests"]);
  if (typeof body.arrival_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.arrival_date) ||
      typeof body.departure_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.departure_date) ||
      body.departure_date <= body.arrival_date) {
    throw new ApiError(400, "VALIDATION_ERROR", "Valid arrival and departure dates are required.");
  }
  if (body.guest_id !== undefined && body.guest_id !== null && body.guest_id !== "" &&
      (typeof body.guest_id !== "string" || !UUID_PATH_PATTERN.test(body.guest_id))) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest ID must be a valid UUID.");
  }
  const adults = body.adults === undefined ? 1 : body.adults;
  const children = body.children === undefined ? 0 : body.children;
  if (!Number.isInteger(adults) || Number(adults) < 1 || Number(adults) > 30 ||
      !Number.isInteger(children) || Number(children) < 0 || Number(children) > 30) {
    throw new ApiError(400, "VALIDATION_ERROR", "Guest counts are invalid.");
  }
  if (body.special_requests !== undefined && (typeof body.special_requests !== "string" || body.special_requests.length > 2000)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Special requests are too long.");
  }
  return { ...body, adults, children };
}

function validateTransition(body: Record<string, unknown>): { status: string; expected_updated_at: string } {
  assertOnlyKeys(body, ["status", "expected_updated_at"]);
  if (typeof body.status !== "string" || typeof body.expected_updated_at !== "string" ||
      !Number.isFinite(Date.parse(body.expected_updated_at))) {
    throw new ApiError(400, "VALIDATION_ERROR", "A status and expected_updated_at timestamp are required.");
  }
  return { status: body.status, expected_updated_at: body.expected_updated_at };
}

async function handleRoute(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === "POST" && url.pathname === "/v1/webhooks/paystack") {
    return handlePaystackWebhook(request, env);
  }
  if (request.method === "GET" && url.pathname === "/health") {
    return json({ status: "ok", service: "vellara-api", version: "v1" });
  }

  if (request.method === "GET" && url.pathname === "/v1/payments/verify") {
    const reference = url.searchParams.get("reference")?.trim() ?? "";
    return verifyPaystackReference(reference, env);
  }

  if (!["GET", "POST", "PATCH"].includes(request.method)) {
    throw new ApiError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
  }

  const token = bearerToken(request);
  const user = await authenticate(token, env);


  const guestCreate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/guests$/);
  if (request.method === "POST" && guestCreate) {
    const organizationId = pathUuid(guestCreate[1], "Organization ID");
    const body = validateGuestPayload(await readJsonObject(request), false);
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_create_guest", {
      p_organization_id: organizationId,
      p_idempotency_key: idempotencyKey(request),
      p_guest: body,
    });
    return json(result, 201);
  }

  const guestUpdate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/guests\/([^/]+)$/);
  if (request.method === "PATCH" && guestUpdate) {
    const organizationId = pathUuid(guestUpdate[1], "Organization ID");
    const guestId = pathUuid(guestUpdate[2], "Guest ID");
    const body = validateGuestPayload(await readJsonObject(request), true);
    const expected = request.headers.get("X-Expected-Updated-At");
    if (!expected || !Number.isFinite(Date.parse(expected))) {
      throw new ApiError(400, "VALIDATION_ERROR", "X-Expected-Updated-At must contain the guest updated_at timestamp.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_update_guest", {
      p_organization_id: organizationId,
      p_guest_id: guestId,
      p_idempotency_key: idempotencyKey(request),
      p_guest: body,
      p_expected_updated_at: expected,
    });
    return json(result);
  }

  const businessProfile = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/business-profile$/);
  if (request.method === "PATCH" && businessProfile) {
    const organizationId = pathUuid(businessProfile[1], "Organization ID");
    const body = validateBusinessProfile(await readJsonObject(request));
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_update_business_profile", {
      p_organization_id: organizationId,
      p_idempotency_key: idempotencyKey(request),
      p_fields: body,
    });
    return json(result);
  }

  const propertyUpdate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/metadata$/);
  if (request.method === "PATCH" && propertyUpdate) {
    const organizationId = pathUuid(propertyUpdate[1], "Organization ID");
    const propertyId = pathUuid(propertyUpdate[2], "Property ID");
    const body = validatePropertyFields(await readJsonObject(request));
    const expected = request.headers.get("X-Expected-Updated-At");
    if (!expected || !Number.isFinite(Date.parse(expected))) {
      throw new ApiError(400, "VALIDATION_ERROR", "X-Expected-Updated-At must contain the property updated_at timestamp.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_update_property", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_idempotency_key: idempotencyKey(request),
      p_fields: body,
      p_expected_updated_at: expected,
    });
    return json(result);
  }

  const roomTypeCreate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/room-types$/);
  if (request.method === "POST" && roomTypeCreate) {
    const organizationId = pathUuid(roomTypeCreate[1], "Organization ID");
    const propertyId = pathUuid(roomTypeCreate[2], "Property ID");
    const body = validateRoomTypePayload(await readJsonObject(request));
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_save_room_type", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_room_type_id: null,
      p_idempotency_key: idempotencyKey(request),
      p_fields: body,
      p_expected_updated_at: null,
    });
    return json(result, 201);
  }

  const roomTypeUpdate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/room-types\/([^/]+)$/);
  if (request.method === "PATCH" && roomTypeUpdate) {
    const organizationId = pathUuid(roomTypeUpdate[1], "Organization ID");
    const propertyId = pathUuid(roomTypeUpdate[2], "Property ID");
    const roomTypeId = pathUuid(roomTypeUpdate[3], "Room type ID");
    const body = validateRoomTypePayload(await readJsonObject(request));
    const expected = request.headers.get("X-Expected-Updated-At");
    if (!expected || !Number.isFinite(Date.parse(expected))) {
      throw new ApiError(400, "VALIDATION_ERROR", "X-Expected-Updated-At must contain the room type updated_at timestamp.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_save_room_type", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_room_type_id: roomTypeId,
      p_idempotency_key: idempotencyKey(request),
      p_fields: body,
      p_expected_updated_at: expected,
    });
    return json(result);
  }

  const roomTypeArchive = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/room-types\/([^/]+)\/archive$/);
  if (request.method === "POST" && roomTypeArchive) {
    const organizationId = pathUuid(roomTypeArchive[1], "Organization ID");
    const propertyId = pathUuid(roomTypeArchive[2], "Property ID");
    const roomTypeId = pathUuid(roomTypeArchive[3], "Room type ID");
    const body = validateTransition(await readJsonObject(request));
    if (body.status !== "archive") {
      throw new ApiError(400, "VALIDATION_ERROR", "Room type archive action is invalid.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_archive_room_type", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_room_type_id: roomTypeId,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  const roomTypeAssignment = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/rooms\/([^/]+)\/room-type$/);
  if (request.method === "POST" && roomTypeAssignment) {
    const organizationId = pathUuid(roomTypeAssignment[1], "Organization ID");
    const propertyId = pathUuid(roomTypeAssignment[2], "Property ID");
    const roomId = pathUuid(roomTypeAssignment[3], "Room ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).sort().join(",") !== "expected_updated_at,room_type_id" ||
        typeof body.room_type_id !== "string" || !UUID_PATTERN.test(body.room_type_id) ||
        typeof body.expected_updated_at !== "string" || !Number.isFinite(Date.parse(body.expected_updated_at))) {
      throw new ApiError(400, "VALIDATION_ERROR", "Room type assignment fields are invalid.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_assign_room_type", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_room_id: roomId,
      p_room_type_id: body.room_type_id,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  const roomCreate = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/rooms$/);
  if (request.method === "POST" && roomCreate) {
    const organizationId = pathUuid(roomCreate[1], "Organization ID");
    const propertyId = pathUuid(roomCreate[2], "Property ID");
    const body = validateRoomPayload(await readJsonObject(request));
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_create_room", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_idempotency_key: idempotencyKey(request),
      p_room: body,
    });
    return json(result, 201);
  }

  const roomStatus = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/rooms\/([^/]+)\/status$/);
  if (request.method === "POST" && roomStatus) {
    const organizationId = pathUuid(roomStatus[1], "Organization ID");
    const roomId = pathUuid(roomStatus[2], "Room ID");
    const body = validateTransition(await readJsonObject(request));
    if (!["available", "occupied", "maintenance", "out_of_service"].includes(body.status)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Room status is invalid.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_transition_room_status", {
      p_organization_id: organizationId,
      p_room_id: roomId,
      p_idempotency_key: idempotencyKey(request),
      p_new_status: body.status,
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  const reservationEnquiry = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservation-enquiries$/);
  if (request.method === "POST" && reservationEnquiry) {
    const organizationId = pathUuid(reservationEnquiry[1], "Organization ID");
    const propertyId = pathUuid(reservationEnquiry[2], "Property ID");
    const body = validateReservationEnquiry(await readJsonObject(request));
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_create_reservation_enquiry", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_idempotency_key: idempotencyKey(request),
      p_enquiry: body,
    });
    return json(result, 201);
  }


  const reservationQuote = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservations\/([^/]+)\/quote$/);
  if (request.method === "POST" && reservationQuote) {
    const organizationId = pathUuid(reservationQuote[1], "Organization ID");
    const propertyId = pathUuid(reservationQuote[2], "Property ID");
    const reservationId = pathUuid(reservationQuote[3], "Reservation ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).sort().join(",") !== "amount_minor,expected_updated_at" ||
        !Number.isSafeInteger(body.amount_minor) || Number(body.amount_minor) < 1 ||
        Number(body.amount_minor) > 999999999999 ||
        typeof body.expected_updated_at !== "string" || !Number.isFinite(Date.parse(body.expected_updated_at))) {
      throw new ApiError(400, "VALIDATION_ERROR", "A positive amount_minor and expected_updated_at are required.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_set_reservation_quote", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_reservation_id: reservationId,
      p_amount_minor: body.amount_minor,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  const reservationPayment = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservations\/([^/]+)\/payments$/);
  if (request.method === "POST" && reservationPayment) {
    const organizationId = pathUuid(reservationPayment[1], "Organization ID");
    const propertyId = pathUuid(reservationPayment[2], "Property ID");
    const reservationId = pathUuid(reservationPayment[3], "Reservation ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).sort().join(",") !== "expected_updated_at" ||
        typeof body.expected_updated_at !== "string" || !Number.isFinite(Date.parse(body.expected_updated_at))) {
      throw new ApiError(400, "VALIDATION_ERROR", "expected_updated_at is required.");
    }
    const secretKey = env.PAYSTACK_SECRET_KEY?.trim();
    const callbackUrl = env.PAYSTACK_CALLBACK_URL?.trim();
    if (!secretKey || !callbackUrl || !/^https:\/\//i.test(callbackUrl)) {
      throw new ApiError(503, "UPSTREAM_ERROR", "Paystack checkout is not configured.");
    }
    const prepared = await rpcCommand<{
      payment: {
        id: string; reference: string; amount_minor: number; currency: string;
        email: string; status: string; authorization_url: string | null; access_code: string | null;
      };
    }>(env, token, "owner_desk_prepare_reservation_payment", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_reservation_id: reservationId,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    const payment = prepared.payment;
    if (payment.status === "pending" && payment.authorization_url && payment.access_code) {
      return json({ payment: { id: payment.id, reference: payment.reference, status: payment.status,
        authorization_url: payment.authorization_url, access_code: payment.access_code,
        amount_minor: payment.amount_minor, currency: payment.currency } });
    }
    const initializeResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { authorization: "Bearer " + secretKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        email: payment.email,
        amount: String(payment.amount_minor),
        currency: payment.currency,
        reference: payment.reference,
        callback_url: callbackUrl,
        metadata: JSON.stringify({ reservation_id: reservationId, organization_id: organizationId, property_id: propertyId }),
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    const initialized = await initializeResponse.json().catch(() => null) as {
      status?: boolean;
      data?: { authorization_url?: string; access_code?: string; reference?: string };
    } | null;
    if (!initializeResponse.ok || initialized?.status !== true ||
        typeof initialized.data?.authorization_url !== "string" ||
        typeof initialized.data.access_code !== "string" ||
        initialized.data.reference !== payment.reference ||
        !initialized.data.authorization_url.startsWith("https://checkout.paystack.com/")) {
      throw new ApiError(502, "UPSTREAM_ERROR", "Paystack could not initialize this payment. You can safely retry.");
    }
    const finalized = await rpcCommand<Record<string, unknown>>(
      env, token, "owner_desk_finalize_reservation_payment_initialization", {
        p_organization_id: organizationId,
        p_property_id: propertyId,
        p_payment_id: payment.id,
        p_provider_reference: payment.reference,
        p_authorization_url: initialized.data.authorization_url,
        p_access_code: initialized.data.access_code,
      },
    );
    return json({ ...finalized, payment: {
      ...(isRecord(finalized) && isRecord(finalized.payment) ? finalized.payment : {}),
      id: payment.id, reference: payment.reference, amount_minor: payment.amount_minor, currency: payment.currency,
    } }, 201);
  }

  const reservationRoomHold = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservations\/([^/]+)\/inventory-hold$/);
  if (request.method === "POST" && reservationRoomHold) {
    const organizationId = pathUuid(reservationRoomHold[1], "Organization ID");
    const propertyId = pathUuid(reservationRoomHold[2], "Property ID");
    const reservationId = pathUuid(reservationRoomHold[3], "Reservation ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).sort().join(",") !== "expected_updated_at,hold_minutes,room_id" ||
        typeof body.room_id !== "string" || !UUID_PATTERN.test(body.room_id) ||
        !Number.isInteger(body.hold_minutes) || Number(body.hold_minutes) < 5 || Number(body.hold_minutes) > 30 ||
        typeof body.expected_updated_at !== "string" || !Number.isFinite(Date.parse(body.expected_updated_at))) {
      throw new ApiError(400, "VALIDATION_ERROR", "Room ID, a 5-30 minute hold duration, and expected_updated_at are required.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_hold_reservation_room", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_reservation_id: reservationId,
      p_room_id: body.room_id,
      p_hold_minutes: body.hold_minutes,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result, 201);
  }

  const reservationAllocation = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservations\/([^/]+)\/inventory-allocation$/);
  if (request.method === "POST" && reservationAllocation) {
    const organizationId = pathUuid(reservationAllocation[1], "Organization ID");
    const propertyId = pathUuid(reservationAllocation[2], "Property ID");
    const reservationId = pathUuid(reservationAllocation[3], "Reservation ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).sort().join(",") !== "expected_updated_at,hold_id" ||
        typeof body.hold_id !== "string" || !UUID_PATTERN.test(body.hold_id) ||
        typeof body.expected_updated_at !== "string" || !Number.isFinite(Date.parse(body.expected_updated_at))) {
      throw new ApiError(400, "VALIDATION_ERROR", "A valid hold_id and expected_updated_at are required.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_allocate_held_room", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_reservation_id: reservationId,
      p_hold_id: body.hold_id,
      p_idempotency_key: idempotencyKey(request),
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  const reservationHoldRelease = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/properties\/([^/]+)\/reservations\/([^/]+)\/inventory-holds\/([^/]+)\/release$/);
  if (request.method === "POST" && reservationHoldRelease) {
    const organizationId = pathUuid(reservationHoldRelease[1], "Organization ID");
    const propertyId = pathUuid(reservationHoldRelease[2], "Property ID");
    const reservationId = pathUuid(reservationHoldRelease[3], "Reservation ID");
    const holdId = pathUuid(reservationHoldRelease[4], "Hold ID");
    const body = await readJsonObject(request);
    if (Object.keys(body).length !== 0) {
      throw new ApiError(400, "VALIDATION_ERROR", "Hold release does not accept a request body.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_release_reservation_hold", {
      p_organization_id: organizationId,
      p_property_id: propertyId,
      p_reservation_id: reservationId,
      p_hold_id: holdId,
      p_idempotency_key: idempotencyKey(request),
    });
    return json(result);
  }

  const reservationStatus = url.pathname.match(/^\/v1\/organizations\/([^/]+)\/reservations\/([^/]+)\/status$/);
  if (request.method === "POST" && reservationStatus) {
    const organizationId = pathUuid(reservationStatus[1], "Organization ID");
    const reservationId = pathUuid(reservationStatus[2], "Reservation ID");
    const body = validateTransition(await readJsonObject(request));
    if (!["inquiry", "pending", "confirmed", "checked_in", "checked_out", "canceled", "no_show"].includes(body.status)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Reservation status is invalid.");
    }
    const result = await rpcCommand<Record<string, unknown>>(env, token, "owner_desk_transition_reservation", {
      p_organization_id: organizationId,
      p_reservation_id: reservationId,
      p_idempotency_key: idempotencyKey(request),
      p_new_status: body.status,
      p_expected_updated_at: body.expected_updated_at,
    });
    return json(result);
  }

  if (request.method === "GET" && url.pathname === "/v1/me") {
    const profiles = await supabaseUserRequest<Array<{
      id: string;
      display_name: string | null;
      phone_e164: string | null;
      avatar_path: string | null;
    }>>(
      env,
      token,
      "/rest/v1/profiles?select=id,display_name,phone_e164,avatar_path&id=eq." +
        encodeURIComponent(user.id) +
        "&limit=1",
    );

    return json({
      user: { id: user.id, email: user.email ?? null, phone: user.phone ?? null },
      profile: profiles[0] ?? null,
    });
  }

  if (request.method === "GET" && url.pathname === "/v1/organizations") {
    const memberships = await supabaseUserRequest<Array<{
      organization_id: string;
      role: string;
      status: string;
      organizations: {
        id: string;
        name: string;
        status: string;
        business_profiles: {
          display_name: string;
          business_type: string;
          timezone: string;
          currency: string;
        } | null;
      } | null;
    }>>(
      env,
      token,
      "/rest/v1/organization_memberships?select=organization_id,role,status,organizations(id,name,status,business_profiles(display_name,business_type,timezone,currency))" +
        "&user_id=eq." + encodeURIComponent(user.id) +
        "&status=eq.active&order=created_at.asc",
    );

    return json({ organizations: memberships });
  }

  if (request.method === "POST" && url.pathname === "/v1/organizations") {
    const body = validateCreateOrganization(await readJsonObject(request));
    const result = await supabaseUserRequest<string>(
      env,
      token,
      "/rest/v1/rpc/create_organization",
      {
        method: "POST",
        body: JSON.stringify({
          p_name: body.name,
          p_business_type: body.business_type,
          p_timezone: body.timezone,
          p_currency: body.currency,
        }),
      },
    );

    return json({ organization_id: result }, 201);
  }

  throw new ApiError(404, "NOT_FOUND", "Route not found.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = requestId(request);
    const cors = corsHeaders(request, env);
    const origin = request.headers.get("Origin");

    if (origin && !allowedOrigins(env).has(origin)) {
      return json(
        {
          error: {
            code: "FORBIDDEN",
            message: "Origin is not allowed.",
            request_id: id,
          },
        },
        403,
        { "x-request-id": id },
      );
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const response = await handleRoute(request, env, new URL(request.url));
      const headers = new Headers(response.headers);
      cors.forEach((value, key) => headers.set(key, value));
      headers.set("x-request-id", id);
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      const apiError =
        error instanceof ApiError
          ? error
          : new ApiError(500, "INTERNAL_ERROR", "An unexpected error occurred.");

      console.error(JSON.stringify({
        message: "VELLARA API request failed",
        request_id: id,
        status: apiError.status,
        code: apiError.code,
      }));

      return json(
        {
          error: {
            code: apiError.code,
            message: apiError.message,
            request_id: id,
          },
        },
        apiError.status,
        { ...Object.fromEntries(cors), "x-request-id": id },
      );
    }
  },
} satisfies ExportedHandler<Env>;
