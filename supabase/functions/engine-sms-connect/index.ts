import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { createSmsProviderRegistry } from "../_shared/engine/sms-provider-registry.ts";
import { encryptProviderCredential } from "../_shared/engine/whatsapp-security.ts";
import type { SmsProviderCredentials } from "../_shared/engine/sms-provider.ts";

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

type ConnectRequest = {
  organization_id?: string;
  phone_number_id?: string;
  receptionist_instance_id?: string;
  provider_code?: string;
  sender_id?: string;
  credentials?: Record<string, unknown>;
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) return response({ error: "Authentication is required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("WHATSAPP_CREDENTIALS_ENCRYPTION_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey) {
    return response({ error: "SMS connection service is not configured." }, 503);
  }

  let body: ConnectRequest;
  try {
    const raw = await request.text();
    if (raw.length > 16000) return response({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }

  const organizationId = body.organization_id?.trim() ?? "";
  const phoneNumberId = body.phone_number_id?.trim() ?? "";
  const receptionistInstanceId = body.receptionist_instance_id?.trim() ?? "";
  const providerCode = body.provider_code?.trim().toLowerCase() ?? "";
  const senderId = body.sender_id?.trim() ?? "";
  const rawCredentials = body.credentials ?? {};

  if (!/^[0-9a-f-]{36}$/i.test(organizationId) ||
    !/^[0-9a-f-]{36}$/i.test(phoneNumberId) ||
    !/^[0-9a-f-]{36}$/i.test(receptionistInstanceId) ||
    !/^[a-z][a-z0-9_-]{1,39}$/.test(providerCode) ||
    !senderId || senderId.length > 20 ||
    typeof rawCredentials !== "object" || Array.isArray(rawCredentials)) {
    return response({ error: "One or more SMS connection fields are invalid." }, 400);
  }

  const credentials: SmsProviderCredentials = {};
  for (const [key, value] of Object.entries(rawCredentials)) {
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key) || typeof value !== "string" || value.length > 8192) {
      return response({ error: "SMS provider credentials have an invalid format." }, 400);
    }
    credentials[key] = value.trim();
  }

  const registry = createSmsProviderRegistry();
  let adapter;
  try {
    adapter = registry.get(providerCode);
    adapter.validateCredentials(credentials);
  } catch {
    return response({ error: "The selected SMS provider or its credentials are invalid or unsupported." }, 422);
  }

  if (providerCode === "mnotify" && (!/^[A-Za-z0-9 _-]{1,11}$/.test(senderId))) {
    return response({ error: "MNotify sender IDs must contain no more than 11 letters, numbers, spaces or hyphens." }, 422);
  }
  if (providerCode === "twilio" &&
    !(/^\+[1-9][0-9]{7,14}$/.test(senderId) || /^[A-Za-z0-9 _-]{1,20}$/.test(senderId))) {
    return response({ error: "Twilio sender must be an E.164 number or supported alphanumeric sender ID." }, 422);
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
  const membership = await serviceClient
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", authData.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (membership.error) return response({ error: "Business access could not be verified." }, 500);
  if (!membership.data || !["owner", "manager"].includes(membership.data.role)) {
    return response({ error: "Only a business owner or manager can connect SMS." }, 403);
  }

  const [organization, phone, receptionist] = await Promise.all([
    serviceClient.from("organizations").select("id").eq("id", organizationId).eq("status", "active").maybeSingle(),
    serviceClient.from("organization_phone_numbers")
      .select("id,phone_e164,status,verification_status")
      .eq("organization_id", organizationId).eq("id", phoneNumberId).maybeSingle(),
    serviceClient.from("receptionist_instances")
      .select("id").eq("organization_id", organizationId).eq("id", receptionistInstanceId)
      .eq("status", "active").maybeSingle(),
  ]);
  if (organization.error || phone.error || receptionist.error) {
    return response({ error: "Business SMS configuration could not be checked." }, 500);
  }
  if (!organization.data || !phone.data || phone.data.status !== "active" ||
    phone.data.verification_status !== "verified" || !receptionist.data) {
    return response({ error: "Choose an active, verified business number and an active receptionist." }, 422);
  }

  let credentialsCiphertext: string;
  try {
    credentialsCiphertext = await encryptProviderCredential(JSON.stringify(credentials), encryptionKey, "sms");
  } catch {
    return response({ error: "SMS provider credentials could not be encrypted." }, 500);
  }

  const now = new Date().toISOString();
  const route = await serviceClient.from("receptionist_number_routes").upsert({
    organization_id: organizationId,
    phone_number_id: phoneNumberId,
    receptionist_instance_id: receptionistInstanceId,
    channel: "sms",
    is_enabled: false,
  }, { onConflict: "phone_number_id,channel,receptionist_instance_id" });
  if (route.error) return response({ error: "SMS routing could not be configured." }, 500);

  const channel = await serviceClient.from("phone_number_channels").upsert({
    organization_id: organizationId,
    phone_number_id: phoneNumberId,
    channel: "sms",
    status: "active",
    connected_at: now,
    provider_code: providerCode,
    provider_config: { sender_id: senderId },
    credentials_ciphertext: credentialsCiphertext,
    credential_key_version: 1,
    credentials_updated_at: now,
  }, { onConflict: "phone_number_id,channel" });
  if (channel.error) return response({ error: "SMS provider credentials could not be saved securely." }, 500);

  const enabledRoute = await serviceClient.from("receptionist_number_routes")
    .update({ is_enabled: true })
    .eq("organization_id", organizationId)
    .eq("phone_number_id", phoneNumberId)
    .eq("receptionist_instance_id", receptionistInstanceId)
    .eq("channel", "sms");
  if (enabledRoute.error) {
    return response({ error: "Credentials were saved, but SMS routing could not be activated. Contact support before retrying." }, 500);
  }

  return response({
    connected: true,
    channel: "sms",
    provider: providerCode,
    phone_number: phone.data.phone_e164,
    sender_id: senderId,
  });
});
