import { supabase } from "./lib/supabase";

type Row = Record<string, any>;
const db: any = supabase;
const root = document.querySelector("[data-canvas-width]") as HTMLElement | null;

if (!root || !db) {
  console.error("VELLARA desk data connection is unavailable.");
} else {
  const hero = root.children[0] as HTMLElement;
  const navRow = hero.children[1] as HTMLElement;
  const summary = hero.children[2] as HTMLElement;
  const main = root.children[2] as HTMLElement;
  const businessLabel = undefined;
  const receptionist = undefined;
  const guestButton = null;
  const stats = summary.children[1] as HTMLElement;
  const needsColumn = main.children[0] as HTMLElement;
  const liveColumn = main.children[1] as HTMLElement;
  const needsHeading = needsColumn.children[0] as HTMLElement;
  const liveHeading = liveColumn.children[0] as HTMLElement;

  const setMetric = (index: number, value: string, label: string) => {
    const item = stats.children[index] as HTMLElement | undefined;
    if (!item) return;
    const number = item.children[0] as HTMLElement;
    const caption = item.children[1] as HTMLElement;
    if (number) number.textContent = value;
    if (caption) caption.textContent = label;
  };

  const setCardValue = (id: string, value: string) => {
    const target = document.getElementById(id);
    if (target) target.textContent = value;
  };

  const emptyCard = (title: string, detail: string) => {
    const card = document.createElement("div");
    card.style.cssText = "background:#fff;border:1px dashed #D8D2C5;border-radius:16px;box-sizing:border-box;padding:24px 20px;min-height:116px;display:flex;flex-direction:column;justify-content:center;gap:7px";
    const heading = document.createElement("div");
    heading.textContent = title;
    heading.style.cssText = "font-size:16px;font-weight:600;color:#14201C";
    const copy = document.createElement("div");
    copy.textContent = detail;
    copy.style.cssText = "font-size:13px;line-height:1.5;color:#68736B";
    card.append(heading, copy);
    return card;
  };

  const recordCard = (eyebrow: string, title: string, detail: string, status?: string) => {
    const card = document.createElement("div");
    card.style.cssText = "background:#fff;border:1px solid #E2DCCD;border-radius:16px;box-sizing:border-box;padding:18px 20px;display:flex;gap:16px;align-items:center;min-height:104px";
    const content = document.createElement("div");
    content.style.cssText = "flex:1;min-width:0";
    const label = document.createElement("div");
    label.textContent = eyebrow.toUpperCase();
    label.style.cssText = "font-size:11px;font-weight:700;letter-spacing:.8px;color:#8A5A00";
    const name = document.createElement("div");
    name.textContent = title;
    name.style.cssText = "font-size:17px;font-weight:600;color:#14201C;margin-top:6px";
    const note = document.createElement("div");
    note.textContent = detail;
    note.style.cssText = "font-size:13px;color:#5E675F;margin-top:4px;line-height:1.45";
    content.append(label, name, note);
    card.appendChild(content);
    if (status) {
      const badge = document.createElement("span");
      badge.textContent = status;
      badge.style.cssText = "font-size:12px;font-weight:600;color:#8A5A00;background:#FBEFD5;border-radius:999px;padding:5px 10px;white-space:nowrap";
      card.appendChild(badge);
    }
    return card;
  };

  const showEmpty = (message: string) => {
    needsColumn.replaceChildren(needsHeading, emptyCard("No pending items", message));
    liveColumn.replaceChildren(liveHeading, emptyCard("No live activity", message));
  };

  const showNoSession = () => {
    if (businessLabel) businessLabel.textContent = "Workspace not signed in";
    if (receptionist) receptionist.textContent = "Receptionist status unavailable";
    if (guestButton) guestButton.disabled = true;
    setMetric(0, "0", "calls live now");
    setMetric(1, "0", "bookings");
    setMetric(2, "0", "need attention");
    setCardValue("desk-card-calls", "—");
    setCardValue("desk-card-guests", "—");
    setCardValue("desk-card-bookings", "—");
    setCardValue("desk-card-rooms", "—");
    const sub = needsHeading.children[1] as HTMLElement | undefined;
    if (sub) sub.textContent = "Only verified workspace records appear here.";
    showEmpty("A workspace session is required to load private business records. No sample records are displayed.");
  };

  const formatDate = (value: string | null | undefined) => {
    if (!value) return "Dates not set";
    const date = new Date(value + (value.length === 10 ? "T00:00:00" : ""));
    if (Number.isNaN(date.getTime())) return "Dates not set";
    return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(date);
  };

  async function loadWorkspace(user: Row) {
    const membership = await db.from("organization_memberships")
      .select("organization_id,role,status")
      .eq("user_id", user.id)
      .eq("status", "active");
    if (membership.error) throw membership.error;
    const orgIds = (membership.data || []).map((item: Row) => item.organization_id);
    if (!orgIds.length) {
      if (businessLabel) businessLabel.textContent = "No workspace access";
      if (receptionist) receptionist.textContent = "Not connected";
      setMetric(0, "0", "calls live now");
      setMetric(1, "0", "bookings");
      setMetric(2, "0", "need attention");
      showEmpty("This account has no active VELLARA workspace membership yet.");
      return;
    }

    const organizations = await db.from("organizations")
      .select("id,name,status")
      .in("id", orgIds)
      .eq("status", "active");
    if (organizations.error) throw organizations.error;
    const organization = (organizations.data || [])[0];
    if (!organization) {
      showEmpty("No active workspace is available for this account.");
      return;
    }
    const orgId = organization.id;

    const [business, calls, bookings, guests, rooms, instances, phones, routes, channels] = await Promise.all([
      db.from("business_profiles").select("display_name,website_url").eq("organization_id", orgId).maybeSingle(),
      db.from("calls").select("id,guest_name,caller_e164,direction,status,started_at,ended_at").eq("organization_id", orgId).in("status", ["ringing", "in_progress"]).order("started_at", { ascending: false }).limit(5),
      db.from("reservations").select("id,guest_id,room_id,status,arrival_date,departure_date,source,confirmation_code").eq("organization_id", orgId).in("status", ["inquiry", "pending"]).order("created_at", { ascending: false }).limit(5),
      db.from("guests").select("id,full_name").eq("organization_id", orgId),
      db.from("rooms").select("id,room_number,room_type").eq("organization_id", orgId),
      db.from("receptionist_instances").select("id,status").eq("organization_id", orgId),
      db.from("organization_phone_numbers").select("id,status,verification_status").eq("organization_id", orgId),
      db.from("receptionist_number_routes").select("phone_number_id,receptionist_instance_id,channel,is_enabled").eq("organization_id", orgId),
      db.from("phone_number_channels").select("phone_number_id,channel,status").eq("organization_id", orgId)
    ]);
    for (const result of [business, calls, bookings, guests, rooms, instances, phones, routes, channels]) {
      if (result.error) throw result.error;
    }

    const callCount = calls.data?.length || 0;
    const pendingCount = bookings.data?.length || 0;
    const allBookings = await db.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", orgId);
    if (allBookings.error) throw allBookings.error;
    setMetric(0, String(callCount), "calls live now");
    setMetric(1, String(allBookings.count || 0), "bookings");
    setMetric(2, String(pendingCount), "need attention");
    setCardValue("desk-card-calls", String(callCount));
    setCardValue("desk-card-guests", String(guests.data?.length || 0));
    setCardValue("desk-card-bookings", String(allBookings.count || 0));
    setCardValue("desk-card-rooms", String(rooms.data?.length || 0));
    if (businessLabel) businessLabel.textContent = business.data?.display_name || organization.name;
    const activeInstances = new Set((instances.data || []).filter((x: Row) => x.status === "active").map((x: Row) => x.id));
    const verifiedPhones = new Set((phones.data || []).filter((x: Row) => x.status === "active" && x.verification_status === "verified").map((x: Row) => x.id));
    const voiceChannels = new Set((channels.data || []).filter((x: Row) => x.channel === "voice" && x.status === "active").map((x: Row) => x.phone_number_id));
    const voiceRoutes = (routes.data || []).some((x: Row) => x.channel === "voice" && x.is_enabled && activeInstances.has(x.receptionist_instance_id) && verifiedPhones.has(x.phone_number_id) && voiceChannels.has(x.phone_number_id));
    if (receptionist) receptionist.textContent = voiceRoutes ? "Receptionist on" : "Receptionist not connected";
    if (guestButton) {
      const url = business.data?.website_url;
      const valid = typeof url === "string" && /^https?:\/\//i.test(url);
      guestButton.disabled = !valid;
      guestButton.onclick = () => { if (valid) window.open(url, "_blank", "noopener,noreferrer"); };
    }

    const guestMap = new Map((guests.data || []).map((x: Row) => [x.id, x.full_name]));
    const roomMap = new Map((rooms.data || []).map((x: Row) => [x.id, x.room_number ? "Room " + x.room_number : x.room_type]));
    const pendingCards = (bookings.data || []).map((booking: Row) => {
      const guest = guestMap.get(booking.guest_id) || "Guest not linked";
      const room = roomMap.get(booking.room_id) || "Room not assigned";
      return recordCard("Reservation request", String(guest) + " · " + String(room), formatDate(booking.arrival_date) + " to " + formatDate(booking.departure_date), booking.status);
    });
    const liveCards = (calls.data || []).map((call: Row) => {
      const caller = call.guest_name || call.caller_e164 || "Caller unavailable";
      return recordCard("Live call · " + (call.direction || "Call"), String(caller), "Started " + formatDate(call.started_at), call.status);
    });
    const needsSub = needsHeading.children[1] as HTMLElement | undefined;
    if (needsSub) needsSub.textContent = "Pending reservations from your workspace.";
    needsColumn.replaceChildren(needsHeading, ...(pendingCards.length ? pendingCards : [emptyCard("No pending reservations", "New reservation requests will appear here when saved to this workspace.")]));
    liveColumn.replaceChildren(liveHeading, ...(liveCards.length ? liveCards : [emptyCard("No live calls", "Calls will appear here only while they are ringing or in progress.")]));
  }

  async function boot() {
    try {
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      const user = data.session?.user;
      if (!user) {
        showNoSession();
        return;
      }
      await loadWorkspace(user);
    } catch (error) {
      console.error("VELLARA desk data load failed:", error);
      if (businessLabel) businessLabel.textContent = "Workspace data unavailable";
      if (receptionist) receptionist.textContent = "Connection issue";
      setMetric(0, "—", "calls live now");
      setMetric(1, "—", "bookings");
      setMetric(2, "—", "need attention");
      showEmpty("VELLARA could not read this workspace. Check the signed-in account and database access.");
    }
  }

  void boot();
  db.auth.onAuthStateChange((_event: string, session: any) => {
    if (session?.user) void loadWorkspace(session.user);
    else showNoSession();
  });
}
