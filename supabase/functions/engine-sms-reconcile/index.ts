import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { decryptProviderCredential } from "../_shared/engine/whatsapp-security.ts";
import { normalizeMnotifyRecipient } from "../_shared/engine/twilio-webhook-security.ts";

type OutboxRow = {
  id: string;
  organization_id: string;
  phone_number_id: string;
  recipient_e164: string;
  provider_message_id: string;
};

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

function normalizeMnotifyStatus(value: string): string | null {
  switch (value.trim().toLowerCase()) {
    case "delivered": return "delivered";
    case "failed":
    case "undelivered":
    case "rejected": return "failed";
    case "submitted":
    case "sent":
    case "queued": return "sent";
    default: return null;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const expected = Deno.env.get("SMS_WORKER_SECRET") ?? "";
  const supplied = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !constantTimeEqual(expected, supplied)) return new Response("Unauthorized", { status: 401 });

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const encryptionKey = Deno.env.get("WHATSAPP_CREDENTIALS_ENCRYPTION_KEY") ?? "";
  if (!url || !key || !encryptionKey) return Response.json({ error: "SMS reconciliation is not configured." }, { status: 503 });

  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const rowsResult = await client.from("sms_outbox")
    .select("id,organization_id,phone_number_id,recipient_e164,provider_message_id")
    .eq("provider_code", "mnotify")
    .in("status", ["sent", "unknown"])
    .not("provider_message_id", "is", null)
    .or("delivery_checked_at.is.null,delivery_checked_at.lt." + staleBefore)
    .order("accepted_at", { ascending: true })
    .limit(25);
  if (rowsResult.error) return Response.json({ error: "MNotify delivery candidates could not be loaded." }, { status: 500 });

  const unresolvedResult = await client.from("sms_outbox")
    .select("id", { count: "exact", head: true })
    .eq("provider_code", "mnotify")
    .eq("status", "unknown")
    .is("provider_message_id", null);
  if (unresolvedResult.error) {
    return Response.json({ error: "Ambiguous MNotify outcomes could not be counted." }, { status: 500 });
  }
  const unknownWithoutReference = unresolvedResult.count ?? 0;
  let checked = 0;
  let delivered = 0;
  let failed = 0;
  let pending = 0;
  for (const row of (rowsResult.data ?? []) as OutboxRow[]) {
    const channel = await client.from("phone_number_channels")
      .select("credentials_ciphertext,provider_code")
      .eq("organization_id", row.organization_id)
      .eq("phone_number_id", row.phone_number_id)
      .eq("channel", "sms")
      .eq("status", "active")
      .eq("provider_code", "mnotify")
      .maybeSingle();
    if (channel.error || !channel.data?.credentials_ciphertext) continue;

    let credentials: Record<string, string>;
    try {
      credentials = JSON.parse(await decryptProviderCredential(channel.data.credentials_ciphertext, encryptionKey, "sms"));
    } catch {
      continue;
    }
    const apiKey = credentials.api_key?.trim();
    if (!apiKey) continue;

    const endpoint = new URL("https://api.mnotify.com/api/campaign/" + encodeURIComponent(row.provider_message_id));
    endpoint.searchParams.set("key", apiKey);
    let response: Response;
    try {
      response = await fetch(endpoint, { method: "GET", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    } catch {
      continue;
    }
    if (!response.ok) continue;
    const payload = await response.json().catch(() => null);
    const reports = Array.isArray(payload?.report) ? payload.report : payload?.report ? [payload.report] : [];
    const wantedRecipient = normalizeMnotifyRecipient(row.recipient_e164);
    const report = reports.find((item: Record<string, unknown>) =>
      normalizeMnotifyRecipient(String(item.recipient ?? "")) === wantedRecipient
    );
    if (!report || typeof report.status !== "string") continue;

    const normalizedStatus = normalizeMnotifyStatus(report.status);
    if (!normalizedStatus) continue;
    const applied = await client.rpc("apply_sms_delivery_status", {
      p_outbox_id: row.id,
      p_provider_code: "mnotify",
      p_provider_message_id: row.provider_message_id,
      p_provider_status: String(report.status).slice(0,80),
      p_error_code: normalizedStatus === "failed" ? String(report.status).slice(0,80) : null,
    });
    if (applied.error) continue;
    checked++;
    if (normalizedStatus === "delivered") delivered++;
    else if (normalizedStatus === "failed") failed++;
    else pending++;
  }
  return Response.json({ candidates: rowsResult.data?.length ?? 0, checked, delivered, failed, pending, unknown_without_provider_reference: unknownWithoutReference, manual_review_required: unknownWithoutReference });
});
