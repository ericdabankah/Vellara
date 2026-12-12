import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

type RecoveryRequest = {
  channel?: unknown;
  target_id?: unknown;
  action?: unknown;
  reason?: unknown;
  provider_message_id?: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return response({ error: "Authentication is required." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return response({ error: "Delivery recovery service is not configured." }, 503);
  }

  let body: RecoveryRequest;
  try {
    const raw = await request.text();
    if (raw.length > 5000) return response({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ error: "Invalid request body." }, 400);
    }
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  const channel = typeof body.channel === "string" ? body.channel.trim().toLowerCase() : "";
  const targetId = typeof body.target_id === "string" ? body.target_id.trim() : "";
  const action = typeof body.action === "string" ? body.action.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const providerMessageId = typeof body.provider_message_id === "string"
    ? body.provider_message_id.trim()
    : null;

  if (!["sms", "whatsapp"].includes(channel) || !UUID.test(targetId) ||
    !["retry_authorized", "provider_reference_recovered"].includes(action) ||
    reason.length < 8 || reason.length > 1000 ||
    (providerMessageId !== null && (!providerMessageId || providerMessageId.length > 255))) {
    return response({ error: "The recovery details are invalid." }, 400);
  }

  if (action === "retry_authorized" && providerMessageId !== null) {
    return response({ error: "A provider reference must not be supplied when authorizing a retry." }, 400);
  }
  if (action === "provider_reference_recovered" && providerMessageId === null) {
    return response({ error: "A verified provider message reference is required for reconciliation." }, 400);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) {
    return response({ error: "Your session is invalid or expired." }, 401);
  }

  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const rpcName = channel === "sms"
    ? "resolve_unknown_sms_outbox"
    : "resolve_unknown_whatsapp_reply";
  const rpcArgs = channel === "sms"
    ? {
      p_outbox_id: targetId,
      p_operator_user_id: authData.user.id,
      p_action: action,
      p_reason: reason,
      p_provider_message_id: providerMessageId,
    }
    : {
      p_message_id: targetId,
      p_operator_user_id: authData.user.id,
      p_action: action,
      p_reason: reason,
      p_provider_message_id: providerMessageId,
    };

  const resolved = await serviceClient.rpc(rpcName, rpcArgs);
  if (resolved.error) {
    const message = resolved.error.message ?? "";
    if (message.includes("active tenant owner or manager membership required")) {
      return response({ error: "Only an active business owner or manager can resolve this delivery." }, 403);
    }
    if (message.includes("not awaiting manual resolution") ||
      message.includes("not awaiting manual resolution") ||
      message.includes("must be failed before manual resolution") ||
      message.includes("must be failed before manual resolution")) {
      return response({ error: "This delivery is no longer eligible for manual resolution. Refresh the queue." }, 409);
    }
    if (message.includes("known provider reference") ||
      message.includes("conflicts with the saved reference") ||
      message.includes("not in an ambiguous outbound state")) {
      return response({ error: "The delivery state conflicts with this recovery action. Refresh and reconcile the provider result." }, 409);
    }
    if (message.includes("service role required")) {
      return response({ error: "Delivery recovery is temporarily unavailable." }, 503);
    }
    console.error("Delivery recovery RPC failed", { channel, code: resolved.error.code });
    return response({ error: "The delivery could not be resolved. Refresh the queue and try again." }, 500);
  }

  return response({
    resolved: true,
    channel,
    target_id: targetId,
    action,
  });
});
