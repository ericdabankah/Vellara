import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";
import { decryptProviderCredential } from "../_shared/engine/whatsapp-security.ts";
import {
  mapTwilioDeliveryStatus,
  normalizeSmsE164,
  validateTwilioFormSignature,
} from "../_shared/engine/twilio-webhook-security.ts";

type DbClient = SupabaseClient<any, "public", any>;
type ChannelRow = {
  organization_id: string;
  phone_number_id: string;
  provider_code: string;
  provider_config: Record<string, unknown>;
  credentials_ciphertext: string;
};

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function twiml(): Response {
  return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>", {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function loadChannel(client: DbClient, organizationId: string, phoneNumberId: string): Promise<ChannelRow | null> {
  const result = await client.from("phone_number_channels")
    .select("organization_id,phone_number_id,provider_code,provider_config,credentials_ciphertext")
    .eq("organization_id", organizationId).eq("phone_number_id", phoneNumberId)
    .eq("channel", "sms").eq("status", "active").eq("provider_code", "twilio").maybeSingle();
  if (result.error) throw new Error("SMS channel lookup failed.");
  return result.data as ChannelRow | null;
}

async function validateRoute(client: DbClient, phoneE164: string) {
  const phone = await client.from("organization_phone_numbers").select("id,organization_id")
    .eq("phone_e164", phoneE164).eq("status", "active").eq("verification_status", "verified").maybeSingle();
  if (phone.error || !phone.data) return null;
  const [organization, route] = await Promise.all([
    client.from("organizations").select("id").eq("id", phone.data.organization_id).eq("status", "active").maybeSingle(),
    client.from("receptionist_number_routes").select("id,receptionist_instance_id")
      .eq("organization_id", phone.data.organization_id).eq("phone_number_id", phone.data.id)
      .eq("channel", "sms").eq("is_enabled", true).order("priority", { ascending: true }).limit(1),
  ]);
  if (organization.error || route.error || !organization.data || !route.data?.length) return null;
  const instance = await client.from("receptionist_instances").select("id")
    .eq("organization_id", phone.data.organization_id)
    .eq("id", route.data[0].receptionist_instance_id).eq("status", "active").maybeSingle();
  if (instance.error || !instance.data) return null;
  const channel = await loadChannel(client, phone.data.organization_id, phone.data.id);
  if (!channel) return null;
  return { organizationId: phone.data.organization_id, phoneNumberId: phone.data.id, channel };
}

async function validateCredentialsAndSignature(request: Request, params: URLSearchParams, channel: ChannelRow): Promise<boolean> {
  const encryptionKey = Deno.env.get("WHATSAPP_CREDENTIALS_ENCRYPTION_KEY") ?? "";
  if (!encryptionKey) return false;
  let credentials: Record<string, string>;
  try {
    credentials = JSON.parse(await decryptProviderCredential(channel.credentials_ciphertext, encryptionKey, "sms"));
  } catch { return false; }
  const accountSid = credentials.account_sid?.trim() ?? "";
  const authToken = credentials.auth_token?.trim() ?? "";
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid) || !authToken || params.get("AccountSid") !== accountSid) return false;
  return await validateTwilioFormSignature(authToken, request.headers.get("X-Twilio-Signature"), request.url, params);
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/x-www-form-urlencoded")) {
    return json({ error: "Twilio form-encoded webhook payload required." }, 415);
  }
  const raw = await request.text();
  if (raw.length > 64_000) return json({ error: "Webhook payload is too large." }, 413);
  const params = new URLSearchParams(raw);
  const accountSid = params.get("AccountSid") ?? "";
  const messageSid = params.get("MessageSid") ?? params.get("SmsSid") ?? "";
  const from = normalizeSmsE164(params.get("From"));
  const to = normalizeSmsE164(params.get("To"));
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid) || !/^SM[0-9a-f]{32}$/i.test(messageSid) || !from || !to) {
    return json({ error: "Required Twilio SMS fields are invalid." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) return json({ error: "SMS webhook is not configured." }, 503);
  const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const statusValue = params.get("MessageStatus");

  if (statusValue) {
    const outboxId = new URL(request.url).searchParams.get("outbox_id") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(outboxId)) return json({ error: "Status callback reference is invalid." }, 400);
    const outbox = await client.from("sms_outbox").select("id,organization_id,phone_number_id,provider_code")
      .eq("id", outboxId).eq("provider_code", "twilio").maybeSingle();
    if (outbox.error || !outbox.data) return json({ error: "SMS status target was not found." }, 404);
    const channel = await loadChannel(client, outbox.data.organization_id, outbox.data.phone_number_id);
    if (!channel) return json({ error: "SMS status route does not match." }, 403);
    const businessNumber = await client.from("organization_phone_numbers").select("phone_e164")
      .eq("organization_id", outbox.data.organization_id).eq("id", outbox.data.phone_number_id).maybeSingle();
    if (businessNumber.error || businessNumber.data?.phone_e164 !== to) {
      return json({ error: "SMS status destination does not match." }, 403);
    }
    if (!await validateCredentialsAndSignature(request, params, channel)) {
      return json({ error: "Invalid Twilio webhook signature." }, 403);
    }
    if (!mapTwilioDeliveryStatus(statusValue)) return new Response(null, { status: 204 });
    const applied = await client.rpc("apply_sms_delivery_status", {
      p_outbox_id: outboxId, p_provider_code: "twilio", p_provider_message_id: messageSid,
      p_provider_status: statusValue, p_error_code: params.get("ErrorCode") || null,
    });
    if (applied.error) return json({ error: "SMS delivery status could not be recorded." }, 500);
    return new Response(null, { status: 204 });
  }

  const body = (params.get("Body") ?? "").trim();
  if (!body || body.length > 1600) return twiml();
  const route = await validateRoute(client, to);
  if (!route) return json({ error: "No active Twilio SMS route matches this destination." }, 404);
  if (!await validateCredentialsAndSignature(request, params, route.channel)) {
    return json({ error: "Invalid Twilio webhook signature." }, 403);
  }
  const event = await client.from("receptionist_channel_events").insert({
    organization_id: route.organizationId, channel: "sms", provider: "twilio",
    provider_event_id: messageSid, event_type: "inbound_message",
    retry_payload: { message_sid: messageSid, account_sid: accountSid, from, to, body },
    processing_status: "received", attempt_count: 0,
  });
  if (event.error && event.error.code !== "23505") return json({ error: "Inbound SMS could not be queued." }, 500);
  return twiml();
});
