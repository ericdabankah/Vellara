import { createClient } from "npm:@supabase/supabase-js@2.57.0";

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function signMetaPayload(raw: Uint8Array, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(new TextEncoder().encode(appSecret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, asArrayBuffer(raw));
  return "sha256=" + toHex(new Uint8Array(signature));
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const workerSecret = Deno.env.get("WHATSAPP_RETRY_WORKER_SECRET") ?? "";
  const suppliedSecret = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!workerSecret || !constantTimeEqual(workerSecret, suppliedSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
  if (!supabaseUrl || !serviceKey || !appSecret) {
    return Response.json({ error: "Retry worker configuration is incomplete." }, { status: 503 });
  }

  const client = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const claimed = await client.rpc("claim_whatsapp_retry_events", { p_batch_size: 10 });
  if (claimed.error) {
    return Response.json({ error: "Due WhatsApp retry events could not be claimed." }, { status: 500 });
  }

  const rows: Array<{ event_id: string; retry_payload: unknown; attempt_count: number }> = claimed.data ?? [];
  let deliveredToWebhook = 0;
  let failed = 0;
  const webhookUrl = supabaseUrl.replace(/\/+$/, "") + "/functions/v1/engine-whatsapp-webhook";

  for (const row of rows) {
    try {
      const raw = new TextEncoder().encode(JSON.stringify(row.retry_payload));
      const signature = await signMetaPayload(raw, appSecret);
      const result = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Hub-Signature-256": signature,
          "X-Vellara-Retry-Event-Id": row.event_id,
          "X-Vellara-Retry-Secret": workerSecret,
        },
        body: raw,
        signal: AbortSignal.timeout(25000),
      });
      if (!result.ok) {
        const failure = await client.rpc("fail_whatsapp_channel_event", {
          p_event_id: row.event_id,
          p_error: "Retry webhook returned HTTP " + result.status,
        });
        if (failure.error) {
          await client.from("receptionist_channel_events")
            .update({ processing_status: "failed", next_retry_at: null, last_error: "Retry webhook failed and retry scheduling failed." })
            .eq("id", row.event_id);
        }
        failed++;
      } else {
        deliveredToWebhook++;
      }
    } catch (error) {
      await client.rpc("fail_whatsapp_channel_event", {
        p_event_id: row.event_id,
        p_error: error instanceof Error ? error.message : "Retry worker request failed",
      });
      failed++;
    }
  }

  return Response.json({
    claimed: rows.length,
    delivered_to_webhook: deliveredToWebhook,
    failed,
  });
});
