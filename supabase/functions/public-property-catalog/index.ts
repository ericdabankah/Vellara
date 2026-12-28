import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const organizationId = new URL(req.url).searchParams.get("organization_id") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    return json({ error: "A valid workspace ID is required." }, 400);
  }
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "Catalog service is not configured." }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: business, error: businessError } = await admin.from("business_profiles")
    .select("organization_id,display_name,description,contact_phone_e164,city,region,currency")
    .eq("organization_id", organizationId).maybeSingle();
  if (businessError) return json({ error: "Business profile could not be loaded." }, 500);
  if (!business) return json({ error: "This business website is not available." }, 404);
  const { data: rows, error: propertyError } = await admin.from("properties")
    .select("id,name,listing_type,description,city,region,address_line_1,nightly_price_minor,guest_capacity,bedrooms,bathrooms,size_sqm,amenities,is_available,created_at,currency_override")
    .eq("organization_id", organizationId).eq("status", "active").eq("is_available", true).order("created_at", { ascending: false });
  if (propertyError) return json({ error: "Published properties could not be loaded." }, 500);
  const ids = (rows || []).map((row: Record<string, unknown>) => String(row.id));
  let media: Record<string, unknown>[] = [];
  if (ids.length) {
    const { data, error } = await admin.from("property_media")
      .select("id,property_id,storage_path,alt_text,display_order,is_cover")
      .eq("organization_id", organizationId).in("property_id", ids).order("display_order", { ascending: true });
    if (error) return json({ error: "Property photographs could not be loaded." }, 500);
    media = data || [];
  }
  const imageByProperty = new Map<string, string>();
  for (const item of media) {
    const propertyId = String(item.property_id);
    if (!imageByProperty.has(propertyId) || item.is_cover === true) {
      const { data: signed, error } = await admin.storage.from("property-assets")
        .createSignedUrl(String(item.storage_path), 3600);
      if (!error && signed?.signedUrl) imageByProperty.set(propertyId, signed.signedUrl);
    }
  }
  let owner = false;
  const bearer = req.headers.get("Authorization");
  if (bearer?.startsWith("Bearer ")) {
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: bearer } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (userData.user) {
      const { data: membership } = await admin.from("organization_memberships")
        .select("role,status").eq("organization_id", organizationId)
        .eq("user_id", userData.user.id).eq("status", "active").maybeSingle();
      owner = ["owner", "manager"].includes(String(membership?.role || ""));
    }
  }
  const properties = (rows || []).map((row: Record<string, unknown>) => ({
    id: row.id, name: row.name, type: row.listing_type || "Property",
    loc: [row.address_line_1, row.city, row.region].filter(Boolean).join(", "),
    price: Number(row.nightly_price_minor || 0) / 100, cap: Number(row.guest_capacity || 0),
    beds: Number(row.bedrooms || 0), baths: Number(row.bathrooms || 0), size: row.size_sqm,
    am: row.amenities || [], desc: row.description || "", img: imageByProperty.get(String(row.id)) || "",
    avail: row.is_available !== false, ts: new Date(String(row.created_at)).getTime(),
    currency: row.currency_override || business.currency || "GHS",
  }));
  return json({ business: {
    name: business.display_name, description: business.description || "",
    phone: business.contact_phone_e164 || "", city: business.city || "",
    region: business.region || "", currency: business.currency || "GHS",
  }, owner, properties });
});