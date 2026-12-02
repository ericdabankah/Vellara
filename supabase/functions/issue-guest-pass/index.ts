import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function isAllowedOrigin(origin:string|null):boolean {
  if (!origin) return false;
  if (origin === "http://localhost:5173") return true;
  try { const u = new URL(origin); return u.protocol === "https:" && (u.hostname === "vellara-37a.pages.dev" || u.hostname.endsWith(".vellara-37a.pages.dev")); } catch { return false; }
}

function response(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({ ...corsHeaders, "Content-Type": "application/json" });
  if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

function getPublishableKey() {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string") return keys.default;
    } catch {
      // Fail closed below.
    }
  }
  throw new Error("Supabase publishable key is not configured.");
}

function getSecretKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;

  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeysRaw) {
    try {
      const keys = JSON.parse(secretKeysRaw);
      if (typeof keys.default === "string") return keys.default;
    } catch {
      // Fail closed below.
    }
  }
  throw new Error("Supabase server secret is not configured.");
}

function expiryForDeparture(departureDate: string) {
  const date = new Date(`${departureDate}T23:59:59.999Z`);
  if (Number.isNaN(date.getTime())) throw new Error("Reservation departure date is invalid.");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    const headers = new Headers(corsHeaders);
    if (isAllowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return response(405, { error: "Method not allowed." }, origin);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = getPublishableKey();
    if (!supabaseUrl) throw new Error("Supabase function configuration is incomplete.");

    const authorization = req.headers.get("authorization") ?? "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return response(401, { error: "Sign in to issue a guest pass." }, origin);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(match[1]);
    if (authError || !authData.user) {
      return response(401, { error: "Your session is invalid or expired. Sign in again." }, origin);
    }

    const payload = await req.json().catch(() => null);
    const reservationId = payload?.reservation_id;
    if (typeof reservationId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reservationId)) {
      return response(400, { error: "A valid reservation_id is required." }, origin);
    }

    const admin = createClient(supabaseUrl, getSecretKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: reservation, error: reservationError } = await admin
      .from("reservations")
      .select("id, organization_id, property_id, guest_id, status, arrival_date, departure_date, confirmation_code")
      .eq("id", reservationId)
      .maybeSingle();

    if (reservationError) throw reservationError;
    if (!reservation) return response(404, { error: "Reservation not found." }, origin);

    const { data: membership, error: membershipError } = await admin
      .from("organization_memberships")
      .select("role")
      .eq("organization_id", reservation.organization_id)
      .eq("user_id", authData.user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) throw membershipError;
    if (!membership) return response(403, { error: "You are not authorized for this property." }, origin);

    const role = String(membership.role);
    if (role !== "owner") {
      if (!["manager", "operations"].includes(role)) {
        return response(403, { error: "Only authorized property staff can issue guest passes." }, origin);
      }
      const { data: assignment, error: assignmentError } = await admin
        .from("property_staff_assignments")
        .select("id")
        .eq("organization_id", reservation.organization_id)
        .eq("property_id", reservation.property_id)
        .eq("user_id", authData.user.id)
        .is("revoked_at", null)
        .maybeSingle();
      if (assignmentError) throw assignmentError;
      if (!assignment) return response(403, { error: "You are not assigned to this property." }, origin);
    }

    if (!["confirmed", "checked_in"].includes(String(reservation.status))) {
      return response(409, { error: "Only a confirmed reservation can be checked in and issued a guest pass." }, origin);
    }

    const expiresAt = expiryForDeparture(reservation.departure_date);
    if (Date.parse(expiresAt) <= Date.now()) {
      return response(409, { error: "The reservation departure date has passed. Review the stay before issuing a pass." }, origin);
    }

    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = hex(tokenBytes);
    const tokenHash = await sha256(token);
    const manualCodeRaw = hex(crypto.getRandomValues(new Uint8Array(10))).toUpperCase();
    const manualCodeHash = await sha256(manualCodeRaw);
    const manualCode = manualCodeRaw.match(/.{1,4}/g)?.join("-") ?? manualCodeRaw;
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));

    // The database RPC locks the reservation and atomically checks it in,
    // opens its folio, revokes the previous pass, and creates the new pass.
    const { data: issuedRows, error: issueError } = await admin.rpc("checkin_issue_guest_pass", {
      p_reservation_id: reservation.id,
      p_issued_by: authData.user.id,
      p_token_hash: tokenHash,
      p_manual_code_hash: manualCodeHash,
      p_nonce: nonce,
      p_expires_at: expiresAt,
    });
    if (issueError) {
      if (["55000", "23514", "P0002", "23505"].includes(issueError.code ?? "")) {
        return response(409, { error: issueError.message || "This reservation is not ready for check-in." }, origin);
      }
      throw issueError;
    }
    const issued = Array.isArray(issuedRows) ? issuedRows[0] : issuedRows;
    if (!issued?.pass_id) throw new Error("The check-in service did not return a pass record.");

    return response(201, {
      pass: {
        id: issued.pass_id,
        token,
        manual_code: manualCode,
        expires_at: issued.expires_at,
        issued_at: issued.issued_at,
      },
      reservation: {
        id: reservation.id,
        confirmation_code: issued.confirmation_code,
        status: "checked_in",
      },
    }, origin);
  } catch (error) {
    console.error("issue-guest-pass failed", error);
    return response(500, { error: "Unable to issue the guest pass right now." }, origin);
  }
});
