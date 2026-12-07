import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import {
  encryptProviderCredential,
  normalizeMetaDisplayNumber,
} from "../_shared/engine/whatsapp-security.ts";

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
  provider_phone_number_ref?: string;
  provider_business_account_ref?: string;
  access_token?: string;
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
  const encryptionKey = Deno.env.get("WHATSAPP_CREDENTIALS_ENCRYPTION_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey) {
    return response({ error: "WhatsApp connection service is not configured." }, 503);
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
  const providerPhoneNumberRef = body.provider_phone_number_ref?.trim() ?? "";
  const providerBusinessAccountRef = body.provider_business_account_ref?.trim() ?? "";
  const accessToken = body.access_token?.trim() ?? "";

  if (!/^[0-9a-f-]{36}$/i.test(organizationId) ||
    !/^[0-9a-f-]{36}$/i.test(phoneNumberId) ||
    !/^[0-9a-f-]{36}$/i.test(receptionistInstanceId) ||
    !/^\d{5,32}$/.test(providerPhoneNumberRef) ||
    !/^\d{5,32}$/.test(providerBusinessAccountRef) ||
    accessToken.length < 20 || accessToken.length > 8192) {
    return response({ error: "One or more WhatsApp connection fields are invalid." }, 400);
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
    return response({ error: "Only a business owner or manager can connect WhatsApp." }, 403);
  }

  const [organization, phone, receptionist] = await Promise.all([
    serviceClient.from("organizations")
      .select("id")
      .eq("id", organizationId)
      .eq("status", "active")
      .maybeSingle(),
    serviceClient.from("organization_phone_numbers")
      .select("id,phone_e164,status,verification_status")
      .eq("organization_id", organizationId)
      .eq("id", phoneNumberId)
      .maybeSingle(),
    serviceClient.from("receptionist_instances")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("id", receptionistInstanceId)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  if (organization.error || phone.error || receptionist.error) {
    return response({ error: "Business channel configuration could not be checked." }, 500);
  }
  if (!organization.data || !phone.data || phone.data.status !== "active" ||
    phone.data.verification_status !== "verified" || !receptionist.data) {
    return response({ error: "Choose an active, verified business number and an active receptionist." }, 422);
  }

  const version = (Deno.env.get("WHATSAPP_GRAPH_API_VERSION") || "v27.0").trim();
  if (!/^v[0-9]+\.[0-9]+$/.test(version)) {
    return response({ error: "WhatsApp Graph API version is invalid." }, 500);
  }

  let metaPhone: { id?: string; display_phone_number?: string; verified_name?: string };
  try {
    const metaResponse = await fetch(
      "https://graph.facebook.com/" + version + "/" + encodeURIComponent(providerPhoneNumberRef) +
        "?fields=id,display_phone_number,verified_name",
      {
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!metaResponse.ok) return response({ error: "Meta could not verify this phone number and access token." }, 422);
    metaPhone = await metaResponse.json();
  } catch {
    return response({ error: "Meta verification could not be reached. Please try again." }, 502);
  }

  const metaDisplayNumber = normalizeMetaDisplayNumber(metaPhone.display_phone_number ?? "");
  if (metaPhone.id !== providerPhoneNumberRef || metaDisplayNumber !== phone.data.phone_e164) {
    return response({ error: "The Meta phone number does not match the verified VELLARA business number." }, 422);
  }

  let metaBusinessAccount: { id?: string };
  try {
    const businessResponse = await fetch(
      "https://graph.facebook.com/" + version + "/" + encodeURIComponent(providerBusinessAccountRef) + "?fields=id",
      {
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!businessResponse.ok) return response({ error: "Meta could not verify the WhatsApp Business Account." }, 422);
    metaBusinessAccount = await businessResponse.json();
  } catch {
    return response({ error: "Meta Business Account verification could not be reached." }, 502);
  }
  if (metaBusinessAccount.id !== providerBusinessAccountRef) {
    return response({ error: "The Meta Business Account reference is invalid." }, 422);
  }

  // Confirm the supplied phone-number ID actually belongs to the supplied WABA.
  try {
    const numbersResponse = await fetch(
      "https://graph.facebook.com/" + version + "/" + encodeURIComponent(providerBusinessAccountRef) +
        "/phone_numbers?fields=id&limit=100",
      {
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!numbersResponse.ok) {
      return response({ error: "Meta could not verify the phone number belongs to this WhatsApp Business Account." }, 422);
    }
    const numbersResult = await numbersResponse.json();
    const belongsToBusinessAccount = Array.isArray(numbersResult?.data) &&
      numbersResult.data.some((item: { id?: string }) => item.id === providerPhoneNumberRef);
    if (!belongsToBusinessAccount) {
      return response({ error: "The selected Meta phone number does not belong to the selected WhatsApp Business Account." }, 422);
    }
  } catch {
    return response({ error: "Meta phone-number ownership verification could not be reached." }, 502);
  }

  // Subscribe this Meta app to the tenant's WhatsApp Business Account so the
  // app receives webhook events for the connected number.
  try {
    const subscriptionResponse = await fetch(
      "https://graph.facebook.com/" + version + "/" + encodeURIComponent(providerBusinessAccountRef) + "/subscribed_apps",
      {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!subscriptionResponse.ok) {
      return response({ error: "Meta could not subscribe this WhatsApp Business Account to VELLARA webhooks." }, 422);
    }
  } catch {
    return response({ error: "Meta webhook subscription could not be reached." }, 502);
  }

  let credentialsCiphertext: string;
  try {
    credentialsCiphertext = await encryptProviderCredential(accessToken, encryptionKey);
  } catch {
    return response({ error: "The provider credential could not be encrypted." }, 500);
  }

  const now = new Date().toISOString();
  const route = await serviceClient
    .from("receptionist_number_routes")
    .upsert({
      organization_id: organizationId,
      phone_number_id: phoneNumberId,
      receptionist_instance_id: receptionistInstanceId,
      channel: "whatsapp",
      is_enabled: false,
    }, { onConflict: "phone_number_id,channel,receptionist_instance_id" });
  if (route.error) return response({ error: "WhatsApp routing could not be configured." }, 500);

  const channel = await serviceClient
    .from("phone_number_channels")
    .upsert({
      organization_id: organizationId,
      phone_number_id: phoneNumberId,
      channel: "whatsapp",
      status: "active",
      connected_at: now,
      provider_phone_number_ref: providerPhoneNumberRef,
      provider_business_account_ref: providerBusinessAccountRef,
      credentials_ciphertext: credentialsCiphertext,
      credential_key_version: 1,
      credentials_updated_at: now,
    }, { onConflict: "phone_number_id,channel" });
  if (channel.error) return response({ error: "WhatsApp credentials could not be saved securely." }, 500);

  const enabledRoute = await serviceClient
    .from("receptionist_number_routes")
    .update({ is_enabled: true })
    .eq("organization_id", organizationId)
    .eq("phone_number_id", phoneNumberId)
    .eq("receptionist_instance_id", receptionistInstanceId)
    .eq("channel", "whatsapp");
  if (enabledRoute.error) {
    return response({ error: "Credentials were saved, but WhatsApp routing could not be activated. Contact support before retrying." }, 500);
  }

  return response({
    connected: true,
    channel: "whatsapp",
    phone_number: phone.data.phone_e164,
    verified_name: metaPhone.verified_name ?? null,
  });
});
