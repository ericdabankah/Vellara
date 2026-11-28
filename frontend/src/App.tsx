import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Activity, ArrowDownLeft, ArrowUpRight, BedDouble, Bell, CalendarDays, Check, ChevronDown, ChevronRight, CircleHelp, CreditCard, Headphones, LayoutDashboard, LogOut, Menu, MessageSquare, Phone, Plus, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Users, X, Zap } from "lucide-react";
import AuthGate from "./auth/AuthGate";
import PreviewDemo from "./components/PreviewDemo";
import PropertyWorkspace from "./components/PropertyWorkspace";
import { supabase } from "./lib/supabase";
import "./components/owner-desk-previews.css";

type Workspace = { id: string; name: string; businessType: string; role: string };
type Section = "Overview" | "Properties" | "Calls" | "Reservations" | "Guests" | "Rooms" | "Activity" | "Numbers" | "AI Receptionists" | "Plans" | "Settings";
type CallRow = { id: string; status: string; direction: string; caller_e164: string | null; guest_name: string | null; started_at: string; duration_seconds: number | null; outcome: string | null; summary: string };
type GuestRow = { id: string; full_name: string; phone_e164: string | null; email: string | null; notes: string; source: string; created_at: string };
type RoomRow = { id: string; room_number: string; room_type: string; capacity: number; status: string; nightly_rate_minor: number | null; currency: string; floor_label: string | null };
type PropertyRow = { id: string; address_line_1?: string | null; vertical: "hospitality" | "real_estate"; name: string; slug: string; description: string; status: string; city: string | null; region: string | null; timezone_override: string | null; currency_override: string | null; created_at: string };
type ReservationRow = { id: string; guest_id: string | null; room_id: string | null; confirmation_code: string | null; status: string; source: string; arrival_date: string; departure_date: string; adults: number; children: number; total_amount_minor: number | null; currency: string; special_requests: string; created_at: string };
type PhoneRow = { id: string; phone_e164: string; label: string; status: string; verification_status: string; phone_number_channels: { channel: string; status: string }[] };
type ReceptionistRow = { id: string; display_name: string; description: string; status: string; language_code: string; timezone: string };
type RouteRow = { id: string; phone_number_id: string; receptionist_instance_id: string; channel: string; priority: number; is_enabled: boolean };
type PlanRow = { id: string; code: string; name: string; description: string; is_available_for_purchase: boolean; display_order: number };
type EntitlementRow = { plan_id: string; phone_number_limit: number | null; receptionist_instance_limit: number | null; concurrent_call_limit: number | null; configuration_status: string; custom_entitlements: boolean };
type PriceRow = { id: string; plan_id: string; currency: string; billing_interval: string; amount_minor: number };
type ActivityRow = { id: string; event_type: string; summary: string; created_at: string };
type BusinessProfile = { organization_id: string; display_name: string; legal_name: string | null; description: string | null; contact_email: string | null; contact_phone_e164: string | null; website_url: string | null; address_line_1: string | null; city: string | null; region: string | null; timezone: string; currency: string };
type DeskData = { calls: CallRow[]; reservations: ReservationRow[]; guests: GuestRow[]; rooms: RoomRow[]; phones: PhoneRow[]; routes: RouteRow[]; receptionists: ReceptionistRow[]; plans: PlanRow[]; entitlements: EntitlementRow[]; prices: PriceRow[]; activities: ActivityRow[]; subscription: { id: string; status: string; plan_id: string; current_period_end: string | null } | null; profile: BusinessProfile | null; metrics: { calls: number; reservations: number; guests: number; occupied: number; rooms: number } };
type ModalKind = "guest" | "room" | "reservation" | null;

const nav: { name: Section; icon: ReactNode; group: string }[] = [
  { name: "Overview", icon: <LayoutDashboard />, group: "workspace" },
  { name: "Properties", icon: <BedDouble />, group: "workspace" },
  { name: "Calls", icon: <Phone />, group: "workspace" },
  { name: "Reservations", icon: <CalendarDays />, group: "workspace" },
  { name: "Guests", icon: <Users />, group: "workspace" },
  { name: "Rooms", icon: <BedDouble />, group: "workspace" },
  { name: "Activity", icon: <Activity />, group: "workspace" },
  { name: "Numbers", icon: <MessageSquare />, group: "manage" },
  { name: "AI Receptionists", icon: <Headphones />, group: "manage" },
  { name: "Plans", icon: <CreditCard />, group: "manage" },
  { name: "Settings", icon: <Settings />, group: "account" },
];
const blank: DeskData = { calls: [], reservations: [], guests: [], rooms: [], phones: [], routes: [], receptionists: [], plans: [], entitlements: [], prices: [], activities: [], subscription: null, profile: null, metrics: { calls: 0, reservations: 0, guests: 0, occupied: 0, rooms: 0 } };

function startOfAccraDay() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Accra", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "00";
  return new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")))).toISOString();
}
function dateText(value: string | null | undefined) { return value ? new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(value)) : "Not set"; }
function timeText(value: string | null | undefined) { return value ? new Intl.DateTimeFormat("en-GH", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" }).format(new Date(value)) : "—"; }
function cash(value: number | null | undefined, currency = "GHS") { return value == null ? "Not set" : new Intl.NumberFormat("en-GH", { style: "currency", currency, maximumFractionDigits: 2 }).format(value / 100); }
function initials(value: string) { return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "V"; }
function pill(status: string) { return "status-pill status-" + status.toLowerCase().replace(/[^a-z]+/g, "-"); }
function roomTypeName(room: RoomRow) { return room.room_type; }

export default function App() {
  if (window.location.pathname === "/preview") return <PreviewDemo />;
  return <AuthGate>{({ workspace, workspaces, onWorkspaceChange, signOut, refreshWorkspaceModules }) => <OwnerDesk workspace={workspace} workspaces={workspaces} onWorkspaceChange={onWorkspaceChange} signOut={signOut} refreshWorkspaceModules={refreshWorkspaceModules} />}</AuthGate>;
}

function OwnerDesk({ workspace, workspaces, onWorkspaceChange, signOut, refreshWorkspaceModules }: { workspace: Workspace; workspaces: Workspace[]; onWorkspaceChange: (workspaceId: string) => void; signOut: () => Promise<void>; refreshWorkspaceModules: () => Promise<void> }) {
  const [active, setActive] = useState<Section>("Overview");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [data, setData] = useState<DeskData>(blank);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState<ModalKind>(null);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [propertySchemaReady, setPropertySchemaReady] = useState(false);
  const [propertySchemaError, setPropertySchemaError] = useState("");
  const [propertyModal, setPropertyModal] = useState(false);
  const requestVersion = useRef(0);

  const reload = useCallback(async (quiet = false) => {
    if (!supabase) return;
    const requestId = ++requestVersion.current;
    quiet ? setRefreshing(true) : setLoading(true);
    setError("");
    const today = startOfAccraDay();
        const [calls, reservations, guests, rooms, phones, routes, receptionists, plans, entitlements, prices, activities, subscription, profile, callCount, reservationCount, guestCount, roomCount, occupiedCount] = await Promise.all([
      supabase.from("calls").select("id,status,direction,caller_e164,guest_name,started_at,duration_seconds,outcome,summary").eq("organization_id", workspace.id).order("started_at", { ascending: false }).limit(100),
      supabase.from("reservations").select("id,guest_id,room_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,total_amount_minor,currency,special_requests,created_at").eq("organization_id", workspace.id).order("arrival_date", { ascending: true }).limit(200),
      supabase.from("guests").select("id,full_name,phone_e164,email,notes,source,created_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(200),
      supabase.from("rooms").select("id,room_number,room_type,capacity,status,nightly_rate_minor,currency,floor_label").eq("organization_id", workspace.id).order("room_number", { ascending: true }).limit(500),
      supabase.from("organization_phone_numbers").select("id,phone_e164,label,status,verification_status,phone_number_channels(channel,status)").eq("organization_id", workspace.id).order("created_at", { ascending: false }),
      supabase.from("receptionist_number_routes").select("id,phone_number_id,receptionist_instance_id,channel,priority,is_enabled").eq("organization_id", workspace.id).order("priority", { ascending: true }),
      supabase.from("receptionist_instances").select("id,display_name,description,status,language_code,timezone").eq("organization_id", workspace.id).order("created_at", { ascending: true }),
      supabase.from("subscription_plans").select("id,code,name,description,is_available_for_purchase,display_order").eq("is_listed", true).order("display_order", { ascending: true }),
      supabase.from("subscription_plan_entitlements").select("plan_id,phone_number_limit,receptionist_instance_limit,concurrent_call_limit,configuration_status,custom_entitlements"),
      supabase.from("subscription_prices").select("id,plan_id,currency,billing_interval,amount_minor").eq("is_active", true),
      supabase.from("activity_events").select("id,event_type,summary,created_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(12),
      supabase.from("organization_subscriptions").select("id,status,plan_id,current_period_end").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("business_profiles").select("organization_id,display_name,legal_name,description,contact_email,contact_phone_e164,website_url,address_line_1,city,region,timezone,currency").eq("organization_id", workspace.id).maybeSingle(),
      supabase.from("calls").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("started_at", today),
      supabase.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("created_at", today),
      supabase.from("guests").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("created_at", today),
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id),
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).eq("status", "occupied"),
    ]);
    if (requestId !== requestVersion.current) return;
    // The connected database is still on the pre-property foundation schema.
    // Keep existing operational records readable without querying tables that
    // have not yet passed the isolated property migration verification.
    setPropertySchemaReady(false);
    setPropertySchemaError("Property management is waiting for the verified property-foundation database migration.");
    setProperties([]);
    const failed = [calls.error, reservations.error, guests.error, rooms.error, phones.error, routes.error, receptionists.error, plans.error, entitlements.error, prices.error, activities.error, subscription.error, profile.error, callCount.error, reservationCount.error, guestCount.error, roomCount.error, occupiedCount.error].find(Boolean);
    if (failed) setError(failed.message);
    else setData({
      calls: (calls.data ?? []) as CallRow[], reservations: (reservations.data ?? []) as ReservationRow[],
      guests: (guests.data ?? []) as GuestRow[], rooms: (rooms.data ?? []) as RoomRow[],
      phones: (phones.data ?? []) as unknown as PhoneRow[], routes: (routes.data ?? []) as RouteRow[], receptionists: (receptionists.data ?? []) as ReceptionistRow[],
      plans: (plans.data ?? []) as PlanRow[], entitlements: (entitlements.data ?? []) as EntitlementRow[],
      prices: (prices.data ?? []) as PriceRow[], activities: (activities.data ?? []) as ActivityRow[],
      subscription: subscription.data as DeskData["subscription"], profile: profile.data as BusinessProfile | null,
      metrics: { calls: callCount.count ?? 0, reservations: reservationCount.count ?? 0, guests: guestCount.count ?? 0, rooms: roomCount.count ?? 0, occupied: occupiedCount.count ?? 0 },
    });
    setLoading(false); setRefreshing(false);
  }, [workspace.id]);

  useEffect(() => {
    setData(blank);
    setProperties([]);
    setRoomTypes([]);
    setPropertySchemaReady(false);
    setPropertySchemaError("");
    setError("");
    setNotice("");
    setModal(null);
    setPropertyModal(false);
    setLoading(true);
    void reload();
    return () => { requestVersion.current += 1; };
  }, [reload]);
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel("owner-desk-" + workspace.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "calls", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "reservations", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "guests", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "properties", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "activity_events", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [workspace.id, reload]);

  const activeCall = useMemo(() => data.calls.find((call) => call.status === "ringing" || call.status === "in_progress"), [data.calls]);
  const occupancy = data.metrics.rooms ? Math.round(data.metrics.occupied * 100 / data.metrics.rooms) : 0;

  async function createRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !modal) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    let result: { error: { message: string } | null };
    if (modal === "guest") {
      result = await supabase.from("guests").insert({
        organization_id: workspace.id, full_name: String(form.get("full_name") ?? "").trim(),
        phone_e164: String(form.get("phone_e164") ?? "").trim() || null,
        email: String(form.get("email") ?? "").trim() || null, notes: String(form.get("notes") ?? "").trim(), source: "owner_desk",
      });
    } else if (modal === "room") {
      const rate = String(form.get("nightly_rate") ?? "").trim();
      result = await supabase.from("rooms").insert({
        organization_id: workspace.id,
        room_number: String(form.get("room_number") ?? "").trim(),
        room_type: String(form.get("room_type") ?? "Standard").trim(),
        capacity: Number(form.get("capacity") ?? 2),
        status: String(form.get("status") ?? "available"),
        nightly_rate_minor: rate ? Math.round(Number(rate) * 100) : null,
        currency: data.profile?.currency ?? "GHS",
        floor_label: String(form.get("floor_label") ?? "").trim() || null,
      });
    } else {
      const roomId = String(form.get("room_id") ?? "") || null;
      result = await supabase.from("reservations").insert({
        organization_id: workspace.id, guest_id: String(form.get("guest_id") ?? "") || null,
        room_id: roomId, arrival_date: String(form.get("arrival_date") ?? ""),
        departure_date: String(form.get("departure_date") ?? ""), adults: Number(form.get("adults") ?? 1),
        children: Number(form.get("children") ?? 0), status: roomId ? "pending" : "inquiry", source: "owner_desk",
        special_requests: String(form.get("special_requests") ?? "").trim(),
        currency: data.profile?.currency ?? "GHS",
      });
    }
    if (result.error) setError(result.error.message);
    else { setNotice(modal === "guest" ? "Guest added." : modal === "room" ? "Room added." : "Reservation created."); setModal(null); await reload(true); }
    setSaving(false);
  }

  async function updateStatus(table: "rooms" | "reservations", id: string, status: string) {
    if (!supabase) return;
    setError(""); setNotice("");
    if (table === "reservations") {
      const current = data.reservations.find((item) => item.id === id);
      if (!current) { setError("Reservation not found in the current workspace. Refresh and try again."); return; }
      if (!reservationNextStatuses(current.status).includes(status)) {
        setError("That reservation status change is not allowed. Follow the available next step shown in the reservation ledger.");
        return;
      }
    } else {
      const current = data.rooms.find((item) => item.id === id);
      if (!current) { setError("Room not found in the current workspace. Refresh and try again."); return; }
      if (!roomNextStatuses(current.status).includes(status)) {
        setError("That room status change is not allowed. Refresh the room and choose an available next step.");
        return;
      }
    }
    const result = await supabase.from(table).update({ status }).eq("organization_id", workspace.id).eq("id", id).select("id").maybeSingle();
    if (result.error) setError(result.error.message); else if (!result.data) setError("This change was not applied. Your workspace role may not have permission."); else { setNotice(table === "reservations" ? "Reservation status updated." : "Room operational status updated."); await reload(true); }
  }

  async function createProperty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const vertical = String(form.get("vertical") ?? "hospitality") as PropertyRow["vertical"];
    const name = String(form.get("name") ?? "").trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        setSaving(true); setError(""); setNotice("");
    const result = await supabase.rpc("create_property", {
      p_organization_id: workspace.id,
      p_vertical: vertical,
      p_name: name,
      p_slug: slug,
      p_description: String(form.get("description") ?? "").trim(),
      p_city: String(form.get("city") ?? "").trim() || null,
      p_region: String(form.get("region") ?? "").trim() || null,
      p_timezone_override: String(form.get("timezone_override") ?? "").trim() || null,
      p_currency_override: String(form.get("currency_override") ?? "").trim() || null,
    });
    if (result.error) setError(result.error.message);
    else if (!result.data?.id) setError("The property was not created. The server returned no property record.");
    else { setNotice("Property created. Its currency and timezone inherit your workspace defaults unless overridden."); setPropertyModal(false); await reload(true); await refreshWorkspaceModules(); }
    setSaving(false);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    const result = await supabase.from("business_profiles").update({
      display_name: String(form.get("display_name") ?? "").trim(),
      legal_name: String(form.get("legal_name") ?? "").trim() || null, description: String(form.get("description") ?? "").trim() || null,
      contact_email: String(form.get("contact_email") ?? "").trim() || null, contact_phone_e164: String(form.get("contact_phone_e164") ?? "").trim() || null,
      website_url: String(form.get("website_url") ?? "").trim() || null, address_line_1: String(form.get("address_line_1") ?? "").trim() || null,
      city: String(form.get("city") ?? "").trim() || null, region: String(form.get("region") ?? "").trim() || null,
    }).eq("organization_id", workspace.id).select("organization_id").maybeSingle();
    if (result.error) setError(result.error.message); else if (!result.data) setError("Your workspace role cannot update business settings."); else { setNotice("Business profile updated."); await reload(true); }
    setSaving(false);
  }

  const primaryNav = nav.filter((item) => ["Overview", "Calls", "Guests", "Reservations", "Properties"].includes(item.name));
  const moreNav = nav.filter((item) => !["Overview", "Calls", "Guests", "Reservations", "Properties"].includes(item.name));
  return <div className="vdesk-light vdesk-live-shell">
    <header className="vdesk-light-header">
      <div className="vdesk-light-header-main">
        <div className="vdesk-light-brand"><span className="vdesk-light-mark"><i/><i/><i/><i/><i/></span><b>Vellara</b></div>
        <nav aria-label="Owner Desk sections">
          {primaryNav.map((item) => <button type="button" key={item.name} className={active === item.name ? "active" : ""} onClick={() => setActive(item.name)}>{item.name === "Overview" ? "Command centre" : item.name === "Calls" ? "AI calls & records" : item.name === "Guests" ? "Guest inbox" : item.name === "Reservations" ? "Bookings" : item.name}</button>)}
          <select className="vdesk-more-nav" aria-label="More Owner Desk sections" value={moreNav.some((item) => item.name === active) ? active : ""} onChange={(event) => { if (event.target.value) setActive(event.target.value as Section); }}>
            <option value="">More</option>{moreNav.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
        </nav>
      </div>
      <div className="vdesk-light-header-actions">
        <span className="vdesk-light-workspace">{workspace.name}</span>
        <span className="vdesk-light-online"><i/>{data.receptionists.some((item) => item.status === "active") && data.phones.some((item) => item.status === "active") ? "Receptionist configured" : "Setup pending"}</span>
        <button className="vdesk-signout" type="button" onClick={() => void signOut()}><LogOut size={14}/>Sign out</button>
        <button className="vdesk-header-icon" type="button" onClick={() => void reload(true)} title="Refresh workspace data" aria-label="Refresh workspace data"><RefreshCw className={refreshing ? "spin" : ""} size={16}/></button>
      </div>
    </header>
    {active === "Overview" ? <Overview data={data} activeCall={activeCall} occupancy={occupancy} onNavigate={setActive}/> : <main className="vdesk-light-page">
      <div className="vdesk-light-page-heading"><div><span className="vdesk-light-eyebrow">VELLARA OWNER DESK</span><h1>{pageTitle(active)}</h1><p>{pageDescription(active, workspace.name)}</p></div><div className="heading-actions"><span className="today-label"><CalendarDays size={15}/>{new Intl.DateTimeFormat("en-GH", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Accra" }).format(new Date())}</span>
        {active === "Guests" && <button className="primary-button" onClick={() => setModal("guest")}><Plus size={16}/>Add guest</button>}
        {active === "Rooms" && <button className="primary-button" onClick={() => setModal("room")}><Plus size={16}/>Add room</button>}
        {active === "Reservations" && <button className="primary-button" onClick={() => setModal("reservation")}><Plus size={16}/>New booking</button>}
      </div></div>
      {error && <div className="inline-alert alert-error" role="alert"><CircleHelp size={16}/>{error}<button onClick={() => setError("")} aria-label="Dismiss"><X size={14}/></button></div>}
      {notice && <div className="inline-alert alert-success" role="status"><Check size={16}/>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={14}/></button></div>}
      {loading ? <div className="loading-panel"><span className="loader"/>Loading your workspace data…</div> : <>
        {active === "Properties" && <PropertyWorkspace workspaceId={workspace.id} properties={properties} profile={data.profile} schemaReady={propertySchemaReady} schemaError={propertySchemaError} onRefresh={() => reload(true)}/>}
        {active === "Calls" && <CallsPage calls={data.calls}/>}
        {active === "Reservations" && <ReservationsPage reservations={data.reservations} guests={data.guests} rooms={data.rooms} onStatus={updateStatus}/>}
        {active === "Guests" && <GuestsPage guests={data.guests} reservations={data.reservations} rooms={data.rooms} properties={properties}/>}
        {active === "Rooms" && <RoomsPage rooms={data.rooms} onStatus={updateStatus}/>}
        {active === "Activity" && <ActivityPage activities={data.activities}/>}
        {active === "Numbers" && <NumbersPage phones={data.phones} routes={data.routes} receptionists={data.receptionists}/>}
        {active === "AI Receptionists" && <ReceptionistsPage instances={data.receptionists} routes={data.routes} phones={data.phones}/>}
        {active === "Plans" && <PlansPage plans={data.plans} entitlements={data.entitlements} prices={data.prices} subscription={data.subscription}/>}
        {active === "Settings" && <SettingsPage profile={data.profile} saving={saving} onSubmit={saveSettings}/>}
      </>}
      <footer className="page-footer"><span>VELLARA OWNER DESK</span><span>Thoughtful hospitality. Clear operations.</span></footer>
    </main>}
    {modal && <RecordModal kind={modal} guests={data.guests} rooms={data.rooms} profileCurrency={data.profile?.currency ?? "GHS"} saving={saving} onClose={() => setModal(null)} onSubmit={createRecord}/>}
    {propertyModal && <PropertyModal saving={saving} onClose={() => setPropertyModal(false)} onSubmit={createProperty}/>}
  </div>;
}

function pageTitle(section: Section) {
  const titles: Record<Section, string> = { Overview: "Your desk, at a glance.", Properties: "Your properties", Calls: "Call activity", Reservations: "Reservations", Guests: "Guest directory", Rooms: "Room management", Activity: "Workspace activity", Numbers: "Connected numbers", "AI Receptionists": "Your AI receptionists", Plans: "Plans & subscription", Settings: "Business settings" };
  return titles[section];
}
function pageDescription(section: Section, name: string) {
  const descriptions: Record<Section, string> = { Overview: "A live view of " + name + " and its guest experience.", Properties: "Manage each location, its operating vertical, and inherited business settings.", Calls: "Review conversations handled by VELLARA.", Reservations: "Track enquiries, upcoming stays, and reservation status.", Guests: "Keep guest contact details and notes in one secure place.", Rooms: "Manage room operations and operational status.", Activity: "Review recent events recorded across this workspace.", Numbers: "Manage the phone identities and channels connected to your workspace.", "AI Receptionists": "Configure independent receptionist instances and routing.", Plans: "Understand your subscription, included capacity, and billing status.", Settings: "Keep your business details accurate across the Owner Desk." };
  return descriptions[section];
}
function Overview({ data, activeCall, occupancy, onNavigate }: { data: DeskData; activeCall?: CallRow; occupancy: number; onNavigate: (section: Section) => void }) {
  const liveCalls = data.calls.filter((call) => call.status === "ringing" || call.status === "in_progress");
  const needsReview = data.reservations.filter((reservation) => reservation.status === "inquiry" || reservation.status === "pending");
  const recentCalls = data.calls.slice(0, 3);
  return <>
    <section className="vdesk-light-hero">
      <div className="vdesk-light-wave" aria-hidden="true">{Array.from({ length: 52 }, (_, i) => <i key={i} style={{ height: (12 + (i * 17) % 39) + "px" }} />)}</div>
      <div className="vdesk-light-hero-top">
        <div className="vdesk-light-headline">The desk is live.<br/><em>You decide what matters.</em></div>
        <div className="vdesk-light-kpis">
          <div><b>{liveCalls.length}</b><span>live calls</span></div>
          <div><b>{needsReview.length}</b><span>bookings to review</span></div>
          <div><b className="gold">{data.metrics.rooms}</b><span>rooms recorded</span></div>
        </div>
      </div>
    </section>
    <main className="vdesk-light-content">
      <section className="vdesk-light-needs">
        <div className="vdesk-light-section-title"><h2>Needs you</h2><span>Only real workspace records appear here.</span></div>
        {needsReview.length ? needsReview.slice(0, 4).map((reservation) => {
          const guest = data.guests.find((item) => item.id === reservation.guest_id);
          const room = data.rooms.find((item) => item.id === reservation.room_id);
          return <article className="vdesk-light-booking-card vdesk-live-booking" key={reservation.id}>
            <div className="vdesk-light-booking-copy">
              <div className="vdesk-light-tag-row"><span className="vdesk-light-eyebrow">BOOKING REQUEST</span><span className={"vdesk-light-status " + (reservation.status === "inquiry" ? "" : "pending")}>{reservation.status.replaceAll("_", " ")}</span></div>
              <h3>{guest?.full_name || "Guest enquiry"}{room ? " · Room " + room.room_number : ""}</h3>
              <p>{dateText(reservation.arrival_date)} to {dateText(reservation.departure_date)} · {reservation.adults} adults{reservation.children ? ", " + reservation.children + " children" : ""}</p>
            </div>
            <div className="vdesk-light-card-actions"><button type="button" onClick={() => onNavigate("Reservations")}>Review booking</button></div>
          </article>;
        }) : <div className="vdesk-light-empty"><span className="vdesk-light-empty-mark"><Check size={18}/></span><h3>Nothing waiting for review</h3><p>New enquiries and pending bookings will appear here when they are recorded in this workspace.</p></div>}
        <div className="vdesk-light-section-title vdesk-live-secondary-title"><h2>Workspace at a glance</h2></div>
        <div className="vdesk-live-stat-row">
          <button type="button" onClick={() => onNavigate("Guests")}><span>Guest profiles</span><b>{data.guests.length}</b></button>
          <button type="button" onClick={() => onNavigate("Reservations")}><span>Reservations</span><b>{data.reservations.length}</b></button>
          <button type="button" onClick={() => onNavigate("Rooms")}><span>Occupied rooms</span><b>{data.metrics.occupied} / {data.metrics.rooms}</b></button>
        </div>
      </section>
      <section className="vdesk-light-happening">
        <h2>Happening now</h2>
        {activeCall ? <article className="vdesk-light-live-card">
          <div className="vdesk-light-live-top"><div><b>{activeCall.status === "ringing" ? "Incoming call" : "Call in progress"}</b><span><i/>{activeCall.guest_name || activeCall.caller_e164 || "Unknown caller"} · {timeText(activeCall.started_at)}</span></div><button type="button" onClick={() => onNavigate("Calls")}>Open call record</button></div>
          <div className="vdesk-light-waveform">{Array.from({ length: 28 }, (_, j) => <i key={j} style={{ height: (7 + (j * 13) % 25) + "px" }}/>)}</div>
          <b className="vdesk-light-live-topic">{activeCall.summary || "Live call session"}</b><p>{activeCall.direction} · {activeCall.status.replaceAll("_", " ")}</p>
        </article> : <div className="vdesk-light-empty"><span className="vdesk-light-empty-mark"><Phone size={18}/></span><h3>No live calls</h3><p>When the voice provider sends a live call event, it will appear here.</p></div>}
        <div className="vdesk-live-recent-heading"><b>Recent call records</b><button type="button" onClick={() => onNavigate("Calls")}>View all</button></div>
        {recentCalls.length ? recentCalls.map((call) => <article className="vdesk-live-call-row" key={call.id}><div><b>{call.guest_name || call.caller_e164 || "Unknown caller"}</b><small>{call.direction} · {dateText(call.started_at)} · {timeText(call.started_at)}</small></div><span className={pill(call.status)}>{call.status.replaceAll("_", " ")}</span></article>) : <p className="vdesk-live-no-records">No call records have been received yet.</p>}
        <div className="vdesk-light-background-card"><div><b>Room occupancy</b><span>{data.metrics.occupied} of {data.metrics.rooms} rooms</span></div><div className="vdesk-light-progress"><i className={occupancy > 0 ? "busy" : ""} style={{ flex: Math.max(occupancy, 2) }}/><i style={{ flex: Math.max(100 - occupancy, 2) }}/></div><p>{data.metrics.rooms ? occupancy + "% currently marked occupied" : "Room inventory has not been added yet."}</p></div>
      </section>
    </main>
  </>;
}

function PropertyModal({ saving, onClose, onSubmit }: { saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="modal-card property-modal" onSubmit={onSubmit}>
    <div className="modal-heading"><div><span className="eyebrow">PROPERTY PORTFOLIO</span><h2>Add a property</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X /></button></div>
    <div className="form-grid">
      <Field label="Property name"><input name="name" required minLength={2} maxLength={120} autoFocus placeholder="e.g. The Cedar Residence" /></Field>
      <Field label="Business vertical"><select name="vertical" defaultValue="hospitality"><option value="hospitality">Hospitality</option><option value="real_estate">Real estate</option></select></Field>
      <Field label="City"><input name="city" placeholder="e.g. Accra" /></Field>
      <Field label="Region"><input name="region" placeholder="e.g. Greater Accra" /></Field>
      <Field label="Currency override"><input name="currency_override" maxLength={3} pattern="[A-Z]{3}" placeholder="Blank inherits workspace default" /></Field>
      <Field label="Timezone override"><input name="timezone_override" placeholder="Leave blank to inherit, e.g. Africa/Accra" /></Field>
      <Field label="Description" wide><textarea name="description" rows={3} placeholder="A short description of this property." /></Field>
    </div>
    <p className="property-modal-note">Currency and timezone are inherited from the organization unless you set an override. You can override either one without changing the other.</p>
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? "Creating…" : "Create property"}</button></div>
  </form></div>;
}

function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) { return <label className="table-search"><Search size={16} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} /></label>; }
function CallsPage({ calls }: { calls: CallRow[] }) {
  const [query, setQuery] = useState("");
  const rows = calls.filter((call) => (call.guest_name || "").toLowerCase().includes(query.toLowerCase()) || (call.caller_e164 || "").includes(query) || call.status.includes(query.toLowerCase()));
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Call history</h2><p>Most recent 100 recorded calls</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search calls" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Caller</th><th>Direction</th><th>Date & time</th><th>Duration</th><th>Status</th><th>Outcome</th></tr></thead><tbody>{rows.map((call) => <tr key={call.id}><td><b>{call.guest_name || "Unknown caller"}</b><small>{call.caller_e164 || "Number unavailable"}</small></td><td><span className="direction-cell">{call.direction === "inbound" ? <ArrowDownLeft /> : <ArrowUpRight />}{call.direction}</span></td><td>{dateText(call.started_at)}<small>{timeText(call.started_at)}</small></td><td>{call.duration_seconds == null ? "—" : Math.floor(call.duration_seconds / 60) + "m " + call.duration_seconds % 60 + "s"}</td><td><span className={pill(call.status)}>{call.status.replace("_", " ")}</span></td><td>{call.outcome || "—"}</td></tr>)}</tbody></table></div> : <EmptyState title="No calls recorded" description="Call records appear here when the voice backend sends verified call events." />}</section>;
}
function reservationNextStatuses(status: string): string[] {
  const transitions: Record<string, string[]> = {
    inquiry: ["pending", "canceled"],
    pending: ["confirmed", "inquiry", "canceled"],
    confirmed: ["checked_in", "canceled", "no_show"],
    checked_in: ["checked_out"],
    checked_out: [],
    canceled: [],
    no_show: [],
  };
  return transitions[status] ?? [];
}
function roomNextStatuses(status: string): string[] {
  const transitions: Record<string, string[]> = {
    available: ["occupied", "maintenance", "out_of_service"],
    occupied: ["available", "maintenance", "out_of_service"],
    maintenance: ["available", "out_of_service"],
    out_of_service: ["available", "maintenance"],
  };
  return transitions[status] ?? [];
}
function ActivityPage({ activities }: { activities: ActivityRow[] }) {
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Workspace activity</h2><p>Recent activity events recorded for this workspace</p></div><span className="table-meta">{activities.length} recent events</span></div>{activities.length ? <div className="activity-timeline">{activities.map((event) => <article className="activity-timeline-item" key={event.id}><span className="activity-timeline-marker"><Activity size={14} /></span><div><b>{event.summary || event.event_type.replaceAll("_", " ")}</b><small>{event.event_type.replaceAll("_", " ")}</small></div><time>{dateText(event.created_at)} · {timeText(event.created_at)}</time></article>)}</div> : <EmptyState title="No activity recorded yet" description="Workspace events will appear here when supported actions write activity records. This view does not invent events for changes that have no audit record." />}</section>;
}
function ReservationsPage({ reservations, guests, rooms, onStatus }: { reservations: ReservationRow[]; guests: GuestRow[]; rooms: RoomRow[]; onStatus: (table: "rooms" | "reservations", id: string, status: string) => Promise<void> }) {
  const [query, setQuery] = useState("");
  const rows = reservations.filter((r) => {
    const guest = guests.find((g) => g.id === r.guest_id);
    const room = rooms.find((item) => item.id === r.room_id);
    return ((guest?.full_name || "") + " " + (room?.room_number || "") + " " + (r.confirmation_code || "") + " " + r.status).toLowerCase().includes(query.toLowerCase());
  });
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Reservation ledger</h2><p>Guest stays and booking requests recorded in this workspace</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search reservations" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room</th><th>Stay</th><th>Guests</th><th>Amount</th><th>Status</th><th>Update</th></tr></thead><tbody>{rows.map((r) => { const guest = guests.find((g) => g.id === r.guest_id); const room = rooms.find((item) => item.id === r.room_id); return <tr key={r.id}><td><b>{guest?.full_name || "Guest enquiry"}</b><small>{r.confirmation_code || "No confirmation code"}</small></td><td>{room?.room_number || "Unassigned"}<small>{room ? roomTypeName(room) : "Room pending"}</small></td><td>{dateText(r.arrival_date)}<small>to {dateText(r.departure_date)}</small></td><td>{r.adults} adults, {r.children} children</td><td>{cash(r.total_amount_minor, r.currency)}</td><td><span className={pill(r.status)}>{r.status.replace("_", " ")}</span></td><td><select className="inline-select" aria-label={"Next status for reservation " + (r.confirmation_code || r.id)} value={r.status} disabled={reservationNextStatuses(r.status).length === 0} onChange={(event) => void onStatus("reservations", r.id, event.target.value)}><option value={r.status}>{r.status.replaceAll("_", " ")}</option>{reservationNextStatuses(r.status).map((next) => <option key={next} value={next}>{next.replaceAll("_", " ")}</option>)}</select></td></tr>; })}</tbody></table></div> : <EmptyState title="No reservations yet" description="Reservation records will appear here when guests book or an owner records an enquiry." />}</section>;
}
function GuestsPage({ guests, reservations, rooms, properties }: { guests: GuestRow[]; reservations: ReservationRow[]; rooms: RoomRow[]; properties: PropertyRow[] }) {
  const [query, setQuery] = useState("");
  const [selectedGuest, setSelectedGuest] = useState<GuestRow | null>(null);
  const rows = guests.filter((g) => (g.full_name + " " + (g.phone_e164 || "") + " " + (g.email || "")).toLowerCase().includes(query.toLowerCase()));
  const guestReservations = selectedGuest ? reservations.filter((item) => item.guest_id === selectedGuest.id).sort((a, b) => b.arrival_date.localeCompare(a.arrival_date)) : [];
  return <>
    <section className="surface data-surface"><div className="table-toolbar"><div><h2>Guest directory</h2><p>Guest records belonging to this workspace · Select a guest to view their stay history</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search guests" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Phone</th><th>Email</th><th>Source</th><th>Added</th></tr></thead><tbody>{rows.map((g) => <tr key={g.id}><td><button type="button" className="guest-profile-trigger" onClick={() => setSelectedGuest(g)}><span className="guest-cell"><span>{initials(g.full_name)}</span><b>{g.full_name}</b></span></button></td><td>{g.phone_e164 || "—"}</td><td>{g.email || "—"}</td><td><span className="source-label">{g.source.replace("_", " ")}</span></td><td>{dateText(g.created_at)}</td></tr>)}</tbody></table></div> : <EmptyState title="Your guest book is empty" description="Add a guest record or let VELLARA create one from a verified guest interaction." />}</section>
    {selectedGuest && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedGuest(null); }}><section className="modal-card guest-profile-modal" role="dialog" aria-modal="true" aria-labelledby="guest-profile-title"><div className="modal-heading"><div><span className="eyebrow">GUEST PROFILE</span><h2 id="guest-profile-title">{selectedGuest.full_name}</h2></div><button className="icon-button" onClick={() => setSelectedGuest(null)} aria-label="Close guest profile"><X size={18} /></button></div>
      <div className="guest-profile-contact"><div><small>PHONE</small><b>{selectedGuest.phone_e164 || "Not provided"}</b></div><div><small>EMAIL</small><b>{selectedGuest.email || "Not provided"}</b></div><div><small>RECORD SOURCE</small><b>{selectedGuest.source.replaceAll("_", " ")}</b></div><div><small>ADDED</small><b>{dateText(selectedGuest.created_at)}</b></div></div>
      {selectedGuest.notes.trim() && <div className="guest-notes"><span className="eyebrow">STAFF NOTES</span><p>{selectedGuest.notes}</p></div>}
      <div className="guest-history-heading"><div><span className="eyebrow">STAY HISTORY</span><h3>{guestReservations.length} linked {guestReservations.length === 1 ? "record" : "records"}</h3></div></div>
      {guestReservations.length ? <div className="guest-history-list">{guestReservations.map((item) => { const room = rooms.find((r) => r.id === item.room_id); return <article key={item.id} className="guest-history-item"><div><b>{room ? "Room " + room.room_number + " · " + roomTypeName(room) : "Unassigned enquiry"}</b><small>{dateText(item.arrival_date)} to {dateText(item.departure_date)}</small></div><div><span className={pill(item.status)}>{item.status.replaceAll("_", " ")}</span><small>{room ? room.capacity + " guest capacity" : "Room not assigned"}</small></div><strong>{cash(item.total_amount_minor, item.currency)}</strong></article>; })}</div> : <EmptyState title="No linked stays yet" description="Reservations associated with this guest will appear here." />}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setSelectedGuest(null)}>Close profile</button></div>
    </section></div>}
  </>;
}
function RoomsPage({ rooms, onStatus }: { rooms: RoomRow[]; onStatus: (table: "rooms" | "reservations", id: string, status: string) => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const counts = ["available", "occupied", "maintenance", "out_of_service"].map((status) => ({ status, count: rooms.filter((room) => room.status === status).length }));
  const rows = rooms.filter((room) => (room.room_number + " " + roomTypeName(room)).toLowerCase().includes(query.toLowerCase()) && (filter === "all" || room.status === filter));
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Room operations</h2><p>Track housekeeping and operational availability across this workspace.</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search room or room type" /></div>
    <div className="room-status-summary">{counts.map(({status,count}) => <button type="button" key={status} className={filter === status ? "room-status-summary-card selected" : "room-status-summary-card"} onClick={() => setFilter(filter === status ? "all" : status)}><span className={pill(status)}>{status.replaceAll("_"," ")}</span><b>{count}</b></button>)}</div>
    <div className="room-operations-note"><ShieldCheck size={15}/><p>Room status is an operational label only. Marking a room occupied does not check in a reservation or confirm payment. Reservation and payment states remain separate.</p></div>
    <div className="room-filter-row"><span>{rows.length} of {rooms.length} rooms</span><button type="button" className="text-button" onClick={() => { setFilter("all"); setQuery(""); }}>Clear filters</button></div>
    {rows.length ? <div className="room-grid">{rows.map((room) => { const next = roomNextStatuses(room.status); return <article className="room-card" key={room.id}><div className="room-card-top"><div className="room-icon"><BedDouble /></div><span className={pill(room.status)}>{room.status.replaceAll("_", " ")}</span></div><h3>Room {room.room_number}</h3><p>{roomTypeName(room)}{room.floor_label ? " · " + room.floor_label : ""}</p><div className="room-meta"><span>{room.capacity} guests</span><b>{cash(room.nightly_rate_minor, room.currency)} <small>/ night</small></b></div><label className="room-status-control"><span>Next operational status</span><select className="room-status-select" aria-label={"Next operational status for room " + room.room_number} value={room.status} disabled={!next.length} onChange={(event) => void onStatus("rooms", room.id, event.target.value)}><option value={room.status}>{room.status.replaceAll("_"," ")}</option>{next.map((status) => <option key={status} value={status}>{status.replaceAll("_"," ")}</option>)}</select></label></article>; })}</div> : <EmptyState title="No matching rooms" description={rooms.length ? "Try another search or clear the status filter." : "Rooms added to this workspace will appear here."} />}
  </section>;
}
function NumbersPage({ phones, routes, receptionists }: { phones: PhoneRow[]; routes: RouteRow[]; receptionists: ReceptionistRow[] }) {
  return <><section className="capacity-banner"><div className="capacity-banner-icon"><Phone /></div><div><b>One number, multiple channels.</b><p>A verified phone number can power voice and WhatsApp together while consuming one number slot.</p></div><span className="capacity-lock"><ShieldCheck size={15} />Backend verification required</span></section><section className="surface data-surface"><div className="table-toolbar"><div><h2>Connected phone numbers</h2><p>{phones.length} registered number identities</p></div><button className="secondary-button" disabled title="Number verification and subscription enforcement are completed by the backend"><Plus size={15} />Add number</button></div>{phones.length ? <div className="number-list">{phones.map((phone) => <article className="number-row" key={phone.id}><div className="number-icon"><Phone /></div><div className="number-main"><b>{phone.label}</b><span>{phone.phone_e164}</span><div className="channel-tags">{phone.phone_number_channels?.map((channel) => <i key={channel.channel}>{channel.channel === "voice" ? <Phone size={12} /> : <MessageSquare size={12} />}{channel.channel}</i>)}</div><div className="route-tags">{routes.filter((route) => route.phone_number_id === phone.id && route.is_enabled).map((route) => <small key={route.id}>{route.channel} → {receptionists.find((item) => item.id === route.receptionist_instance_id)?.display_name || "Receptionist"}</small>)}</div></div><span className={pill(phone.status)}>{phone.status}</span><span className="verification-state">{phone.verification_status}</span></article>)}</div> : <EmptyState title="No phone numbers connected" description="Connect a number after the backend verification and subscription-capacity flow is ready." />}</section></>;
}
function ReceptionistsPage({ instances, routes, phones }: { instances: ReceptionistRow[]; routes: RouteRow[]; phones: PhoneRow[] }) {
  return <><section className="capacity-banner"><div className="capacity-banner-icon"><Sparkles /></div><div><b>Independent AI receptionist instances.</b><p>Each instance can have its own greeting, language, configuration, and routing. Simultaneous calls are controlled by the subscription concurrency limit.</p></div><span className="capacity-lock"><ShieldCheck size={15} />Server-side entitlement</span></section><section className="surface data-surface"><div className="table-toolbar"><div><h2>Receptionist instances</h2><p>{instances.length} configured instances</p></div><button className="secondary-button" disabled title="Instance provisioning is performed by the backend capacity service"><Plus size={15} />Add receptionist</button></div>{instances.length ? <div className="receptionist-grid">{instances.map((item, index) => <article className="receptionist-card" key={item.id}><div className="receptionist-card-top"><div className="receptionist-icon"><Headphones /></div><span className={pill(item.status)}>{item.status}</span></div><span className="eyebrow">RECEPTIONIST {String(index + 1).padStart(2, "0")}</span><h3>{item.display_name}</h3><p>{item.description || "A dedicated AI receptionist for this workspace."}</p><div className="receptionist-meta"><span>{item.language_code}</span><span>{item.timezone}</span></div><div className="route-tags">{routes.filter((route) => route.receptionist_instance_id === item.id && route.is_enabled).map((route) => <small key={route.id}>{phones.find((phone) => phone.id === route.phone_number_id)?.phone_e164 || "Number"} · {route.channel}</small>)}</div></article>)}</div> : <EmptyState title="No AI receptionists configured" description="Your receptionist instances appear here after the backend provisioning flow creates them." />}</section></>;
}
function PlansPage({ plans, entitlements, prices, subscription }: { plans: PlanRow[]; entitlements: EntitlementRow[]; prices: PriceRow[]; subscription: DeskData["subscription"] }) {
  const current = plans.find((plan) => plan.id === subscription?.plan_id);
  return <><section className="subscription-summary surface"><div><span className="eyebrow">CURRENT SUBSCRIPTION</span><h2>{current?.name || "No active plan"}</h2><p>{subscription ? "Billing status: " + subscription.status.replace("_", " ") : "This workspace has not activated a subscription yet."}</p></div><div className="subscription-status"><span className={pill(subscription?.status || "not_subscribed")}>{subscription?.status?.replace("_", " ") || "Not subscribed"}</span>{subscription?.current_period_end && <small>Period ends {dateText(subscription.current_period_end)}</small>}</div></section><div className="plan-intro"><span className="eyebrow">VELLARA PLANS</span><h2>Choose the capacity your operation needs.</h2><p>Plans are built around connected numbers, AI receptionist instances, and simultaneous call capacity.</p></div><div className="plan-grid">{plans.map((plan) => {
    const ent = entitlements.find((item) => item.plan_id === plan.id);
    const price = prices.find((item) => item.plan_id === plan.id);
    const enterprise = plan.code === "enterprise";
    return <article className={plan.code === "growth" ? "plan-card plan-featured" : "plan-card"} key={plan.id}><div className="plan-card-top"><div><span className="eyebrow">VELLARA {plan.code.toUpperCase()}</span><h3>{plan.name}</h3></div>{plan.code === "growth" && <span className="popular-tag">POPULAR</span>}</div><p>{plan.description}</p><div className="plan-price"><strong>{price ? cash(price.amount_minor, price.currency) : enterprise ? "Custom" : "Coming soon"}</strong><span>{price ? " / " + price.billing_interval : enterprise ? " tailored pricing" : " pricing not published"}</span></div><div className="plan-divider" /><ul><li><Check />{ent?.phone_number_limit ? ent.phone_number_limit + " connected number(s)" : enterprise ? "Negotiated number capacity" : "Number capacity to be confirmed"}</li><li><Check />{ent?.receptionist_instance_limit ? ent.receptionist_instance_limit + " AI receptionist(s)" : enterprise ? "Custom receptionist capacity" : "Receptionist capacity to be confirmed"}</li><li><Check />{ent?.concurrent_call_limit ? ent.concurrent_call_limit + " simultaneous call(s)" : "Concurrency limit to be confirmed"}</li><li><Check />Voice and WhatsApp share one number slot</li></ul><button className="plan-button" disabled={!plan.is_available_for_purchase || !price || ent?.configuration_status !== "configured"}>{plan.is_available_for_purchase && price ? "Continue to checkout" : enterprise ? "Contact sales soon" : "Not available yet"}</button><small className="plan-footnote">Checkout opens after prices, plan limits, and verified billing callbacks are configured.</small></article>;
  })}</div><div className="plan-note"><ShieldCheck /><p>Subscription status and capacity are verified by VELLARA's backend. The Owner Desk never activates a paid plan from a browser redirect alone.</p></div></>;
}
function SettingsPage({ profile, saving, onSubmit }: { profile: BusinessProfile | null; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  if (!profile) return <EmptyState title="Business profile unavailable" description="Check your workspace permissions or refresh the Owner Desk." />;
  return <form className="surface settings-form" onSubmit={onSubmit}><div className="settings-section-heading"><div><h2>Business profile</h2><p>These details identify your property across the Owner Desk.</p></div><span className="settings-readonly"><ShieldCheck size={14} />Owner / manager access</span></div><div className="form-grid"><Field label="Business display name"><input name="display_name" defaultValue={profile.display_name} required minLength={2} maxLength={120} /></Field><p className="field-wide settings-module-note">Hospitality and real estate are enabled independently. Creating a property of either type enables that module for this workspace, so one business can manage both.</p><Field label="Legal business name"><input name="legal_name" defaultValue={profile.legal_name || ""} /></Field><Field label="Contact email"><input name="contact_email" type="email" defaultValue={profile.contact_email || ""} /></Field><Field label="Contact phone (E.164)"><input name="contact_phone_e164" defaultValue={profile.contact_phone_e164 || ""} placeholder="+233..." pattern="^\+[1-9][0-9]{7,14}$" /></Field><Field label="Website"><input name="website_url" type="url" defaultValue={profile.website_url || ""} placeholder="https://" /></Field><Field label="Address"><input name="address_line_1" defaultValue={profile.address_line_1 || ""} /></Field><Field label="City"><input name="city" defaultValue={profile.city || ""} /></Field><Field label="Region"><input name="region" defaultValue={profile.region || ""} /></Field><Field label="Business description" wide><textarea name="description" rows={4} defaultValue={profile.description || ""} /></Field></div><div className="settings-footer"><div><small>Timezone: {profile.timezone} · Currency: {profile.currency}</small><small>Managed by workspace configuration.</small></div><button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div></form>;
}
function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={wide ? "field field-wide" : "field"}><span>{label}</span>{children}</label>; }
function RecordModal({ kind, guests, rooms, profileCurrency, saving, onClose, onSubmit }: { kind: Exclude<ModalKind, null>; guests: GuestRow[]; rooms: RoomRow[]; profileCurrency: string; saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const title = kind === "guest" ? "Add a guest" : kind === "room" ? "Add a room" : "Create reservation";
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const availableRooms = rooms.filter((room) => room.status === "available");
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="modal-card" onSubmit={onSubmit}><div className="modal-heading"><div><span className="eyebrow">OWNER DESK</span><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X /></button></div>
    {kind === "guest" && <div className="form-grid"><Field label="Full name"><input name="full_name" required minLength={2} maxLength={160} autoFocus /></Field><Field label="Phone number (E.164)"><input name="phone_e164" placeholder="+233..." pattern="^\\+[1-9][0-9]{7,14}$" /></Field><Field label="Email address"><input name="email" type="email" /></Field><Field label="Notes" wide><textarea name="notes" rows={3} /></Field></div>}
    {kind === "room" && <div className="form-grid">
      <Field label="Room number"><input name="room_number" required maxLength={32} autoFocus /></Field>
      <Field label="Room type"><input name="room_type" required maxLength={80} defaultValue="Standard" /></Field>
      <Field label="Guest capacity"><input name="capacity" type="number" min="1" max="30" defaultValue="2" required /></Field>
      <Field label={"Nightly rate (" + profileCurrency + ")"}><input name="nightly_rate" type="number" min="0" step="0.01" /></Field>
      <Field label="Floor / wing"><input name="floor_label" /></Field>
      <Field label="Initial status"><select name="status" defaultValue="available"><option value="available">Available</option><option value="maintenance">Maintenance</option><option value="out_of_service">Out of service</option></select></Field>
    </div>}
    {kind === "reservation" && <div className="form-grid">
      <Field label="Guest"><select name="guest_id" defaultValue=""><option value="">Guest not assigned</option>{guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.full_name}</option>)}</select></Field>
      <Field label="Room"><select name="room_id" value={selectedRoomId} onChange={(event) => setSelectedRoomId(event.target.value)}><option value="">Unassigned enquiry / room pending</option>{availableRooms.map((room) => <option key={room.id} value={room.id}>{room.room_number} · {roomTypeName(room)}</option>)}</select></Field>
      <Field label="Arrival date"><input name="arrival_date" type="date" required /></Field>
      <Field label="Departure date"><input name="departure_date" type="date" required /></Field>
      <Field label="Adults"><input name="adults" type="number" min="1" max="30" defaultValue="1" required /></Field>
      <Field label="Children"><input name="children" type="number" min="0" max="30" defaultValue="0" /></Field>
      <Field label="Special requests" wide><textarea name="special_requests" rows={3} /></Field>
    </div>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? "Saving…" : kind === "reservation" ? "Create reservation" : kind === "guest" ? "Add guest" : "Add room"}</button></div>
  </form></div>;
}
function EmptyState({ title, description }: { title: string; description: string }) { return <div className="empty-state table-empty"><div className="empty-icon"><CircleHelp /></div><h3>{title}</h3><p>{description}</p></div>; }
