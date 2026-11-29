# VELLARA Backend Command and Frontend Integration Contract

**Status:** Draft for cross-owner review. No implementation or production change is authorized by this document.
**Version:** 0.2.0
**Companion to:** BACKEND_API_BUSINESS_SERVICES_MODULE.md and the Database Foundation Release Specification.
**Owners:** Backend/AI, Frontend, Database/Security. Product approval is required for business-state rules.

> This document converts the existing module contract into an actionable command boundary. Route names and payloads below are proposals unless explicitly marked as inspected implementation. The live privilege matrix is a separate machine-readable file in docs/security/live-public-privilege-matrix.json.

## 1. Decisions proposed for approval

1. Keep the existing API prefix **/v1**. The inspected Worker foundation uses /v1, and the frontend VELLARA API client constructs baseUrl + /v1 + route. Do not introduce a parallel /api/v1 namespace.
2. Keep the existing direct JSON success-object convention and error shape { error: { code, message, request_id } }. The existing Worker foundation and frontend API client are already aligned to direct response payloads. Do not silently adopt the alternative success/data/meta envelope from earlier drafts.
3. Generate request IDs on the server. A caller-supplied correlation value may be accepted only as a separately validated trace hint; it must never become trusted identity or authorization context.
4. Use the caller's verified Supabase access token for ordinary Owner Desk database requests so RLS continues to enforce tenant access. Do not use a service-role key for normal user-scoped reads or writes.
5. Keep direct browser reads only where a matching tenant-scoped RLS SELECT policy and narrow SELECT grant exist. Move business mutations to authenticated Worker commands.
6. Do not revoke existing guest, room or reservation browser write permissions until replacement commands are implemented, tested, deployed and the frontend has stopped calling direct writes.
7. Payment, inventory, publication, tenant membership, phone provisioning, routing and audit state are authoritative server-side state. AI and browser clients may request actions but cannot write these states directly.

These are proposed contract decisions. They require Frontend, Backend, Database/Security and Product review before implementation is treated as approved.

## 2. Runtime and trust boundary

### 2.1 Request authentication

- Browser authenticates with Supabase Auth and sends the access token as Authorization: Bearer.
- Worker verifies the token against the configured VELLARA Supabase project. Do not trust a decoded JWT without signature/issuer/audience/expiry verification.
- Derive actor user ID from the verified token only. Never accept user_id, role, owner flag, organization membership, property assignment or payment state from request JSON as proof.
- Resolve active organization membership and property assignment from trusted database state for every tenant-scoped operation.
- Reject suspended/deleted user, membership, organization, property assignment or disabled module according to the relevant operation's policy.
- Do not use user-editable raw_user_meta_data for authorization. Prefer live membership and role records. If app_metadata is used, account for JWT claim staleness and refresh semantics.
- CORS is an origin control, not authentication. Use exact configured browser origins.
- Enforce request-size limits, content-type, schema, enum, date, numeric and string bounds before database work.

### 2.2 Database access modes

**Caller-scoped mode (default):**
- Worker forwards the verified caller access token to Supabase Data API.
- RLS remains active as a second authorization boundary.
- This mode is used for user-visible reads and any command that is intentionally authorized as the caller.

**Trusted server mode (restricted):**
- Reserved for provider webhooks, internal orchestration, reconciliation and commands that cannot safely run as the caller.
- Credentials remain in server-side secret storage, never in browser code or preview build variables.
- Every privileged operation must perform explicit tenant, actor, state and idempotency validation before database mutation.
- Prefer narrowly scoped database functions and dedicated server-only access paths. Do not use service_role as a shortcut around incomplete authorization.
- Record the service identity, originating event/request and resulting state transition in the audit trail.

### 2.3 Tenant and property scope

Every command must resolve organization scope server-side. Property-scoped staff must satisfy both active organization membership and active assignment to the target property. A client-provided organization_id/property_id is only a requested resource scope. The backend must verify that the resource belongs to the authorized organization and that the actor can act on it.

### 2.4 Command RPC security model (initial implementation in PR #38)

The first Owner Desk command slice uses this execution model:

- Public PostgREST command RPCs are SECURITY INVOKER, have a fixed empty search_path and are granted only to authenticated. They remain subject to the caller's table grants and RLS policies.
- The only SECURITY DEFINER helpers are in the private schema: idempotency begin/finish and append-only activity-event insertion. Each has a fixed empty search_path, checks auth.uid(), and validates the relevant organization/property role.
- The private idempotency table has no direct privileges for anon, authenticated or service_role.
- The private schema must remain excluded from Supabase Data API exposed schemas. This configuration was not verified by catalog SQL and remains a release gate.
- No service-role credential is used for browser-facing Owner Desk commands.

This is a draft implementation boundary, not production approval. The pgTAP checks cover function execution ACLs, security mode, search_path and private-table grants. Real JWT role and cross-tenant behavior tests remain required.

## 3. API compatibility contract

### 3.1 Canonical prefix and envelope proposal

Canonical prefix: /v1

Success responses preserve the endpoint's direct JSON object shape. Example:

~~~json
{
  "id": "opaque-id",
  "status": "active"
}
~~~

Errors:

~~~json
{
  "error": {
    "code": "CONFLICT",
    "message": "The requested operation conflicts with the current state.",
    "request_id": "server-generated-id"
  }
}
~~~

Initial stable error codes:
- UNAUTHORIZED
- FORBIDDEN
- VALIDATION_ERROR
- NOT_FOUND
- CONFLICT
- PRECONDITION_FAILED
- IDEMPOTENCY_CONFLICT
- RATE_LIMITED
- PROVIDER_UNAVAILABLE
- UPSTREAM_ERROR
- INVALID_UPSTREAM_RESPONSE
- INTERNAL_ERROR

Do not expose SQL, stack traces, provider secrets, tokens, private customer content or internal infrastructure details. Keep HTTP status and error code semantics stable.

### 3.2 Existing API foundation

The existing API foundation PR documents these routes:
- GET /health: liveness only; no sensitive diagnostics.
- GET /v1/me: verified identity and caller profile.
- GET /v1/organizations: organizations with active memberships for the caller.
- POST /v1/organizations: atomic organization creation through the approved create_organization RPC.

These routes are an existing foundation proposal, not proof of a deployed Worker. Cloudflare inspection found no deployed Worker scripts in the inspected account.

## 4. Frontend data-access map

### 4.1 Reads that may remain direct Supabase reads

The following are candidate direct reads only. Keep them only if the exact columns are granted and matching RLS policies are verified with real JWT tests.

| Frontend area | Tables | Required access |
|---|---|---|
| Identity/workspace | profiles, organizations, organization_memberships, business_profiles | Authenticated, self/member-scoped SELECT; profile and permitted business fields only |
| Dashboard operations | calls, reservations, guests, rooms, activity_events | Authenticated tenant-scoped SELECT |
| Phone and receptionist display | organization_phone_numbers, phone_number_channels, receptionist_instances, receptionist_number_routes | Authenticated tenant-scoped SELECT; sensitive provider secrets excluded |
| Subscription display | organization_subscriptions | Authenticated SELECT on explicitly safe columns only; provider references and sensitive metadata excluded |
| Public pricing | subscription_plans, subscription_prices, subscription_plan_entitlements | SELECT for anon/authenticated only, restricted to listed/effective catalog rows |

The browser must not query private schema objects. Realtime subscriptions, if used, must apply the same tenant and row visibility rules and must not become a second authorization channel.

### 4.2 Mutation inventory and current migration status

The operational frontend source was inspected across its current TypeScript/TSX files. The remaining direct mutation calls are listed below.

| Frontend action | Current caller/path | Current status and required boundary |
|---|---|---|
| Create workspace | AuthGate.tsx calls existing create_organization RPC | Existing atomic RPC foundation; idempotency upgrade remains outstanding |
| Create property | App.tsx calls existing create_property RPC | Existing database command; verify role checks and audit coverage |
| Create guest | App.tsx | Moved to Worker command in PR #38 draft |
| Update guest | No edit form currently wired | Worker route/RPC added in PR #38 draft; UI still pending |
| Create room | App.tsx | Moved to Worker command in PR #38 draft |
| Change room status | App.tsx | Moved to Worker command in PR #38 draft |
| Create reservation | App.tsx | Moved to reservation-enquiry command in PR #38 draft; no room allocation or inventory hold |
| Change reservation status | App.tsx | Moved to restricted Worker transition command in PR #38 draft |
| Update business profile | App.tsx | Moved to Worker command in PR #38 draft |
| Edit property metadata | PropertyWorkspace.tsx direct UPDATE | Still direct; next command slice |
| Create/edit/archive room type | PropertyWorkspace.tsx direct INSERT/UPDATE | Still direct; next command slice |
| Configure phone/channel/receptionist routing | No corresponding mutation found in the inspected frontend source | Future provider-aware backend commands |
| Publish property | No publication mutation found in the inspected operational frontend source | Future authenticated publication command |
| Change payment/entitlement state | No browser-authoritative mutation permitted | Provider-verified server command/reconciliation only |
| Write activity/audit event | No browser-authored authoritative event permitted | Append-only server-side audit writer |

PR #38 does not revoke any browser grants. Direct property and room-type writes remain a release blocker for a future least-privilege cutover. The command migration and frontend cutover must ship before their existing direct write privileges are removed.

A browser-side transition check is a UX aid, not an authorization control. The backend and database must validate the same transition.

## 5. Proposed Owner Desk command catalogue

All organization-scoped routes require an authenticated actor and active membership. All property-scoped routes additionally require property assignment when the role model requires it. Exact JSON schemas and permission names must be registered in OpenAPI/contract tests before implementation.

| ID | Method and route | Purpose | Authorization | Persistence / invariants |
|---|---|---|---|---|
| ID-01 | GET /v1/me | Current profile | Authenticated self | Read own profile only |
| ID-02 | GET /v1/organizations | List workspaces | Authenticated self | Active memberships only |
| ID-03 | POST /v1/organizations | Create workspace | Authenticated | Calls existing atomic create_organization RPC; no client-supplied creator or membership role |
| ID-04 | GET /v1/organizations/{organizationId}/context | Load workspace context | Active member | Verify membership; return only fields required by desk |
| ID-05 | PATCH /v1/organizations/{organizationId}/business-profile | Update approved business profile fields | Owner/manager | Implemented in PR #38 draft; business_type, tenant, billing and audit fields excluded |
| ID-06 | GET /v1/dashboard/summary?organization_id=... | Real dashboard summary | Active member | Derived from persisted data; no fabricated counts |
| GU-01 | POST /v1/organizations/{organizationId}/guests | Create guest | Owner/manager/operations | Implemented in PR #38 draft; source/tenant/actor server-controlled, E.164 phone and idempotency enforced |
| GU-02 | PATCH /v1/organizations/{organizationId}/guests/{guestId} | Edit guest | Owner/manager/operations | Worker route/RPC implemented in PR #38 draft; guest edit UI is not yet wired; allowlisted fields and X-Expected-Updated-At concurrency check |
| RM-01 | POST /v1/organizations/{organizationId}/properties/{propertyId}/rooms | Create physical room | Owner/manager/operations with property assignment | Implemented in PR #38 draft; active hospitality property/module/type required; room starts available |
| RM-02 | PATCH /v1/organizations/{organizationId}/rooms/{roomId} | Edit room metadata | Owner/manager | No direct changes to tenant/property ownership or reservation allocation |
| RM-03 | POST /v1/organizations/{organizationId}/rooms/{roomId}/status | Change operational room status | Owner/manager/operations with property assignment | Implemented in PR #38 draft; allowed transition graph, stale-write check and checked-in guest guard |
| RS-01 | POST /v1/organizations/{organizationId}/properties/{propertyId}/reservation-enquiries | Create reservation enquiry | Owner/manager/operations with property assignment | Implemented in PR #38 draft; inquiry only, room_id remains null, no inventory hold or payment |
| RS-02 | POST /v1/organizations/{organizationId}/reservations/{reservationId}/status | Apply restricted reservation status transition | Owner/manager/operations with property assignment | Implemented in PR #38 draft; expected_updated_at and audit; pending-to-confirmed is intentionally blocked; check-in requires a room and synchronizes room occupancy |
| RS-03 | No separate route in first slice | Cancel an eligible enquiry/pending reservation through RS-02 | Owner/manager/operations with property assignment | Implemented in PR #38 draft only for inquiry/pending; confirmed cancellation waits for an approved cancellation-policy workflow |
| RS-04 | Not implemented | Modify reservation | Pending inventory/price transaction design | Must recheck availability and price atomically; do not expose direct date changes |
| RT-01 | POST /v1/organizations/{organizationId}/properties/{propertyId}/room-types | Create room type | Owner/manager | Validate vertical/module, property ownership, capacity and sellable configuration |
| RT-02 | PATCH /v1/organizations/{organizationId}/room-types/{roomTypeId} | Edit room type | Owner/manager | Guard changes affecting active rooms, holds or future reservations |
| RT-03 | POST /v1/organizations/{organizationId}/room-types/{roomTypeId}/archive | Archive room type | Owner/manager | Reject or stage if active rooms/holds/future reservations depend on it |
| PR-01 | POST /v1/organizations/{organizationId}/properties | Create property | Owner/manager | Shared property identity; organization module must be enabled |
| PR-02 | PATCH /v1/organizations/{organizationId}/properties/{propertyId} | Edit property | Owner/manager | Verify tenant; protect identity and lifecycle invariants |
| PR-03 | POST /v1/owner/properties/{propertyId}/publish | Publish property | Owner/manager with publication permission | Explicit publication checks, vertical completeness, media processing and unambiguous slug |
| PR-04 | POST /v1/owner/properties/{propertyId}/unpublish | Unpublish property | Owner/manager | Preserve internal property data; audit publication state |
| PH-01 | POST /v1/organizations/{organizationId}/phone-numbers/verification | Begin number verification | Owner/manager | Provider verification workflow; no manual verified flag |
| PH-02 | POST /v1/organizations/{organizationId}/phone-numbers/{numberId}/activate | Activate verified number/channel | Owner/manager | Verify provider status, entitlement and number capacity |
| AI-01 | PATCH /v1/organizations/{organizationId}/receptionists/{instanceId} | Update receptionist configuration | Owner/manager or explicitly delegated role | Allowlist fields; protect provider credentials and live routing |
| AI-02 | POST /v1/organizations/{organizationId}/receptionists/{instanceId}/activate | Activate receptionist | Owner/manager | Require valid channel, provider setup, plan entitlement and health checks |
| AU-01 | GET /v1/organizations/{organizationId}/activity | Read activity timeline | Active member with scoped visibility | Read-only; filter sensitive fields |
| AU-02 | POST /v1/internal/audit-events | Internal audit writer | Trusted internal caller only | Not a browser route; append-only and server-generated actor/context |
| SR-01 | POST /v1/organizations/{organizationId}/service-recovery/actions | Record owner recovery action | Authorized owner/staff actor | Append-only, affected workflow, reason, evidence reference and validation result |

The catalogue distinguishes the initial draft implementation in PR #38 from the remaining backlog. PR #38 is not merged or deployed; its routes are not production endpoints until the stacked PR and preview release are approved.

## 6. Public property and booking API contract

These route families are the intended public mini-site interface, not yet implemented by the current Worker command slice. Preserve them under /v1 unless a reviewed contract change says otherwise:

| Method and route | Purpose | Required controls |
|---|---|---|
| GET /v1/public/properties/{organizationSlug}/{propertySlug} | Resolve public property | Published state, enabled module, public media only, unambiguous route |
| POST /v1/public/properties/{organizationSlug}/{propertySlug}/availability | Quote availability | Validate date range, occupancy, room type and current inventory |
| POST /v1/public/properties/{organizationSlug}/{propertySlug}/holds | Create temporary inventory hold | Atomic transaction, expiry, idempotency, tenant and property validation |
| POST /v1/public/holds/{holdId}/payment-attempts | Create payment attempt | Hold valid, price snapshot immutable, provider idempotency |
| POST /v1/owner/properties/{propertyId}/publish | Publish property | Authenticated owner command and publication completeness |
| POST /v1/public/properties/{organizationSlug}/{propertySlug}/enquiries | Create real-estate enquiry | Published listing, spam/rate limit, customer consent and safe contact handling |
| POST /v1/public/properties/{organizationSlug}/{propertySlug}/viewings | Request viewing | Published listing, valid slot, idempotency and notification workflow |

Public endpoints do not imply public access to guest, reservation, payment, media source or organization-internal records.

## 7. Command execution rules

Every mutation command must:
1. Authenticate and derive actor identity.
2. Resolve tenant and property scope from trusted state.
3. Authorize the requested action against current membership, role and assignment.
4. Validate payload schema and business rules.
5. Validate current entity state and expected version where concurrent edits are possible.
6. Require an idempotency key for retryable create/payment/hold/transition/provider commands.
7. Execute persistence changes transactionally or through a database function with equivalent atomicity.
8. Append audit data in the same transaction where feasible, or use an outbox/reconciliation design that cannot silently lose the audit event.
9. Return canonical persisted state, not the caller's submitted state.
10. Return safe error and request ID without leaking internal implementation details.

Idempotency records must be scoped by tenant, actor or trusted provider identity, operation and key. Reusing a key with a different canonical request body must return IDEMPOTENCY_CONFLICT. Retention period and replay semantics require an explicit product/operations decision.

## 8. Domain invariants

### Guests
- organization_id is derived from authorized context and cannot be changed by the caller.
- Guest IDs and audit timestamps are server-controlled.
- Deduplication by normalized phone/email requires a product-approved policy; do not silently merge customer identities.

### Rooms and room types
- Room, room type and property must belong to the same organization/property boundary.
- Room type must be active when a room is created and when a reservation/hold is created.
- Room operational status is distinct from reservation and inventory status.
- A room cannot be marked available while a blocking reservation, maintenance block or allocation makes it unavailable.

### Reservations and inventory
- Reservation status, inventory status and payment status are separate state machines.
- A pending reservation must not consume inventory merely because its status is pending; inventory is held by a valid unexpired hold or allocation.
- The live reservation trigger currently blocks overlapping pending, confirmed and checked_in reservations when a physical room_id is assigned. This conflicts with the intended explicit hold model and must be reconciled before the hold workflow is released.
- Nullable reservations.room_id must not bypass inventory checks.
- Multi-room reservations require reservation items and explicit physical room allocations when allocation occurs.
- Availability/hold creation must serialize competing claims for the same inventory scope. Two concurrent requests for the final unit cannot both succeed.
- Hold expiry is determined by expires_at in the authoritative transaction, not by a cleanup job. Hold duration remains a product decision; do not hardcode a historical 15-minute suggestion.
- A payment timeout, customer screenshot, unverified webhook or provider outage is not proof of payment. Never mark a reservation paid/confirmed without authoritative verification or a separately approved, auditable alternative.

### Property and publication
- Internal property active/inactive/archived state is distinct from publication draft/published/unpublished/suspended state.
- Property slug alone is not assumed globally unique. Resolver must include organization scope or globally unique route.
- Module disablement/property archival must be guarded while active holds, future confirmed reservations, unresolved payments, enquiries or viewings depend on the property.

### Phone numbers and AI receptionist
- A phone number is not active merely because a row exists. Verify provider ownership/connection state, channel readiness, plan entitlement and quota.
- Number count is enforced server-side per subscription entitlement.
- AI may propose or invoke only documented commands. Backend revalidates all tool calls and permissions; model output is untrusted input.
- Provider secrets never reach the browser or ordinary logs.

### Service recovery and audit
- Full Autonomous Mode is the normal healthy state.
- Partial Control is service-aware. Unaffected channels/workflows continue while degraded workflows are isolated.
- Owner assistance cannot bypass payment, inventory, tenant or identity safeguards.
- Service Recovery and Audit records are append-only. Corrections and reconciliation are new events, not silent updates.

## 9. Current live database access policy target

The separate live privilege matrix is authoritative for the exact inspected effective grants. Target policy principles:

- anon: no direct access to operational tenant tables. Only explicitly approved public catalog SELECT and any separately approved public resolver interface.
- authenticated: narrow tenant-scoped SELECT on approved read models; no general INSERT/UPDATE/DELETE/TRUNCATE on operational tables.
- profiles: self-scoped SELECT; UPDATE only approved profile columns.
- organizations: member SELECT; narrow organization-name UPDATE only if that remains a direct browser capability. Other changes via commands.
- business_profiles: member SELECT; owner/manager UPDATE only on approved editable columns. Prefer Worker command if business profile mutation is moved.
- organization_memberships: self/admin-scoped SELECT; membership writes only through controlled invite/accept/revoke commands.
- guests, rooms, reservations: retain direct writes temporarily only until equivalent backend commands ship and pass tests; then remove browser write grants and policies in a coordinated release.
- calls, activity_events, phone_number_channels, organization_phone_numbers, receptionist_instances, receptionist_number_routes: tenant-scoped SELECT only; writes through trusted backend/provider commands.
- organization_subscriptions: safe-column member SELECT only; all writes server-only.
- subscription_plans, subscription_prices, subscription_plan_entitlements: SELECT only for listed/effective public catalog records.
- call_capacity_reservations and subscription_provider_events: client roles have no direct privileges; trusted server operations only.
- service_role remains server-only. Never expose it in frontend build variables, browser source or client-visible logs.
- Every public table must keep RLS enabled. FORCE ROW LEVEL SECURITY is not a substitute for owner/role design; assess each object owner and server path explicitly.
- Data API exposure configuration is not proven by this SQL catalog export. Verify Supabase Dashboard Data API exposed schemas and role settings separately before release.

Do not apply this target matrix as a blanket REVOKE script. Existing column-level grants, RPC callers, trigger ownership, function SECURITY DEFINER behavior and current frontend operations must be reconciled per object.

## 10. Migration and rollout sequence

1. Freeze the audited baseline: record current main/branch commits, all object owners, effective grants, RLS policies, function ACLs, default ACLs and Data API exposure.
2. Reconcile the 12th production migration source, version 20261128181613, before producing a canonical migration chain. Do not invent its historical SQL.
3. Complete frontend query/write inventory from the actual release branch and map each call to either direct read or backend command.
4. Implement backend commands and tests while current guest/room/reservation write path remains available.
5. Integrate frontend command client and remove direct writes in the same release train.
6. Add and test narrow database grants/policies and default ACL hardening for both postgres and supabase_admin.
7. Replay all migrations from empty DB and upgrade a populated legacy fixture.
8. Test JWT-authenticated RLS, cross-tenant attempts, role boundaries, direct Data API writes, RPC EXECUTE, default ACLs, idempotency, concurrent booking, hold expiry, payment verification and audit append-only behavior.
9. Deploy Worker and frontend to preview; verify CORS, secrets, routes, auth, error contracts, logs and traces.
10. Obtain explicit production release approval, execute the reviewed migration sequence with rollback/forward-recovery plan, then deploy and run smoke tests.

Rollback must account for application/schema compatibility. Prefer forward corrective migrations for schema/data changes; do not promise that a destructive privilege migration can be rolled back by simply restoring broad grants.

## 11. Required acceptance tests

### Identity and tenant isolation
- Missing, malformed, expired, wrong-issuer and revoked/invalid tokens.
- User with no workspace, one workspace and multiple workspaces.
- Cross-tenant organization, guest, room, reservation, property and media IDs.
- Suspended membership, disabled module and removed property assignment.
- Caller-supplied user_id, organization_id, role and created_by tampering.

### Command correctness
- Invalid payload, invalid state transition, stale expected version and duplicate idempotency key.
- Retry after timeout with same body and same key.
- Same key with different body.
- Concurrent room-status and reservation transition attempts.
- Audit event is present for every successful mutation and cannot be silently rewritten.

### Inventory and payment
- Final-unit concurrent hold race.
- Expired hold stops blocking immediately without cleanup.
- Room blocks, room allocations, multi-room requests and null room_id.
- Payment provider timeout, invalid webhook signature, duplicate webhook, out-of-order event and payment lookup unavailable.
- No false paid/confirmed state when verification is unavailable.

### Database security
- RLS enabled for every exposed table.
- Effective privileges for anon/authenticated/service_role match matrix.
- No client TRUNCATE/DELETE/INSERT/UPDATE on protected operational tables after migration.
- Column-level grants tested independently from table-level grants.
- Function EXECUTE and schema USAGE tested for real roles; SECURITY DEFINER functions reviewed individually.
- New table/sequence/function created under postgres and supabase_admin inherits only approved default privileges.
- Data API exposure is explicitly reviewed.
- Test as actual JWT roles, not only postgres or service_role.

### Frontend
- No direct mutation remains for protected domain commands.
- Loading, empty, conflict, retry, offline and permission-denied states are visible.
- UI does not claim success before canonical backend response.
- Preview and production use correct API base URL and exact origin allowlist.

## 12. Open decisions requiring named approval

| Decision | Proposed default | Required approvers |
|---|---|---|
| API prefix | Keep /v1 | Frontend + Backend |
| Success/error envelope | Preserve direct success object and current error object | Frontend + Backend |
| Business profile update path | Worker command for auditable field validation | Frontend + Backend + Database |
| Guest deduplication | No automatic merge until identity policy is approved | Product + Backend |
| Reservation transition graph | Explicit transition table by status and actor | Product + Backend + Database |
| Inventory hold duration | Unset until product decision | Product |
| Inventory locking strategy | Transactional locking/constraint design proven by concurrency tests | Backend + Database |
| Staff property assignment | Required in addition to organization membership for scoped staff | Product + Database |
| Payment alternative verification | Only preapproved auditable method | Product + Finance/Operations |
| Data API exposed schemas | Explicitly enumerate and verify | Database/Security |
| Default privilege owner roles | postgres and supabase_admin at minimum, plus any discovered object creators | Database/Security |
| Audit retention and access | Define before production use | Product + Security |

## 13. Approval record

| Area | Reviewer | Decision | Date |
|---|---|---|---|
| Frontend integration | Pending | Pending | Pending |
| Backend/API | Pending | Pending | Pending |
| Database/Security | Pending | Pending | Pending |
| Product/business rules | Pending | Pending | Pending |

**Release status:** Draft only. No code implementation, migration, grant change, storage change, deployment or merge is authorized by this document.


## 9.1 Additional live ACL findings: column grants, PUBLIC and schema usage

A second catalog pass was performed after the initial table-level export. It materially changes how the grant risk must be described:

- PostgreSQL pseudo-role PUBLIC has no effective table-level privileges on any of the 19 public tables.
- No explicit PUBLIC column privileges were found on those tables.
- PUBLIC EXECUTE is effective on private.set_updated_at. The function is not SECURITY DEFINER and is trigger-oriented, but the inherited execute privilege should be explicitly reviewed.
- Schema USAGE: anon, authenticated and service_role have USAGE on public. Only authenticated has USAGE on private; anon and service_role do not.
- All 19 public tables have RLS enabled and relforcerowsecurity=false.
- No sequences were found in public.
- The Supabase Data API exposed-schema configuration was not available from the SQL catalog and remains unverified.

### Column-level grant findings

The following column-level INSERT/UPDATE grants are present for anon and/or authenticated even where the role has no matching RLS write policy. These grants do not override RLS today, but they create an unnecessarily broad privilege surface and can become active if a permissive policy is later introduced.

| Table | anon column INSERT/UPDATE | authenticated column INSERT/UPDATE | Current RLS write policy |
|---|---|---|---|
| activity_events | All listed columns | All listed columns | None |
| calls | All listed columns | All listed columns | None |
| guests | All listed columns | All listed columns | Owner/manager/operations INSERT and UPDATE |
| organization_phone_numbers | All listed columns | All listed columns | None |
| organization_subscriptions | Most/all columns including provider references and billing state | Most/all columns including provider references and billing state | None |
| phone_number_channels | All listed columns | All listed columns | None |
| receptionist_instances | All listed columns | All listed columns | None |
| receptionist_number_routes | All listed columns | All listed columns | None |
| reservations | All listed columns including status, room, amount and dates | All listed columns including status, room, amount and dates | Owner/manager/operations INSERT and UPDATE |
| rooms | All listed columns including status and nightly rate | All listed columns including status and nightly rate | Owner/manager/operations INSERT and UPDATE |
| subscription_plan_entitlements | All listed entitlement columns | All listed entitlement columns | None |

Additional narrow authenticated UPDATE column grants:
- business_profiles: address_line_1, address_line_2, city, contact_email, contact_phone_e164, country_code, currency, description, display_name, legal_name, postal_code, region, timezone, website_url.
- organizations: name only.
- profiles: avatar_path, display_name, phone_e164.

The exact column lists and per-role SELECT columns are recorded in the JSON matrix. In particular:
- authenticated SELECT on organization_subscriptions is column-limited and excludes billing_provider, metadata, price_id and provider references.
- anon currently has column-level SELECT grants on all organization_subscriptions columns, including provider_customer_ref and provider_subscription_ref, although there is no anon SELECT policy.
- anon/authenticated have SELECT grants on subscription_prices.provider_price_ref. Product/security owners should confirm whether that provider reference is intended to be public.
- subscription_plan_entitlements has column-level write grants for anon/authenticated despite having only a SELECT policy.

### Interpretation and cutover guard

RLS currently denies operations for roles without a matching policy, so these grants alone do not prove anonymous rows are readable or writable. However, table and column privileges should be least-privilege even when RLS is currently restrictive. TRUNCATE remains especially important because it is not filtered by RLS.

Do not issue a blanket REVOKE based on this table. First:
1. Map every current frontend and server caller.
2. Preserve the narrow approved profile/business-profile/organization column contracts if those direct writes remain.
3. Move guests, rooms and reservations to backend commands and remove their direct browser writes in the same coordinated release.
4. Remove anon access to operational columns and remove latent authenticated writes from read-only operational tables.
5. Review subscription and provider-reference column exposure.
6. Preserve exact RPC and trigger dependencies, including the private SECURITY DEFINER membership helpers.
7. Re-run effective table, column, function, schema and default-ACL checks under the actual migration execution roles.

### JWT test status

No real JWT/RLS test suite was run as part of this documentation-only audit. The matrix records the required JWT cases as NOT RUN. Static policy inspection is not a substitute for testing owner, manager, operations, ordinary member, anonymous and cross-tenant identities against the Data API.
