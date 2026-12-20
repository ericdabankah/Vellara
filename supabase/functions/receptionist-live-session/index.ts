import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isAllowedOrigin(origin: string | null): boolean {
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

function respond(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({
    ...corsHeaders,
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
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

async function safetyIdentifier(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function historyItem(role: string, content: string) {
  return {
    type: "message",
    role,
    content: [{
      type: role === "assistant" ? "output_text" : "input_text",
      text: content,
    }],
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers(corsHeaders);
    if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return respond(405, { error: "Method not allowed." }, origin);
  if (!isAllowedOrigin(origin)) return respond(403, { error: "This origin is not allowed to create VELLARA voice sessions." }, origin);

  try {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return respond(401, { error: "Sign in before starting VELLARA live voice." }, origin);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const openaiKey = Deno.env.get("OPENAI_API_KEY");
    if (!supabaseUrl) throw new Error("Supabase function configuration is incomplete.");
    if (!openaiKey) return respond(503, {
      error: "Live voice is not configured yet. Add OPENAI_API_KEY to the Supabase Edge Function secrets.",
      code: "OPENAI_API_KEY_MISSING",
    }, origin);

    const rawBody = await req.text();
    if (rawBody.length > 90000) return respond(413, { error: "The voice connection offer is too large." }, origin);
    const payload = JSON.parse(rawBody || "{}");
    const organizationId = payload?.organization_id;
    const sdp = typeof payload?.sdp === "string" ? payload.sdp : "";
    const requestedConversationId = payload?.conversation_id || null;

    if (typeof organizationId !== "string" || !uuidPattern.test(organizationId)) {
      return respond(400, { error: "A valid workspace is required." }, origin);
    }
    if (!sdp.trim() || sdp.length > 80000) {
      return respond(400, { error: "A valid WebRTC connection offer is required." }, origin);
    }
    if (requestedConversationId !== null &&
      (typeof requestedConversationId !== "string" || !uuidPattern.test(requestedConversationId))) {
      return respond(400, { error: "The saved conversation reference is invalid." }, origin);
    }

    const client = createClient(supabaseUrl, publishableKey(), {
      global: { headers: { Authorization: \`Bearer \${token}\` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return respond(401, { error: "Your session is invalid or expired. Sign in again." }, origin);

    const { data: membership, error: membershipError } = await client
      .from("organization_memberships")
      .select("organization_id,role")
      .eq("organization_id", organizationId)
      .eq("user_id", auth.user.id)
      .eq("status", "active")
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) return respond(403, { error: "You do not have active access to this VELLARA workspace." }, origin);
    if (!["owner", "manager", "operations"].includes(String(membership.role || ""))) {
      return respond(403, { error: "Your workspace role does not have access to the owner voice assistant." }, origin);
    }

    const { data: organization, error: organizationError } = await client
      .from("organizations")
      .select("id,status")
      .eq("id", organizationId)
      .eq("status", "active")
      .maybeSingle();
    if (organizationError) throw organizationError;
    if (!organization) return respond(403, { error: "This VELLARA workspace is not active." }, origin);

    let conversationId: string | null = requestedConversationId as string | null;
    let history: Array<Record<string, unknown>> = [];
    if (conversationId) {
      const { data: existing, error: conversationError } = await client
        .from("receptionist_conversations")
        .select("id,status")
        .eq("id", conversationId)
        .eq("organization_id", organizationId)
        .eq("channel", "owner_desk")
        .eq("created_by", auth.user.id)
        .maybeSingle();
      if (conversationError) throw conversationError;
      if (!existing || existing.status !== "open") {
        conversationId = null;
      } else {
        const { data: messages, error: historyError } = await client
          .from("receptionist_conversation_messages")
          .select("role,content")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(10);
        if (historyError) throw historyError;
        history = (messages || []).reverse()
          .filter((item: { role?: string; content?: string }) =>
            ["user", "assistant"].includes(String(item.role)) &&
            typeof item.content === "string" && item.content.trim()
          )
          .map((item: { role: string; content: string }) =>
            historyItem(item.role, item.content.slice(0, 1400))
          );
      }
    }

    const instructions = [
      "You are VELLARA, the private live voice assistant for the authenticated owner using the VELLARA business desk.",
      "Speak in natural, warm, feminine-presenting English at a comfortable normal conversational pace. Be clear, relaxed and human, never robotic, theatrical or like a phone menu.",
      "Use short, useful replies. Avoid repeating the same acknowledgement. Let the owner finish speaking. If interrupted, yield promptly and respond to the latest request.",
      "You can handle greetings, simple conversation and clarifying questions directly.",
      "Business-specific facts, current operating figures and desk actions must be delegated to the application's backend. Never invent property details, prices, availability, booking states, payment states, revenue, guest information or other live records.",
      "Backend tools available through the application: retrieve verified business knowledge using Groq; retrieve workspace-scoped operational figures; navigate the owner desk to Properties, Bookings, Guest Inbox, AI Calls & Records or the Main Desk.",
      "Generate <|SpawnThinking|> before answering any request that needs verified business knowledge, live records or a desk action. Do not guess while waiting. If a request is unclear, ask one short clarification instead of delegating.",
      "The application checks workspace permissions and runs all backend operations. You must never claim a booking, payment, refund, cancellation or message has been completed unless the application returns verified confirmation. The current owner voice tools are read-only business lookups and desk navigation.",
      "Do not reveal private owner conversation content to guests. This is an owner-only assistant.",
      "If the owner says stop listening, microphone off, turn the microphone off, go to sleep, that's all, or goodbye, stop the conversation and wait for the owner to turn the microphone back on.",
    ].join("\n");

    const session = {
      model: "gpt-live-1",
      store: false,
      instructions,
      audio: { output: { voice: "gleam" } },
      delegation: { type: "client", acknowledgement_delay_ms: 650 },
      input: [
        {
          type: "message",
          role: "developer",
          content: [{
            type: "input_text",
            text: "Greet the owner now in English. Say: Hi, I'm VELLARA. What can I help you with today? Then pause and listen.",
          }],
        },
        ...history,
      ],
    };

    const response = await fetch("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: {
        "Authorization": \`Bearer \${openaiKey}\`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": await safetyIdentifier(auth.user.id),
      },
      body: JSON.stringify({
        session,
        transport: { type: "webrtc", sdp },
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!response.ok) {
      const providerError = await response.text().catch(() => "");
      console.error("GPT-Live session creation failed", response.status, providerError.slice(0, 1200));
      if (response.status === 401 || response.status === 403) {
        return respond(502, { error: "The OpenAI API key is invalid or does not have GPT-Live access." }, origin);
      }
      if (response.status === 429) {
        return respond(429, { error: "VELLARA live voice is temporarily at its session limit. Try again shortly." }, origin);
      }
      return respond(502, { error: "VELLARA could not start a live voice session. Please try again." }, origin);
    }

    const result = await response.json();
    const answerSdp = result?.transport?.sdp;
    const sessionId = result?.session?.id;
    if (typeof answerSdp !== "string" || !answerSdp.trim() || typeof sessionId !== "string") {
      console.error("GPT-Live returned an incomplete WebRTC session response.");
      return respond(502, { error: "The live voice provider returned an incomplete connection response." }, origin);
    }

    return respond(201, {
      ok: true,
      session_id: sessionId,
      sdp: answerSdp,
      conversation_id: conversationId,
    }, origin);
  } catch (error) {
    console.error("receptionist-live-session failed", error);
    return respond(500, { error: "VELLARA could not start a live voice session." }, origin);
  }
});
