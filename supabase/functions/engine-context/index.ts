import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

type ContextRequest = {
  organization_id?: string;
  property_id?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const respond = (requestId: string, body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify({ request_id: requestId, ...body }), {
    status,
    headers: corsHeaders,
  });

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return respond(requestId, { success: false, error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, 405);
  }

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return respond(requestId, { success: false, error: { code: "AUTH_REQUIRED", message: "A signed-in workspace user is required." } }, 401);
  }

  let input: ContextRequest;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid body");
    input = raw as ContextRequest;
  } catch {
    return respond(requestId, { success: false, error: { code: "INVALID_JSON", message: "Request body must be a JSON object." } }, 400);
  }

  if (input.organization_id && !UUID.test(input.organization_id)) {
    return respond(requestId, { success: false, error: { code: "INVALID_ORGANIZATION_ID", message: "organization_id must be a valid UUID." } }, 400);
  }
  if (input.property_id && !UUID.test(input.property_id)) {
    return respond(requestId, { success: false, error: { code: "INVALID_PROPERTY_ID", message: "property_id must be a valid UUID." } }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return respond(requestId, { success: false, error: { code: "ENGINE_NOT_CONFIGURED", message: "Business context service is not configured." } }, 500);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) {
    return respond(requestId, { success: false, error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: memberships, error: membershipError } = await admin
    .from("organization_memberships")
    .select("organization_id, role, status")
    .eq("user_id", authData.user.id)
    .eq("status", "active");

  if (membershipError) {
    console.error("engine-context membership lookup failed", { requestId, code: membershipError.code });
    return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Workspace access could not be verified." } }, 500);
  }

  const activeMemberships = memberships || [];
  if (!activeMemberships.length) {
    return respond(requestId, { success: false, error: { code: "NO_ACTIVE_WORKSPACE", message: "This account has no active workspace membership." } }, 403);
  }

  let selected = input.organization_id
    ? activeMemberships.find((item) => item.organization_id === input.organization_id)
    : activeMemberships.length === 1 ? activeMemberships[0] : null;

  if (input.organization_id && !selected) {
    return respond(requestId, { success: false, error: { code: "WORKSPACE_ACCESS_DENIED", message: "You do not have active access to that workspace." } }, 403);
  }

  if (!selected) {
    const ids = activeMemberships.map((item) => item.organization_id);
    const { data: orgs, error: orgError } = await admin.from("organizations")
      .select("id, name").in("id", ids).eq("status", "active");
    if (orgError) {
      console.error("engine-context organization lookup failed", { requestId, code: orgError.code });
      return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Workspace options could not be loaded." } }, 500);
    }
    return respond(requestId, {
      success: false,
      status: "workspace_selection_required",
      error: { code: "WORKSPACE_SELECTION_REQUIRED", message: "Select the workspace for this request." },
      workspaces: (orgs || []).map((org) => ({
        id: org.id,
        name: org.name,
        role: activeMemberships.find((item) => item.organization_id === org.id)?.role,
      })),
    }, 409);
  }

  const organizationId = selected.organization_id;
  const role = String(selected.role || "");
  const isWorkspaceManager = ["owner", "manager"].includes(role);

  const { data: organization, error: organizationError } = await admin
    .from("organizations").select("id, name, status").eq("id", organizationId).eq("status", "active").maybeSingle();

  if (organizationError || !organization) {
    return respond(requestId, { success: false, error: { code: "WORKSPACE_UNAVAILABLE", message: "This workspace is unavailable." } }, 404);
  }

  const { data: business, error: businessError } = await admin
    .from("business_profiles")
    .select("business_type, display_name, description, contact_email, contact_phone_e164, website_url, country_code, timezone, currency, city, region")
    .eq("organization_id", organizationId).maybeSingle();

  if (businessError) {
    console.error("engine-context business profile lookup failed", { requestId, code: businessError.code });
    return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Business profile could not be loaded." } }, 500);
  }

  let propertyQuery = admin.from("properties")
    .select("id, name, vertical, property_type, listing_type, status, city, region, timezone_override, currency_override")
    .eq("organization_id", organizationId).eq("status", "active")
    .order("name", { ascending: true });

  if (input.property_id) propertyQuery = propertyQuery.eq("id", input.property_id);

  const { data: propertyRows, error: propertyError } = await propertyQuery;
  if (propertyError) {
    console.error("engine-context property lookup failed", { requestId, code: propertyError.code });
    return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Property context could not be loaded." } }, 500);
  }

  let accessibleProperties = propertyRows || [];
  if (input.property_id && !accessibleProperties.length) {
    return respond(requestId, { success: false, error: { code: "PROPERTY_NOT_FOUND", message: "The requested property is not available in this workspace." } }, 404);
  }

  if (!isWorkspaceManager) {
    const { data: assignments, error: assignmentError } = await admin
      .from("property_staff_assignments")
      .select("property_id")
      .eq("organization_id", organizationId)
      .eq("user_id", authData.user.id)
      .is("revoked_at", null);

    if (assignmentError) {
      console.error("engine-context property assignment lookup failed", { requestId, code: assignmentError.code });
      return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Property permissions could not be verified." } }, 500);
    }

    const allowedIds = new Set((assignments || []).map((item) => item.property_id));
    accessibleProperties = accessibleProperties.filter((property) => allowedIds.has(property.id));
    if (input.property_id && !accessibleProperties.length) {
      return respond(requestId, { success: false, error: { code: "PROPERTY_ACCESS_DENIED", message: "You do not have access to this property." } }, 403);
    }
  }

  const { data: receptionists, error: receptionistError } = await admin
    .from("receptionist_instances")
    .select("id, display_name, description, status, greeting, language_code, timezone")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (receptionistError) {
    console.error("engine-context receptionist lookup failed", { requestId, code: receptionistError.code });
    return respond(requestId, { success: false, error: { code: "CONTEXT_LOOKUP_FAILED", message: "Receptionist configuration could not be loaded." } }, 500);
  }

  return respond(requestId, {
    success: true,
    status: "resolved",
    context: {
      channel: "dashboard",
      user: { id: authData.user.id },
      membership: { role, organization_id: organizationId },
      organization,
      business,
      property: input.property_id ? accessibleProperties[0] : null,
      properties: accessibleProperties,
      receptionists: receptionists || [],
      locale: {
        timezone: (input.property_id ? accessibleProperties[0]?.timezone_override : null) || business?.timezone || "Africa/Accra",
        currency: (input.property_id ? accessibleProperties[0]?.currency_override : null) || business?.currency || "GHS",
        country_code: business?.country_code || "GH",
      },
    },
  });
});
