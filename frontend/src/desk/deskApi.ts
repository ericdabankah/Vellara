/**
 * The only file in the desk pages that talks to Supabase.
 * Reads go through row-level security. The browser never writes payments, pass tokens or receipts:
 * check-in, check-out and receipts use their own runtimes, which call the Edge Functions.
 */
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { mapDeskError, withTag } from "./logic";
import type { BusinessRow, CallRow, DeskData, GuestRow, PhoneNumberRow, PropertyRow, ReceptionistRow, RouteRow, SetupData } from "./types";

export const NOT_CONNECTED = "Not connected yet. This needs a backend operation.";
const LIMIT = { guests: 500, reservations: 1000, folios: 1000, items: 3000, payments: 1000, receipts: 200, deliveries: 500, events: 100 };

export function activeWorkspaceId(): string {
  try { return window.localStorage.getItem("vellara.activeWorkspaceId") || ""; } catch { return ""; }
}

type Result = { data: unknown[] | null; error: { message: string } | null };
async function load<T>(table: string, query: PromiseLike<Result>, limit: number, out: DeskData): Promise<T[]> {
  try {
    const { data, error } = await query;
    if (error) { out.errors[table] = mapDeskError(error); return []; }
    const rows = (data ?? []) as T[];
    if (rows.length >= limit) out.truncated.push(table);
    return rows;
  } catch (error) { out.errors[table] = mapDeskError(error); return []; }
}

export async function loadDeskData(): Promise<DeskData> {
  const organizationId = activeWorkspaceId();
  const out: DeskData = { organizationId, guests: [], rooms: [], reservations: [], folios: [], items: [], payments: [], receipts: [], deliveries: [], events: [], errors: {}, truncated: [] };
  if (!organizationId) throw new Error("Select an active workspace to see this page.");
  if (!isSupabaseConfigured || !supabase) throw new Error("The workspace connection is not configured.");
  const org = organizationId, sb = supabase;
  const [guests, rooms, reservations, folios, items, payments, receipts, deliveries, events] = await Promise.all([
    load<DeskData["guests"][number]>("guests", sb.from("guests").select("id,guest_code,full_name,phone_e164,email,notes,tags,source,created_at,last_seen_at").eq("organization_id", org).order("created_at", { ascending: false }).limit(LIMIT.guests), LIMIT.guests, out),
    load<DeskData["rooms"][number]>("rooms", sb.from("rooms").select("id,property_id,room_number,room_type,capacity,status,nightly_rate_minor,currency").eq("organization_id", org).order("room_number"), 9999, out),
    load<DeskData["reservations"][number]>("reservations", sb.from("reservations").select("id,guest_id,room_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,total_amount_minor,discount_amount_minor,discount_reason,currency,created_at").eq("organization_id", org).order("arrival_date", { ascending: false }).limit(LIMIT.reservations), LIMIT.reservations, out),
    load<DeskData["folios"][number]>("folios", sb.from("folios").select("id,stay_id,status,currency,deposit_held").eq("organization_id", org).limit(LIMIT.folios), LIMIT.folios, out),
    load<DeskData["items"][number]>("folio_items", sb.from("folio_items").select("id,folio_id,label,amount,item_type").eq("organization_id", org).limit(LIMIT.items), LIMIT.items, out),
    load<DeskData["payments"][number]>("payments", sb.from("payments").select("id,folio_id,property_id,method,amount,status,provider,created_at").eq("organization_id", org).order("created_at", { ascending: false }).limit(LIMIT.payments), LIMIT.payments, out),
    load<DeskData["receipts"][number]>("receipts", sb.from("receipts").select("id,stay_id,receipt_no,seal_hash,issued_at,snapshot").eq("organization_id", org).order("issued_at", { ascending: false }).limit(LIMIT.receipts), LIMIT.receipts, out),
    load<DeskData["deliveries"][number]>("receipt_deliveries", sb.from("receipt_deliveries").select("id,receipt_id,channel,status,sent_at").eq("organization_id", org).limit(LIMIT.deliveries), LIMIT.deliveries, out),
    load<DeskData["events"][number]>("activity_events", sb.from("activity_events").select("id,event_type,entity_type,entity_id,summary,created_at").eq("organization_id", org).order("created_at", { ascending: false }).limit(LIMIT.events), LIMIT.events, out),
  ]);
  return { ...out, guests, rooms, reservations, folios, items, payments, receipts, deliveries, events };
}

/** VIP is a tag on the guest. Only owner, manager and operations roles pass the guests update policy. */
export async function setGuestVip(guest: GuestRow, vip: boolean): Promise<string[]> {
  if (!supabase) throw new Error("The workspace connection is not configured.");
  const tags = withTag(guest.tags, "vip", vip);
  const { data, error } = await supabase.from("guests").update({ tags }).eq("id", guest.id).eq("organization_id", activeWorkspaceId()).select("tags").single();
  if (error) throw new Error(mapDeskError(error, "The VIP tag could not be saved."));
  return ((data as { tags: string[] | null } | null)?.tags ?? tags) as string[];
}

/** Workspace records for Calls, Properties and Settings. Same rules as loadDeskData: RLS filters rows, real errors are reported per table. */
/** Minimal Calls page payload. Avoid fetching reservations, folios and receipts just to render the call log. */
export async function loadCallPageData(): Promise<{ organizationId: string; calls: CallRow[]; guests: GuestRow[]; errors: Record<string, string>; truncated: string[] }> {
  const organizationId = activeWorkspaceId();
  if (!organizationId) throw new Error("Select an active workspace to see this page.");
  if (!isSupabaseConfigured || !supabase) throw new Error("The workspace connection is not configured.");
  const holder = { errors: {} as Record<string, string>, truncated: [] as string[] } as unknown as DeskData;
  const [calls, guests] = await Promise.all([
    load<CallRow>("calls", supabase.from("calls").select("id,direction,status,caller_e164,called_e164,guest_name,started_at,answered_at,ended_at,duration_seconds,outcome,summary").eq("organization_id", organizationId).order("started_at", { ascending: false }).limit(500), 500, holder),
    load<GuestRow>("guests", supabase.from("guests").select("id,guest_code,full_name,phone_e164,email,notes,tags,source,created_at,last_seen_at").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(500), 500, holder),
  ]);
  return { organizationId, calls, guests, errors: holder.errors, truncated: holder.truncated };
}
export async function loadSetupData(): Promise<SetupData> {
  const organizationId = activeWorkspaceId();
  const out: SetupData = { organizationId, calls: [], phoneNumbers: [], routes: [], receptionists: [], business: null, properties: [], errors: {}, truncated: [] };
  if (!organizationId) throw new Error("Select an active workspace to see this page.");
  if (!isSupabaseConfigured || !supabase) throw new Error("The workspace connection is not configured.");
  const org = organizationId, sb = supabase, callLimit = 500;
  const holder = { errors: out.errors, truncated: out.truncated } as unknown as DeskData;
  const [calls, phoneNumbers, routes, receptionists, business, properties] = await Promise.all([
    load<CallRow>("calls", sb.from("calls").select("id,direction,status,caller_e164,called_e164,guest_name,started_at,answered_at,ended_at,duration_seconds,outcome,summary").eq("organization_id", org).order("started_at", { ascending: false }).limit(callLimit), callLimit, holder),
    load<PhoneNumberRow>("phone_numbers", sb.from("organization_phone_numbers").select("id,phone_e164,label,verification_status,status").eq("organization_id", org).order("created_at"), 9999, holder),
    load<RouteRow>("number_routes", sb.from("receptionist_number_routes").select("id,phone_number_id,receptionist_instance_id,channel,priority,is_enabled").eq("organization_id", org).order("priority"), 9999, holder),
    load<ReceptionistRow>("receptionists", sb.from("receptionist_instances").select("id,display_name,description,status,greeting,language_code,timezone").eq("organization_id", org).order("created_at"), 9999, holder),
    load<BusinessRow>("business_profile", sb.from("business_profiles").select("business_type,display_name,legal_name,description,contact_email,contact_phone_e164,website_url,country_code,timezone,currency,city,region").eq("organization_id", org).limit(1), 9999, holder),
    load<PropertyRow>("properties", sb.from("properties").select("id,name,vertical,property_type,listing_type,status,city,region,is_available,nightly_price_minor,guest_capacity,bedrooms,bathrooms").eq("organization_id", org).order("created_at"), 9999, holder),
  ]);
  return { ...out, calls, phoneNumbers, routes, receptionists, business: business[0] ?? null, properties };
}
