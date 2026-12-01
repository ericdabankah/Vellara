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

  const motionStyles = document.createElement("style");
  motionStyles.textContent = `
    .vellara-command-nav > * { position:relative; border-radius:9px; padding-left:10px !important; padding-right:10px !important; cursor:pointer; transform:translateY(0); transition:color 180ms ease, background-color 180ms ease, transform 180ms cubic-bezier(.2,.75,.25,1), box-shadow 180ms ease, border-color 180ms ease; }
    .vellara-command-nav > *:hover { color:#F0B43D !important; background:rgba(224,169,59,.12); transform:translateY(-3px); box-shadow:0 8px 18px rgba(0,0,0,.12); border-bottom-color:#E0A93B !important; }
    .vellara-command-nav > *:active { transform:translateY(-1px) scale(.985); }
    .vellara-command-nav > *:focus-visible { outline:2px solid #E0A93B; outline-offset:4px; }
    .vellara-room-allocation { margin:0 !important; padding:20px !important; border:1px solid #E0A93B !important; border-radius:16px !important; background:#fff !important; box-shadow:0 5px 16px rgba(35,48,37,.045) !important; display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:12px; min-height:116px; height:116px; box-sizing:border-box; overflow:hidden; }
    .vellara-room-allocation[hidden] { display:none !important; }
    .vellara-room-legend[hidden] { display:none !important; }
    .vellara-ops-overview[hidden] { display:none !important; }
    .vellara-room-allocation-meta { width:44%; display:flex; flex-direction:column; align-items:flex-start; gap:3px; min-width:0; }
    .vellara-room-allocation-meta > div:first-child { font-size:10px !important; letter-spacing:.8px; font-weight:700; }
    .vellara-room-allocation-meta > div:nth-child(2) { font-size:16px !important; line-height:1.3; font-weight:650; }
    .vellara-room-allocation-meta > div:nth-child(3) { text-align:left; font-size:12px !important; }
    .vellara-room-allocation-map { display:flex; flex-wrap:wrap; align-items:center; gap:5px; min-width:0; max-height:34px; overflow:hidden; }
    .vellara-room-tile { width:25px; height:25px; padding:0; border:1px solid rgba(36,59,43,.08); border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:9px; line-height:1; font-weight:750; box-sizing:border-box; }
    .vellara-room-tile.available { background:#E9E5DA; color:#55584F; }
    .vellara-room-tile.booked { background:#E2B34D; color:#30230B; }
    .vellara-room-tile.allocating { background:#1F5C4A; color:#fff; border-color:#1F5C4A; box-shadow:0 0 0 3px rgba(31,92,74,.14),0 5px 12px rgba(31,92,74,.2); }
    .vellara-room-legend { display:flex; align-items:center; justify-content:flex-start; gap:7px; flex-wrap:wrap; color:#68736B; font-size:9px; line-height:1.2; padding-top:4px; }
    .vellara-room-legend span { display:inline-flex !important; flex:0 0 auto; align-items:center; gap:5px; white-space:nowrap; }
    .vellara-room-legend i { width:8px; height:8px; border-radius:3px; display:inline-block; }
    .vellara-ops-overview { margin:0 48px 28px; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:18px; align-items:stretch; }
    .vellara-ops-card { min-width:0; height:116px; min-height:116px; max-height:116px; overflow:hidden; background:#fff; border:1px solid #E0A93B; border-radius:16px; padding:20px; box-sizing:border-box; box-shadow:0 5px 16px rgba(35,48,37,.045); }
    .vellara-ops-card.arrivals { grid-column:auto; }
    .vellara-ops-title { font-family:inherit; font-size:10px; line-height:1.25; letter-spacing:.8px; font-weight:700; color:#8A5A00; text-transform:uppercase; margin:0 0 10px; }
    .vellara-ops-arrival-grid { display:flex; flex-wrap:wrap; gap:8px; align-items:flex-start; }
    .vellara-ops-arrival { min-width:0; border:1px solid #E7D5AD; border-radius:13px; padding:13px; background:#FFFEFB; }
    .vellara-ops-gauge { width:42px; height:42px; flex:0 0 42px; border-radius:50%; display:grid; place-items:center; background:conic-gradient(#D7A33D var(--occupancy),#EEE9DE 0); position:relative; }
    .vellara-ops-gauge:before { content:""; position:absolute; inset:5px; border-radius:50%; background:#fff; }
    .vellara-ops-gauge strong { position:relative; z-index:1; font:500 15px Fraunces,serif; color:#17382D; }
    @media (max-width:1100px) { .vellara-ops-overview { grid-template-columns:repeat(2,minmax(0,1fr)); } .vellara-ops-card { height:196px; } }\n    @media (max-width:760px) { .vellara-room-allocation { padding:16px !important; } .vellara-room-map-wrap { display:flex !important; width:100%; flex-direction:column; align-items:flex-start; justify-content:flex-start !important; gap:9px !important; } .vellara-room-legend { white-space:normal; } .vellara-ops-overview { margin:0 16px 20px; grid-template-columns:1fr; } .vellara-ops-card { height:196px; } .vellara-ops-arrival-grid { display:flex; flex-wrap:wrap; } }
    .vellara-desk-card { transition: transform 220ms cubic-bezier(.2,.75,.25,1), box-shadow 220ms ease, border-color 220ms ease; will-change: transform; }
    .vellara-desk-card:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(20,45,35,.09); border-color: #D69B2D !important; }
    .vellara-desk-action { display:inline-flex !important; align-items:center !important; justify-content:center !important; height:44px !important; min-height:44px !important; max-height:44px !important; width:172px !important; min-width:172px !important; max-width:172px !important; flex:0 0 44px !important; box-sizing:border-box !important; padding:0 16px !important; line-height:1 !important; transition: transform 180ms ease, background-color 180ms ease, box-shadow 180ms ease, border-color 180ms ease; background:#1F5C4A !important; background-color:#1F5C4A !important; border:1px solid #1F5C4A !important; color:#fff !important; opacity:1 !important; filter:none !important; border-radius:12px !important; font-size:13px !important; font-weight:650 !important; letter-spacing:.1px; box-shadow:0 2px 5px rgba(25,45,33,.12); cursor:pointer !important; }
    .vellara-desk-action:hover:not(:disabled) { background:#174A3C !important; background-color:#174A3C !important; border-color:#174A3C !important; transform:translateY(-2px); box-shadow:0 7px 16px rgba(25,45,33,.2); }
    .vellara-desk-action:active:not(:disabled) { transform:translateY(0) scale(.985); box-shadow:0 2px 5px rgba(25,45,33,.16); }
    .vellara-desk-action:focus-visible { outline:3px solid rgba(224,169,59,.55); outline-offset:3px; }
    .vellara-desk-action.secondary { background:#fff !important; background-color:#fff !important; border:1px solid #B9B2A0 !important; color:#14201C !important; box-shadow:none !important; }
    .vellara-desk-action.secondary:hover:not(:disabled) { background:#F7F5F0 !important; background-color:#F7F5F0 !important; border-color:#A69F8E !important; color:#14201C !important; }
    .vellara-desk-action:disabled { opacity:1 !important; cursor:not-allowed !important; box-shadow:none; }
    .vellara-desk-wave span { display:block; flex:0 0 4px; animation:vellara-signal 1.05s ease-in-out infinite alternate; transform-origin:center; }
    .vellara-desk-wave span:nth-child(3n) { animation-delay:-.35s; }
    .vellara-desk-wave span:nth-child(3n + 1) { animation-delay:-.7s; }
    @keyframes vellara-signal { from { transform:scaleY(.48); opacity:.68; } to { transform:scaleY(1); opacity:1; } }
    @media (prefers-reduced-motion: reduce) {
      .vellara-desk-card,.vellara-desk-action,.vellara-desk-wave span { transition:none !important; animation:none !important; }
      .vellara-desk-card:hover,.vellara-desk-action:hover:not(:disabled) { transform:none !important; }
    }
    @media (max-width: 760px) {
      .vellara-desk-action { width:100% !important; min-width:0 !important; max-width:100% !important; flex:0 0 44px !important; }
    }
  `;
  document.head.append(motionStyles);

  const commandNav = hero.querySelector("nav");
  if (commandNav) {
    commandNav.classList.add("vellara-command-nav");
    Array.from(commandNav.children).forEach((tab) => {
      (tab as HTMLElement).style.transition = "color 180ms ease, background-color 180ms ease, transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease";
    });
  }

  const el = (tag: string, text?: string, css = "") => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (css) node.style.cssText = css;
    return node;
  };

  const roomAllocationPanel = el("section", undefined, "");
  roomAllocationPanel.className = "vellara-room-allocation vellara-ops-card vellara-desk-card";
  roomAllocationPanel.hidden = false;
  const roomAllocationMeta = el("div", undefined, "vellara-room-allocation-meta");
  const roomAllocationMap = el("div", undefined, "vellara-room-allocation-map");
  const roomAllocationLegend = el("div", undefined, "vellara-room-legend");
  const legendItem = (color: string, label: string) => { const item = el("span"); const swatch = el("i", undefined, `background:${color}`); item.append(swatch, document.createTextNode(label)); return item; };
  roomAllocationLegend.append(legendItem("#E9E5DA", "Available"), legendItem("#D9A43B", "Booked"), legendItem("#243B2B", "Allocating"));
  const roomAllocationMapWrap = el("div", undefined, "display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:5px;flex:1;min-width:0");
  roomAllocationMapWrap.className = "vellara-room-map-wrap";
  roomAllocationMapWrap.append(roomAllocationMap, roomAllocationLegend);
  roomAllocationPanel.append(roomAllocationMeta, roomAllocationMapWrap);


  const renderRoomAllocation = (rooms: Row[], reservations: Row[], events: Row[]) => {
    const allocationEvents = events
      .filter((event) => /^room_allocation_(started|room_selected|completed|cancelled)$/i.test(String(event.event_type || "")))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const latestEvent = allocationEvents[0];
    const isActive = Boolean(latestEvent && /^(room_allocation_started|room_allocation_room_selected)$/i.test(String(latestEvent.event_type || "")));
    const allocationId = latestEvent?.metadata?.allocation_id;
    const relatedEvents = latestEvent && allocationId
      ? allocationEvents.filter((event) => event.metadata?.allocation_id === allocationId)
      : latestEvent ? [latestEvent] : [];
    const latestStart = [...relatedEvents].reverse().find((event) => /^room_allocation_started$/i.test(String(event.event_type || ""))) || (isActive ? latestEvent : null);
    roomAllocationPanel.hidden = false;
    const selectedEvent = relatedEvents.find((event) => /^room_allocation_room_selected$/i.test(String(event.event_type || "")));
    const selectedRoomId = selectedEvent?.metadata?.room_id || latestStart?.metadata?.room_id || null;
    const reservationId = latestStart?.metadata?.reservation_id || null;
    const reservation = reservations.find((item) => item.id === reservationId);
    roomAllocationMeta.replaceChildren(
      el("div", isActive ? "ROOM ALLOCATION · LIVE" : "ROOM ALLOCATION", "font-size:9px;font-weight:800;letter-spacing:.8px;color:#8A5A00"),
      el("div", isActive ? (reservation?.confirmation_code || "Assigning a room") : "Waiting for an assignment", "font-size:13px;font-weight:700;color:#14201C;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"),
      el("div", !activeOrgId ? "Connect workspace to load room inventory" : isActive ? `${rooms.length} rooms · live assignment` : `${rooms.length} rooms in inventory`, "font-size:10px;color:#68736B;margin-top:2px")
    );
    roomAllocationMap.replaceChildren();
    const bookedStatuses = new Set(["confirmed", "booked", "checked_in", "occupied", "in_house"]);
    const targetStart = reservation?.arrival_date ? new Date(reservation.arrival_date + "T00:00:00") : new Date();
    const targetEnd = reservation?.departure_date ? new Date(reservation.departure_date + "T00:00:00") : new Date(targetStart.getTime() + 86400000);
    const sortedRooms = [...rooms].sort((a, b) => String(a.room_number || "").localeCompare(String(b.room_number || ""), undefined, { numeric: true, sensitivity: "base" }));
    sortedRooms.forEach((room) => {
      const hasConflictingBooking = reservations.some((item) => {
        if (item.room_id !== room.id || item.id === reservationId || !bookedStatuses.has(String(item.status || "").toLowerCase())) return false;
        const bookingStart = item.arrival_date ? new Date(item.arrival_date + "T00:00:00") : null;
        const bookingEnd = item.departure_date ? new Date(item.departure_date + "T00:00:00") : null;
        if (!bookingStart || !bookingEnd) return true;
        return bookingStart < targetEnd && bookingEnd > targetStart;
      });
      const roomUnavailable = /^(booked|occupied|maintenance|out_of_service|out of service)$/i.test(String(room.status || ""));
      const isAllocating = room.id === selectedRoomId;
      const status = isAllocating ? "allocating" : (hasConflictingBooking || roomUnavailable) ? "booked" : "available";
      const roomLabel = String(room.room_number || "Room").slice(0,5);
      const tile = el("div", roomLabel, "");
      tile.className = `vellara-room-tile ${status}`;
      tile.setAttribute("role", "img");
      tile.setAttribute("aria-label", `Room ${roomLabel}: ${status === "allocating" ? "currently being allocated" : status === "booked" ? "booked or unavailable for these dates" : "available for these dates"}`);
      tile.title = `${roomLabel} · ${status === "allocating" ? "Currently allocating" : status === "booked" ? "Booked / unavailable for requested dates" : "Available for requested dates"}`;
      roomAllocationMap.append(tile);
    });
    if (!rooms.length) {
      roomAllocationMap.append(el("span", activeOrgId ? "No rooms have been added to this property yet." : "Connect workspace to load room inventory.", "font-size:12px;color:#68736B;line-height:1.5"));
    }
    roomAllocationLegend.hidden = false;
  };

  const operationalOverview = el("section");
  operationalOverview.className = "vellara-ops-overview";
  operationalOverview.append(roomAllocationPanel);
  // Operational cards are mounted inside the existing desk columns, not beneath the hero.

  const renderOperationalOverview = (rooms: Row[], reservations: Row[], recentCalls: Row[]) => {
    operationalOverview.hidden = false;
    const now = new Date();
    const dateKey = now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
    const roomById = new Map(rooms.map((room) => [room.id, room]));
    const bookedRooms = new Set<string>();
    reservations.forEach((reservation) => { const status=String(reservation.status||"").toLowerCase(); if(reservation.room_id && ["confirmed","checked_in"].includes(status) && reservation.arrival_date && reservation.departure_date && reservation.arrival_date<=dateKey && reservation.departure_date>dateKey) bookedRooms.add(reservation.room_id); });
    rooms.forEach((room) => { if(String(room.status||"").toLowerCase()==="occupied") bookedRooms.add(room.id); });
    const totalRooms=rooms.length, occupiedCount=bookedRooms.size, occupancy=totalRooms?Math.min(100,Math.round(occupiedCount/totalRooms*100)):0;
    const unavailableCount=rooms.filter((room)=>["maintenance","out_of_service"].includes(String(room.status||"").toLowerCase())).length;
    const availableCount=Math.max(0,totalRooms-occupiedCount-unavailableCount);
    const todaysArrivals=reservations.filter((r)=>r.arrival_date===dateKey && !["canceled","no_show"].includes(String(r.status||"").toLowerCase()));
    const occupancyCard=el("article"); occupancyCard.className="vellara-ops-card"; occupancyCard.append(el("div","TONIGHT OCCUPANCY","vellara-ops-title"));
    const gauge=el("div",undefined,"--occupancy:"+occupancy+"%;"); gauge.className="vellara-ops-gauge"; gauge.append(el("strong",totalRooms?occupancy+"%":"—")); occupancyCard.append(gauge);
    const metrics=el("div",undefined,"display:flex;justify-content:space-around;gap:8px;text-align:center;margin-top:2px");
    const addMetric=(value:string,label:string)=>{const cell=el("div");cell.append(el("div",value,"font:500 20px Fraunces,serif;color:#17382D"),el("div",label,"font-size:10px;letter-spacing:.6px;color:#756B58;margin-top:3px;text-transform:uppercase"));metrics.append(cell);};
    addMetric(totalRooms?String(occupiedCount):"—","Booked / occupied"); addMetric(totalRooms?String(availableCount):"—","Available"); addMetric(String(todaysArrivals.length),"Arrivals"); occupancyCard.append(metrics);
    if(!totalRooms) occupancyCard.append(el("div","Add rooms in Properties to see occupancy.","font-size:11px;color:#68736B;text-align:center;margin-top:12px"));
    const recentCard=el("article");recentCard.className="vellara-ops-card";recentCard.append(el("div","RECENT CALL RECORD","vellara-ops-title"));
    const lastCall=recentCalls[0];
    if(lastCall){const duration=lastCall.started_at?new Date(lastCall.started_at).toLocaleString("en-GH",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}):"Time unavailable";const top=el("div",undefined,"display:flex;align-items:center;justify-content:space-between;gap:12px");top.append(el("div",lastCall.guest_name||lastCall.caller_e164||"Guest call","font-size:17px;font-weight:700;color:#14201C"),el("span",String(lastCall.status||"completed").replaceAll("_"," "),"font-size:10px;font-weight:700;color:#17634F;background:#E1F1EA;padding:5px 9px;border-radius:99px"));recentCard.append(top,el("div",duration+" · "+(lastCall.direction||"Call")+" · "+(lastCall.outcome||"Outcome not recorded"),"font-size:12px;color:#68736B;margin-top:7px"),el("div",lastCall.summary||"No call summary was recorded.","font-size:13px;color:#38453D;line-height:1.5;margin-top:13px"));}
    else recentCard.append(el("div","No completed calls recorded yet.","font-size:14px;font-weight:650;color:#14201C;line-height:1.35"),el("div","Completed receptionist calls will appear here with their duration and outcome.","font-size:12px;color:#68736B;margin-top:6px;line-height:1.45"));
    const arrivalsCard=el("article");arrivalsCard.className="vellara-ops-card arrivals";arrivalsCard.append(el("div","ARRIVALS TODAY","vellara-ops-title"));
    const arrivalGrid=el("div");arrivalGrid.className="vellara-ops-arrival-grid";
    if(!todaysArrivals.length) arrivalGrid.append(el("div","No arrivals scheduled for today.","font-size:13px;color:#68736B;padding:2px 0;line-height:1.45;max-width:100%"));
    else todaysArrivals.slice(0,8).forEach((reservation)=>{const room=roomById.get(reservation.room_id);const tile=el("div");tile.className="vellara-ops-arrival";tile.append(el("div","TODAY","font-size:9px;font-weight:800;letter-spacing:.8px;color:#9A6B16"),el("div",reservation.confirmation_code||"Guest arrival","font-size:14px;font-weight:700;color:#17382D;margin-top:7px;overflow-wrap:anywhere"),el("div",room?room.room_number+" · "+room.room_type:"Room not assigned","font-size:11px;color:#68736B;margin-top:4px"),el("div",String(reservation.status||"pending").replaceAll("_"," "),"display:inline-flex;margin-top:9px;border-radius:99px;padding:4px 8px;background:#F4EAD2;color:#775313;font-size:10px;font-weight:700"));arrivalGrid.append(tile);});
    arrivalsCard.append(arrivalGrid);operationalOverview.replaceChildren(occupancyCard,roomAllocationPanel,arrivalsCard,recentCard);
  };


  const cardShell = (height: number) =>
    (() => { const card = el("div", undefined, `background:#fff;border:1px solid #E0A93B;border-radius:16px;box-sizing:border-box;padding:20px;height:${height}px;min-width:0;overflow:hidden`); card.classList.add("vellara-desk-card"); return card; })();

  const pill = (text: string, tone: "gold" | "red" | "green" = "gold") => {
    const styles = {
      gold: "color:#8A5A00;background:#FBEFD5",
      red: "color:#B42318;background:#FCE4E2",
      green: "color:#17634F;background:#E1F1EA"
    };
    return el("span", text, `display:inline-flex;align-items:center;border-radius:999px;padding:4px 9px;font-size:11px;font-weight:600;white-space:nowrap;${styles[tone]}`);
  };

  const actionButton = (text: string, disabled = true, variant: "primary" | "secondary" = "primary") => {
    const button = el("button", text, `height:44px;width:172px;min-width:172px;flex:none;box-sizing:border-box;border-radius:12px;padding:0 16px;border:1px solid #1F5C4A;background:#1F5C4A;color:#fff;font-size:13px;font-weight:650;cursor:not-allowed;opacity:1`) as HTMLButtonElement;
    button.classList.add("vellara-desk-action");
    if (variant === "secondary") button.classList.add("secondary");
    button.disabled = disabled;
    button.title = "This action will be enabled when the workflow is connected.";
    return button;
  };

  const stepper = (activeStage: number) => {
    const labels = ["Request", "Availability", "Payment", "Verified", "Confirmed"];
    const wrap = el("div", undefined, "display:flex;align-items:flex-start;justify-content:space-between;gap:4px;margin-top:13px;max-width:100%");
    labels.forEach((label, index) => {
      const item = el("div", undefined, "position:relative;flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:5px");
      const circle = el("span", index < activeStage ? "✓" : index === activeStage ? "•" : "•",
        `width:29px;height:29px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid ${index < activeStage ? "#243B2B" : index === activeStage ? "#A66B00" : "#A3A39B"};background:${index < activeStage ? "#243B2B" : "#fff"};color:${index < activeStage ? "#fff" : index === activeStage ? "#A66B00" : "#9A9A91"};font-size:15px;font-weight:700;z-index:1`);
      const caption = el("span", label, "font-size:11px;color:#14201C;text-align:center;white-space:nowrap");
      item.append(circle, caption);
      if (index < labels.length - 1) {
        const line = el("span", undefined, `position:absolute;top:13px;left:calc(50% + 15px);width:calc(100% - 26px);height:2px;background:${index < activeStage ? "#243B2B" : "#D8D4CA"}`);
        item.append(line);
      }
      wrap.append(item);
    });
    return wrap;
  };

  const reservationCard = (reservation?: Row) => {
    const card = cardShell(196);
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px;min-width:0");
    const content = el("div", undefined, "flex:1;min-width:0");
    const eyebrow = el("div", undefined, "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
    eyebrow.append(el("span", "RESERVATION REQUEST", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"));
    eyebrow.append(pill(reservation ? String(reservation.status || "Pending").replaceAll("_", " ") : "Waiting"));
    const title = reservation
      ? (reservation.confirmation_code || "New reservation request")
      : "No pending reservation requests";
    const detail = reservation
      ? (reservation.arrival_date ? "Arrival " + formatDate(reservation.arrival_date) : "Received " + formatDate(reservation.created_at))
      : "New guest requests will appear here when they are saved to your workspace.";
    content.append(
      eyebrow,
      el("div", title, "font-size:18px;font-weight:650;color:#14201C;margin-top:6px;overflow-wrap:anywhere"),
      el("div", detail, "font-size:13px;color:#5E675F;margin-top:3px;line-height:1.4"),
      stepper(reservation ? 1 : 0)
    );
    const actions = el("div", undefined, "width:172px;flex:0 0 172px;display:flex;flex-direction:column;gap:8px");
    actions.append(actionButton("Confirm"), actionButton("Decline", true, "secondary"));
    layout.append(content, actions);
    card.append(layout);
    return card;
  };

  const needsHumanCard = (event?: Row) => {
    const card = cardShell(116);
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px");
    const content = el("div", undefined, "flex:1;min-width:0");
    content.append(
      el("div", "NEEDS A HUMAN", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"),
      el("div", event?.summary || "No requests need a human", "font-size:17px;font-weight:650;color:#14201C;margin-top:6px;overflow-wrap:anywhere"),
      el("div", event ? formatDate(event.created_at) : "Owner handoffs and escalations will appear here when recorded.", "font-size:13px;color:#5E675F;margin-top:3px;line-height:1.4")
    );
    layout.append(content, actionButton("Take over chat"));
    card.append(layout);
    return card;
  };

  const paymentCard = () => {
    const card = cardShell(116);
    const layout = el("div", undefined, "height:100%;display:flex;align-items:center;gap:24px");
    const content = el("div", undefined, "flex:1;min-width:0");
    const top = el("div", undefined, "display:flex;align-items:center;gap:8px;flex-wrap:wrap");
    top.append(el("span", "PAYMENT CHECK", "font-size:10px;font-weight:700;letter-spacing:.8px;color:#8A5A00"), pill("Not connected", "red"));
    content.append(
      top,
      el("div", "Payment verification is not connected", "font-size:17px;font-weight:650;color:#14201C;margin-top:6px"),
      el("div", "No payment status will be shown until a verification record exists.", "font-size:13px;color:#5E675F;margin-top:3px;line-height:1.4")
    );
    layout.append(content, actionButton("Check with provider"));
    card.append(layout);
    return card;
  };

  const waveform = () => {
    const wrap = el("div", undefined, "height:18px;display:flex;align-items:center;gap:3px;margin:10px 0 8px");
    wrap.classList.add("vellara-desk-wave");
    const heights = [5,8,11,7,14,9,16,8,12,6,14,10,7,13,9,15,6,11,8,5];
    heights.forEach((height) => wrap.append(el("span", undefined, `width:4px;height:${height}px;border-radius:3px;background:#243B2B`)));
    return wrap;
  };

  const lineCard = (index: number, number?: Row, call?: Row, channels: Row[] = []) => {
    const card = cardShell(176);
    const top = el("div", undefined, "display:flex;align-items:flex-start;justify-content:space-between;gap:12px");
    const heading = el("div", undefined, "min-width:0");
    const title = index === 0 ? "Line 1 · Reservations" : "Line 2 · Viewings";
    heading.append(el("div", title, "font-size:15px;font-weight:650;color:#14201C"));
    const status = el("div", undefined, "display:flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;color:#68736B");
    status.append(el("span", undefined, `width:9px;height:9px;border-radius:50%;background:${call ? "#B43A32" : "#9A9A91"}`));
    status.append(document.createTextNode(call ? "Live call · " + formatDate(call.started_at) : number ? String(number.status || "Configured").replaceAll("_", " ") : "Not configured"));
    heading.append(status);
    top.append(heading, actionButton("Take over"));
    const detailTitle = call ? (call.summary || "Live guest conversation") : number ? (number.label || number.phone_e164 || "Phone line ready") : "No phone line configured";
    const detail = call ? (call.guest_name || call.caller_e164 || "Guest on the line") : number ? (channels.length ? channels.map((x) => x.channel + " · " + x.status).join(" / ") : "Connect a channel to start receiving guest conversations.") : "Add a business number to activate this line.";
    card.append(top, waveform(), el("div", detailTitle, "font-size:14px;font-weight:650;color:#14201C"), el("div", detail, "font-size:13px;color:#68736B;margin-top:3px;line-height:1.35"));
    return card;
  };

  const backgroundCard = (events: Row[]) => {
    const card = cardShell(112);
    const header = el("div", undefined, "display:flex;align-items:center;justify-content:space-between;gap:12px");
    header.append(el("div", "Background work", "font-size:15px;font-weight:650;color:#14201C"));
    header.append(el("div", events.length ? `${events.length} recent events` : "No active tasks", "font-size:12px;color:#68736B"));
    const bar = el("div", undefined, "display:flex;gap:5px;margin:12px 0 9px");
    for (let i = 0; i < 10; i++) bar.append(el("span", undefined, `height:11px;flex:1;border-radius:3px;background:${i < Math.min(events.length, 10) ? "#243B2B" : "#E3DED2"}`));
    const summary = events.length
      ? events.slice(0, 3).map((event) => event.summary || String(event.event_type || "").replaceAll("_", " ")).join(" · ")
      : "Automated confirmations and updates will appear here when recorded.";
    card.append(header, bar, el("div", summary, "font-size:13px;color:#68736B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"));
    return card;
  };

  const formatDate = (value: string | null | undefined) => {
    if (!value) return "Time not recorded";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Time not recorded";
    return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);
  };

  const mount = (needs: HTMLElement[], live: HTMLElement[]) => {
    const operationalCards = Array.from(operationalOverview.children) as HTMLElement[];
    const needsExtras = operationalCards.slice(0, 3);
    const liveExtras = operationalCards.slice(3);
    needsColumn.replaceChildren(needsHeading, ...needs, ...needsExtras);
    liveColumn.replaceChildren(liveHeading, ...live.slice(0, 2), ...liveExtras, ...live.slice(2));
  };

  const showNoSession = () => {
    renderRoomAllocation([], [], []);
    renderOperationalOverview([], [], []);
    setMetric(0, "0", "calls live now");
    setMetric(1, "0", "bookings");
    setMetric(2, "0", "need attention");
    mount([
      reservationCard(),
      needsHumanCard(),
      paymentCard()
    ], [
      lineCard(0),
      lineCard(1),
      backgroundCard([])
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
    const [calls, bookings, allBookings, numbers, channels, events, rooms, allocationReservations, recentCalls] = await Promise.all([
      db.from("calls").select("id,guest_name,caller_e164,direction,status,started_at,summary,outcome").eq("organization_id", orgId).in("status", ["ringing", "in_progress"]).order("started_at", { ascending: false }).limit(5),
      db.from("reservations").select("id,status,arrival_date,departure_date,created_at,confirmation_code").eq("organization_id", orgId).in("status", ["inquiry", "pending"]).order("created_at", { ascending: false }).limit(5),
      db.from("reservations").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
      db.from("organization_phone_numbers").select("id,label,phone_e164,status,verification_status,created_at").eq("organization_id", orgId).order("created_at", { ascending: true }).limit(10),
      db.from("phone_number_channels").select("phone_number_id,channel,status,connected_at").eq("organization_id", orgId),
      db.from("activity_events").select("id,event_type,summary,entity_type,entity_id,created_at,metadata").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(40),
      db.from("rooms").select("id,room_number,room_type,status").eq("organization_id", orgId).order("room_number", { ascending: true }),
      db.from("reservations").select("id,room_id,status,arrival_date,departure_date,confirmation_code,guest_id,created_at").eq("organization_id", orgId).limit(250),
      db.from("calls").select("id,guest_name,caller_e164,direction,status,started_at,summary,outcome").eq("organization_id", orgId).in("status", ["completed","missed","transferred"]).order("started_at", { ascending: false }).limit(1)
    ]);
    for (const result of [calls, bookings, allBookings, numbers, channels, events, rooms, allocationReservations, recentCalls]) {
      if (result.error) throw result.error;
    }

    const callRows: Row[] = calls.data || [];
    const numberRows: Row[] = numbers.data || [];
    const channelRows: Row[] = channels.data || [];
    const eventRows: Row[] = events.data || [];
    renderRoomAllocation(rooms.data || [], allocationReservations.data || [], eventRows);
    renderOperationalOverview(rooms.data || [], allocationReservations.data || [], recentCalls.data || []);

    setMetric(0, String(callRows.length), "calls live now");
    setMetric(1, String(allBookings.count || 0), "bookings");
    const humanEvents = eventRows.filter((event: Row) => /^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    setMetric(2, String(humanEvents.length), "need attention");

    const reservationRows: Row[] = bookings.data || [];
    const needs: HTMLElement[] = [
      reservationCard(reservationRows[0]),
      needsHumanCard(humanEvents[0]),
      paymentCard()
    ];

    const liveCalls: Row[] = callRows;
    const live: HTMLElement[] = [];
    for (let index = 0; index < 2; index++) {
      const number = numberRows[index];
      const numberChannels = number ? channelRows.filter((x: Row) => x.phone_number_id === number.id) : [];
      const call = liveCalls[index];
      live.push(lineCard(index, number, call, numberChannels));
    }

    const backgroundEvents = eventRows.filter((event: Row) => !/^(human_required|handoff_requested|manual_review_required|escalation_created)$/i.test(String(event.event_type || "")));
    live.push(backgroundCard(backgroundEvents));
    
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
      renderRoomAllocation([], [], []);
      renderOperationalOverview([], [], []);
      mount([
        reservationCard(),
        needsHumanCard(),
        paymentCard()
      ], [
        lineCard(0),
        lineCard(1),
        backgroundCard([])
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
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "guests" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "organization_phone_numbers" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "phone_number_channels" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_number_routes" }, () => void refreshDesk())
    .on("postgres_changes", { event: "*", schema: "public", table: "receptionist_instances" }, () => void refreshDesk())
    .subscribe();
}
