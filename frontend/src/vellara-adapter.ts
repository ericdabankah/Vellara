import { isSupabaseConfigured, supabase } from "./lib/supabase";

type Row = Record<string, any>;
type Result<T extends Row = Row> = ({ ok: true } & T) | { ok: false; why: string };
const db: any = supabase;
const adapter = {
  org: { name: "Vellara" },
  assistant: {
    async transcribe(audio: Blob): Promise<Result<{ text: string; model: string }>> {
      try {
        await workspace();
        if (!(audio instanceof Blob) || audio.size < 1024 || audio.size > 24 * 1024 * 1024) {
          throw new Error("Record a question between 1 KB and 24 MB.");
        }
        const form = new FormData();
        form.append("action", "transcribe");
        form.append("audio", audio, "vellara-question.webm");
        const { data, error } = await db.functions.invoke("receptionist-voice", { body: form });
        if (error) throw error;
        if (!data?.ok || typeof data.text !== "string") throw new Error(String(data?.error || "The recording could not be transcribed."));
        return { ok: true, text: data.text, model: String(data.model || "whisper-large-v3-turbo") };
      } catch (error) {
        return { ok: false, why: message(error, "The recording could not be transcribed.") };
      }
    },
    async speak(text: string, voice = "autumn"): Promise<Result<{ audio_base64: string; mime_type: string; model: string }>> {
      try {
        await workspace();
        const speech = String(text || "").trim();
        if (!speech || speech.length > 200) throw new Error("Spoken responses must be between 1 and 200 characters.");
        const form = new FormData();
        form.append("action", "speak");
        form.append("text", speech);
        form.append("voice", voice);
        const { data, error } = await db.functions.invoke("receptionist-voice", { body: form });
        if (error) throw error;
        if (!data?.ok || typeof data.audio_base64 !== "string") throw new Error(String(data?.error || "Speech could not be generated."));
        return { ok: true, audio_base64: data.audio_base64, mime_type: String(data.mime_type || "audio/wav"), model: String(data.model || "canopylabs/orpheus-v1-english") };
      } catch (error) {
        return { ok: false, why: message(error, "Speech could not be generated.") };
      }
    },
    async createLiveSession(sdp: string): Promise<Result<{ sdp: string; session_id: string; conversation_id: string | null }>> {
      try {
        const ctx = await workspace();
        const offer = String(sdp || "").trim();
        if (!offer || offer.length > 80000) throw new Error("The browser did not provide a valid live audio connection offer.");
        const conversationKey = "vellara.ownerConversationId:" + ctx.orgId;
        let conversationId: string | null = null;
        try { conversationId = localStorage.getItem(conversationKey); } catch { /* optional browser persistence */ }
        const { data, error } = await db.functions.invoke("receptionist-live-session", {
          body: {
            organization_id: ctx.orgId,
            sdp: offer,
            conversation_id: conversationId
          }
        });
        if (error) throw new Error(String(data?.error || error.message || "The live voice session could not be created."));
        if (!data?.ok || typeof data.sdp !== "string" || typeof data.session_id !== "string") {
          throw new Error(String(data?.error || "The live voice provider returned an incomplete session."));
        }
        if (typeof data.conversation_id === "string" && data.conversation_id) {
          try { localStorage.setItem(conversationKey, data.conversation_id); } catch { /* optional browser persistence */ }
        } else if (conversationId) {
          try { localStorage.removeItem(conversationKey); } catch { /* optional browser persistence */ }
        }
        return {
          ok: true,
          sdp: data.sdp,
          session_id: data.session_id,
          conversation_id: typeof data.conversation_id === "string" ? data.conversation_id : null
        };
      } catch (error) {
        return { ok: false, why: message(error, "The live voice session could not be created.") };
      }
    },
    async getBookingOptions(arrivalDate = "", departureDate = "", propertyId = ""): Promise<Result<{ properties: Row[]; rooms: Row[] }>> {
      try {
        const ctx = await workspace();
        if (!["owner", "manager", "operations"].includes(ctx.role)) throw new Error("Your workspace role cannot create reservations.");
        const from = String(arrivalDate || "").trim();
        const to = String(departureDate || "").trim();
        const validDate = (value: string) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
          const parsed = new Date(value + "T00:00:00Z");
          return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
        };
        if ((from || to) && (!validDate(from) || !validDate(to) || to <= from)) {
          throw new Error("Provide a valid arrival date and a later departure date.");
        }
        if (!ctx.propertyIds.length) return { ok: true, properties: [], rooms: [] };
        let propertyQuery = db.from("properties").select("id,name,city").eq("organization_id", ctx.orgId).eq("vertical", "hospitality").eq("status", "active").in("id", ctx.propertyIds);
        if (propertyId) propertyQuery = propertyQuery.eq("id", propertyId);
        const properties = await rows(propertyQuery.order("name", { ascending: true }).limit(100));
        const propertyIds = properties.map((property: Row) => String(property.id));
        if (!propertyIds.length) return { ok: true, properties, rooms: [] };
        const rooms = await rows(db.from("rooms").select("id,property_id,room_number,room_type,capacity,nightly_rate_minor,currency,status").eq("organization_id", ctx.orgId).in("property_id", propertyIds).eq("status", "available").order("room_number", { ascending: true }).limit(1000));
        if (!from || !to || !rooms.length) return { ok: true, properties, rooms };
        const roomIds = rooms.map((room: Row) => room.id);
        const conflicts = await rows(db.from("reservations").select("room_id").eq("organization_id", ctx.orgId).in("room_id", roomIds).in("status", ["pending", "confirmed", "checked_in"]).lt("arrival_date", to).gt("departure_date", from).limit(2000));
        const occupied = new Set(conflicts.map((reservation: Row) => String(reservation.room_id)));
        return { ok: true, properties, rooms: rooms.filter((room: Row) => !occupied.has(String(room.id))) };
      } catch (error) {
        return { ok: false, why: message(error, "Booking options could not be loaded.") };
      }
    },
    async getHistory(conversationId: string): Promise<Result<{ messages: Row[]; conversation_id: string }>> {
      try {
        const ctx = await workspace();
        if (!conversationId) throw new Error("A conversation is required to load history.");
        const { data, error } = await db.functions.invoke("receptionist-ai-reply", {
          body: { action: "history", organization_id: ctx.orgId, conversation_id: conversationId }
        });
        if (error) throw error;
        if (!data?.ok || !Array.isArray(data.messages)) {
          throw new Error(String(data?.error || "Conversation history could not be loaded."));
        }
        return { ok: true, conversation_id: String(data.conversation_id), messages: data.messages };
      } catch (error) {
        return { ok: false, why: message(error, "Conversation history could not be loaded.") };
      }
    },
    async recordTurn(userMessage: string, assistantMessage: string, conversationId: string | null = null): Promise<Result<{ conversation_id: string }>> {
      try {
        const ctx = await workspace();
        const userTurn = String(userMessage || "").trim();
        const assistantTurn = String(assistantMessage || "").trim();
        if (userTurn.length < 2 || userTurn.length > 500 || !assistantTurn || assistantTurn.length > 5000) {
          throw new Error("A valid conversation turn is required.");
        }
        const { data, error } = await db.functions.invoke("receptionist-ai-reply", {
          body: {
            action: "record_turn",
            organization_id: ctx.orgId,
            conversation_id: conversationId,
            user_message: userTurn,
            assistant_message: assistantTurn
          }
        });
        if (error) throw error;
        if (!data?.ok || typeof data.conversation_id !== "string") {
          throw new Error(String(data?.error || "The conversation could not be saved."));
        }
        return { ok: true, conversation_id: data.conversation_id };
      } catch (error) {
        return { ok: false, why: message(error, "The conversation could not be saved.") };
      }
    },
    async answerOperational(query: string): Promise<Result<{ matched: boolean; answer: string; source: string }>> {
      try {
        const question = String(query || "").trim();
        const intent = /\b(arrivals?|arriving|check.?ins?|revenue|sales|takings|income|payments?|bookings?|reservations?|guests?|guest profiles?|contacts?|properties|property|rooms?|room inventory|occupancy|occupied rooms?|available rooms?|missed calls?|calls? today|call activity|latest call|recent call|needs? attention|pending)\b/i;
        if (!intent.test(question)) return { ok: true, matched: false, answer: "", source: "" };
        const ctx = await workspace();
        const today = localDate(new Date().toISOString(), ctx.timezone);
        const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
        const [reservationRows, paymentRows, callRows, roomRows, guestRows, propertyRows] = await Promise.all([
          ctx.propertyIds.length ? rows(db.from("reservations").select("id,guest_id,property_id,confirmation_code,status,arrival_date,departure_date,total_amount_minor,currency,created_at").eq("organization_id", ctx.orgId).in("property_id", ctx.propertyIds).order("created_at", { ascending: false }).limit(2000)) : Promise.resolve([]),
          ctx.propertyIds.length ? rows(db.from("payments").select("amount,status,created_at,property_id").eq("organization_id", ctx.orgId).in("property_id", ctx.propertyIds).gte("created_at", since).limit(2000)) : Promise.resolve([]),
          rows(db.from("calls").select("id,guest_name,caller_e164,status,started_at,summary,outcome").eq("organization_id", ctx.orgId).gte("started_at", since).order("started_at", { ascending: false }).limit(2000)),
          ctx.propertyIds.length ? rows(db.from("rooms").select("id,property_id,room_number,room_type,status,capacity").eq("organization_id", ctx.orgId).in("property_id", ctx.propertyIds).order("room_number", { ascending: true }).limit(2000)) : Promise.resolve([]),
          rows(db.from("guests").select("id,full_name,created_at").eq("organization_id", ctx.orgId).order("created_at", { ascending: false }).limit(1000)),
          ctx.propertyIds.length ? rows(db.from("properties").select("id,name,city,status,vertical").eq("organization_id", ctx.orgId).in("id", ctx.propertyIds).order("name", { ascending: true }).limit(100)) : Promise.resolve([])
        ]);
        const isToday = (value: string) => localDate(value, ctx.timezone) === today;
        const arrivals = reservationRows.filter((r: Row) => r.arrival_date === today && !["canceled", "cancelled", "no_show"].includes(String(r.status).toLowerCase()));
        const attention = reservationRows.filter((r: Row) => ["inquiry", "pending"].includes(String(r.status).toLowerCase()));
        const paidToday = paymentRows.filter((p: Row) => p.status === "paid" && isToday(p.created_at));
        const revenue = paidToday.reduce((sum: number, p: Row) => sum + Number(p.amount || 0), 0);
        const callsToday = callRows.filter((call: Row) => isToday(call.started_at));
        const missedToday = callsToday.filter((call: Row) => String(call.status).toLowerCase() === "missed").length;
        const inHouse = reservationRows.filter((r: Row) => r.status === "checked_in" && r.arrival_date <= today && r.departure_date > today).length;
        const confirmedArrivals = arrivals.filter((r: Row) => ["confirmed", "checked_in"].includes(String(r.status).toLowerCase()));
        const guestById = new Map(guestRows.map((guest: Row) => [String(guest.id), String(guest.full_name || "Guest")]));
        const money = new Intl.NumberFormat("en-GH", { style: "currency", currency: String(ctx.currency || "GHS"), maximumFractionDigits: 2 });
        let answer = "";
        if (/\b(revenue|sales|takings|income|payments?)\b/i.test(question)) {
          answer = "Recorded payments marked paid today total " + money.format(revenue) + " across " + paidToday.length + " payment" + (paidToday.length === 1 ? "." : "s.") + " This is collected-payment revenue, not booking value.";
        } else if (/\b(who|which|list|show|names?)\b.*\b(arrivals?|arriving|check.?ins?)\b|\b(arrivals?|arriving|check.?ins?)\b.*\b(who|which|list|show)\b/i.test(question)) {
          answer = arrivals.length
            ? "Today's arrivals: " + arrivals.slice(0, 8).map((r: Row) => (guestById.get(String(r.guest_id)) || "Guest name not recorded") + " (" + String(r.confirmation_code || "no confirmation code") + ", " + String(r.status || "status unknown").replaceAll("_", " ") + ")").join("; ") + "."
            : "There are no reservations recorded as arriving today.";
        } else if (/\b(arrivals?|arriving|check.?ins?)\b/i.test(question)) {
          answer = "There are " + arrivals.length + " reservations arriving today (" + confirmedArrivals.length + " confirmed or already checked in" + (arrivals.length - confirmedArrivals.length ? ", " + (arrivals.length - confirmedArrivals.length) + " still needing confirmation" : "") + ").";
        } else if (/\b(bookings?|reservations?)\b.*\b(attention|pending|follow.?up)\b|\b(attention|pending|follow.?up)\b.*\b(bookings?|reservations?)\b/i.test(question)) {
          answer = attention.length + " bookings are currently in inquiry or pending status and may need follow-up.";
          if (attention.length) answer += " The most recent are " + attention.slice(0, 5).map((r: Row) => String(r.confirmation_code || "booking without code") + " (" + String(r.status) + ")").join(", ") + ".";
        } else if (/\b(guest|guests|guest profiles?|contacts?)\b/i.test(question)) {
          answer = "There are " + guestRows.length + " saved guest profiles in this workspace.";
          if (/\b(list|show|who)\b/i.test(question) && guestRows.length) answer += " Recent profiles include " + guestRows.slice(0, 8).map((g: Row) => String(g.full_name || "Unnamed guest")).join(", ") + ".";
        } else if (/\b(properties|property)\b/i.test(question)) {
          answer = "There are " + propertyRows.length + " properties assigned to this workspace.";
          if (propertyRows.length) answer += " They are " + propertyRows.map((p: Row) => String(p.name || "Unnamed property") + (p.city ? " in " + p.city : "")).join(", ") + ".";
        } else if (/\b(occupancy|occupied rooms?)\b/i.test(question)) {
          answer = "There are " + inHouse + " checked-in stays in progress across " + roomRows.length + " rooms recorded for the assigned properties.";
          if (!roomRows.length) answer += " No room inventory is recorded yet.";
        } else if (/\b(rooms?|room inventory|available rooms?)\b/i.test(question)) {
          const available = roomRows.filter((r: Row) => String(r.status).toLowerCase() === "available");
          const unavailable = roomRows.filter((r: Row) => ["booked", "occupied", "maintenance", "out_of_service"].includes(String(r.status).toLowerCase()));
          answer = "The workspace has " + roomRows.length + " rooms recorded: " + available.length + " marked available and " + unavailable.length + " marked booked, occupied or unavailable.";
          if (/\b(list|show|which)\b/i.test(question) && available.length) answer += " Available rooms include " + available.slice(0, 8).map((r: Row) => "Room " + String(r.room_number || "unnumbered") + (r.room_type ? " (" + r.room_type + ")" : "")).join(", ") + ".";
        } else if (/\b(latest|recent)\b.*\bcall\b|\bcall\b.*\b(latest|recent)\b/i.test(question)) {
          const latest = callRows[0];
          answer = latest
            ? "The latest call record is " + String(latest.guest_name || latest.caller_e164 || "an unknown caller") + ", marked " + String(latest.status || "unknown") + ", started " + new Date(latest.started_at).toLocaleString("en-GB", { timeZone: ctx.timezone }) + ". " + String(latest.summary || latest.outcome || "No call summary was saved.")
            : "There are no call records in the recent 45-day window.";
        } else if (/\b(missed calls?|calls? today|call activity)\b/i.test(question)) {
          answer = "The call records show " + callsToday.length + " calls started today, including " + missedToday + " marked missed.";
        } else if (/\b(bookings?|reservations?)\b/i.test(question)) {
          const pending = reservationRows.filter((r: Row) => ["inquiry", "pending"].includes(String(r.status).toLowerCase())).length;
          answer = "There are " + reservationRows.length + " reservations in the workspace, including " + pending + " in inquiry or pending status.";
        } else {
          return { ok: true, matched: false, answer: "", source: "" };
        }
        return { ok: true, matched: true, answer, source: "authenticated workspace records · " + today };
      } catch (error) {
        return { ok: false, why: message(error, "Live operating figures could not be retrieved.") };
      }
    }
  },
  async load(): Promise<Result> {
    try {
      const ctx = await workspace();
      const propertyIds = ctx.propertyIds;
      const [roomRows, guestRows, reservationRows, folioRows, receiptRows, activityRows] = await Promise.all([
        propertyIds.length && ctx.role !== "verification" ? rows(db.from("rooms").select("id,property_id,room_number,room_type,capacity,nightly_rate_minor,currency,status").eq("organization_id", ctx.orgId).in("property_id", propertyIds)) : Promise.resolve([]),
        rows(db.from("guests").select("id,full_name,phone_e164,tags,source,notes,created_at").eq("organization_id", ctx.orgId).order("created_at", { ascending: false }).limit(500)),
        propertyIds.length ? rows(db.from("reservations").select("id,property_id,confirmation_code,guest_id,room_id,status,source,arrival_date,departure_date,total_amount_minor,discount_amount_minor,discount_reason,created_at").eq("organization_id", ctx.orgId).in("property_id", propertyIds).order("arrival_date", { ascending: false }).limit(500)) : Promise.resolve([]),
        rows(db.from("folios").select("id,stay_id,property_id,status,currency,deposit_held").eq("organization_id", ctx.orgId)),
        rows(db.from("receipts").select("id,stay_id,receipt_no,snapshot,seal_hash,issued_at,property_id").eq("organization_id", ctx.orgId).order("issued_at", { ascending: false }).limit(200)),
        rows(db.from("activity_events").select("id,event_type,entity_type,entity_id,summary,actor_user_id,created_at").eq("organization_id", ctx.orgId).order("created_at", { ascending: false }).limit(100))
      ]);
      const folioIds = folioRows.map((x: Row) => x.id);
      const paymentRows = folioIds.length ? await rows(db.from("payments").select("id,folio_id,method,amount,status,created_at").eq("organization_id", ctx.orgId).in("folio_id", folioIds).order("created_at", { ascending: false }).limit(1000)) : [];
      const folioById = new Map(folioRows.map((x: Row) => [x.id, x]));
      const reservations = reservationRows.map((r: Row) => ({
        id: r.id, code: r.confirmation_code || "", gid: r.guest_id || "", room: r.room_id || "",
        status: r.status, source: r.source, from: r.arrival_date, to: r.departure_date,
        total: Number(r.total_amount_minor || 0), disc: Number(r.discount_amount_minor || 0),
        reason: r.discount_reason || "", property_id: r.property_id
      }));
      const payments = paymentRows.map((p: Row) => {
        const folio = folioById.get(p.folio_id) as Row | undefined;
        return { id: p.id, rid: folio?.stay_id || "", amt: Number(p.amount || 0), method: p.method, date: localDate(p.created_at, ctx.timezone), status: p.status };
      }).filter((p: Row) => p.rid);
      const receipts = receiptRows.map((r: Row) => ({
        rid: r.stay_id, no: r.receipt_no, issued: r.issued_at, seal: r.seal_hash,
        snap: receiptSnapshot(r.snapshot)
      }));
      const roomView = roomRows.map((r: Row) => ({
        id: r.id, property_id: r.property_id, no: [r.room_number, r.room_type].filter(Boolean).join(" · "),
        cap: Number(r.capacity || 1), rate: Number(r.nightly_rate_minor || 0), status: r.status
      }));
      for (const reservation of reservations) {
        if (reservation.room && !roomView.some((room: Row) => room.id === reservation.room)) {
          roomView.push({ id: reservation.room, property_id: reservation.property_id, no: "Room details restricted", cap: 0, rate: 0, status: "restricted" });
        }
      }
      // pass_tokens intentionally has no authenticated SELECT policy. Do not bypass RLS.
      // The UI can still issue a pass for a confirmed reservation through the Edge Function.
      const passes: Record<string, { issued: string }> = {};
      const activity = activityRows.map((e: Row) => ({
        t: localTime(e.created_at, ctx.timezone), a: e.event_type, n: e.summary,
        who: e.actor_user_id ? "Workspace team" : "System"
      }));
      adapter.org.name = ctx.orgName;
      return {
        ok: true,
        org: { name: ctx.orgName },
        rooms: roomView,
        guests: guestRows.map((g: Row) => ({
          id: g.id, name: g.full_name, phone: g.phone_e164 || "", tags: g.tags || [],
          source: g.source || "owner_desk", notes: g.notes || ""
        })),
        res: reservations,
        pay: payments,
        rec: receipts,
        log: activity,
        passes
      };
    } catch (error) {
      return { ok: false, why: message(error, "Workspace records could not be loaded.") };
    }
  },
  kb: {
    async load(): Promise<Result<{ entries: Row[] }>> {
      try {
        const ctx = await workspace();
        const entries = await rows(
          db.from("receptionist_knowledge_entries")
            .select("id,property_id,category,title,body,source_type,source_reference,metadata,tags,is_active,created_at,updated_at")
            .eq("organization_id", ctx.orgId)
            .eq("is_active", true)
            .order("category", { ascending: true })
            .order("title", { ascending: true })
            .limit(500)
        );
        return { ok: true, entries };
      } catch (error) {
        return { ok: false, why: message(error, "Business knowledge could not be loaded.") };
      }
    },
    async save(input: Row): Promise<Result<{ entry: Row }>> {
      try {
        const ctx = await workspace();
        const { data: userData, error: userError } = await db.auth.getUser();
        if (userError || !userData?.user) throw new Error("Sign in again before saving business knowledge.");
        const category = String(input.category || "other");
        const allowed = ["business_profile", "services_products", "pricing", "policies", "hours", "faq", "location", "other"];
        const title = String(input.title || "").trim();
        const body = String(input.body || "").trim();
        if (!allowed.includes(category)) throw new Error("Choose a valid knowledge category.");
        if (title.length < 2 || title.length > 160) throw new Error("Knowledge titles must be 2 to 160 characters.");
        if (!body || body.length > 20000) throw new Error("Knowledge content must be 1 to 20,000 characters.");
        const propertyId = String(input.property_id || "").trim() || null;
        const payload = {
          organization_id: ctx.orgId,
          property_id: propertyId,
          category,
          title,
          body,
          source_type: ["manual", "upload", "import", "integration"].includes(String(input.source_type)) ? String(input.source_type) : "manual",
          source_reference: String(input.source_reference || "").trim() || null,
          metadata: input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata) ? input.metadata : {},
          tags: Array.isArray(input.tags) ? input.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean).slice(0, 30) : [],
          is_active: true,
          updated_by: userData.user.id
        };
        let saved: Row | null = null;
        if (input.id) {
          const { data, error } = await db.from("receptionist_knowledge_entries")
            .update(payload)
            .eq("id", String(input.id))
            .eq("organization_id", ctx.orgId)
            .select("id,property_id,category,title,body,source_type,source_reference,metadata,tags,is_active,created_at,updated_at")
            .maybeSingle();
          if (error) throw error;
          saved = data as Row | null;
        } else {
          const { data, error } = await db.from("receptionist_knowledge_entries")
            .insert({ ...payload, created_by: userData.user.id })
            .select("id,property_id,category,title,body,source_type,source_reference,metadata,tags,is_active,created_at,updated_at")
            .single();
          if (error) throw error;
          saved = data as Row;
        }
        if (!saved) throw new Error("The knowledge entry was not found in this workspace.");
        return { ok: true, entry: saved };
      } catch (error) {
        return { ok: false, why: message(error, "Business knowledge could not be saved.") };
      }
    },
    async search(query: string, options: Row = {}): Promise<Result<{ context: string; entries: Row[]; matched_count: number }>> {
      try {
        const ctx = await workspace();
        const question = String(query || "").trim();
        if (question.length < 2 || question.length > 500) throw new Error("Search questions must be between 2 and 500 characters.");
        const propertyId = String(options.property_id || "").trim() || null;
        const { data, error } = await db.functions.invoke("receptionist-knowledge-context", {
          body: { organization_id: ctx.orgId, property_id: propertyId, receptionist_id: options.receptionist_id || null, query: question, limit: options.limit || 6 }
        });
        if (error) throw error;
        if (!data?.ok) throw new Error(String(data?.error || "Business knowledge could not be retrieved."));
        return { ok: true, context: String(data.context || ""), entries: Array.isArray(data.entries) ? data.entries : [], matched_count: Number(data.matched_count || 0) };
      } catch (error) {
        return { ok: false, why: message(error, "Business knowledge could not be retrieved.") };
      }
    },
    async ask(query: string, options: Row = {}): Promise<Result<{ answer: string; sources: Row[]; matched_count: number; needs_human: boolean; model: string | null; conversation_id: string }>> {
      try {
        const ctx = await workspace();
        const question = String(query || "").trim();
        if (question.length < 2 || question.length > 500) throw new Error("Questions must be between 2 and 500 characters.");
        const propertyId = String(options.property_id || "").trim() || null;
        const { data, error } = await db.functions.invoke("receptionist-ai-reply", {
          body: {
            organization_id: ctx.orgId,
            property_id: propertyId,
            query: question,
            conversation_id: String(options.conversation_id || "") || null,
            response_mode: options.response_mode === "voice" ? "voice" : "text"
          }
        });
        if (error) throw error;
        if (!data?.ok) throw new Error(String(data?.error || "The AI receptionist could not answer."));
        return {
          ok: true,
          answer: String(data.answer || ""),
          sources: Array.isArray(data.sources) ? data.sources : [],
          matched_count: Number(data.matched_count || 0),
          needs_human: Boolean(data.needs_human),
          model: data.model ? String(data.model) : null,
          conversation_id: String(data.conversation_id || "")
        };
      } catch (error) {
        return { ok: false, why: message(error, "The AI receptionist could not answer right now.") };
      }
    },
    async remove(entryId: string): Promise<Result> {
      try {
        const ctx = await workspace();
        const { data: userData, error: userError } = await db.auth.getUser();
        if (userError || !userData?.user) throw new Error("Sign in again before changing business knowledge.");
        const { data, error } = await db.from("receptionist_knowledge_entries")
          .update({ is_active: false, updated_by: userData.user.id })
          .eq("id", String(entryId || ""))
          .eq("organization_id", ctx.orgId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("The knowledge entry was not found in this workspace.");
        return { ok: true };
      } catch (error) {
        return { ok: false, why: message(error, "Business knowledge could not be removed.") };
      }
    }
  },
  async walkin(input: Row): Promise<Result<{ r: { id: string; code: string } }>> {
    try {
      const ctx = await workspace();
      const roomId = String(input.room || "");
      const room = await one(db.from("rooms").select("id,property_id").eq("id", roomId).eq("organization_id", ctx.orgId).maybeSingle());
      if (!room?.property_id) throw new Error("Choose a room in a property you can access.");
      const method = input.method === "desk" ? "cash" : input.method;
      if (method !== "cash" && method !== "later") {
        throw new Error("Mobile money and card walk-in checkout are not connected to the current booking workflow. No booking was created. Choose cash or pay later.");
      }
      const from = String(input.from || "");
      const to = String(input.to || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error("Choose valid arrival and departure dates.");
      const { data, error } = await db.rpc("create_walkin_booking", {
        p_property_id: room.property_id, p_room_id: roomId,
        p_guest_name: String(input.name || "").trim(), p_guest_phone: normalizePhone(String(input.phone || "")),
        p_arrival_date: from, p_departure_date: to,
        p_adults: Math.max(1, Math.min(30, Number(input.guests || 1))), p_children: 0,
        p_discount_amount_minor: Math.max(0, Math.round(Number(input.discMinor || 0))),
        p_discount_reason: String(input.reason || "").trim(), p_payment_method: method,
        p_checkin_now: false
      });
      if (error) throw error;
      const id = String(data?.reservation_id || "");
      const code = String(data?.confirmation_code || "");
      if (!id || !code) throw new Error("The booking service did not return a reservation ID and confirmation code.");
      return { ok: true, r: { id, code } };
    } catch (error) {
      return { ok: false, why: message(error, "Walk-in booking could not be created.") };
    }
  },
  async issuePass(reservationId: string): Promise<Result<{ code: string }>> {
    try {
      const ctx = await workspace();
      const id = String(reservationId || "");
      if (!id) throw new Error("Choose a reservation first.");
      const reservation = await one(db.from("reservations").select("confirmation_code,status").eq("id", id).eq("organization_id", ctx.orgId).maybeSingle());
      if (!reservation) throw new Error("Reservation not found in this workspace.");
      if (reservation.status !== "confirmed") throw new Error("Only a confirmed reservation can receive a new guest pass. The active pass status is not exposed by the current read policies, so no replacement pass was issued.");
      const { data, error } = await db.functions.invoke("issue-guest-pass", { body: { reservation_id: id } });
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));
      // The UI receives only the reservation confirmation code. Never expose a token or manual pass code.
      const code = String(data?.confirmation_code || data?.pass?.confirmation_code || data?.reservation?.confirmation_code || reservation.confirmation_code || "");
      if (!code) throw new Error("The pass service did not return a reservation confirmation code.");
      return { ok: true, code };
    } catch (error) {
      return { ok: false, why: message(error, "Guest pass could not be issued.") };
    }
  },
  async finalize(stayId: string, idempotencyKey: string, keyReturned: boolean, roomChecked: boolean): Promise<Result<{ rec: { no: string; rid: string } }>> {
    try {
      await workspace();
      const id = String(stayId || "");
      if (!id) throw new Error("Choose an in-house stay first.");
      const key = String(idempotencyKey || "");
      if (key.length < 8) throw new Error("A valid checkout idempotency key is required.");
      const { data, error } = await db.functions.invoke("checkout-complete", {
        body: { stayId: id, keyReturned: Boolean(keyReturned), roomChecked: Boolean(roomChecked) },
        headers: { "Idempotency-Key": key }
      });
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));
      const receiptNo = String(data?.receipt?.no || data?.receipt?.receipt_no || "");
      if (!receiptNo) throw new Error("Checkout did not return an immutable receipt number.");
      return { ok: true, rec: { no: receiptNo, rid: id } };
    } catch (error) {
      return { ok: false, why: message(error, "Checkout could not be finalized.") };
    }
  },
  async vpLoad(): Promise<Result> {
    try {
      const base = await adapter.load();
      if (!base.ok) throw new Error(base.why);
      const ctx = await workspace();
      const [calls, receptionist] = await Promise.all([
        rows(db.from("calls").select("id,guest_name,caller_e164,called_e164,direction,status,outcome,summary,started_at,answered_at,ended_at,duration_seconds").eq("organization_id", ctx.orgId).order("started_at", { ascending: false }).limit(250)),
        one(db.from("receptionist_instances").select("id,greeting,language_code,timezone,configuration,status").eq("organization_id", ctx.orgId).maybeSingle())
      ]);
      const reservations = base.res || [], guests = base.guests || [], rooms = base.rooms || [], payments = base.pay || [];
      const today = localDate(new Date().toISOString(), ctx.timezone);
      const dayKeys = Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
      const paidByDay = dayKeys.map(day => payments.filter((p: Row) => p.status === "paid" && p.date === day).reduce((sum: number, p: Row) => sum + p.amt, 0));
      const paidTotal = payments.filter((p: Row) => p.status === "paid").reduce((sum: number, p: Row) => sum + p.amt, 0);
      const guestStats = guests.map((g: Row) => {
        const stays = reservations.filter((r: Row) => r.gid === g.id);
        const spend = payments.filter((p: Row) => p.status === "paid" && stays.some((r: Row) => r.id === p.rid)).reduce((sum: number, p: Row) => sum + p.amt, 0);
        return { g, stays, spend };
      });
      const callToday = calls.filter((c: Row) => localDate(c.started_at, ctx.timezone) === today);
      const answered = callToday.filter((c: Row) =>
        (["completed", "answered"].includes(String(c.status).toLowerCase()) || Boolean(c.answered_at)) &&
        !/human|transfer|escalat/i.test(String(c.outcome || ""))
      );
      const missed = callToday.filter((c: Row) => ["missed", "no_answer", "failed"].includes(String(c.status).toLowerCase()));
      const pickups = answered.map((c: Row) => Math.max(0, (new Date(c.answered_at || c.started_at).getTime() - new Date(c.started_at).getTime()) / 1000));
      const avgPickup = pickups.length ? Math.round(pickups.reduce((a: number, b: number) => a + b, 0) / pickups.length) : 0;
      const properties = await rows(db.from("properties").select("id,name,city,region,timezone_override,currency_override").eq("organization_id", ctx.orgId).eq("status", "active"));
      const props = properties.filter((p: Row) => ctx.propertyIds.includes(p.id)).map((p: Row) => {
        const pRooms = rooms.filter((r: Row) => r.property_id === p.id);
        const pReservations = reservations.filter((r: Row) => r.property_id === p.id);
        const occupied = pReservations.filter((r: Row) => r.status === "checked_in").length;
        const occupancy = pRooms.length ? Math.round(occupied / pRooms.length * 100) : 0;
        const trend = dayKeys.map(day => payments.filter((pay: Row) => pay.status === "paid" && pay.date === day && pReservations.some((r: Row) => r.id === pay.rid)).reduce((sum: number, pay: Row) => sum + pay.amt, 0));
        const weekRevenue = trend.reduce((sum, value) => sum + value, 0);
        const line = "Not tracked";
        return [p.name, [p.city, p.region].filter(Boolean).join(", ") || "Location not set", occupancy, "Not tracked", line, trend, money(weekRevenue), "Not tracked", "Not tracked", String(p.id || "")];
      });
      const callsView = calls.map((c: Row) => ({
        t: localTime(c.started_at, ctx.timezone), n: c.guest_name || "Unknown caller",
        i: c.caller_e164 || "Phone unavailable", d: duration(c.duration_seconds),
        by: ["missed", "no_answer", "failed"].includes(String(c.status).toLowerCase()) ? "x" : /human|transfer/i.test(String(c.outcome || "")) ? "hu" : "ai",
        o: c.outcome || c.summary || "Call record saved", x: [],
        next: "Transcript messages are not stored in the current database schema."
      }));
      const guestView = guestStats.map(({ g, stays, spend }: Row) => ({
        id: g.id, n: g.name, i: g.phone, g: (g.tags || []).includes("vip") ? "vip" : stays.length > 1 ? "ret" : "new",
        s: stays.length, sp: String(Math.round(spend * 100) / 100), avg: stays.length ? String(spend / stays.length) : "0",
        l: stays.filter((r: Row) => r.from >= today).sort((a: Row, b: Row) => String(a.from).localeCompare(String(b.from)))[0]?.from || "No upcoming stay",
        like: g.tags || [], h: []
      }));
      const pending = reservations.filter((r: Row) => ["pending", "inquiry"].includes(r.status));
      const attention = reservations.filter((r: Row) => ["pending", "inquiry"].includes(r.status) || (r.status !== "checked_out" && r.status !== "canceled" && Number(r.total || 0) > 0 && payments.filter((p: Row) => p.rid === r.id && p.status === "paid").reduce((s: number, p: Row) => s + p.amt, 0) * 100 < Number(r.total)));
      const roomTimeline = rooms.map((room: Row) => [room.no, reservations.filter((r: Row) => r.room === room.id).map((r: Row) => {
        const start = Math.max(0, Math.min(7, Math.round((new Date(r.from + "T00:00:00").getTime() - new Date(today + "T00:00:00").getTime()) / 86400000)));
        const end = Math.max(start + 1, Math.min(7, Math.round((new Date(r.to + "T00:00:00").getTime() - new Date(today + "T00:00:00").getTime()) / 86400000)));
        return [guestView.find((g: Row) => g.id === r.gid)?.n || "Guest", start, end, r.source === "walk_in" ? "ai" : r.status === "pending" ? "p" : ""];
      })]);
      const config = receptionist?.configuration || {};
      const cfg = Object.entries(config).filter(([, value]) => typeof value === "boolean").map(([key, value]) => ["Receptionist", key.replaceAll("_", " "), Number(value), 1, false]);
      return {
        ok: true, kpi: {
          calls: [["Calls today", String(callToday.length), "Live call records", dayKeys.map(day => calls.filter((c: Row) => localDate(c.started_at, ctx.timezone) === day).length)],
            ["Answered by AI", String(answered.length), "Answered calls", dayKeys.map(day => calls.filter((c: Row) => localDate(c.started_at, ctx.timezone) === day && Boolean(c.answered_at)).length)],
            ["Avg pickup", answered.length ? avgPickup + "s" : "Not tracked", "Answered calls only", dayKeys.map(() => 0)],
            ["Missed", String(missed.length), "Missed call records", dayKeys.map(day => calls.filter((c: Row) => localDate(c.started_at, ctx.timezone) === day && ["missed", "no_answer", "failed"].includes(String(c.status).toLowerCase())).length)]],
          guests: [["Guests", String(guests.length), "Saved guest profiles", dayKeys.map(() => 0)],
            ["VIP", String(guests.filter((g: Row) => (g.tags || []).includes("vip")).length), "Tagged VIP guests", dayKeys.map(() => 0)],
            ["Return rate", guests.length ? Math.round(guestStats.filter((x: Row) => x.stays.length > 1).length / guests.length * 100) + "%" : "0%", "More than one reservation", dayKeys.map(() => 0)],
            ["Paid spend", money(paidTotal), "Paid payments only", paidByDay]],
          bookings: [["Revenue this week", money(paidByDay.reduce((a, b) => a + b, 0)), "Paid payments only", paidByDay],
            ["Occupancy", rooms.length ? Math.round(rooms.filter((r: Row) => r.status === "occupied").length / rooms.length * 100) + "%" : "0%", "Room inventory", dayKeys.map(() => 0)],
            ["Booked by AI", String(reservations.filter((r: Row) => ["voice", "whatsapp"].includes(r.source)).length), "Saved reservations", dayKeys.map(() => 0)],
            ["Awaiting payment", String(attention.length), "Reservations needing attention", dayKeys.map(() => 0)]]
        },
        calls: callsView, guests: guestView, rooms: roomTimeline, attn: pending.map((r: Row) => ["p", r.code || "Reservation needs attention", r.from]),
        props, cfg, settings: { greeting: receptionist?.greeting || "", language_code: String(receptionist?.language_code || "en-GH").startsWith("en") ? "en" : String(receptionist?.language_code || "en-GH"), timezone: receptionist?.timezone || ctx.timezone }
      };
    } catch (error) {
      return { ok: false, why: message(error, "Calls and property data could not be loaded.") };
    }
  },
  async createProperty(input: Row): Promise<Result<{ propertyId: string }>> {
    try {
      const ctx = await workspace();
      const { data: userData, error: userError } = await db.auth.getUser();
      if (userError || !userData?.user) throw new Error("Your session has expired. Sign in again.");
      const { data: profile, error: profileError } = await db.from("business_profiles").select("business_type").eq("organization_id", ctx.orgId).maybeSingle();
      if (profileError) throw profileError;
      const vertical = profile?.business_type === "real_estate" ? "real_estate" : "hospitality";
      const propertyType = vertical === "real_estate" ? (input.type === "Villa" ? "villa" : "apartment") : "hotel";
      const slug = String(input.name || "property").trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90) || "property";
      const { data: created, error: createError } = await db.rpc("create_property", {
        p_organization_id: ctx.orgId, p_vertical: vertical, p_name: String(input.name || "").trim(),
        p_slug: slug + "-" + crypto.randomUUID().slice(0, 8), p_description: String(input.desc || "").trim(),
        p_city: String(input.loc || "").trim() || null, p_region: null, p_timezone_override: null,
        p_currency_override: "GHS", p_property_type: propertyType
      });
      if (createError) throw createError;
      const property = Array.isArray(created) ? created[0] : created;
      if (!property?.id) throw new Error("The property service did not return a property ID.");
      const { error: updateError } = await db.from("properties").update({
        listing_type: String(input.type || "Room"), nightly_price_minor: Math.round(Number(input.price || 0) * 100),
        guest_capacity: Number(input.cap || 1), bedrooms: Number(input.beds || 0), bathrooms: Number(input.baths || 0),
        size_sqm: Number(input.size || 0) || null, amenities: Array.isArray(input.am) ? input.am : [],
        is_available: input.avail !== false, status: input.avail === false ? "inactive" : "active"
      }).eq("id", property.id).eq("organization_id", ctx.orgId);
      if (updateError) throw updateError;
      const files: File[] = Array.isArray(input.imgs) ? input.imgs : [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type) || file.size > 20 * 1024 * 1024) {
          throw new Error("Use JPEG, PNG, WebP or AVIF images up to 20 MB each.");
        }
        const path = ctx.orgId + "/" + property.id + "/" + crypto.randomUUID() + "-" + file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const { error: uploadError } = await db.storage.from("property-assets").upload(path, file, { upsert: false, contentType: file.type });
        if (uploadError) throw uploadError;
        const { error: mediaError } = await db.from("property_media").insert({
          organization_id: ctx.orgId, property_id: property.id, room_id: null, real_estate_unit_id: null,
          bucket_id: "property-assets", storage_path: path, mime_type: file.type, file_size_bytes: file.size,
          alt_text: String(input.name || "Property") + " · Property photo", display_order: i, is_cover: i === 0, uploaded_by: userData.user.id
        });
        if (mediaError) throw mediaError;
      }
      return { ok: true, propertyId: property.id };
    } catch (error) {
      return { ok: false, why: message(error, "Property could not be created.") };
    }
  }
};

async function initialize() {
  if (!isSupabaseConfigured || !supabase) throw new Error("VELLARA authentication is not configured.");
  await workspace();
  return adapter;
}

async function workspace(): Promise<{ orgId: string; orgName: string; role: string; propertyIds: string[]; timezone: string; currency: string }> {
  if (!isSupabaseConfigured || !supabase) throw new Error("VELLARA database connection is unavailable.");
  const { data: userData, error: userError } = await db.auth.getUser();
  if (userError || !userData?.user) {
    window.location.replace("/");
    throw new Error("Sign in to open the VELLARA desk.");
  }
  const memberships = await rows(db.from("organization_memberships").select("organization_id,role,status").eq("user_id", userData.user.id).eq("status", "active"));
  if (!memberships.length) {
    window.location.replace("/");
    throw new Error("This account has no active VELLARA workspace membership.");
  }
  const orgIds = memberships.map((m: Row) => m.organization_id);
  const organizations = await rows(db.from("organizations").select("id,name,status").in("id", orgIds).eq("status", "active"));
  const preferred = localStorage.getItem("vellara.activeWorkspaceId");
  const org = organizations.find((o: Row) => o.id === preferred) || organizations[0];
  if (!org) {
    window.location.replace("/");
    throw new Error("No active VELLARA workspace is available for this account.");
  }
  localStorage.setItem("vellara.activeWorkspaceId", org.id);
  const membership = memberships.find((m: Row) => m.organization_id === org.id);
  const role = String(membership?.role || "");
  const businessProfile = await one(
    db.from("business_profiles")
      .select("display_name,business_type,timezone,currency")
      .eq("organization_id", org.id)
      .maybeSingle()
  );
  const allProperties = await rows(db.from("properties").select("id,timezone_override").eq("organization_id", org.id).eq("status", "active"));
  // properties RLS already filters this result by role and active property assignment.
  // Do not query property_staff_assignments here: its SELECT policy is limited to owners/managers.
  const propertyIds = allProperties.map((p: Row) => p.id);
  const timezone = allProperties.find((p: Row) => p.id === propertyIds[0])?.timezone_override || "Africa/Accra";
  adapter.org.name = String(businessProfile?.display_name || org.name || "Your workspace").trim();
  return { orgId: org.id, orgName: adapter.org.name, role, propertyIds, timezone, currency: String(businessProfile?.currency || "GHS") };
}

async function rows(query: any): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw error;
  return Array.isArray(data) ? data as Row[] : [];
}
async function one(query: any): Promise<Row | null> {
  const { data, error } = await query;
  if (error) throw error;
  return data as Row | null;
}
function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : (error as any)?.message || fallback;
}
function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10 && digits.startsWith("0")) return "+233" + digits.slice(1);
  if (digits.startsWith("233")) return "+" + digits;
  return value.trim();
}
function localDate(value: string, timezone: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value)); }
  catch { return String(value || "").slice(0, 10); }
}
function localTime(value: string, timezone: string): string {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }
  catch { return new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
}
function shiftDate(date: string, days: number): string {
  const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
function duration(seconds: number | null): string {
  const n = Math.max(0, Number(seconds || 0)); return Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
}
function money(amount: number): string {
  return "GH₵ " + Number(amount || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function receiptSnapshot(snapshot: Row): Row {
  const value = (path: string) => path.split(".").reduce((o: any, k) => o?.[k], snapshot || {});
  const pick = (...paths: string[]) => paths.map(value).find(v => v !== undefined && v !== null && v !== "") ?? "—";
  const items = (snapshot?.items || snapshot?.line_items || snapshot?.folio?.items || []) as any[];
  return {
    guest: pick("guest.name", "guest_name", "guest"), room: pick("room.name", "unit", "room_name"),
    from: pick("check_in", "checkIn", "arrival_date"), to: pick("check_out", "checkOut", "departure_date"),
    items: items.map(item => Array.isArray(item) ? item : [item.label || item.description || "Charge", Number(item.amount || 0)]),
    paid: Number(pick("total_paid", "total", "amount_paid", "payment.total") || 0),
    method: pick("payment_method", "paid_via", "payment.method")
  };
}
export { adapter, initialize };
declare global {
  interface Window { VellaraAdapter?: typeof adapter; }
}
