import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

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
  const headers = new Headers({ ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" });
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

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers(corsHeaders);
    if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return respond(405, { error: "Method not allowed." }, origin);

  try {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return respond(401, { error: "Sign in to search business knowledge." }, origin);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) throw new Error("Supabase function configuration is incomplete.");
    const client = createClient(supabaseUrl, publishableKey(), {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return respond(401, { error: "Your session is invalid or expired. Sign in again." }, origin);

    const payload = await req.json().catch(() => null);
    const organizationId = payload?.organization_id;
    const query = typeof payload?.query === "string" ? payload.query.trim() : "";
    const propertyId = payload?.property_id || null;
    const receptionistId = payload?.receptionist_id || null;
    const limit = Math.max(1, Math.min(10, Number(payload?.limit) || 6));

    if (typeof organizationId !== "string" || !uuidPattern.test(organizationId)) {
      return respond(400, { error: "A valid organization_id is required." }, origin);
    }
    if (query.length < 2 || query.length > 500) {
      return respond(400, { error: "Search questions must be between 2 and 500 characters." }, origin);
    }
    if (propertyId !== null && (typeof propertyId !== "string" || !uuidPattern.test(propertyId))) {
      return respond(400, { error: "property_id must be a valid UUID." }, origin);
    }
    if (receptionistId !== null && (typeof receptionistId !== "string" || !uuidPattern.test(receptionistId))) {
      return respond(400, { error: "receptionist_id must be a valid UUID." }, origin);
    }

    if (receptionistId) {
      const { data: receptionist, error } = await client
        .from("receptionist_instances")
        .select("id,display_name,status,configuration")
        .eq("id", receptionistId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (error) throw error;
      if (!receptionist) return respond(404, { error: "Receptionist not found in this workspace." }, origin);
    }

    let search = client
      .from("receptionist_knowledge_entries")
      .select("id,property_id,category,title,body,tags,source_type,updated_at")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .textSearch("search_document", query, { type: "websearch", config: "simple" })
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (propertyId) search = search.or(`property_id.is.null,property_id.eq.${propertyId}`);
    else search = search.is("property_id", null);

    const { data: entries, error: searchError } = await search;
    if (searchError) throw searchError;

    const safeEntries = (entries || []).map((entry) => ({
      id: entry.id,
      property_id: entry.property_id,
      category: entry.category,
      title: entry.title,
      body: entry.body,
      tags: entry.tags || [],
      source_type: entry.source_type,
      updated_at: entry.updated_at,
    }));
    const context = safeEntries.map((entry, index) =>
      `[${index + 1}] ${entry.category.toUpperCase()}: ${entry.title}\n${entry.body}`
    ).join("\n\n");

    return respond(200, {
      ok: true,
      organization_id: organizationId,
      property_id: propertyId,
      matched_count: safeEntries.length,
      entries: safeEntries,
      context,
      instruction: "Use only these retrieved business facts for business-specific answers. If the answer is not present, say it is not confirmed and offer a human handover. Do not invent prices, availability, policies, or services.",
    }, origin);
  } catch (error) {
    console.error("receptionist-knowledge-context failed", error);
    return respond(500, { error: "Business knowledge could not be retrieved right now." }, origin);
  }
});
