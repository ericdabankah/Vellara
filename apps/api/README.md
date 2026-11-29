# VELLARA API

Authenticated Cloudflare Worker API for the VELLARA Owner Desk and shared business operations.

## Runtime configuration

The Worker expects these generated bindings:

- SUPABASE_URL: URL of the dedicated VELLARA Supabase project.
- SUPABASE_PUBLISHABLE_KEY: Supabase publishable key. Never use a service-role or secret key.
- WEB_ORIGINS: comma-separated exact browser origins permitted to call the API.

No Supabase service-role credential is used by browser-facing commands. Every database command carries the caller's bearer token. Domain command RPCs derive the actor from auth.uid(), verify organization/property role, perform the mutation and append an activity event in one database transaction.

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
| POST | /v1/organizations/{organizationId}/reservations/{reservationId}/status | Apply a restricted reservation lifecycle transition |

All routes except GET /health require:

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
- A hold is not a reservation confirmation, payment initiation, payment verification, or receipt. The enquiry remains an enquiry; the payment/confirmation workflow must explicitly consume inventory later.
- It does not create an inventory hold, quote a final price, initiate payment or confirm a booking.
- Reservation status transitions are deliberately restricted. A pending reservation cannot be marked confirmed through this Owner Desk command.
- Confirmation must wait for the future atomic inventory-hold and authoritative payment-verification workflow.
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
- Three narrowly scoped SECURITY DEFINER helpers live in the private schema with a fixed empty search_path and explicit auth/role checks. They are granted to authenticated only for internal RPC chaining; the private schema must remain excluded from Supabase Data API exposure.
- The private idempotency table has no direct privileges for browser or service roles.
- Every successful command writes its activity event in the same transaction.
- Operational command idempotency records are scoped by organization, actor, operation and key. Reusing a key with a different request is rejected. Cached responses contain only minimal IDs/status/timestamps, not full guest or profile records. The existing POST /v1/organizations bootstrap route is a legacy exception and still needs its own idempotency upgrade.
- Temporary room holds expire after 5-30 minutes. The authenticated Owner Desk can atomically consume a live hold into a physical room assignment and move the enquiry to `pending`, or release the hold. Allocation uses row locks plus the same room advisory lock as reservation conflict checks. Canceling an enquiry releases its active hold.
- Hold consumption is not booking confirmation and does not establish payment. Direct `pending` to `confirmed` remains blocked until a verified payment workflow or a separately approved confirmation policy exists.
- The Worker returns stable errors and never forwards raw SQL/PostgREST errors.
- CORS uses exact configured origins and is not an authorization mechanism.
- Request IDs are generated by the Worker, not accepted from the caller.

## Current implementation boundaries

This command layer is an initial operational slice, not the complete VELLARA backend.

Not yet included:
- payment initiation, provider webhook verification and reconciliation;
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

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `WEB_ORIGINS` in local `.dev.vars`. The project configuration declares these as required environment bindings so each Cloudflare environment can target its own Supabase project and exact allowed browser origins. Do not commit `.dev.vars`, and never configure a Supabase service-role key.

Worker runtime tests now cover public health, exact-origin CORS allow/deny, preflight handling, missing bearer tokens and unsupported methods. Database authorization still requires integration tests with isolated owner/manager/operations/member identities and cross-tenant attempts.

Before preview deployment:
1. Extend Worker runtime tests for authentication, input validation, stable errors and route behavior.
2. Extend isolated Supabase tests to cover command authorization, idempotency replay, audit events, state transitions and cross-tenant attempts.
3. Run typecheck, tests and build.
4. Configure only an approved preview origin in `WEB_ORIGINS`.
5. Verify preview against a non-production Supabase environment.

Production deployment, production migrations and privilege changes require separate explicit approval.
