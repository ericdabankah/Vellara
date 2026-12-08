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

type OwnerSmsRequest = {
  organization_id?: string;
  conversation_id?: string;
  message_text?: string;
  client_message_id?: string;
};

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
    return response({ error: "Owner SMS service is not configured." }, 503);
  }

  let body: OwnerSmsRequest;
  try {
    const raw = await request.text();
    if (raw.length > 6000) return response({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ error: "Invalid request body." }, 400);
    }
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  if (typeof body.organization_id !== "string" || typeof body.conversation_id !== "string" ||
    typeof body.message_text !== "string" || typeof body.client_message_id !== "string") {
    return response({ error: "Required SMS message fields are missing." }, 400);
  }
  const organizationId = body.organization_id.trim();
  const conversationId = body.conversation_id.trim();
  const messageText = body.message_text.trim();
  const clientMessageId = body.client_message_id.trim().toLowerCase();

  if (!/^[0-9a-f-]{36}$/i.test(organizationId) ||
    !/^[0-9a-f-]{36}$/i.test(conversationId) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clientMessageId) ||
    !messageText || messageText.length > 1600) {
    return response({ error: "Choose an SMS conversation and enter a message of 1 to 1,600 characters." }, 400);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) return response({ error: "Your session is invalid or expired." }, 401);

  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const idempotencyKey = "owner-sms:" + authData.user.id + ":" + clientMessageId;
  const queued = await serviceClient.rpc("enqueue_owner_sms_outbox", {
    p_organization_id: organizationId,
    p_conversation_id: conversationId,
    p_message_text: messageText,
    p_idempotency_key: idempotencyKey,
    p_actor_user_id: authData.user.id,
  });

  if (queued.error) {
    const message = queued.error.message ?? "";
    if (message.includes("owner or manager access required")) {
      return response({ error: "Only an active business owner or manager can send SMS from the Owner Desk." }, 403);
    }
    if (message.includes("conversation has no active verified SMS route")) {
      return response({ error: "This guest conversation has no active, verified SMS sending route." }, 409);
    }
    if (message.includes("invalid owner SMS request")) {
      return response({ error: "The message details are invalid." }, 400);
    }
    if (message.includes("service role required")) {
      return response({ error: "SMS sending is temporarily unavailable." }, 503);
    }
    console.error("Owner SMS enqueue failed", { code: queued.error.code });
    return response({ error: "The SMS could not be queued. Refresh the conversation and try again." }, 500);
  }

  const row = Array.isArray(queued.data) ? queued.data[0] : queued.data;
  if (!row?.outbox_id || !row?.message_id) {
    return response({ error: "The SMS queue returned an incomplete result. Refresh before retrying." }, 500);
  }

  return response({
    queued: true,
    outbox_id: row.outbox_id,
    message_id: row.message_id,
    status: row.outbox_status,
  }, 202);
});
