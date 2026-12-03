# VELLARA Owner Desk: live database compatibility matrix

**Inspection date:** 2026-12-02  
**Project:** `iztktfglrvdpnwtvefdw`  
**Integration base:** `vellara-preview`  
**Scope:** Read-only inspection of the live Supabase schema, function definitions, function grants and RLS policies. No database rows, schema, secrets or deployments were changed.

## Executive decision

The live database already contains a usable hospitality foundation. Do not port the Owner Desk PR's parallel `owner_desk_*` RPC layer or its alternate reservation-payment ledger. Build against the existing tables and atomic functions listed below.

All user-driven database calls must preserve the signed-in user's JWT so that `auth.uid()`, membership roles, property assignments and RLS remain effective. Do not use the Supabase service-role key as a shortcut for normal Owner Desk actions.

## Existing RPC compatibility

| Operation | Live RPC / implementation | Access and checks | Integration decision |
|---|---|---|---|
| Create organization | `public.create_organization(p_name text, p_business_type text, p_timezone text, p_currency text) returns uuid` | Authenticated wrapper delegates to `private.create_organization`, a SECURITY DEFINER function. It requires `auth.uid()`, validates business type, timezone and currency, and atomically creates organization, business profile, owner membership and applicable module. | **Compatible.** Invoke with the user's JWT. Never supply a user ID from request JSON. |
| Create property | `public.create_property(p_organization_id uuid, p_vertical text, p_name text, p_slug text, p_description text, p_city text, p_region text, p_timezone_override text, p_currency_override text, p_property_type text) returns properties` | SECURITY INVOKER. Requires `auth.uid()`, validates vertical/type/name/slug and checks owner/manager membership through `private.has_organization_role`. Enables the matching organization module and inserts the property. | **Compatible with grant hardening.** Invoke with user's JWT. Its ACL currently includes PUBLIC/anon as well as authenticated/service_role, although the body rejects null `auth.uid()`. Revoke PUBLIC/anon in a reviewed migration before treating it as a clean public API. |
| Create walk-in booking | `public.create_walkin_booking(p_property_id uuid, p_room_id uuid, p_guest_name text, p_guest_phone text, p_arrival_date date, p_departure_date date, p_adults smallint, p_children smallint, p_discount_amount_minor bigint, p_discount_reason text, p_payment_method text, p_checkin_now boolean) returns jsonb` | Authenticated wrapper delegates to SECURITY DEFINER private function. Requires owner/manager/operations role and property assignment for non-owners. Locks room and guest identity, checks availability overlap/capacity/rate/discount, and creates guest, reservation, folio, charge, optional cash payment and audit entry atomically. | **Use for the existing manual walk-in UI only, with safeguards.** There is no idempotency key. Do not automatically retry it or expose it as a repeatable AI tool until an idempotent command boundary exists. |
| Issue guest pass / check-in | `public.checkin_issue_guest_pass(...)` | EXECUTE is granted only to postgres and service_role. | **Server-only.** Do not expose directly to a browser JWT. Require a trusted backend command with explicit tenant/property/role checks. |
| Finalize checkout | `public.checkout_finalize_stay(p_stay_id uuid, p_idempotency_key text, p_key_returned boolean, p_room_checked boolean, p_link_token_hash text, p_link_expires_at timestamptz)` | EXECUTE is granted only to postgres and service_role. Function enforces checked-in state, no pending manager review, open folio, occupied room, balanced payments, then creates immutable receipt/link and transitions stay/room/folio. | **Server-only.** Keep behind a trusted backend with authorization, validated handback evidence and idempotency. |
| Create receptionist instance | `public.create_receptionist_instance(p_organization_id uuid, p_display_name text, p_description text, p_greeting text, p_language_code text, p_timezone text, p_created_by uuid)` | EXECUTE only postgres/service_role. Checks active subscription and configured receptionist-instance entitlement/capacity; function body does not independently validate caller membership. | **Trusted backend only.** Backend must verify owner/manager membership and derive created_by from verified identity. |
| Register verified phone | `public.register_verified_phone_number(p_organization_id uuid, p_phone_e164 text, p_label text, p_created_by uuid)` | EXECUTE only postgres/service_role. Validates E.164 and active subscription phone-number entitlement/capacity; function body does not independently validate caller membership or proof of phone verification. | **Trusted backend only after proof of verification.** Backend must verify organization authorization and verification evidence before invoking. |

## Read access and RLS map

The inspected tables have RLS policies scoped to authenticated users. Use the user's JWT for PostgREST reads; do not reproduce tenant filtering only in frontend code.

| Data area | Read policy | Write policy observed | Safe integration direction |
|---|---|---|---|
| Organizations | Active organization member | Owner/manager update | Read through RLS; updates remain owner/manager only. |
| Business profiles | Organization member | Owner/manager update | Read through RLS; update with authenticated user and existing policy. |
| Memberships | User's own membership or owner/manager admin | No general membership write policy in inspected set | Do not add member-management endpoints without a dedicated invitation/role workflow. |
| Properties | Owner/manager/operations/verification property roles | Owner/manager insert/update | Read through RLS; create through `create_property`, not raw insert. |
| Rooms and room types | Owner/manager/operations property roles | Owner/manager/operations insert/update | Reads can use RLS; avoid direct state changes that bypass reservation/check-in/checkout transitions. |
| Property media | Owner/manager/operations/verification property roles | Owner/manager/operations insert/update | Table policies exist. Verify Storage bucket policies and signed upload flow separately before wiring uploads. |
| Guests | Organization member | Owner/manager/operations insert/update | Read through RLS; use the walk-in RPC for booking-linked guest creation to avoid duplicate guest logic. |
| Reservations | Owner/manager/operations/verification property roles | Owner/manager/operations insert/update | Read through RLS; use atomic booking/check-in/checkout operations for state transitions. |
| Folios and folio items | Owner/manager/operations/verification property roles | No direct write policy in inspected set | Read through RLS; mutate only through trusted existing business functions. |
| Payments | Owner/manager/operations/verification property roles | No direct write policy in inspected set | Read through RLS; preserve existing `payments` ledger and verified Paystack flow. |
| Receipts | Owner/manager/operations/verification property roles | No direct write policy in inspected set | Read through RLS; issue through checkout flow only. |
| Phone numbers, subscriptions, receptionist instances | Organization member | Read policy only in inspected set | Reads through RLS; lifecycle changes remain trusted backend operations. |

## Important implementation constraints

1. **No duplicate booking/payment ledger.** Use existing `reservations`, `folios`, `folio_items`, `payments`, `receipts` and the existing checkout/payment functions. Do not add the unmerged PR's `reservation_payments` model.
2. **No blind retry for walk-in booking.** The function is atomic but not idempotent. A timeout after commit can cause a duplicate on retry. Add a durable idempotency boundary before using it from automated receptionist tools.
3. **No service-role proxy for ordinary user requests.** Forward the verified user's bearer token and Supabase publishable key for user-authorized RPCs and RLS reads.
4. **Privileged functions need a real command boundary.** For check-in, checkout, receptionist-instance creation and verified phone registration, the backend must authenticate the user, resolve organization membership/property assignment, validate the action and derive actor IDs server-side before using service_role.
5. **Do not trust caller-supplied actor IDs.** Ignore or reject `created_by`, `issued_by` and similar actor fields supplied by clients; derive them from verified auth context.
6. **Do not mix payment domains.** Guest folio collection and VELLARA subscription billing remain separate. Hotel settlement routing is still a blocker until tenant-specific beneficiary arrangements are confirmed.
7. **No schema mutation in this inspection.** The PUBLIC/anon grant on `create_property` is a hardening candidate, not changed here.

## Delivery order

- **Gate A:** Keep the Worker identity foundation isolated and pass its tests.
- **Gate B:** Add tenant-scoped read commands using the caller JWT and existing RLS. Start with organization/profile/property/room/guest/reservation reads.
- **Gate C:** Add property creation via the existing RPC after grant hardening is reviewed.
- **Gate D:** Add walk-in booking only after an idempotent command boundary is available.
- **Gate E:** Add privileged check-in/checkout/receptionist/phone commands only after a trusted backend authorization layer and integration tests exist.
- **Gate F:** Revisit payment routing only after the hotel settlement model is approved.

This matrix is a compatibility record, not authorization to mutate the live database or merge/deploy the integration branch.
