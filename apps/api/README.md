# VELLARA API

Authenticated Cloudflare Worker API for the VELLARA Owner Desk and shared business operations.

## Runtime configuration

The Worker expects these generated bindings:

- SUPABASE_URL: URL of the dedicated VELLARA Supabase project.
- SUPABASE_PUBLISHABLE_KEY: Supabase publishable key. Never use a service-role or secret key.
- WEB_ORIGINS: comma-separated exact browser origins permitted to call the API.
- PAYSTACK_SECRET_KEY: server-only Paystack secret key used to initialize and verify guest reservation transactions.
- PAYSTACK_WEBHOOK_SECRET: server-only Paystack webhook signing secret (whsec_ format). The deprecated x-paystack-signature is temporarily supported using PAYSTACK_SECRET_KEY.
- PAYSTACK_CALLBACK_URL: HTTPS return URL configured for the VELLARA payment return screen.
- SUPABASE_SERVICE_ROLE_KEY: server-only Supabase service-role key used only by the signed Paystack webhook and the public, high-entropy-reference return-verification route to invoke narrow service-role-only payment RPCs. It is never used by browser-facing commands and must never be exposed through frontend environment variables.

Every browser-facing database command carries the caller's bearer token. Domain command RPCs derive the actor from auth.uid(), verify organization/property role, perform the mutation and append an activity event in one database transaction. The webhook is a separate server-to-server path: it verifies Paystack's signature over the raw body, calls Paystack's Verify Transaction endpoint, and only then invokes its restricted database RPC. The public customer return route accepts only the high-entropy VELLARA payment reference, independently calls Verify Transaction, and uses the same idempotent database fulfillment RPC for successful payments. A browser redirect is never treated as payment evidence. The return verifier changes an attempt to `failed` or `abandoned` only when Paystack Verify Transaction returns that exact terminal status. `ongoing` and other non-terminal states do not unlock a second checkout. A later success webhook remains authoritative and the database prevents a previously successful/reviewed payment from being downgraded.

## Routes

| Method | Route | Purpose |
|---|---|---|
| GET | /health | Public liveness only |
| GET | /v1/me | Verified identity and own profile |
| GET | /v1/organizations | Active organization memberships visible to caller |
| POST | /v1/organizations | Atomic organization, business profile and owner membership creation |
| POST | /v1/organizations/{organizationId}/guests | Create a guest |
| PATCH | /v1/organizations/{organizationId}/guests/{guestId} | Update guest fields with optimistic concurrency |
| PATCH | /v1/organizations/{organizationId}/business-profile | Update approved business profile fields |
| PATCH | /v1/organizations/{organizationId}/properties/{propertyId}/metadata | Update property metadata with audit and optimistic concurrency |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/room-types | Create an audited room type |
| PATCH | /v1/organizations/{organizationId}/properties/{propertyId}/room-types/{roomTypeId} | Update a room type with optimistic concurrency |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/room-types/{roomTypeId}/archive | Archive a room type after inventory and reservation checks |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/rooms | Create a room from an active property room type |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/rooms/{roomId}/room-type | Transfer an out-of-service room to another active room type |
| POST | /v1/organizations/{organizationId}/rooms/{roomId}/status | Apply an allowed room operational status transition |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservation-enquiries | Create a reservation enquiry without allocating inventory |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservations/{reservationId}/inventory-hold | Temporarily hold an available room for an enquiry (5-30 minutes) |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservations/{reservationId}/inventory-allocation | Atomically assign a held room and move the reservation to pending |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservations/{reservationId}/inventory-holds/{holdId}/release | Release a temporary room hold |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservations/{reservationId}/quote | Set the trusted reservation quote in minor currency units |
| POST | /v1/organizations/{organizationId}/properties/{propertyId}/reservations/{reservationId}/payments | Initialize a Paystack checkout from the stored quote |
| GET | /v1/payments/verify?reference={reference} | Verify a guest return against Paystack; successful payments use the idempotent fulfillment path and verified failed/abandoned attempts are resolved for a safe new checkout (unguessable reference required, no bearer token) |\n| POST | /v1/webhooks/paystack | Verify and process Paystack charge.success webhooks (signature required, no bearer token) |
| POST | /v1/organizations/{organizationId}/reservations/{reservationId}/status | Apply a restricted reservation lifecycle transition |

All authenticated routes except GET /health, GET /v1/payments/verify (unguessable payment reference required), and the signed POST /v1/webhooks/paystack require:

~~~http
Authorization: Bearer <Supabase access token>
~~~

Every new operational domain command also requires:

~~~http
Idempotency-Key: <unique key for this command attempt>
~~~

Guest updates require the exact updated_at value from the loaded row in X-Expected-Updated-At. The Worker and database reject stale updates instead of silently overwriting a concurrent edit.

## Domain command rules

### Guests

- Organization scope is taken from the route and checked against the verified caller's active role.
- Actor identity, source, IDs and timestamps are server-controlled.
- Phone numbers must use E.164 format.
- Guest phone uniqueness is enforced within the organization by the database.

### Rooms

- Room creation requires an active hospitality property, enabled hospitality module, active room type and property-scoped authorization.
- Room-type transfer requires the room to be out of service, an active target type in the same property, no checked-in or current/future reservation, and the exact loaded `updated_at` value. The room keeps its custom capacity and rate; only the type identity and denormalized type name change.
- Reservation room assignment takes a shared lock on the room and rejects out-of-service rooms. A transfer takes an exclusive lock, serializing both operations.
- The room type name and currency are derived from trusted database records.
- New rooms start as available; callers cannot create a room directly in occupied, maintenance or out-of-service state.
- Status transitions are checked against the domain transition graph.
- A room with a checked-in reservation cannot be moved out of occupied state.
- Concurrent status changes use expected_updated_at.

### Reservation enquiries and status

- The initial create route creates an enquiry only. It never assigns a physical room or consumes inventory.
- An authorized owner/manager/operations user can place a 5-30 minute temporary hold on one available room with sufficient capacity. Holds are property-scoped, date-overlap checked and expire automatically by timestamp.
- A hold is not a reservation confirmation, payment initiation, payment verification, or receipt.
- A held room is consumed atomically into a physical room assignment and the reservation moves to pending.
- Owners/managers/operations can set a trusted quote in minor currency units after room allocation. The amount is stored on the reservation; the browser cannot supply an amount to Paystack initialization.
- Paystack checkout requires a guest email and a pending reservation with an assigned room and positive stored quote.
- The payment ledger records each attempt and its provider reference. An initializing or pending attempt is reused until it is authoritatively resolved; elapsed time alone never creates a second payable checkout link.
- The Owner Desk receives a shareable Paystack hosted checkout URL; staff can copy it and send it to the guest rather than being redirected away from the desk.
- The customer return page displays a verification-pending message. The callback URL is not treated as proof of payment.
- The webhook validates Paystack's raw-body signature, then independently calls Verify Transaction. Only a successful verified transaction with the exact stored amount, currency and reference can confirm the reservation.
- A matching verified payment moves a pending reservation with an assigned room to confirmed and generates its confirmation code. If room conflict or a mismatch prevents fulfilment, the payment is preserved for owner review and the reservation is not falsely confirmed.
- Reservation status transitions remain restricted. A pending reservation cannot be marked confirmed through the browser-facing Owner Desk status command.
- Confirmed reservations may move to checked-in or no-show; check-in requires an assigned room and atomically marks it occupied. Checked-in reservations may move to checked-out; the room returns to available only when no other checked-in reservation remains. Confirmed cancellation remains blocked until a cancellation-policy workflow exists.

### Business profile

- Owner/manager only.
- The command accepts an explicit field allowlist.
- business_type, tenant identity, membership, subscription and audit fields are not editable through this route.

## Security and persistence

- Supabase Auth verifies bearer tokens before command routing.
- The verified user ID is never accepted from JSON.
- Database functions re-check current organization/property permissions using the caller's JWT identity.
- Public command RPCs are SECURITY INVOKER, granted to authenticated only and remain subject to RLS.
- Narrow SECURITY DEFINER helpers live in the private schema with a fixed empty search_path. Owner Desk helpers check auth/role; Paystack webhook helpers are granted only to service_role. The private schema must remain excluded from Supabase Data API exposure.
- The private idempotency table has no direct privileges for browser or service roles.
- Every successful command writes its activity event in the same transaction.
- Operational command idempotency records are scoped by organization, actor, operation and key. Reusing a key with a different request is rejected. Cached responses contain only minimal IDs/status/timestamps, not full guest or profile records. The existing POST /v1/organizations bootstrap route is a legacy exception and still needs its own idempotency upgrade.
- Temporary room holds expire after 5-30 minutes. The authenticated Owner Desk can atomically consume a live hold into a physical room assignment and move the enquiry to `pending`, or release the hold. Allocation uses row locks plus the same room advisory lock as reservation conflict checks. Canceling an enquiry releases its active hold.
- Hold consumption is not booking confirmation and does not establish payment. Direct `pending` to `confirmed` remains blocked for browser callers; only the verified payment processor can perform that transition.
- The Worker returns stable errors and never forwards raw SQL/PostgREST errors.
- CORS uses exact configured origins and is not an authorization mechanism.
- Request IDs are generated by the Worker, not accepted from the caller.

## Current implementation boundaries

This command layer is an initial operational slice, not the complete VELLARA backend.

Not yet included:
- refunds, chargebacks, payment reversals and manual payment reconciliation;
- automated guest email/WhatsApp payment notifications and payment receipts;
- multi-room reservation items;
- phone-number provisioning, channel activation and receptionist routing;
- real-estate listing/enquiry/viewing workflows;
- staff invitations and assignment management;
- AI tool registry, voice/WhatsApp orchestration and service recovery workflows;
- rate limiting and abuse controls.

Do not revoke existing browser write grants until every corresponding frontend mutation has moved to a tested command and the coordinated security migration is approved.

## Cloudflare project bootstrap and verification

The repository now contains a typed Cloudflare `cf` CLI project scaffold and Worker build pipeline. It intentionally does not use Wrangler. No Worker is deployed by this feature branch.

From `apps/api`:

~~~sh
npm install
cp .dev.vars.example .dev.vars
# Replace the example values with a dedicated non-production Supabase project.
npm run dev
~~~

The `typecheck` script runs `cf workers types` before strict TypeScript checking. `npm run build` runs `cf build` and does not deploy. `npm run deploy` is a separate deployment command and must not be run against production without explicit approval.

Set all bindings in local `.dev.vars`. Use Paystack test credentials and a non-production Supabase project for development. `SUPABASE_SERVICE_ROLE_KEY` is permitted only as a server-side secret for the verified webhook route; never place it in browser code, `VITE_*` variables, or client-visible configuration. Do not commit `.dev.vars`.

Worker runtime tests cover public health, exact-origin CORS allow/deny, preflight handling, missing bearer tokens, unsupported methods, Paystack webhook signature rejection, and the payment-return verification lifecycle. Payment tests mock Paystack and Supabase responses with dummy Miniflare-only bindings; no real credentials or provider transactions are used. Database authorization still requires integration tests with isolated owner/manager/operations/member identities and cross-tenant attempts.

Before preview deployment:
1. Extend Worker runtime tests for authentication, input validation, stable errors and route behavior.
2. Extend isolated Supabase tests to cover command authorization, idempotency replay, audit events, state transitions and cross-tenant attempts.
3. Run typecheck, tests and build.
4. Configure only an approved preview origin in `WEB_ORIGINS`.
5. Verify preview against a non-production Supabase environment.

Production deployment, production migrations and privilege changes require separate explicit approval.


## Receptionist provider boundary

The provider-independent receptionist core is now included under `src/receptionist`:
- Normalized voice/WhatsApp event and conversation contracts.
- Strict event candidate validation with bounded identifiers/content and canonical E.164 participant addresses.
- Retell HMAC verification with a five-minute timestamp window.
- Meta raw-body HMAC verification and GET subscription challenge validation.
- Tests for provider/channel mismatch, malformed timestamps, oversized content, tenant-ID injection, invalid signatures, replay-window expiry and challenge tokens.

These helpers are not wired to live webhook routes yet. They do not resolve tenant ownership, persist/deduplicate events, check channel entitlements, or authorize business tools. The provider-event inbox and connection-registry document remains design-only. No provider secrets or live webhook endpoints are configured.
