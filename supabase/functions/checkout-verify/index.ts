import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function isAllowedOrigin(origin:string|null):boolean {
 if(!origin)return false;
 if(origin==="http://localhost:5173")return true;
 try{const u=new URL(origin);return u.protocol==="https:"&&(u.hostname==="vellara-37a.pages.dev"||u.hostname.endsWith(".vellara-37a.pages.dev"));}catch{return false;}
}
function json(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({ ...corsHeaders, "Content-Type": "application/json" });
  if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}
function hex(bytes: Uint8Array) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}
function publishableKey() {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string") return keys.default;
    } catch { /* fail closed */ }
  }
  throw new Error("Supabase publishable key is not configured.");
}
function secretKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string") return keys.default;
    } catch { /* fail closed */ }
  }
  throw new Error("Supabase server secret is not configured.");
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers(corsHeaders);
    if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return json(405, { error: "Method not allowed." }, origin);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    if (!url) throw new Error("Supabase URL is not configured.");
    const bearer = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
    if (!bearer) return json(401, { error: "Sign in before verifying a guest pass." }, origin);
    const userClient = createClient(url, publishableKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(bearer[1]);
    if (authError || !authData.user) return json(401, { error: "Your session is invalid or expired. Sign in again." }, origin);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json(400, { error: "A pass token or spoken code is required." }, origin);
    const isManual = typeof body.code === "string";
    let lookupColumn: "token_hash" | "manual_code_hash";
    let lookupHash: string;
    let last4 = "";
    if (isManual) {
      const normalized = body.code.replace(/[^a-z0-9]/gi, "").toUpperCase();
      last4 = typeof body.last4 === "string" ? body.last4.replace(/\D/g, "") : "";
      if (!/^[0-9A-F]{20}$/.test(normalized) || !/^\d{4}$/.test(last4)) {
        return json(400, { error: "Enter the complete spoken code and the guest's last four phone digits." }, origin);
      }
      lookupColumn = "manual_code_hash";
      lookupHash = await sha256(normalized);
    } else {
      const token = typeof body.token === "string" ? body.token.trim().toLowerCase() : "";
      if (!/^[0-9a-f]{64}$/.test(token)) return json(400, { error: "The QR pass format is invalid." }, origin);
      lookupColumn = "token_hash";
      lookupHash = await sha256(token);
    }

    const admin = createClient(url, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: pass, error: passError } = await admin.from("pass_tokens")
      .select("id,organization_id,property_id,stay_id,nonce,expires_at,failed_attempts,locked_at,used_at,revoked_at")
      .eq(lookupColumn, lookupHash).maybeSingle();
    if (passError) throw passError;
    if (!pass) return json(401, { error: "This guest pass is not recognised." }, origin);

    const { data: reservation, error: reservationError } = await admin.from("reservations")
      .select("id,organization_id,property_id,guest_id,room_id,status,arrival_date,departure_date,confirmation_code")
      .eq("id", pass.stay_id).maybeSingle();
    if (reservationError) throw reservationError;
    if (!reservation || reservation.organization_id !== pass.organization_id || reservation.property_id !== pass.property_id) {
      return json(401, { error: "This guest pass is not valid for the selected stay." }, origin);
    }

    const { data: membership, error: membershipError } = await admin.from("organization_memberships")
      .select("role").eq("organization_id", pass.organization_id)
      .eq("user_id", authData.user.id).eq("status", "active").maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) return json(403, { error: "You are not authorized for this property." }, origin);
    const role = String(membership.role);
    if (role !== "owner") {
      if (!["manager", "operations", "verification"].includes(role)) {
        return json(403, { error: "Your role cannot verify guest passes." }, origin);
      }
      const { data: assignment, error: assignmentError } = await admin.from("property_staff_assignments")
        .select("id").eq("organization_id", pass.organization_id)
        .eq("property_id", pass.property_id).eq("user_id", authData.user.id)
        .is("revoked_at", null).maybeSingle();
      if (assignmentError) throw assignmentError;
      if (!assignment) return json(403, { error: "You are not assigned to this property." }, origin);
    }

    if (pass.used_at) return json(409, { error: "This guest pass has already been used." }, origin);
    if (pass.revoked_at) return json(409, { error: "This guest pass has been replaced. Ask the front desk to issue a new one." }, origin);
    if (pass.locked_at || Number(pass.failed_attempts) >= 3) return json(423, { error: "This spoken pass is locked. Ask a manager to reissue it." }, origin);
    if (Date.parse(pass.expires_at) <= Date.now()) return json(410, { error: "This guest pass has expired. Ask the front desk to issue a new one." }, origin);
    if (reservation.status !== "checked_in") return json(409, { error: "The reservation is no longer checked in." }, origin);

    const { data: guest, error: guestError } = await admin.from("guests")
      .select("full_name,phone_e164").eq("id", reservation.guest_id).maybeSingle();
    if (guestError) throw guestError;
    if (!guest) return json(409, { error: "Guest details are missing from this reservation. Resolve the record before checkout." }, origin);

    if (isManual) {
      const phoneDigits = String(guest.phone_e164 ?? "").replace(/\D/g, "");
      if (!phoneDigits || phoneDigits.slice(-4) !== last4) {
        const { data: attempts, error: attemptError } = await admin.rpc("register_pass_failure", { p_pass_token_id: pass.id });
        if (attemptError) throw attemptError;
        if (Number(attempts) >= 3) return json(423, { error: "Three incorrect attempts. The spoken pass is now locked; ask a manager to reissue it." }, origin);
        return json(401, { error: "The code or guest phone digits do not match. Try again." }, origin);
      }
    }

    let roomLabel = "Room not assigned";
    if (reservation.room_id) {
      const { data: room, error: roomError } = await admin.from("rooms")
        .select("room_number,room_type").eq("id", reservation.room_id).maybeSingle();
      if (roomError) throw roomError;
      if (room) roomLabel = `Room ${room.room_number}${room.room_type ? `, ${room.room_type}` : ""}`;
    }

    const seal = await sha256(`${lookupHash}:${reservation.id}:${pass.nonce}`);
    const maskedPhone = guest.phone_e164 ? "••••" + String(guest.phone_e164).replace(/\D/g, "").slice(-4) : "Not provided";
    return json(200, {
      stay: {
        id: reservation.id,
        guest: guest.full_name,
        phone: maskedPhone,
        unit: roomLabel,
        checkIn: reservation.arrival_date,
        checkOut: reservation.departure_date,
        confirmationCode: reservation.confirmation_code,
      },
      seal,
      risk: 12,
      checks: [
        ["Cryptographic pass match", "server-verified", true],
        ["Pass is active and unexpired", "not used or revoked", true],
        ["Reservation is currently checked in", "reservation status confirmed", true],
        ["Staff access is scoped to this property", "active role and assignment", true],
        ...(isManual ? [["Spoken code and phone digits match", "manual fallback verified", true]] : []),
      ],
      verification: { method: isManual ? "spoken_code" : "qr", verified_at: new Date().toISOString() },
    }, origin);
  } catch (error) {
    console.error("checkout-verify failed", error);
    return json(500, { error: "Unable to verify this guest pass right now." }, origin);
  }
});
