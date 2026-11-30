import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Activity, ArrowDownLeft, ArrowUpRight, BedDouble, Bell, CalendarDays, Check, ChevronDown, ChevronRight, CircleHelp, CreditCard, Headphones, LayoutDashboard, LogOut, Menu, MessageSquare, Phone, Plus, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Users, X, Zap } from "lucide-react";
import AuthGate from "./auth/AuthGate";
import PropertyWorkspace from "./components/PropertyWorkspace";
import { ownerDeskApi, verifyPublicPayment } from "./lib/api";
import { supabase } from "./lib/supabase";

type Workspace = { id: string; name: string; businessType: string; role: string };
type Section = "Overview" | "Properties" | "Calls" | "Reservations" | "Guests" | "Rooms" | "Activity" | "Numbers" | "AI Receptionists" | "Plans" | "Settings";
type CallRow = { id: string; status: string; direction: string; caller_e164: string | null; guest_name: string | null; started_at: string; duration_seconds: number | null; outcome: string | null; summary: string };
type GuestRow = { id: string; full_name: string; phone_e164: string | null; email: string | null; notes: string; source: string; created_at: string; updated_at: string };
type RoomRow = { id: string; property_id: string; room_type_id: string; room_number: string; room_type: string; capacity: number; status: string; nightly_rate_minor: number | null; currency: string; floor_label: string | null; updated_at: string };
type RoomTypeRow = { id: string; property_id: string; name: string; default_capacity: number; default_nightly_rate_minor: number | null; is_active: boolean; archived_at: string | null };
type PropertyRow = { id: string; address_line_1?: string | null; vertical: "hospitality" | "real_estate"; name: string; slug: string; description: string; status: string; city: string | null; region: string | null; timezone_override: string | null; currency_override: string | null; created_at: string; updated_at: string };
type ReservationRow = { id: string; property_id: string; guest_id: string | null; room_id: string | null; confirmation_code: string | null; status: string; source: string; arrival_date: string; departure_date: string; adults: number; children: number; total_amount_minor: number | null; currency: string; special_requests: string; created_at: string; updated_at: string };
type InventoryHoldRow = { id: string; reservation_id: string; room_id: string; status: string; expires_at: string };
type ReservationPaymentRow = { id: string; reservation_id: string; status: string; fulfillment_status: string; amount_minor: number; currency: string; authorization_url: string | null; provider_reference: string; created_at: string };
type PhoneRow = { id: string; phone_e164: string; label: string; status: string; verification_status: string; phone_number_channels: { channel: string; status: string }[] };
type ReceptionistRow = { id: string; display_name: string; description: string; status: string; language_code: string; timezone: string };
type RouteRow = { id: string; phone_number_id: string; receptionist_instance_id: string; channel: string; priority: number; is_enabled: boolean };
type PlanRow = { id: string; code: string; name: string; description: string; is_available_for_purchase: boolean; display_order: number };
type EntitlementRow = { plan_id: string; phone_number_limit: number | null; receptionist_instance_limit: number | null; concurrent_call_limit: number | null; configuration_status: string; custom_entitlements: boolean };
type PriceRow = { id: string; plan_id: string; currency: string; billing_interval: string; amount_minor: number };
type ActivityRow = { id: string; event_type: string; summary: string; created_at: string };
type BusinessProfile = { organization_id: string; business_type: string; display_name: string; legal_name: string | null; description: string | null; contact_email: string | null; contact_phone_e164: string | null; website_url: string | null; address_line_1: string | null; city: string | null; region: string | null; timezone: string; currency: string };
type DeskData = { calls: CallRow[]; reservations: ReservationRow[]; inventoryHolds: InventoryHoldRow[]; payments: ReservationPaymentRow[]; guests: GuestRow[]; rooms: RoomRow[]; phones: PhoneRow[]; routes: RouteRow[]; receptionists: ReceptionistRow[]; plans: PlanRow[]; entitlements: EntitlementRow[]; prices: PriceRow[]; activities: ActivityRow[]; subscription: { id: string; status: string; plan_id: string; current_period_end: string | null } | null; profile: BusinessProfile | null; metrics: { calls: number; reservations: number; guests: number; occupied: number; rooms: number } };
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
const blank: DeskData = { calls: [], reservations: [], inventoryHolds: [], payments: [], guests: [], rooms: [], phones: [], routes: [], receptionists: [], plans: [], entitlements: [], prices: [], activities: [], subscription: null, profile: null, metrics: { calls: 0, reservations: 0, guests: 0, occupied: 0, rooms: 0 } };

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

export default function App() {
  if ((window.location.pathname.endsWith("/") ? window.location.pathname.slice(0, -1) : window.location.pathname) === "/payments/return") return <PaymentReturnPage />;
  return <AuthGate>{({ workspace, workspaces, onWorkspaceChange, signOut }) => <OwnerDesk workspace={workspace} workspaces={workspaces} onWorkspaceChange={onWorkspaceChange} signOut={signOut} />}</AuthGate>;
}

function PaymentReturnPage() {
  const reference = new URLSearchParams(window.location.search).get("reference");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ kind: "pending" | "success" | "review" | "not_success" | "error"; message: string }>({
    kind: "pending",
    message: "VELLARA is checking the transaction directly with Paystack.",
  });

  const checkPayment = useCallback(async () => {
    if (!reference) {
      setResult({ kind: "error", message: "The payment reference was not included in the return link. Keep your Paystack receipt and contact the property." });
      return;
    }
    setChecking(true);
    try {
      const verified = await verifyPublicPayment(reference);
      if (verified.payment_status === "success" && verified.reservation_confirmed === true) {
        setResult({ kind: "success", message: "Payment verified. Your reservation has been confirmed by VELLARA." });
      } else if (verified.payment_status === "success" || verified.review_required === true) {
        setResult({ kind: "review", message: "Paystack confirms the payment, but the reservation needs property review. Do not pay again. Contact the property with your payment reference." });
      } else if (verified.verified && verified.retry_allowed === true) {
        setResult({ kind: "not_success", message: verified.message || "Paystack verified this attempt as terminal. Contact the property for a fresh checkout link." });
      } else if (verified.verified) {
        setResult({ kind: "not_success", message: "Paystack currently reports this transaction as " + (verified.payment_status || "not successful") + ". This is not a reservation confirmation. Do not submit another payment until the property has resolved the status." });
      } else {
        setResult({ kind: "pending", message: "The payment has not been confirmed yet. Please wait for the provider update and check again." });
      }
    } catch (error) {
      setResult({ kind: "pending", message: error instanceof Error ? error.message : "Payment verification is temporarily unavailable. Please check again." });
    } finally {
      setChecking(false);
    }
  }, [reference]);

  useEffect(() => { void checkPayment(); }, [checkPayment]);

  const heading = result.kind === "success" ? "Your payment is confirmed." :
    result.kind === "review" ? "Payment received. Review needed." :
    result.kind === "not_success" ? "Payment not confirmed yet." :
    "We’re checking your payment.";

  return <main className="payment-return-shell">
    <section className="payment-return-card">
      <div className="payment-return-brand"><span>V</span><b>VELLARA</b></div>
      <span className="payment-return-kicker">PAYMENT UPDATE</span>
      <h1>{heading}</h1>
      <p>{result.message}</p>
      {reference ? <div className="payment-return-reference"><small>PAYMENT REFERENCE</small><strong>{reference}</strong></div> : null}
      <div className="payment-return-note">A return from Paystack alone is not proof of payment. VELLARA verifies the transaction with the provider. Do not make another payment while the status is pending or under review.</div>
      <button className="payment-return-check" type="button" onClick={() => void checkPayment()} disabled={checking}>
        {checking ? "Checking with Paystack…" : "Check payment status again"}
      </button>
      <a href="/">Return to VELLARA</a>
    </section>
  </main>;
}

function OwnerDesk({ workspace, workspaces, onWorkspaceChange, signOut }: { workspace: Workspace; workspaces: Workspace[]; onWorkspaceChange: (workspaceId: string) => void; signOut: () => Promise<void> }) {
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
  const [roomTypes, setRoomTypes] = useState<RoomTypeRow[]>([]);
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
    const propertyDb = supabase as unknown as SupabaseClient<any>;
    const [calls, reservations, inventoryHolds, paymentRows, guests, rooms, phones, routes, receptionists, plans, entitlements, prices, activities, subscription, profile, callCount, reservationCount, guestCount, roomCount, occupiedCount] = await Promise.all([
      supabase.from("calls").select("id,status,direction,caller_e164,guest_name,started_at,duration_seconds,outcome,summary").eq("organization_id", workspace.id).order("started_at", { ascending: false }).limit(100),
      supabase.from("reservations").select("id,property_id,guest_id,room_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,total_amount_minor,currency,special_requests,created_at,updated_at").eq("organization_id", workspace.id).order("arrival_date", { ascending: true }).limit(200),
      propertyDb.from("reservation_inventory_holds").select("id,reservation_id,room_id,status,expires_at").eq("organization_id", workspace.id).eq("status", "active").gt("expires_at", new Date().toISOString()).order("expires_at", { ascending: true }),
      propertyDb.from("reservation_payments").select("id,reservation_id,status,fulfillment_status,amount_minor,currency,authorization_url,provider_reference,created_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(300),
      supabase.from("guests").select("id,full_name,phone_e164,email,notes,source,created_at,updated_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(200),
      supabase.from("rooms").select("id,property_id,room_type_id,room_number,room_type,capacity,status,nightly_rate_minor,currency,floor_label,updated_at").eq("organization_id", workspace.id).order("room_number", { ascending: true }).limit(500),
      supabase.from("organization_phone_numbers").select("id,phone_e164,label,status,verification_status,phone_number_channels(channel,status)").eq("organization_id", workspace.id).order("created_at", { ascending: false }),
      supabase.from("receptionist_number_routes").select("id,phone_number_id,receptionist_instance_id,channel,priority,is_enabled").eq("organization_id", workspace.id).order("priority", { ascending: true }),
      supabase.from("receptionist_instances").select("id,display_name,description,status,language_code,timezone").eq("organization_id", workspace.id).order("created_at", { ascending: true }),
      supabase.from("subscription_plans").select("id,code,name,description,is_available_for_purchase,display_order").eq("is_listed", true).order("display_order", { ascending: true }),
      supabase.from("subscription_plan_entitlements").select("plan_id,phone_number_limit,receptionist_instance_limit,concurrent_call_limit,configuration_status,custom_entitlements"),
      supabase.from("subscription_prices").select("id,plan_id,currency,billing_interval,amount_minor").eq("is_active", true),
      supabase.from("activity_events").select("id,event_type,summary,created_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(12),
      supabase.from("organization_subscriptions").select("id,status,plan_id,current_period_end").eq("organization_id", workspace.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("business_profiles").select("organization_id,business_type,display_name,legal_name,description,contact_email,contact_phone_e164,website_url,address_line_1,city,region,timezone,currency").eq("organization_id", workspace.id).maybeSingle(),
      supabase.from("calls").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("started_at", today),
      supabase.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("created_at", today),
      supabase.from("guests").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).gte("created_at", today),
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id),
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("organization_id", workspace.id).eq("status", "occupied"),
    ]);
    const [propertyRows, moduleRows, roomTypeRows] = await Promise.all([
      propertyDb.from("properties").select("id,vertical,name,slug,description,status,address_line_1,city,region,timezone_override,currency_override,created_at,updated_at").eq("organization_id", workspace.id).order("created_at", { ascending: false }),
      propertyDb.from("organization_modules").select("module_key,is_enabled").eq("organization_id", workspace.id),
      propertyDb.from("room_types").select("id,property_id,name,default_capacity,default_nightly_rate_minor,is_active,archived_at").eq("organization_id", workspace.id).eq("is_active", true).is("archived_at", null).order("name", { ascending: true }),
    ]);
    if (requestId !== requestVersion.current) return;
    if (propertyRows.error || moduleRows.error) {
      setPropertySchemaReady(false);
      setPropertySchemaError(propertyRows.error?.message || moduleRows.error?.message || "Property schema is unavailable.");
    } else {
      setPropertySchemaReady(true);
      setPropertySchemaError("");
      setProperties((propertyRows.data ?? []) as PropertyRow[]);
    }
    if (!roomTypeRows.error) setRoomTypes((roomTypeRows.data ?? []) as RoomTypeRow[]);
    const failed = [calls.error, reservations.error, inventoryHolds.error, guests.error, rooms.error, phones.error, routes.error, receptionists.error, plans.error, entitlements.error, prices.error, activities.error, subscription.error, profile.error, callCount.error, reservationCount.error, guestCount.error, roomCount.error, occupiedCount.error, roomTypeRows.error].find(Boolean);
    if (failed) setError(failed.message);
    else setData({
      calls: (calls.data ?? []) as CallRow[], reservations: (reservations.data ?? []) as ReservationRow[], inventoryHolds: (inventoryHolds.data ?? []) as InventoryHoldRow[],
      payments: (paymentRows.data ?? []) as ReservationPaymentRow[],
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
      .on("postgres_changes", { event: "*", schema: "public", table: "reservation_inventory_holds", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "reservation_payments", filter: "organization_id=eq." + workspace.id }, () => void reload(true))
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
    if (!modal) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      if (modal === "guest") {
        await ownerDeskApi.createGuest(workspace.id, {
          full_name: String(form.get("full_name") ?? "").trim(),
          phone_e164: String(form.get("phone_e164") ?? "").trim() || null,
          email: String(form.get("email") ?? "").trim() || null,
          notes: String(form.get("notes") ?? "").trim(),
        });
      } else if (modal === "room") {
        const propertyId = String(form.get("property_id") ?? "");
        const roomTypeId = String(form.get("room_type_id") ?? "");
        const selectedType = roomTypes.find((item) => item.id === roomTypeId && item.property_id === propertyId);
        const property = properties.find((item) => item.id === propertyId && item.vertical === "hospitality" && item.status === "active");
        const rate = String(form.get("nightly_rate") ?? "").trim();
        if (!property || !selectedType) {
          setError("Choose an active hospitality property and one of its active room types.");
          setSaving(false);
          return;
        }
        await ownerDeskApi.createRoom(workspace.id, property.id, {
          room_number: String(form.get("room_number") ?? "").trim(),
          room_type_id: selectedType.id,
          capacity: Number(form.get("capacity") ?? selectedType.default_capacity),
          nightly_rate_minor: rate ? Math.round(Number(rate) * 100) : selectedType.default_nightly_rate_minor,
          floor_label: String(form.get("floor_label") ?? "").trim() || null,
        });
      } else {
        const propertyId = String(form.get("property_id") ?? "");
        const property = properties.find((item) => item.id === propertyId && item.vertical === "hospitality" && item.status === "active");
        if (!property) {
          setError("Choose an active hospitality property.");
          setSaving(false);
          return;
        }
        await ownerDeskApi.createReservationEnquiry(workspace.id, property.id, {
          guest_id: String(form.get("guest_id") ?? "") || null,
          arrival_date: String(form.get("arrival_date") ?? ""),
          departure_date: String(form.get("departure_date") ?? ""),
          adults: Number(form.get("adults") ?? 1),
          children: Number(form.get("children") ?? 0),
          special_requests: String(form.get("special_requests") ?? "").trim(),
        });
      }
      setNotice(modal === "guest" ? "Guest added." : modal === "room" ? "Room added." : "Reservation enquiry created. No room has been allocated.");
      setModal(null);
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The operation could not be completed.");
    } finally {
      setSaving(false);
    }
  }
  async function updateGuest(guestId: string, fields: { full_name: string; phone_e164: string | null; email: string | null; notes: string }, updatedAt: string): Promise<boolean> {
    setSaving(true); setError(""); setNotice("");
    try {
      await ownerDeskApi.updateGuest(workspace.id, guestId, fields, updatedAt);
      setNotice("Guest profile updated.");
      await reload(true);
      return true;
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The guest profile could not be updated.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function holdReservationRoom(reservationId: string, roomId: string) {
    const reservation = data.reservations.find((item) => item.id === reservationId);
    const room = data.rooms.find((item) => item.id === roomId && item.property_id === reservation?.property_id);
    if (!reservation || !room) { setError("Reservation or room is no longer available in this workspace. Refresh and try again."); return; }
    if (reservation.status !== "inquiry" || room.status !== "available" || reservation.adults + reservation.children > room.capacity) {
      setError("Only an open enquiry can hold an available room with sufficient guest capacity.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await ownerDeskApi.holdReservationRoom(workspace.id, reservation.property_id, reservation.id, room.id, reservation.updated_at, 15);
      setNotice("Room " + room.room_number + " is held until " + timeText(result.hold.expires_at) + ". This is not a confirmed booking or a payment receipt.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Room inventory could not be held.");
    } finally { setSaving(false); }
  }

  async function allocateHeldRoom(reservationId: string) {
    const reservation = data.reservations.find((item) => item.id === reservationId);
    const activeHold = data.inventoryHolds.find((item) => item.reservation_id === reservationId && item.status === "active" && new Date(item.expires_at).getTime() > Date.now());
    if (!reservation || !activeHold || !["inquiry", "pending"].includes(reservation.status) || reservation.room_id) {
      setError("The reservation or its active room hold has changed. Refresh and try again.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await ownerDeskApi.allocateHeldRoom(workspace.id, reservation.property_id, reservation.id, activeHold.id, reservation.updated_at);
      const room = data.rooms.find((item) => item.id === result.reservation.room_id);
      setNotice((room ? "Room " + room.room_number : "The held room") + " is now assigned. Reservation status is pending, not confirmed. Payment has not been verified.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The held room could not be allocated.");
    } finally { setSaving(false); }
  }

  async function setReservationQuote(reservationId: string, amountMinor: number) {
    const reservation = data.reservations.find((item) => item.id === reservationId);
    if (!reservation || !Number.isSafeInteger(amountMinor) || amountMinor < 1) {
      setError("Enter a valid reservation amount.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      await ownerDeskApi.setReservationQuote(workspace.id, reservation.property_id, reservation.id, amountMinor, reservation.updated_at);
      setNotice("Reservation quote saved. Paystack checkout can now be created.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Reservation quote could not be saved.");
    } finally { setSaving(false); }
  }

  async function requestReservationPayment(reservationId: string) {
    const reservation = data.reservations.find((item) => item.id === reservationId);
    if (!reservation || !reservation.room_id || reservation.status !== "pending" || !reservation.total_amount_minor) {
      setError("Assign a room, set the quote and keep the reservation pending before requesting payment.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await ownerDeskApi.requestReservationPayment(workspace.id, reservation.property_id, reservation.id, reservation.updated_at);
      if (!result.payment.authorization_url?.startsWith("https://checkout.paystack.com/")) {
        throw new Error("Paystack did not return a valid checkout URL.");
      }
      setNotice("Paystack checkout link is ready. Share it with the guest. VELLARA will confirm the reservation only after provider verification.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Paystack checkout could not be created.");
    } finally {
      setSaving(false);
    }
  }

  async function releaseReservationHold(reservationId: string, holdId: string) {
    const reservation = data.reservations.find((item) => item.id === reservationId);
    if (!reservation) { setError("Reservation not found. Refresh and try again."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await ownerDeskApi.releaseReservationHold(workspace.id, reservation.property_id, reservation.id, holdId);
      setNotice(result.hold.status === "expired" ? "This room hold had already expired." : "Temporary room hold released.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The room hold could not be released.");
    } finally { setSaving(false); }
  }

  async function updateStatus(table: "rooms" | "reservations", id: string, status: string) {
    setError(""); setNotice("");
    try {
      if (table === "reservations") {
        const current = data.reservations.find((item) => item.id === id);
        if (!current) { setError("Reservation not found in the current workspace. Refresh and try again."); return; }
        if (!reservationNextStatuses(current.status, Boolean(current.room_id)).includes(status)) {
          setError("That reservation status change is not permitted by the current booking workflow.");
          return;
        }
        await ownerDeskApi.transitionReservation(workspace.id, id, {
          status,
          expected_updated_at: current.updated_at,
        });
      } else {
        const current = data.rooms.find((item) => item.id === id);
        if (!current) { setError("Room not found in the current workspace. Refresh and try again."); return; }
        if (!roomNextStatuses(current.status).includes(status)) {
          setError("That room status change is not allowed. Refresh the room and choose an available next step.");
          return;
        }
        await ownerDeskApi.transitionRoom(workspace.id, id, {
          status,
          expected_updated_at: current.updated_at,
        });
      }
      setNotice(table === "reservations" ? "Reservation status updated." : "Room operational status updated.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The status change could not be completed.");
    }
  }
  async function assignRoomType(roomId: string, roomTypeId: string) {
    const current = data.rooms.find((room) => room.id === roomId);
    if (!current) { setError("Room not found in the current workspace. Refresh and try again."); return; }
    const target = roomTypes.find((type) => type.id === roomTypeId && type.property_id === current.property_id && type.is_active && !type.archived_at);
    if (!target) { setError("Choose an active room type from the same property."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      await ownerDeskApi.assignRoomType(workspace.id, current.property_id, current.id, target.id, current.updated_at);
      setNotice("Room " + current.room_number + " transferred to " + target.name + ".");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "The room could not be transferred.");
    } finally { setSaving(false); }
  }

  async function createProperty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const vertical = String(form.get("vertical") ?? "hospitality") as PropertyRow["vertical"];
    const name = String(form.get("name") ?? "").trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const propertyDb = supabase as unknown as SupabaseClient<any>;
    setSaving(true); setError(""); setNotice("");
    const result = await propertyDb.rpc("create_property", {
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
    else { setNotice("Property created. Its currency and timezone inherit your workspace defaults unless overridden."); setPropertyModal(false); await reload(true); }
    setSaving(false);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      await ownerDeskApi.updateBusinessProfile(workspace.id, {
        display_name: String(form.get("display_name") ?? "").trim(),
        legal_name: String(form.get("legal_name") ?? "").trim() || null,
        description: String(form.get("description") ?? "").trim() || null,
        contact_email: String(form.get("contact_email") ?? "").trim() || null,
        contact_phone_e164: String(form.get("contact_phone_e164") ?? "").trim() || null,
        website_url: String(form.get("website_url") ?? "").trim() || null,
        address_line_1: String(form.get("address_line_1") ?? "").trim() || null,
        city: String(form.get("city") ?? "").trim() || null,
        region: String(form.get("region") ?? "").trim() || null,
      });
      setNotice("Business profile updated.");
      await reload(true);
    } catch (commandError) {
      setError(commandError instanceof Error ? commandError.message : "Business profile could not be updated.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="app-shell">
    <aside className={mobileMenu ? "sidebar sidebar-open" : "sidebar"}>
      <div className="brand-lockup"><div className="brand-mark">V</div><div><strong>VELLARA</strong><span>OWNER DESK</span></div><button className="icon-button sidebar-close" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X /></button></div>
      <div className="workspace-switcher"><div className="workspace-avatar">{initials(workspace.name)}</div><div className="workspace-copy"><strong>{workspace.name}</strong><span>{workspace.businessType.replace("_", " ")}</span></div>{workspaces.length > 1 ? <select className="workspace-select" aria-label="Switch workspace" value={workspace.id} onChange={(event) => onWorkspaceChange(event.target.value)}>{workspaces.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.businessType.replace("_", " ")}</option>)}</select> : <ChevronDown size={15} />}</div>
      <div className="nav-section"><span>WORKSPACE</span>{nav.filter((item) => item.group === "workspace").map((item) => <button key={item.name} className={active === item.name ? "nav-link nav-active" : "nav-link"} onClick={() => { setActive(item.name); setMobileMenu(false); }}>{item.icon}{item.name}</button>)}</div>
      <div className="nav-section"><span>CONFIGURATION</span>{nav.filter((item) => item.group === "manage").map((item) => <button key={item.name} className={active === item.name ? "nav-link nav-active" : "nav-link"} onClick={() => { setActive(item.name); setMobileMenu(false); }}>{item.icon}{item.name}</button>)}</div>
      <div className="sidebar-bottom"><div className="security-note"><ShieldCheck size={16} /><span><b>Workspace protected</b><small>Tenant-isolated access</small></span></div><button className={active === "Settings" ? "nav-link nav-active" : "nav-link"} onClick={() => { setActive("Settings"); setMobileMenu(false); }}><Settings />Settings</button><div className="profile-strip"><div className="profile-avatar">{initials(workspace.name)}</div><div><b>{workspace.name}</b><small>{workspace.role}</small></div><button className="icon-button" onClick={() => void signOut()} aria-label="Sign out"><LogOut size={17} /></button></div></div>
    </aside>
    {mobileMenu && <button className="mobile-scrim" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu /></button><span>Owner Desk</span><ChevronRight size={14} /><b>{active}</b></div><div className="topbar-right"><span className="secure-label"><i /> Secure workspace</span><button className="icon-button" onClick={() => void reload(true)} title="Refresh data" aria-label="Refresh data"><RefreshCw className={refreshing ? "spin" : ""} size={17} /></button><span className="icon-button" aria-hidden="true"><Bell size={18} /></span><div className="topbar-avatar">{initials(workspace.name)}</div></div></header>
      <div className="page-content">
        <div className="page-heading"><div><div className="eyebrow">{active === "Overview" || active === "Properties" ? "PROPERTY OPERATIONS" : "OWNER WORKSPACE"}</div><h1>{pageTitle(active)}</h1><p>{pageDescription(active, workspace.name)}</p></div><div className="heading-actions"><span className="today-label"><CalendarDays size={15} />{new Intl.DateTimeFormat("en-GH", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Accra" }).format(new Date())}</span>{active === "Properties" && <button className="primary-button" disabled={!propertySchemaReady} onClick={() => setPropertyModal(true)}><Plus size={16} />Add property</button>}{active === "Guests" && <button className="primary-button" onClick={() => setModal("guest")}><Plus size={16} />Add guest</button>}{active === "Rooms" && <button className="primary-button" disabled={!properties.some((p) => p.vertical === "hospitality" && p.status === "active") || !roomTypes.length} title={!properties.some((p) => p.vertical === "hospitality" && p.status === "active") ? "Create an active hospitality property first" : !roomTypes.length ? "Create a room type in Properties first" : "Add room"} onClick={() => setModal("room")}><Plus size={16} />Add room</button>}{active === "Reservations" && <button className="primary-button" disabled={!properties.some((p) => p.vertical === "hospitality" && p.status === "active")} title="An active hospitality property is required" onClick={() => setModal("reservation")}><Plus size={16} />New reservation</button>}</div></div>
        {error && <div className="inline-alert alert-error" role="alert"><CircleHelp size={16} />{error}<button onClick={() => setError("")} aria-label="Dismiss"><X size={14} /></button></div>}
        {notice && <div className="inline-alert alert-success" role="status"><Check size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={14} /></button></div>}
        {loading ? <div className="loading-panel"><span className="loader" />Loading your workspace data…</div> : <>
          {active === "Overview" && <Overview data={data} activeCall={activeCall} occupancy={occupancy} onNavigate={setActive} />}
          {active === "Properties" && <PropertyWorkspace workspaceId={workspace.id} properties={properties} profile={data.profile} schemaReady={propertySchemaReady} schemaError={propertySchemaError} onRefresh={() => reload(true)} />}
          {active === "Calls" && <CallsPage calls={data.calls} />}
          {active === "Reservations" && <ReservationsPage reservations={data.reservations} inventoryHolds={data.inventoryHolds} payments={data.payments} guests={data.guests} rooms={data.rooms} properties={properties} onStatus={updateStatus} onHoldRoom={holdReservationRoom} onAllocateHeldRoom={allocateHeldRoom} onReleaseHold={releaseReservationHold} onSetQuote={setReservationQuote} onRequestPayment={requestReservationPayment} saving={saving} />}
          {active === "Guests" && <GuestsPage guests={data.guests} reservations={data.reservations} rooms={data.rooms} properties={properties} onUpdateGuest={updateGuest} saving={saving} /> }
          {active === "Rooms" && <RoomsPage rooms={data.rooms} roomTypes={roomTypes} properties={properties} onStatus={updateStatus} onAssignType={assignRoomType} saving={saving} />}
          {active === "Activity" && <ActivityPage activities={data.activities} />}
          {active === "Numbers" && <NumbersPage phones={data.phones} routes={data.routes} receptionists={data.receptionists} />}
          {active === "AI Receptionists" && <ReceptionistsPage instances={data.receptionists} routes={data.routes} phones={data.phones} />}
          {active === "Plans" && <PlansPage plans={data.plans} entitlements={data.entitlements} prices={data.prices} subscription={data.subscription} />}
          {active === "Settings" && <SettingsPage profile={data.profile} saving={saving} onSubmit={saveSettings} />}
        </>}
        <footer className="page-footer"><span>VELLARA OWNER DESK</span><span>Thoughtful hospitality. Clear operations.</span></footer>
      </div>
    </main>
    {modal && <RecordModal kind={modal} guests={data.guests} properties={properties} roomTypes={roomTypes} profileCurrency={data.profile?.currency ?? "GHS"} saving={saving} onClose={() => setModal(null)} onSubmit={createRecord} />}
    {propertyModal && <PropertyModal saving={saving} onClose={() => setPropertyModal(false)} onSubmit={createProperty} />}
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
  const metrics = [
    { label: "Calls today", value: data.metrics.calls, hint: "Recorded call sessions", icon: <Phone /> },
    { label: "Reservations today", value: data.metrics.reservations, hint: "Created in this workspace", icon: <CalendarDays /> },
    { label: "Room occupancy", value: data.metrics.rooms ? occupancy + "%" : "—", hint: data.metrics.occupied + " of " + data.metrics.rooms + " rooms occupied", icon: <BedDouble /> },
    { label: "New guests today", value: data.metrics.guests, hint: "Guest profiles created today", icon: <Users /> },
  ];
  return <>
    <section className="metric-grid">{metrics.map((item) => <article className="metric-card" key={item.label}><div className="metric-top"><span>{item.label}</span><i>{item.icon}</i></div><strong>{item.value}</strong><small>{item.hint}</small></article>)}</section>
    <div className="overview-grid">
      <section className="surface call-panel"><div className="surface-heading"><div><span className="eyebrow">LIVE RECEPTION</span><h2>{activeCall?.status === "ringing" ? "Incoming call" : activeCall ? "Call in progress" : "Incoming call"}</h2></div><span className={activeCall ? "connection-state connected" : "connection-state"}><i />{activeCall ? activeCall.status.replace("_", " ") : "VOICE CONNECTION PENDING"}</span></div>
        <div className={activeCall ? activeCall.status === "ringing" ? "call-stage call-stage-active call-stage-ringing" : "call-stage call-stage-active" : "call-stage"}><div className="call-orbit" /><div className="call-stage-content"><div className="headset-icon"><Headphones /></div><span className="call-kicker">{activeCall?.status === "ringing" ? "INCOMING CALL · RINGING" : activeCall ? "LIVE CALL SESSION" : "RECEPTION IS READY"}</span><h3>{activeCall ? activeCall.guest_name || activeCall.caller_e164 || "Guest calling" : "Ready for your next guest"}</h3><p>{activeCall ? "Started " + timeText(activeCall.started_at) + ". " + (activeCall.summary || "The backend is reporting this live session.") : "When the voice provider is connected, live calls and AI activity will appear here. Call controls remain inactive until a verified call-control service is available."}</p><div className="call-actions"><button className="call-answer" disabled title="Call control is not connected yet">Answer</button><button className="call-decline" disabled title="Call control is not connected yet">Decline</button></div></div></div>
        <div className="call-panel-footer"><span><i />AI receptionist</span><b>VELLARA AI</b></div>
      </section>
      <section className="surface activity-panel"><div className="surface-heading"><div><span className="eyebrow">WORKSPACE FEED</span><h2>Recent activity</h2></div><Activity size={18} /></div>
        {data.activities.length ? <div className="activity-list">{data.activities.slice(0, 7).map((item) => <div className="activity-row" key={item.id}><div className="activity-symbol"><Zap size={15} /></div><div><b>{item.summary}</b><small>{item.event_type.replaceAll("_", " ")}</small></div><time>{timeText(item.created_at)}</time></div>)}</div> : <EmptyState title="No activity yet" description="Calls, reservations, and guest updates will appear here as your workspace receives real activity." />}
      </section>
    </div>
    <section className="quick-grid"><button className="quick-card" onClick={() => onNavigate("Calls")}><span className="quick-icon"><Phone /></span><span><b>Review calls</b><small>{data.calls.length} recent call records</small></span><ChevronRight /></button><button className="quick-card" onClick={() => onNavigate("Reservations")}><span className="quick-icon"><CalendarDays /></span><span><b>Manage reservations</b><small>{data.reservations.length} reservation records</small></span><ChevronRight /></button><button className="quick-card" onClick={() => onNavigate("AI Receptionists")}><span className="quick-icon"><Sparkles /></span><span><b>AI receptionists</b><small>{data.receptionists.length} configured instances</small></span><ChevronRight /></button></section>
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
function reservationNextStatuses(status: string, hasAssignedRoom = true): string[] {
  const transitions: Record<string, string[]> = {
    inquiry: ["pending", "canceled"],
    pending: ["canceled"],
    confirmed: ["checked_in", "no_show"],
    checked_in: ["checked_out"],
    checked_out: [],
    canceled: [],
    no_show: [],
  };
  if (status === "confirmed" && !hasAssignedRoom) return ["no_show"];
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
function ReservationsPage({ reservations, inventoryHolds, payments, guests, rooms, properties, onStatus, onHoldRoom, onAllocateHeldRoom, onReleaseHold, onSetQuote, onRequestPayment, saving }: { reservations: ReservationRow[]; inventoryHolds: InventoryHoldRow[]; payments: ReservationPaymentRow[]; guests: GuestRow[]; rooms: RoomRow[]; properties: PropertyRow[]; onStatus: (table: "rooms" | "reservations", id: string, status: string) => Promise<void>; onHoldRoom: (reservationId: string, roomId: string) => Promise<void>; onAllocateHeldRoom: (reservationId: string) => Promise<void>; onReleaseHold: (reservationId: string, holdId: string) => Promise<void>; onSetQuote: (reservationId: string, amountMinor: number) => Promise<void>; onRequestPayment: (reservationId: string) => Promise<void>; saving: boolean }) {
  const [query, setQuery] = useState("");
  const [quoteDrafts, setQuoteDrafts] = useState<Record<string, string>>({});
  const [copiedPaymentId, setCopiedPaymentId] = useState<string | null>(null);
  const rows = reservations.filter((r) => {
    const guest = guests.find((g) => g.id === r.guest_id);
    const room = rooms.find((item) => item.id === r.room_id);
    const property = properties.find((item) => item.id === r.property_id);
    return ((guest?.full_name || "") + " " + (room?.room_number || "") + " " + (property?.name || "") + " " + (r.confirmation_code || "") + " " + r.status).toLowerCase().includes(query.toLowerCase());
  });
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Reservation ledger</h2><p>Guest stays and booking requests across your properties</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search reservations" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Property</th><th>Guest</th><th>Room</th><th>Stay</th><th>Guests</th><th>Amount</th><th>Payment</th><th>Status</th><th>Update</th></tr></thead><tbody>{rows.map((r) => { const guest = guests.find((g) => g.id === r.guest_id); const room = rooms.find((item) => item.id === r.room_id); const property = properties.find((item) => item.id === r.property_id); return <tr key={r.id}><td><b>{property?.name || "Property unavailable"}</b><small>{property?.city || "Hospitality property"}</small></td><td><b>{guest?.full_name || "Guest enquiry"}</b><small>{r.confirmation_code || "No confirmation code"}</small></td><td>{room?.room_number || (inventoryHolds.find((hold) => hold.reservation_id === r.id && hold.status === "active" && new Date(hold.expires_at).getTime() > Date.now()) ? (rooms.find((item) => item.id === inventoryHolds.find((hold) => hold.reservation_id === r.id)?.room_id)?.room_number || "Held") : "Unassigned")}<small>{room?.room_type || (inventoryHolds.find((hold) => hold.reservation_id === r.id && hold.status === "active" && new Date(hold.expires_at).getTime() > Date.now()) ? "Temporary inventory hold" : "Room pending")}</small></td><td>{dateText(r.arrival_date)}<small>to {dateText(r.departure_date)}</small></td><td>{r.adults} adults, {r.children} children</td><td>{cash(r.total_amount_minor, r.currency)}</td><td>{(() => { const latestPayment = payments.find((payment) => payment.reservation_id === r.id); if (latestPayment?.status === "success" && latestPayment.fulfillment_status === "applied") return <span className={pill("paid")}>Paid</span>; if (latestPayment?.status === "review_required" || latestPayment?.fulfillment_status === "review_required") return <span className={pill("review_required")}>Review payment</span>; if (latestPayment?.status === "pending" && latestPayment.authorization_url) return <><button type="button" className="text-button" onClick={() => window.open(latestPayment.authorization_url!, "_blank", "noopener,noreferrer")}>Preview checkout</button><button type="button" className="text-button" onClick={() => { const link = latestPayment.authorization_url!; if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(link).then(() => setCopiedPaymentId(latestPayment.id)).catch(() => window.prompt("Copy this Paystack payment link", link)); else window.prompt("Copy this Paystack payment link", link); }}>Copy link</button>{copiedPaymentId === latestPayment.id && <small>Link copied</small>}</>; if (latestPayment?.status === "initializing") return <button type="button" className="text-button" disabled={saving} onClick={() => void onRequestPayment(r.id)}>Retry checkout</button>; return <span className="source-label">{latestPayment?.status || "Not requested"}</span>; })()}</td><td><span className={pill(r.status)}>{r.status.replace("_", " ")}</span></td><td>{(() => { const activeHold = inventoryHolds.find((hold) => hold.reservation_id === r.id && hold.status === "active" && new Date(hold.expires_at).getTime() > Date.now()); const heldRoom = activeHold ? rooms.find((item) => item.id === activeHold.room_id) : null; const eligibleRooms = rooms.filter((item) => item.property_id === r.property_id && item.status === "available" && item.capacity >= r.adults + r.children); return <>{activeHold && <><small>Held until {timeText(activeHold.expires_at)}</small><button type="button" className="text-button" disabled={saving || Boolean(r.room_id) || !["inquiry", "pending"].includes(r.status)} onClick={() => void onAllocateHeldRoom(r.id)}>Assign held room</button><button type="button" className="text-button" disabled={saving} onClick={() => void onReleaseHold(r.id, activeHold.id)}>Release hold</button></>}{r.status === "inquiry" && !activeHold && <select className="inline-select" aria-label={"Hold a room for reservation " + (r.confirmation_code || r.id)} defaultValue="" disabled={saving || eligibleRooms.length === 0} onChange={(event) => { const roomId = event.target.value; if (roomId) void onHoldRoom(r.id, roomId); }}><option value="">{eligibleRooms.length ? "Hold a room · 15 min" : "No suitable room"}</option>{eligibleRooms.map((item) => <option key={item.id} value={item.id}>{item.room_number} · {item.room_type}</option>)}</select>}{heldRoom && <small>{heldRoom.room_number} held</small>}{r.status === "pending" && Boolean(r.room_id) && !payments.some((payment) => payment.reservation_id === r.id && ["initializing","pending","success","review_required"].includes(payment.status)) && <div className="reservation-payment-actions"><input className="inline-select" type="number" min="0.01" step="0.01" aria-label={"Quoted amount for reservation " + r.id} placeholder="Quote amount" value={quoteDrafts[r.id] ?? (r.total_amount_minor == null ? "" : (r.total_amount_minor / 100).toFixed(2))} onChange={(event) => setQuoteDrafts((current) => ({ ...current, [r.id]: event.target.value }))} /><button type="button" className="text-button" disabled={saving || !quoteDrafts[r.id] || !Number.isFinite(Number(quoteDrafts[r.id])) || Number(quoteDrafts[r.id]) <= 0} onClick={() => void onSetQuote(r.id, Math.round(Number(quoteDrafts[r.id] ?? (r.total_amount_minor ?? 0) / 100) * 100))}>Save quote</button>{r.total_amount_minor != null && <button type="button" className="text-button" disabled={saving || !guest?.email} onClick={() => void onRequestPayment(r.id)}>{guest?.email ? "Request payment" : "Guest email required"}</button>}</div>}<select className="inline-select" aria-label={"Next status for reservation " + (r.confirmation_code || r.id)} value={r.status} disabled={reservationNextStatuses(r.status, Boolean(r.room_id)).length === 0} onChange={(event) => void onStatus("reservations", r.id, event.target.value)}><option value={r.status}>{r.status.replaceAll("_", " ")}</option>{reservationNextStatuses(r.status, Boolean(r.room_id)).map((next) => <option key={next} value={next}>{next.replaceAll("_", " ")}</option>)}</select></>; })()}</td></tr>; })}</tbody></table></div> : <EmptyState title="No reservation enquiries yet" description="Create an enquiry for one of your hospitality properties. Room allocation and booking confirmation will be handled by the inventory and payment workflow." />}</section>;
}
function GuestsPage({ guests, reservations, rooms, properties, onUpdateGuest, saving }: { guests: GuestRow[]; reservations: ReservationRow[]; rooms: RoomRow[]; properties: PropertyRow[]; onUpdateGuest: (guestId: string, fields: { full_name: string; phone_e164: string | null; email: string | null; notes: string }, updatedAt: string) => Promise<boolean>; saving: boolean }) {
  const [query, setQuery] = useState("");
  const [selectedGuest, setSelectedGuest] = useState<GuestRow | null>(null);
  const [editing, setEditing] = useState(false);
  const rows = guests.filter((g) => (g.full_name + " " + (g.phone_e164 || "") + " " + (g.email || "")).toLowerCase().includes(query.toLowerCase()));
  const guestReservations = selectedGuest ? reservations.filter((item) => item.guest_id === selectedGuest.id).sort((a, b) => b.arrival_date.localeCompare(a.arrival_date)) : [];
  async function submitGuestUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedGuest) return;
    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("full_name") ?? "").trim();
    const phone = String(form.get("phone_e164") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const notes = String(form.get("notes") ?? "").trim();
    if (fullName.length < 2) return;
    const saved = await onUpdateGuest(selectedGuest.id, {
      full_name: fullName,
      phone_e164: phone || null,
      email: email || null,
      notes,
    }, selectedGuest.updated_at);
    if (saved) {
      setEditing(false);
      setSelectedGuest(null);
    }
  }
  return <>
    <section className="surface data-surface"><div className="table-toolbar"><div><h2>Guest directory</h2><p>Guest records belonging to this workspace · Select a guest to view their stay history</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search guests" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Phone</th><th>Email</th><th>Source</th><th>Added</th></tr></thead><tbody>{rows.map((g) => <tr key={g.id}><td><button type="button" className="guest-profile-trigger" onClick={() => { setSelectedGuest(g); setEditing(false); }}><span className="guest-cell"><span>{initials(g.full_name)}</span><b>{g.full_name}</b></span></button></td><td>{g.phone_e164 || "—"}</td><td>{g.email || "—"}</td><td><span className="source-label">{g.source.replace("_", " ")}</span></td><td>{dateText(g.created_at)}</td></tr>)}</tbody></table></div> : <EmptyState title="Your guest book is empty" description="Add a guest record or let VELLARA create one from a verified guest interaction." />}</section>
    {selectedGuest && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setSelectedGuest(null); setEditing(false); } }}><section className="modal-card guest-profile-modal" role="dialog" aria-modal="true" aria-labelledby="guest-profile-title"><div className="modal-heading"><div><span className="eyebrow">GUEST PROFILE</span><h2 id="guest-profile-title">{selectedGuest.full_name}</h2></div><div className="guest-profile-actions"><button type="button" className="secondary-button" onClick={() => setEditing((value) => !value)}>{editing ? "Cancel edit" : "Edit details"}</button><button className="icon-button" onClick={() => { setSelectedGuest(null); setEditing(false); }} aria-label="Close guest profile"><X size={18} /></button></div></div>
      {editing ? <form className="guest-edit-form" onSubmit={submitGuestUpdate}><div className="form-grid">
        <label className="field field-wide"><span>Full name</span><input name="full_name" defaultValue={selectedGuest.full_name} required minLength={2} maxLength={160} autoFocus /></label>
        <label className="field"><span>Mobile number (international format)</span><input name="phone_e164" type="tel" defaultValue={selectedGuest.phone_e164 || ""} placeholder="+233..." pattern="^\\+[1-9][0-9]{7,14}$" title="Use international format, for example +233..." /></label>
        <label className="field"><span>Email address</span><input name="email" type="email" defaultValue={selectedGuest.email || ""} maxLength={254} /></label>
        <label className="field field-wide"><span>Staff notes</span><textarea name="notes" rows={4} defaultValue={selectedGuest.notes} maxLength={2000} /></label>
      </div><div className="modal-actions"><button type="button" className="secondary-button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div></form> : <>
        <div className="guest-profile-contact"><div><small>PHONE</small><b>{selectedGuest.phone_e164 || "Not provided"}</b></div><div><small>EMAIL</small><b>{selectedGuest.email || "Not provided"}</b></div><div><small>RECORD SOURCE</small><b>{selectedGuest.source.replaceAll("_", " ")}</b></div><div><small>ADDED</small><b>{dateText(selectedGuest.created_at)}</b></div></div>
        {selectedGuest.notes.trim() && <div className="guest-notes"><span className="eyebrow">STAFF NOTES</span><p>{selectedGuest.notes}</p></div>}
      </>}
      <div className="guest-history-heading"><div><span className="eyebrow">STAY HISTORY</span><h3>{guestReservations.length} linked {guestReservations.length === 1 ? "record" : "records"}</h3></div></div>
      {guestReservations.length ? <div className="guest-history-list">{guestReservations.map((item) => { const property = properties.find((p) => p.id === item.property_id); const room = rooms.find((r) => r.id === item.room_id); return <article key={item.id} className="guest-history-item"><div><b>{property?.name || "Property unavailable"}</b><small>{dateText(item.arrival_date)} to {dateText(item.departure_date)}</small></div><div><span className={pill(item.status)}>{item.status.replaceAll("_", " ")}</span><small>{room ? "Room " + room.room_number : item.status === "inquiry" ? "Unassigned enquiry" : "Room unassigned"}</small></div><strong>{cash(item.total_amount_minor, item.currency)}</strong></article>; })}</div> : <EmptyState title="No linked stays yet" description="Reservations associated with this guest will appear here." />}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setSelectedGuest(null); setEditing(false); }}>Close profile</button></div>
    </section></div>}
  </>;
}
function RoomsPage({ rooms, roomTypes, properties, onStatus, onAssignType, saving }: { rooms: RoomRow[]; roomTypes: RoomTypeRow[]; properties: PropertyRow[]; onStatus: (table: "rooms" | "reservations", id: string, status: string) => Promise<void>; onAssignType: (roomId: string, roomTypeId: string) => Promise<void>; saving: boolean }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const counts = ["available", "occupied", "maintenance", "out_of_service"].map((status) => ({ status, count: rooms.filter((room) => room.status === status).length }));
  const rows = rooms.filter((room) => {
    const property = properties.find((item) => item.id === room.property_id);
    const matchesQuery = (room.room_number + " " + room.room_type + " " + (property?.name || "")).toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (filter === "all" || room.status === filter);
  });
  return <section className="surface data-surface"><div className="table-toolbar"><div><h2>Room operations</h2><p>Track housekeeping and operational availability across your properties.</p></div><SearchInput value={query} onChange={setQuery} placeholder="Search room or property" /></div>
    <div className="room-status-summary">{counts.map(({status,count}) => <button type="button" key={status} className={filter === status ? "room-status-summary-card selected" : "room-status-summary-card"} onClick={() => setFilter(filter === status ? "all" : status)}><span className={pill(status)}>{status.replaceAll("_"," ")}</span><b>{count}</b></button>)}</div>
    <div className="room-operations-note"><ShieldCheck size={15}/><p>Room status is an operational label only. Marking a room occupied does not check in a reservation or confirm payment. Reservation and payment states remain separate.</p></div>
    <div className="room-filter-row"><span>{rows.length} of {rooms.length} rooms</span><button type="button" className="text-button" onClick={() => { setFilter("all"); setQuery(""); }}>Clear filters</button></div>
    {rows.length ? <div className="room-grid">{rows.map((room) => { const property = properties.find((item) => item.id === room.property_id); const next = roomNextStatuses(room.status); return <article className="room-card" key={room.id}><div className="room-card-top"><div className="room-icon"><BedDouble /></div><span className={pill(room.status)}>{room.status.replaceAll("_", " ")}</span></div><h3>Room {room.room_number}</h3><p>{property?.name || "Property unavailable"} · {room.room_type}{room.floor_label ? " · " + room.floor_label : ""}</p><div className="room-meta"><span>{room.capacity} guests</span><b>{cash(room.nightly_rate_minor, room.currency)} <small>/ night</small></b></div><label className="room-status-control"><span>Next operational status</span><select className="room-status-select" aria-label={"Next operational status for room " + room.room_number} value={room.status} disabled={!next.length} onChange={(event) => void onStatus("rooms", room.id, event.target.value)}><option value={room.status}>{room.status.replaceAll("_"," ")}</option>{next.map((status) => <option key={status} value={status}>{status.replaceAll("_"," ")}</option>)}</select></label>
      {room.status === "out_of_service" && roomTypes.some((type) => type.property_id === room.property_id && type.is_active && !type.archived_at && type.id !== room.room_type_id) && <label className="room-status-control"><span>Transfer to room type</span><select className="room-status-select" aria-label={"Transfer room " + room.room_number + " to another room type"} defaultValue="" disabled={saving} onChange={(event) => { const nextTypeId = event.target.value; if (nextTypeId) void onAssignType(room.id, nextTypeId); }}><option value="">Choose active room type</option>{roomTypes.filter((type) => type.property_id === room.property_id && type.is_active && !type.archived_at && type.id !== room.room_type_id).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>}</article>; })}</div> : <EmptyState title="No matching rooms" description={rooms.length ? "Try another search or clear the status filter." : "Choose a property, create its room types, then add rooms to that property's inventory."} />}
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
  return <form className="surface settings-form" onSubmit={onSubmit}><div className="settings-section-heading"><div><h2>Business profile</h2><p>These details identify your property across the Owner Desk.</p></div><span className="settings-readonly"><ShieldCheck size={14} />Owner / manager access</span></div><div className="form-grid"><Field label="Business display name"><input name="display_name" defaultValue={profile.display_name} required minLength={2} maxLength={120} /></Field><Field label="Business type"><select disabled defaultValue={profile.business_type}><option value="hotel">Hotel / hospitality</option><option value="real_estate">Real estate</option><option value="other">Other</option></select></Field><Field label="Legal business name"><input name="legal_name" defaultValue={profile.legal_name || ""} /></Field><Field label="Contact email"><input name="contact_email" type="email" defaultValue={profile.contact_email || ""} /></Field><Field label="Contact phone (E.164)"><input name="contact_phone_e164" defaultValue={profile.contact_phone_e164 || ""} placeholder="+233..." pattern="^\+[1-9][0-9]{7,14}$" /></Field><Field label="Website"><input name="website_url" type="url" defaultValue={profile.website_url || ""} placeholder="https://" /></Field><Field label="Address"><input name="address_line_1" defaultValue={profile.address_line_1 || ""} /></Field><Field label="City"><input name="city" defaultValue={profile.city || ""} /></Field><Field label="Region"><input name="region" defaultValue={profile.region || ""} /></Field><Field label="Business description" wide><textarea name="description" rows={4} defaultValue={profile.description || ""} /></Field></div><div className="settings-footer"><div><small>Timezone: {profile.timezone} · Currency: {profile.currency}</small><small>Managed by workspace configuration.</small></div><button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div></form>;
}
function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={wide ? "field field-wide" : "field"}><span>{label}</span>{children}</label>; }
function RecordModal({ kind, guests, properties, roomTypes, profileCurrency, saving, onClose, onSubmit }: { kind: Exclude<ModalKind, null>; guests: GuestRow[]; properties: PropertyRow[]; roomTypes: RoomTypeRow[]; profileCurrency: string; saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const title = kind === "guest" ? "Add a guest" : kind === "room" ? "Add a room" : "Create reservation enquiry";
  const hospitalityProperties = properties.filter((property) => property.vertical === "hospitality" && property.status === "active");
  const [selectedPropertyId, setSelectedPropertyId] = useState(hospitalityProperties[0]?.id ?? "");
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState(roomTypes.find((type) => type.property_id === (hospitalityProperties[0]?.id ?? ""))?.id ?? "");
  const selectedProperty = hospitalityProperties.find((property) => property.id === selectedPropertyId);
  const availableRoomTypes = roomTypes.filter((type) => type.property_id === selectedPropertyId && type.is_active && !type.archived_at);
  const selectedRoomType = availableRoomTypes.find((type) => type.id === selectedRoomTypeId);
  const currency = selectedProperty?.currency_override ?? profileCurrency;
  const noProperties = hospitalityProperties.length === 0;
  const noRoomTypes = kind === "room" && availableRoomTypes.length === 0;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="modal-card" onSubmit={onSubmit}><div className="modal-heading"><div><span className="eyebrow">OWNER DESK</span><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X /></button></div>
    {kind === "guest" && <div className="form-grid"><Field label="Full name"><input name="full_name" required minLength={2} maxLength={160} autoFocus /></Field><Field label="Phone number (E.164)"><input name="phone_e164" placeholder="+233..." pattern="^\+[1-9][0-9]{7,14}$" /></Field><Field label="Email address"><input name="email" type="email" /></Field><Field label="Notes" wide><textarea name="notes" rows={3} /></Field></div>}
    {kind === "room" && <div className="form-grid">
      {noProperties ? <div className="field field-wide"><span>No active hospitality property is available. Create or activate a property before adding rooms.</span></div> : <>
        <Field label="Property"><select name="property_id" required value={selectedPropertyId} onChange={(event) => { const next = event.target.value; setSelectedPropertyId(next); setSelectedRoomTypeId(roomTypes.find((type) => type.property_id === next && type.is_active && !type.archived_at)?.id ?? ""); }}><option value="">Choose a property</option>{hospitalityProperties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}</select></Field>
        <Field label="Room type"><select name="room_type_id" required value={selectedRoomTypeId} onChange={(event) => setSelectedRoomTypeId(event.target.value)}><option value="">Choose a room type</option>{availableRoomTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></Field>
        {noRoomTypes && <div className="field field-wide"><span>This property has no active room types yet. Add a room type in Properties before creating its rooms.</span></div>}
        <Field label="Room number"><input name="room_number" required maxLength={32} autoFocus /></Field>
        <Field label="Guest capacity"><input key={selectedRoomType?.id || selectedPropertyId} name="capacity" type="number" min="1" max="30" defaultValue={selectedRoomType?.default_capacity ?? 2} required /></Field>
        <Field label="Floor / wing"><input name="floor_label" /></Field>
        <Field label={"Nightly rate (" + currency + ")"}><input key={"rate-" + (selectedRoomType?.id || selectedPropertyId)} name="nightly_rate" type="number" min="0" step="0.01" defaultValue={selectedRoomType?.default_nightly_rate_minor == null ? "" : (selectedRoomType.default_nightly_rate_minor / 100).toFixed(2)} placeholder="Use room-type default" /></Field>
      </>}
    </div>}
    {kind === "reservation" && <div className="form-grid">
      {noProperties ? <div className="field field-wide"><span>No active hospitality property is available. Create or activate a property before recording a reservation or enquiry.</span></div> : <>
        <Field label="Property"><select name="property_id" required value={selectedPropertyId} onChange={(event) => setSelectedPropertyId(event.target.value)}><option value="">Choose a property</option>{hospitalityProperties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}</select></Field>
        <Field label="Guest"><select name="guest_id" defaultValue=""><option value="">Guest not assigned</option>{guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.full_name}</option>)}</select></Field>
        <Field label="Arrival date"><input name="arrival_date" type="date" required /></Field>
        <Field label="Departure date"><input name="departure_date" type="date" required /></Field>
        <Field label="Adults"><input name="adults" type="number" min="1" max="30" defaultValue="1" required /></Field>
        <Field label="Children"><input name="children" type="number" min="0" max="30" defaultValue="0" /></Field>
        <Field label="Special requests" wide><textarea name="special_requests" rows={3} /></Field>
      </>}
    </div>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving || ((kind === "room" || kind === "reservation") && noProperties) || (kind === "room" && noRoomTypes)}>{saving ? "Saving…" : kind === "reservation" ? "Create enquiry" : kind === "guest" ? "Add guest" : "Add room"}</button></div>
  </form></div>;
}
function EmptyState({ title, description }: { title: string; description: string }) { return <div className="empty-state table-empty"><div className="empty-icon"><CircleHelp /></div><h3>{title}</h3><p>{description}</p></div>; }
