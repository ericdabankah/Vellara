import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://vellara-37a.pages.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$/i;

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && origin !== corsHeaders["Access-Control-Allow-Origin"]) {
    return new Response("Origin not allowed", { status: 403 });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return respond(401, { error: "A signed-in session is required." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { error: "The secure cleanup service is not configured." });
  }

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const token = authorization.slice("Bearer ".length);
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return respond(401, { error: "Your session could not be verified." });

    const body = await req.json();
    const organizationId = String(body?.organizationId ?? "");
    const propertyId = String(body?.propertyId ?? "");
    const storagePath = String(body?.storagePath ?? "");
    if (!uuidPattern.test(organizationId) || !uuidPattern.test(propertyId)) {
      return respond(400, { error: "The property scope is invalid." });
    }
    const pathParts = storagePath.split("/");
    if (
      pathParts.length !== 3 ||
      pathParts[0] !== organizationId ||
      pathParts[1] !== propertyId ||
      !objectPattern.test(pathParts[2])
    ) {
      return respond(400, { error: "The storage object path is invalid." });
    }

    const { data: membership, error: membershipError } = await userClient
      .from("organization_memberships")
      .select("role")
      .eq("organization_id", organizationId)
      .eq("user_id", authData.user.id)
      .eq("status", "active")
      .maybeSingle();
    if (membershipError || !membership || !["owner", "manager", "operations"].includes(membership.role)) {
      return respond(403, { error: "You do not have permission to clean up uploads for this property." });
    }

    const { data: property, error: propertyError } = await userClient
      .from("properties")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("id", propertyId)
      .eq("status", "active")
      .maybeSingle();
    if (propertyError || !property) {
      return respond(403, { error: "The property is unavailable or you do not have access to it." });
    }

    const { data: mediaRecord, error: mediaLookupError } = await userClient
      .from("property_media")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("property_id", propertyId)
      .eq("storage_path", storagePath)
      .maybeSingle();
    if (mediaLookupError) return respond(500, { error: "The upload record could not be checked safely." });
    if (mediaRecord) return respond(409, { error: "This file is already attached to a saved property image." });

    const { error: removeError } = await adminClient.storage.from("property-assets").remove([storagePath]);
    if (removeError) return respond(500, { error: "The orphaned storage object could not be removed." });

    return respond(200, { ok: true });
  } catch (error) {
    console.error("Property upload cleanup failed:", error);
    return respond(500, { error: "The cleanup request could not be completed." });
  }
});
