import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { createSmsProviderRegistry } from "../_shared/engine/sms-provider-registry.ts";
import { SmsProviderError, sendSms, type SmsProviderCredentials } from "../_shared/engine/sms-provider.ts";
import { decryptProviderCredential } from "../_shared/engine/whatsapp-security.ts";

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

type ClaimedSms = {
  outbox_id: string;
  organization_id: string;
  conversation_id: string;
  message_id: string;
  phone_number_id: string;
  recipient_e164: string;
  sender_id: string;
  message_text: string;
  provider_code: string;
  idempotency_key: string;
  attempt_count: number;
};

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const workerSecret = Deno.env.get("SMS_WORKER_SECRET") ?? "";
  const suppliedSecret = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!workerSecret || !constantTimeEqual(workerSecret, suppliedSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const encryptionKey = Deno.env.get("WHATSAPP_CREDENTIALS_ENCRYPTION_KEY") ?? "";
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    return Response.json({ error: "SMS dispatch worker configuration is incomplete." }, { status: 503 });
  }

  const client = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const claimed = await client.rpc("claim_sms_outbox", { p_batch_size: 10 });
  if (claimed.error) return Response.json({ error: "Due SMS messages could not be claimed." }, { status: 500 });

  const rows = (claimed.data ?? []) as ClaimedSms[];
  const registry = createSmsProviderRegistry();
  let accepted = 0;
  let failed = 0;
  let unknown = 0;

  for (const row of rows) {
    // Configuration and decryption happen before any provider request. Failures
    // here are known not to have transmitted a message and are not retried.
    const channel = await client.from("phone_number_channels")
      .select("provider_code,provider_config,credentials_ciphertext,status")
      .eq("organization_id", row.organization_id)
      .eq("phone_number_id", row.phone_number_id)
      .eq("channel", "sms")
      .eq("status", "active")
      .maybeSingle();

    if (channel.error || !channel.data?.credentials_ciphertext ||
      channel.data.provider_code !== row.provider_code) {
      await client.rpc("fail_sms_outbox", {
        p_outbox_id: row.outbox_id,
        p_error: "The configured SMS channel or encrypted credentials are unavailable.",
        p_retryable: false,
        p_outcome_unknown: false,
      });
      failed++;
      continue;
    }

    const config = channel.data.provider_config as Record<string, unknown>;
    if (config?.sender_id !== row.sender_id) {
      await client.rpc("fail_sms_outbox", {
        p_outbox_id: row.outbox_id,
        p_error: "SMS sender configuration changed after this message was queued.",
        p_retryable: false,
        p_outcome_unknown: false,
      });
      failed++;
      continue;
    }

    let credentials: SmsProviderCredentials;
    try {
      credentials = JSON.parse(await decryptProviderCredential(
        channel.data.credentials_ciphertext,
        encryptionKey,
        "sms",
      ));
      if (!credentials || typeof credentials !== "object" || Array.isArray(credentials)) {
        throw new Error("Invalid decrypted credential payload.");
      }
    } catch {
      await client.rpc("fail_sms_outbox", {
        p_outbox_id: row.outbox_id,
        p_error: "SMS provider credentials could not be decrypted.",
        p_retryable: false,
        p_outcome_unknown: false,
      });
      failed++;
      continue;
    }

    let statusCallbackUrl: string | undefined;
    if (row.provider_code === "twilio" && Deno.env.get("SMS_TWILIO_STATUS_CALLBACK_URL")) {
      try {
        const callback = new URL(Deno.env.get("SMS_TWILIO_STATUS_CALLBACK_URL")!);
        if (callback.protocol !== "https:") throw new Error("HTTPS is required.");
        callback.searchParams.set("outbox_id", row.outbox_id);
        statusCallbackUrl = callback.toString();
      } catch {
        await client.rpc("fail_sms_outbox", {
          p_outbox_id: row.outbox_id,
          p_error: "Twilio status callback URL must be a valid HTTPS endpoint.",
          p_retryable: false,
          p_outcome_unknown: false,
        });
        failed++;
        continue;
      }
    }

    try {
      const result = await sendSms(registry, row.provider_code, {
        to: row.recipient_e164,
        from: row.sender_id,
        text: row.message_text,
        idempotencyKey: row.idempotency_key,
        ...(statusCallbackUrl ? { statusCallbackUrl } : {}),
      }, credentials);

      const completed = await client.rpc("complete_sms_outbox", {
        p_outbox_id: row.outbox_id,
        p_provider_message_id: result.providerMessageId,
        p_provider_status: result.providerStatus ?? null,
      });
      if (completed.error) {
        // The provider accepted the request but DB acknowledgement failed.
        // Never resend automatically; expire to unknown for reconciliation.
        await client.rpc("fail_sms_outbox", {
          p_outbox_id: row.outbox_id,
          p_error: "Provider accepted SMS but VELLARA could not persist acceptance.",
          p_retryable: false,
          p_outcome_unknown: true,
        });
        unknown++;
      } else {
        accepted++;
      }
    } catch (error) {
      const providerError = error instanceof SmsProviderError ? error : null;
      const isUnknown = providerError?.outcome === "unknown" ||
        !(error instanceof SmsProviderError);
      const retryable = !isUnknown && providerError?.retryable === true;
      const message = providerError
        ? providerError.message
        : "SMS provider request ended with an ambiguous outcome.";
      const failure = await client.rpc("fail_sms_outbox", {
        p_outbox_id: row.outbox_id,
        p_error: message,
        p_retryable: retryable,
        p_outcome_unknown: isUnknown,
      });
      if (failure.error || isUnknown) unknown++;
      else failed++;
    }
  }

  return Response.json({ claimed: rows.length, accepted, failed, unknown });
});
