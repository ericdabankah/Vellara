import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.0";

type AdminClient = SupabaseClient<any, "public", any>;

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function allowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  if (origin === "http://localhost:5173") return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" &&
      (url.hostname === "vellara-37a.pages.dev" || url.hostname.endsWith(".vellara-37a.pages.dev"));
  } catch {
    return false;
  }
}

function response(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({ ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (origin && allowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

function publishableKey(): string {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string") return keys.default;
    } catch { /* fail closed */ }
  }
  throw new Error("Supabase publishable key is not configured.");
}

async function consumeVoiceQuota(admin: AdminClient, userId: string, action: "transcribe" | "speak") {
  const { data, error } = await admin.rpc("consume_receptionist_voice_quota", {
    p_user_id: userId,
    p_action: action,
  });
  if (error) throw new Error("Voice usage limiter is unavailable.");
  return data as { allowed: boolean; retry_after_seconds?: number; usage_id?: string };
}

async function completeVoiceUsage(
  admin: ReturnType<typeof createClient>,
  usageId: string,
  outcome: "success" | "upstream_error" | "empty_response",
  detailCode?: string,
) {
  const { error } = await admin.rpc("complete_receptionist_voice_usage", {
    p_usage_id: usageId,
    p_outcome: outcome,
    p_detail_code: detailCode ?? null,
  });
  if (error) console.error("Could not finalize voice usage event", error.message);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers(corsHeaders);
    if (allowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return response(405, { error: "Method not allowed." }, origin);

  try {
    const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return response(401, { error: "Sign in to use the VELLARA voice assistant." }, origin);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!supabaseUrl || !groqKey) return response(503, { error: "Voice services are not configured. Check the Supabase function secrets." }, origin);

    const client = createClient(supabaseUrl, publishableKey(), {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return response(401, { error: "Your session is invalid or expired. Sign in again." }, origin);

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceRoleKey) return response(503, { error: "Voice usage protection is not configured." }, origin);
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const form = await req.formData();
    const action = String(form.get("action") || "");
    if (action === "transcribe") {
      const audio = form.get("audio");
      if (!(audio instanceof File)) return response(400, { error: "A recorded audio file is required." }, origin);
      if (audio.size < 1024 || audio.size > 24 * 1024 * 1024) return response(413, { error: "Audio must be between 1 KB and 24 MB." }, origin);
      const allowedTypes = ["audio/webm", "audio/ogg", "audio/wav", "audio/mpeg", "audio/mp4", "audio/x-m4a"];
      if (audio.type && !allowedTypes.some((type) => audio.type.toLowerCase().startsWith(type))) {
        return response(415, { error: "This audio format is not supported. Use WebM, OGG, WAV, MP3 or M4A." }, origin);
      }
      const quota = await consumeVoiceQuota(admin, auth.user.id, "transcribe");
      if (!quota.allowed) {
        return response(429, { error: "You've reached the voice transcription limit. Please try again later." , retry_after_seconds: quota.retry_after_seconds ?? 60 }, origin);
      }
      const usageId = quota.usage_id!;
      const upstream = new FormData();
      upstream.append("file", audio, audio.name || "vellara-question.webm");
      upstream.append("model", "whisper-large-v3-turbo");
      upstream.append("response_format", "json");
      upstream.append("language", "en");
      upstream.append("temperature", "0");
      let result: Response;
      try {
        result = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}` },
          body: upstream,
          signal: AbortSignal.timeout(45000),
        });
      } catch (error) {
        console.error("Groq transcription request failed", error);
        await completeVoiceUsage(admin, usageId, "upstream_error", "groq_network_error");
        return response(502, { error: "Groq could not transcribe that recording. Please try again." }, origin);
      }
      if (!result.ok) {
        const detail = await result.text().catch(() => "");
        console.error("Groq transcription failed", result.status, detail.slice(0, 800));
        await completeVoiceUsage(admin, usageId, "upstream_error", `groq_${result.status}`);
        return response(result.status === 429 ? 429 : 502, { error: "Groq could not transcribe that recording. Please try again." }, origin);
      }
      let data: { text?: unknown };
      try {
        data = await result.json();
      } catch (error) {
        console.error("Groq transcription response was invalid JSON", error);
        await completeVoiceUsage(admin, usageId, "upstream_error", "invalid_groq_response");
        return response(502, { error: "Groq could not transcribe that recording. Please try again." }, origin);
      }
      const transcript = typeof data?.text === "string" ? data.text.trim().slice(0, 500) : "";
      if (!transcript) {
        await completeVoiceUsage(admin, usageId, "empty_response", "empty_transcript");
        return response(422, { error: "No clear speech was detected. Please record your question again." }, origin);
      }
      await completeVoiceUsage(admin, usageId, "success");
      return response(200, { ok: true, text: transcript, model: "whisper-large-v3-turbo" }, origin);
    }

    if (action === "speak") {
      const text = String(form.get("text") || "").trim();
      const voice = String(form.get("voice") || "hannah");
      const allowedVoices = ["autumn", "diana", "hannah", "austin", "daniel", "troy"];
      if (!text || text.length > 200) return response(400, { error: "Speech text must contain between 1 and 200 characters." }, origin);
      if (!allowedVoices.includes(voice)) return response(400, { error: "Choose a supported English voice." }, origin);
      const quota = await consumeVoiceQuota(admin, auth.user.id, "speak");
      if (!quota.allowed) {
        return response(429, { error: "You've reached the speech generation limit. Please try again later.", retry_after_seconds: quota.retry_after_seconds ?? 60 }, origin);
      }
      const usageId = quota.usage_id!;
      let result: Response;
      try {
        result = await fetch("https://api.groq.com/openai/v1/audio/speech", {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "canopylabs/orpheus-v1-english",
            input: text,
            voice,
            response_format: "wav",
          }),
          signal: AbortSignal.timeout(45000),
        });
      } catch (error) {
        console.error("Groq speech request failed", error);
        await completeVoiceUsage(admin, usageId, "upstream_error", "groq_network_error");
        return response(502, { error: "Groq could not generate speech right now." }, origin);
      }
      if (!result.ok) {
        const detail = await result.text().catch(() => "");
        console.error("Groq speech generation failed", result.status, detail.slice(0, 800));
        await completeVoiceUsage(admin, usageId, "upstream_error", `groq_${result.status}`);
        return response(result.status === 429 ? 429 : 502, { error: "Groq could not generate speech right now." }, origin);
      }
      let audio: Uint8Array;
      try {
        audio = new Uint8Array(await result.arrayBuffer());
      } catch (error) {
        console.error("Groq speech response could not be read", error);
        await completeVoiceUsage(admin, usageId, "upstream_error", "unreadable_groq_response");
        return response(502, { error: "Groq could not generate speech right now." }, origin);
      }
      if (!audio.length || audio.length > 8 * 1024 * 1024) {
        await completeVoiceUsage(admin, usageId, "upstream_error", "invalid_audio_size");
        return response(502, { error: "The generated audio was empty or too large." }, origin);
      }
      await completeVoiceUsage(admin, usageId, "success");
      return response(200, { ok: true, audio_base64: toBase64(audio), mime_type: "audio/wav", model: "canopylabs/orpheus-v1-english", voice }, origin);
    }

    return response(400, { error: "Choose a supported voice action." }, origin);
  } catch (error) {
    console.error("receptionist-voice failed", error);
    return response(500, { error: "The VELLARA voice service could not complete that request." }, origin);
  }
});
