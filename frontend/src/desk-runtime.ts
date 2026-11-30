import { supabase } from "./lib/supabase";

type Row = Record<string, any>;
const db: any = supabase;
const root = document.querySelector("[data-canvas-width]") as HTMLElement | null;

if (!root || !db) {
  console.error("VELLARA desk data connection is unavailable.");
} else {
  const hero = root.children[0] as HTMLElement;
  const summary = hero.children[2] as HTMLElement;
  const main = root.children[1] as HTMLElement;
  const stats = summary.children[1] as HTMLElement;
  const needsColumn = main.children[0] as HTMLElement;
  const liveColumn = main.children[1] as HTMLElement;
  const needsHeading = needsColumn.children[0] as HTMLElement;
  const liveHeading = liveColumn.children[0] as HTMLElement;
  let activeOrgId = "";

  const setMetric = (index: number, value: string, label: string) => {
    const item = stats.children[index] as HTMLElement | undefined;
    if (!item) return;
    const number = item.children[0] as HTMLElement;
    const caption = item.children[1] as HTMLElement;
    if (number) number.textContent = value;
    if (caption) caption.textContent = label;
  };

  const emptyCard = (title: string, detail: string, height = 116) => {
    const card = document.createElement("div");
    card.style.cssText = `background:#fff;border:1px dashed #D8D2C5;border-radius:16px;box-sizing:border-box;padding:20px;height:${height}px;display:flex;flex-direction:column;justify-content:center;gap:7px`;
    const heading = document.createElement("div");
    heading.textContent = title;
    heading.style.cssText = "font-size:15px;font-weight:600;color:#14201C";
    const copy = document.createElement("div");
    copy.textContent = detail;
    copy.style.cssText = "font-size:13px;line-height:1.5;color:#68736B";
    card.append(heading, copy);
    return card;
  };

  const recordCard = (eyebrow: string, title: string, detail: string, status?: string, height = 116) => {
    const card = document.createElement("div");
    card.style.cssText = `background:#fff;border:1px solid #E2DCCD;border-radius:16px;box-sizing:border-box;padding:20px;display:flex;gap:24px;align-items:center;height:${height}px`;
    const content = document.createElement("div");
    content.style.cssText = "flex:1;min-width:0";
    const label = document.createElement("div");
    label.textContent = eyebrow.toUpperCase();
    label.style.cssText = "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00";
    const name = document.createElement("div");
    name.textContent = title;
    name.style.cssText = "font-size:15px;font-weight:600;color:#14201C;margin-top:5px;overflow-wrap:anywhere";
    const note = document.createElement("div");
    note.textContent = detail;
    note.style.cssText = "font-size:12px;color:#5E675F;margin-top:4px;line-height:1.45";
    content.append(label, name, note);
    card.appendChild(content);
    if (status) {
      const badge = document.createElement("span");
      badge.textContent = status.replaceAll("_", " ");
      badge.style.cssText = "font-size:11px;font-weight:600;color:#8A5A00;background:#FBEFD5;border-radius:999px;padding:5px 9px;white-space:nowrap";
      card.appendChild(badge);
    }
    return card;
  };

  const sectionLabel = (title: string) => {
    const el = document.createElement("div");
    el.textContent = title;
    el.style.cssText = "font-size:12px;font-weight:700;letter-spacing:.8px;color:#8A5A00;padding:7px 2px 0";
    return el;
  };

  const formatDate = (value: string | null | undefined) => {
    if (!value) return "Time not recorded";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Time not recorded";
    return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);
  };

  const mount = (needs: HTMLElement[], live: HTMLElement[]) => {
    needsColumn.replaceChildren(needsHeading, ...needs);
    liveColumn.replaceChildren(liveHeading, ...live);
  };

  const showNoSession = () => {
    setMetric(0, "0", "calls live now");
    setMetric(1, "0", "bookings");
    setMetric(2, "0", "need attention");
    mount([
      emptyCard("RESERVATION REQUEST", "New reservation requests will appear here when guests submit them.", 196),
      sectionLabel("NEEDS A HUMAN"),
      emptyCard("No human handoffs yet", "Requests that need an owner's attention will appear here."),
      sectionLabel("PAYMENT CHECK"),
      emptyCard("Payment verification not connected", "Payment checks will appear here once the payment verification workflow is connected.")
    ], [
      sectionLabel("LINE 1 · RESERVATIONS"),
      emptyCard("Workspace session required", "Sign in to see the reservation line and its connection status.", 176),
      sectionLabel("LINE 2 · VIEWINGS"),
      emptyCard("Workspace session required", "Sign in to see the viewing line and its connection status.", 176),
      sectionLabel("BACKGROUND WORK"),
      emptyCard("No activity loaded", "Automated tasks and system events will appear here.", 112)
    ]);
  };

  async function loadWorkspace(user: Row) {
    const membership = await db.from("organization_memberships")
      .select("organization_id,role,status")
      .eq("user_id", user.id)
      .eq("status", "active");
    if (membership.error) throw membership.error;
    const orgIds = (membership.data || []).map((item: Row) => item.organization_id);
    if (!orgIds.length) {
      activeOrgId = "";
      showNoSession();
      return;
    }

    const organizations = await db.from("organizations")
      .select("id,name,status")
      .in("id", orgIds)
      .eq("status", "active");
    if (organizations.error) throw organizations.error;
    const organization = (organizations.data || [])[0];
    if (!organization) {
      activeOrgId = "";
      showNoSession();
      return;
    }
    activeOrgId = organization.id;
    await refreshDesk();
  }

  async function refreshDesk() {
    if (!activeOrgId) return;
    const orgId = activeOrgId;
    const [calls, bookings, allBookings, guests, numbers, channels, routes, receptionists, events] = await Promise.all([
      db.from("calls").select("id,guest_name,caller_e164,direction,status,started_at,summary,outcome").eq("organization_id", orgId).in("status", ["ringing", "in_progress"]).order("started_at", { ascending: false }).limit(5),
      db.from("reservations").select("id,status,arrival_date,departure_date,created_at,confirmation_code").eq("organization_id", orgId).in("status", ["inquiry", "pending"]).order("created_at", { ascending: false }).limit(5),
      db.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
      db.from("guests").select("id").eq("organization_id", orgId),
      db.from("organization_phone_numbers").select("id,label,phone_e164,status,verification_status,created_at").eq("organization_id", orgId).order("created_at", { ascending: true }).limit(10),
      db.from("phone_number_channels").select("phone_number_id,channel,status,connected_at").eq("organization_id", orgId),
      db.from("receptionist_number_routes").select("phone_number_id,receptionist_instance_id,channel,is_enabled,priority").eq("organization_id", orgId).eq("is_enabled", true),
      db.from("receptionist_instances").select("id,display_name,status").eq("organization_id", orgId),
      db.from("activity_events").select("id,event_type,summary,entity_type,created_at,metadata").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(12)
    ]);
    for (const result of [calls, bookings, allBookings, guests, numbers, channels, routes, receptionists, events]) {
      if (result.error) throw result.error;
    }

    const callRows: Row[] = calls.data || [];
    const numberRows: Row[] = numbers.data || [];
    const channelRows: Row[] = channels.data || [];
    const routeRows: Row[] = routes.data || [];
    const receptionistMap = new Map<string, Row>((receptionists.data || []).map((x: Row) => [String(x.id), x] as [string, Row]));
    const eventRows: Row[] = events.data || [];

    setMetric(0, String(callRows.length), "calls live now");
    setMetric(1, String(allBookings.count || 0), "bookings");
    const humanEvents = eventRows.filter((event: Row) => /^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    setMetric(2, String(humanEvents.length), "need attention");

    const reservationRows: Row[] = bookings.data || [];
    const needs: HTMLElement[] = [];
    if (reservationRows.length) {
      for (const reservation of reservationRows.slice(0, 3)) {
        const reservationDate = reservation.arrival_date
          ? "Arrival " + formatDate(reservation.arrival_date)
          : "Received " + formatDate(reservation.created_at);
        needs.push(recordCard("RESERVATION REQUEST", reservation.confirmation_code || "New reservation request", reservationDate, String(reservation.status || "pending"), 196));
      }
    } else {
      needs.push(emptyCard("RESERVATION REQUEST", "New reservation requests will appear here when guests submit them.", 196));
    }
    needs.push(sectionLabel("NEEDS A HUMAN"));
    if (humanEvents.length) {
      for (const event of humanEvents.slice(0, 3)) {
        needs.push(recordCard("Human attention", event.summary, formatDate(event.created_at), "Needs review", 116));
      }
    } else {
      needs.push(emptyCard("Nothing needs a human", "Explicit handoff and escalation events will appear here when recorded.", 116));
    }
    needs.push(sectionLabel("PAYMENT CHECK"));
    needs.push(emptyCard("Payment verification not connected", "There is no payment-verification table or event workflow in the current database yet. No payment status is being guessed.", 116));

    const live: HTMLElement[] = [];
    const lineTitles = ["LINE 1 · RESERVATIONS", "LINE 2 · VIEWINGS"];
    for (let index = 0; index < 2; index++) {
      live.push(sectionLabel(lineTitles[index]));
      const number = numberRows[index];
      if (!number) {
        live.push(emptyCard("No phone line configured", "Add and connect a business number to activate this line.", 176));
        continue;
      }
      const numberChannels = channelRows.filter((x: Row) => x.phone_number_id === number.id);
      const numberRoutes = routeRows.filter((x: Row) => x.phone_number_id === number.id);
      const route = numberRoutes[0];
      const receptionist = route ? receptionistMap.get(route.receptionist_instance_id) : null;
      const channelSummary = numberChannels.length
        ? numberChannels.map((x: Row) => x.channel + ": " + x.status.replaceAll("_", " ")).join(" · ")
        : "No channel connected";
      const detail = [number.label || number.phone_e164, channelSummary, receptionist?.display_name || (route ? "Receptionist unavailable" : "No receptionist route")].filter(Boolean).join(" · ");
      const status = receptionist?.status || number.status || number.verification_status || "not connected";
      live.push(recordCard("Business phone line", number.phone_e164, detail, String(status), 176));
    }

    live.push(sectionLabel("BACKGROUND WORK"));
    const backgroundEvents = eventRows.filter((event: Row) => !/^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    if (backgroundEvents.length) {
      for (const event of backgroundEvents.slice(0, 4)) {
        live.push(recordCard(String(event.event_type || "System activity").replaceAll("_", " "), event.summary, formatDate(event.created_at), undefined, 112));
      }
    } else {
      live.push(emptyCard("No background activity yet", "Automated confirmations, updates and system events will appear here when recorded.", 112));
    }
    if (callRows.length) {
      live.push(sectionLabel("LIVE CALLS"));
      for (const call of callRows.slice(0, 3)) {
        live.push(recordCard("Live call · " + (call.direction || "Call"), call.guest_name || call.caller_e164 || "Caller unavailable", call.summary || ("Started " + formatDate(call.started_at)), call.status));
      }
    }
    mount(needs, live);
  }

  async function boot() {
    try {
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      if (!data.session?.user) {
        activeOrgId = "";
        showNoSession();
        return;
      }
      await loadWorkspace(data.session.user);
    } catch (error) {
      console.error("VELLARA desk data load failed:", error);
      setMetric(0, "—", "calls live now");
      setMetric(1, "—", "bookings");
      setMetric(2, "—", "need attention");
      mount([
        emptyCard("RESERVATION REQUEST", "Reservation requests will appear here when workspace data is available."),
        sectionLabel("NEEDS A HUMAN"),
        emptyCard("Workspace data unavailable", "VELLARA could not read human handoff events."),
        sectionLabel("PAYMENT CHECK"),
        emptyCard("Payment verification not connected", "The current database has no payment verification workflow.")
      ], [
        sectionLabel("LINE 1 · RESERVATIONS"),
        emptyCard("Workspace data unavailable", "Phone line status could not be loaded."),
        sectionLabel("LINE 2 · VIEWINGS"),
        emptyCard("Workspace data unavailable", "Phone line status could not be loaded."),
        sectionLabel("BACKGROUND WORK"),
        emptyCard("Workspace data unavailable", "Activity events could not be loaded.")
      ]);
    }
  }

  void boot();
  db.auth.onAuthStateChange((_event: string, session: any) => {
    if (session?.user) void loadWorkspace(session.user);
    else {
      activeOrgId = "";
      showNoSession();
    }
  });

  db.channel("vellara-owner-desk-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "calls" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "reservations" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "activity_events" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "organization_phone_numbers" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "phone_number_channels" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_number_routes" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_instances" }, () => void refreshDesk())
    .subscribe();
}
