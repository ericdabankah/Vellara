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

type QueueRequest = { organization_id?: unknown };
type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) return response({ error: "Authentication is required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return response({ error: "Delivery review service is not configured." }, 503);
  }

  let body: QueueRequest;
  try {
    const raw = await request.text();
    if (raw.length > 2000) return response({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ error: "Invalid request body." }, 400);
    }
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  const organizationId = typeof body.organization_id === "string" ? body.organization_id.trim() : "";
  if (!UUID.test(organizationId)) return response({ error: "Select a valid business workspace." }, 400);

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) return response({ error: "Your session is invalid or expired." }, 401);

  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const membership = await serviceClient.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", authData.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (membership.error) return response({ error: "Business access could not be verified." }, 500);
  if (!membership.data || !["owner", "manager"].includes(String(membership.data.role))) {
    return response({ error: "Only an active business owner or manager can review ambiguous deliveries." }, 403);
  }

  const [smsResult, whatsappResult] = await Promise.all([
    serviceClient.from("sms_outbox")
      .select("id,conversation_id,message_id,recipient_e164,message_text,status,provider_code,provider_message_id,last_error,created_at")
      .eq("organization_id", organizationId)
      .eq("status", "unknown")
      .is("provider_message_id", null)
      .order("created_at", { ascending: false })
      .limit(50),
    serviceClient.from("receptionist_conversation_messages")
      .select("id,conversation_id,content,delivery_status,metadata,provider_message_id,created_at")
      .eq("organization_id", organizationId)
      .eq("role", "assistant")
      .eq("delivery_status", "unknown")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (smsResult.error || whatsappResult.error) {
    console.error("Delivery review queue query failed", {
      smsCode: smsResult.error?.code,
      whatsappCode: whatsappResult.error?.code,
    });
    return response({ error: "Delivery review records could not be loaded." }, 500);
  }

  const ambiguousWhatsAppRows: Row[] = (whatsappResult.data ?? []).filter((row: Row) =>
    ["prepared", "outcome_unknown"].includes(String(row.metadata?.outbound_state ?? "")));
  const sourceEventIds = [...new Set(ambiguousWhatsAppRows
    .map((row: Row) => String(row.metadata?.source_provider_message_id ?? ""))
    .filter(Boolean))];
  const failedEventsResult = sourceEventIds.length
    ? await serviceClient.from("receptionist_channel_events")
      .select("provider_event_id")
      .eq("organization_id", organizationId)
      .eq("provider", "meta_whatsapp")
      .eq("processing_status", "failed")
      .in("provider_event_id", sourceEventIds)
    : { data: [], error: null };
  if (failedEventsResult.error) return response({ error: "WhatsApp retry eligibility could not be checked." }, 500);
  const failedEventIds = new Set((failedEventsResult.data ?? []).map((row: Row) => row.provider_event_id));
  const whatsappRows = ambiguousWhatsAppRows.filter((row: Row) =>
    failedEventIds.has(String(row.metadata?.source_provider_message_id ?? "")));
  const allRows = [
    ...(smsResult.data ?? []).map((row: Row) => ({ ...row, channel: "sms" })),
    ...whatsappRows.map((row: Row) => ({ ...row, channel: "whatsapp" })),
  ];
  const conversationIds = [...new Set(allRows.map((row: Row) => row.conversation_id).filter(Boolean))];
  const conversationsResult = conversationIds.length
    ? await serviceClient.from("receptionist_conversations")
      .select("id,guest_id,title,channel")
      .eq("organization_id", organizationId)
      .in("id", conversationIds)
    : { data: [], error: null };
  if (conversationsResult.error) return response({ error: "Delivery conversation details could not be loaded." }, 500);

  const conversations: Row[] = conversationsResult.data ?? [];
  const guestIds = [...new Set(conversations.map((row: Row) => row.guest_id).filter(Boolean))];
  const guestsResult = guestIds.length
    ? await serviceClient.from("guests")
      .select("id,full_name,phone_e164")
      .eq("organization_id", organizationId)
      .in("id", guestIds)
    : { data: [], error: null };
  if (guestsResult.error) return response({ error: "Guest details could not be loaded." }, 500);

  const conversationById = new Map(conversations.map((row: Row) => [row.id, row]));
  const guestById = new Map((guestsResult.data ?? []).map((row: Row) => [row.id, row]));
  const items = allRows.map((row: Row) => {
    const conversation = conversationById.get(row.conversation_id);
    const guest = conversation?.guest_id ? guestById.get(conversation.guest_id) : null;
    return {
      channel: row.channel,
      target_id: row.id,
      created_at: row.created_at,
      guest_name: guest?.full_name || conversation?.title || "Guest",
      recipient: row.channel === "sms" ? row.recipient_e164 : guest?.phone_e164 || "",
      message_preview: String(row.channel === "sms" ? row.message_text : row.content || "").slice(0, 500),
      provider_code: row.provider_code || "meta_whatsapp",
      provider_message_id: row.provider_message_id || null,
      last_error: row.last_error || null,
    };
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return response({ items });
});
