# VELLARA Database Foundation Release Specification

**Status:** Proposed release specification  
**Scope:** Shared property foundation, hospitality module, real-estate module, security and release gates  
**Production changes:** None. This document does not authorize or perform production migrations, privilege changes, deployments or PR merges.

## 1. Architecture decision

VELLARA uses one shared property identity and tenant-access foundation with independently enabled vertical modules.

- An organization may enable hospitality, real estate, or both.
- A property is a shared business asset, not a hospitality room or a real-estate listing.
- Hospitality and real-estate workflows remain separate. They may reuse shared identity, media, staff, publication, audit and communication services.
- Backend services are authoritative for consequential operations. AI agents may operate autonomously within configured permissions and business rules, but cannot bypass database constraints or backend authorization.
- Organization isolation is mandatory at every data-access boundary.

This is the architecture baseline unless explicitly changed by the product owner.

## 2. Audited baseline and known gaps

The latest inspected production Supabase project reported:

- 12 recorded migration versions.
- 19 public application tables, with RLS enabled on all 19 at the time of the earlier catalog audit.
- No deployed Supabase Edge Functions.
- No Supabase Storage buckets.
- Supabase Auth leaked-password protection disabled (security-advisor warning).
- A recorded production migration named `20261128181613_restrict_public_subscription_catalog_grants` whose original source SQL was not located in the previously inspected repository branches.
- Default privileges in the `public` schema for both `postgres` and `supabase_admin` that include broad grants to `anon` and `authenticated`. The catalog inspection included table privileges such as INSERT, UPDATE, DELETE and TRUNCATE, sequence privileges and function EXECUTE.

These findings are an audit snapshot, not a substitute for a fresh pre-release inspection. Re-run catalog, migration and advisor checks before preparing executable migrations.

### 2.1 Interpretation

RLS and SQL privileges are separate controls. RLS being enabled does not make broad table privileges desirable. TRUNCATE is not filtered by row-level policies. The current finding is a dangerous default-privilege posture; it does not by itself prove all current rows are readable by anonymous users.

Default privileges are specific to the role that creates an object. Correcting defaults for `postgres` does not correct objects created by `supabase_admin`. Existing-object grants and future-object defaults must be audited separately.

## 3. Canonical domain model

### 3.1 Shared foundation

| Entity | Responsibility | Key rules |
|---|---|---|
| `organizations` | Tenant and commercial boundary | Tenant identity is immutable through browser writes |
| `organization_modules` | Enabled vertical capabilities | Hospitality and real estate independently enabled |
| `properties` | Shared property identity | Belongs to exactly one organization |
| `property_staff_assignments` | Property-scoped staff access | Also requires valid organization membership |
| `property_media` | Media metadata and ownership | Private by default; explicit publication controls public delivery |
| `property_publications` | Public-site state and routing | Separate from internal active/archived status |

The existing property foundation branch introduces organization module, property and property staff assignment concepts. Confirm the exact deployed schema before further migrations are written.

### 3.2 Property identity

A property should carry shared identity and operational defaults, such as:

- `id`, `organization_id`, stable internal identifier;
- name and normalized slug;
- address and geospatial fields where required;
- timezone and currency;
- contact and operational metadata;
- internal lifecycle status;
- created/updated timestamps and actor metadata.

Do not conflate internal property status (active, inactive, archived), public publication status (draft, published, suspended, unpublished), and vertical module status (enabled or disabled for the organization).

Public routing must be unambiguous. Prefer an organization-scoped public slug combined with a property slug, or another globally unique route key. A property slug alone must not be assumed globally unique.

### 3.3 Hospitality module

Keep the existing `reservations` table as the reservation header during migration. Do not create a duplicate reservation-header entity.

| Entity | Responsibility |
|---|---|
| `room_types` | Room category, capacity and sellable configuration |
| `rooms` | Physical room identity and operational status |
| `availability_blocks` | Maintenance, owner blocks and other unavailable periods |
| `inventory_holds` | Temporary, expiring inventory claims |
| `inventory_hold_items` | Room-type quantities and stay dates held |
| `reservation_items` | One or more room-type items and price snapshots |
| `room_allocations` | Physical room assignment to reservation items |

A reservation can contain multiple reservation items. Physical rooms may be allocated later, subject to the operational workflow. A nullable `reservations.room_id` must not become a loophole around inventory controls.

### 3.4 Real-estate module

| Entity | Responsibility |
|---|---|
| `real_estate_listings` | Sale/rent offer, price, description and listing attributes |
| `real_estate_enquiries` | Customer enquiries and lead lifecycle |
| `property_viewings` | Viewing appointments, attendance and outcomes |
| `listing_price_history` | Append-only record of listing price changes |

Do not place all listing-specific attributes on `properties`. The property is the underlying asset; the listing is a commercial offer concerning that asset. A property may have multiple listing episodes over time, subject to business rules.

## 4. Tenant and staff authorization

Every tenant-owned child record must carry or be constrained to the correct organization and parent property. Prefer composite foreign keys where they materially enforce same-tenant relationships.

Authorization must validate both organization membership and, for property-scoped staff, an active assignment to the requested property.

### 4.1 Operation matrix

| Actor | Read | Mutate configuration | Operational commands |
|---|---|---|---|
| Anonymous visitor | Published public data only | None | Public enquiry/viewing request through controlled endpoint |
| Authenticated customer | Own guest/customer records as allowed | Own profile fields only | Customer-facing booking/enquiry commands |
| Organization owner/admin | Authorized organization and property data | Allowed business configuration | Authorized commands through backend |
| Assigned staff | Assigned properties and permitted records | Narrow role-specific fields | Role-scoped operational commands |
| AI receptionist | Context needed for active organization/workflow | No unrestricted schema writes | Validated backend commands under configured authority |
| Backend service | Required server-side data | Controlled | Executes validated domain operations |
| Service recovery actor | Incident and affected workflow context | No silent overwrite | Audited recovery/reconciliation commands |

Critical reservation, payment, tenant identity, audit and entitlement fields should not be generally writable through browser table updates. Prefer command endpoints or narrowly scoped database functions that validate actor, tenant, state transition, idempotency and business rules.

For SECURITY DEFINER functions:
- Set a fixed, safe `search_path`.
- Schema-qualify referenced objects where practical.
- Revoke default execution from PUBLIC/anon/authenticated as appropriate.
- Grant EXECUTE only to intended caller roles.
- Test under real authenticated JWT claims, not only as postgres.

## 5. Default privileges and grants release

Create a dedicated, reviewed migration for default privileges. Do not paste illustrative SQL into production without confirming the migration execution role, object owners, existing grants and required API exposure.

The migration must:

1. Inspect and address defaults for each role that creates objects in `public`, at minimum the audited `postgres` and `supabase_admin` roles.
2. Remove inappropriate default table privileges from `anon` and `authenticated`, especially INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER and MAINTAIN.
3. Remove inappropriate default sequence privileges.
4. Remove default function EXECUTE grants from PUBLIC, anon and authenticated unless explicitly intended.
5. Preserve server-side access deliberately, including service_role where required.
6. Explicitly grant minimum intended privileges for each exposed table, view, sequence and function.
7. Reconcile existing-object grants separately. Default-privilege changes do not retroactively alter existing objects.
8. Verify the migration can run safely under the actual deployment role and does not revoke required migration-owner access.

Supabase Data API exposure must be treated explicitly. New public-schema objects should not be assumed exposed by default. Grant only what the API contract requires.

### 5.1 Required grant verification

For every public table and function, record owner role, object type, effective privileges for anon/authenticated/service_role, RLS status and policies (for tables), whether the object is intentionally API-exposed, and expected grants after migration.

The release test must create a new table, sequence and function under each relevant object-owner role in an isolated database and verify effective grants.

## 6. Migration history reconciliation

Production recorded 12 migration versions at the last audit. The migration named `20261128181613_restrict_public_subscription_catalog_grants` was present in production history but its exact source SQL was not found in inspected branches.

Required process:

1. Retrieve exact source SQL from the originating commit, trusted migration artifact or verified database deployment record.
2. Compare source with live catalog state and intended policy.
3. Add the canonical migration file to the repository without rewriting its historical meaning.
4. If the original cannot be recovered, document the gap and create a new forward-only corrective migration after a fresh state comparison. Do not fabricate missing historical SQL.
5. Update documentation to match actual production migration history.
6. Replay the complete migration chain from an empty isolated Supabase database.
7. Test upgrade from a representative populated legacy fixture.
8. Confirm migration replay and production catalog converge on the same intended schema and grants.

Never edit an already-applied migration to change production history. Use forward-only corrective migrations.

## 7. Hospitality inventory and reservation rules

### 7.1 Separate lifecycles

Keep these state machines separate:

- Reservation lifecycle: inquiry, pending, confirmed, checked_in, checked_out, cancelled, no_show (final allowed transitions must be specified).
- Inventory lifecycle: available, held, allocated, blocked.
- Payment lifecycle: unpaid, pending, verified, failed, refunded.

A reservation's `pending` status alone must not consume inventory. The earlier live trigger that blocks overlapping pending reservations conflicts with the intended explicit-hold model and must be reconciled before enabling the new workflow.

### 7.2 Hold model

Proposed `inventory_holds` fields:
- `id`, `organization_id`, `property_id`;
- `guest_id`, optional `reservation_id`;
- `status`, `expires_at`;
- `idempotency_key`;
- `created_at`, `updated_at`.

Proposed `inventory_hold_items` fields:
- `id`, `hold_id`, `room_type_id`;
- `quantity`, `check_in`, `check_out`;
- immutable quoted rate/price snapshot and currency.

The hold duration is a product decision and is not fixed by this specification. Do not assume the previously discussed 15-minute interval is universally approved.

### 7.3 Atomic availability

The authoritative hold operation must execute transactionally. It must:
- validate tenant, property and hospitality module state;
- validate room type is active and belongs to the property;
- validate date range, occupancy and quantity;
- account for physical room blocks, allocations and all unexpired holds;
- serialize competing requests for the same inventory scope;
- create the hold and its items atomically;
- enforce idempotency;
- return a stable result for retries.

Availability correctness must be based on `expires_at > transaction_timestamp()` (or a carefully chosen consistent transaction-time rule), not whether a cleanup job has run. Expired holds must stop blocking inventory immediately.

For the last available room, two concurrent hold attempts must never both succeed. Use an appropriate lock strategy and/or normalized inventory ledger with transaction-safe constraints. Document the chosen strategy and test under concurrent sessions.

### 7.4 Reservation confirmation

Payment verification and reservation confirmation are distinct operations. A reservation must not be marked paid or confirmed merely because a customer says they paid, a provider request timed out, a screenshot was uploaded, a webhook signature is invalid, or a payment lookup is unavailable.

Only an authoritative verified payment result or a separately approved, auditable alternative verification process may advance payment state. Confirmation and inventory allocation must be atomic or recoverably idempotent.

## 8. Property and module lifecycle

- Disabling hospitality must not delete room or reservation history.
- Disabling real estate must not delete listings or enquiry history.
- Module disablement must be guarded when active operations depend on it.
- Property archival must be blocked or explicitly staged when active holds, future confirmed reservations, active viewings or unresolved transactions exist.
- Room-type deactivation must be guarded while active rooms or future reservations depend on it.
- Reservation creation must verify the selected room type is active at transaction time, not only when a room was originally created.
- All lifecycle operations must be audited and idempotent.

## 9. Media and public publication

Use a private Storage bucket for property assets. A proposed object key is:

`{organization_id}/{property_id}/{media_category}/{object_id}`

The `property_media` metadata record should include organization/property IDs, bucket and object path, MIME type, byte size and checksum where practical, media category and processing status, uploader identity, visibility classification, and timestamps.

Public delivery must be an explicit decision. Use a controlled resolver or signed/derived public delivery mechanism. Never infer all media is public because a property has a mini-site.

The publication resolver must verify:
1. organization eligibility and module enablement;
2. property internal status;
3. explicit publication status;
4. required vertical content completeness;
5. media visibility and processing status;
6. unambiguous route resolution.

## 10. Service recovery and audit model

VELLARA's Service Recovery and Audit System must support Full Autonomous Mode and service-aware Partial Control Mode.

Proposed entities:
- `service_incidents`
- `service_health_events`
- `service_recovery_actions`
- `service_reconciliation_events`

Record incident ID, organization, affected service/workflows, severity, detected time, prior/current health state, Partial Control activation, recovery time, actor, action, reason, evidence/external reference, backend validation result, outcome and final reconciliation.

Records are append-only. A correction is a new event, not a silent update. Owner assistance may support an affected operation but cannot bypass backend safeguards or fabricate payment verification. Unaffected channels and workflows should continue operating during a partial outage.

## 11. Shared provider event and payment infrastructure

Do not confuse the existing subscription billing provider event inbox with a generic customer-operation event inbox. The prior audit found no generic `provider_event_inbox` table.

A generic event intake should support provider, event ID, event type, received timestamp, signature validation result, payload hash, safe payload storage/reference, processing state, retry count, idempotency and reconciliation. Sensitive provider payloads require controlled access and retention.

Customer payment attempts must be separate from subscription billing attempts. A customer booking payment ledger should link to reservation and organization, preserve provider references, amount/currency snapshots, status transitions and verification evidence. Webhook processing must be idempotent and must not trust browser redirects as proof of payment.

## 12. Test and release gates

The previous property verification PR reported a successful isolated migration replay and 28 structural pgTAP assertions. That is a useful structural gate, not proof of production authorization or concurrency correctness.

Required additional tests:

| Area | Required evidence |
|---|---|
| Migration replay | Full replay from empty isolated Supabase |
| Legacy upgrade | Populated legacy fixtures migrate without data loss or ambiguous mapping |
| RLS | Real JWT contexts for owner, admin, assigned staff, unassigned staff, customer and anon |
| Tenant isolation | Cross-tenant read/write attempts fail |
| Role escalation | Browser cannot alter role, tenant identity or immutable audit fields |
| Module independence | Hospitality and real estate can be enabled/disabled independently |
| Property lifecycle | Archival/disablement guards preserve active dependencies |
| Inventory race | Concurrent last-unit hold attempts produce at most one success |
| Hold expiry | Expired holds no longer affect availability without cleanup |
| Reservation state | Invalid transitions are rejected by authoritative operations |
| Payment | Unverified, duplicate and out-of-order events cannot falsely confirm |
| Media | Private object access is denied; only explicitly public media resolves |
| Publication | Draft/unpublished content is not publicly addressable |
| Default ACL | New objects under each creator role have only intended grants |
| Recovery | Incident and intervention events are append-only and reconcilable |

Release evidence must include test commands, environment, commit SHA, pass/fail summary and known gaps. A passing build is not a browser test; a migration replay is not a production migration; a draft PR is not a merged release.

## 13. Proposed implementation order

1. **Foundation reconciliation:** recover migration source, refresh live catalog snapshot, reconcile current grants and enable leaked-password protection.
2. **Security baseline:** implement and test default-privilege hardening and existing-object grant corrections.
3. **Shared property foundation:** finalize module, property, staff assignment, tenant constraints and legacy backfill.
4. **Hospitality inventory:** implement availability blocks, explicit holds, reservation items, allocations and atomic commands.
5. **Real-estate module:** implement listings, enquiries, viewings and price history.
6. **Media/publication:** private storage, media metadata, publication state and public resolver.
7. **Provider/payment/recovery:** generic provider event intake, customer payment ledger, service health and recovery audit.
8. **AI integration:** expose narrow, typed, idempotent domain commands to the autonomous receptionist.

The property PR stack is dependent and must be merged in ancestry order after inspecting each base/head relationship. Do not merge downstream branches directly to main merely because an individual CI run passes. Keep independent documentation and frontend branches separate from database migration sequencing.

## 14. Definition of done

The shared property foundation is releasable only when:
- migration history and repository sources reconcile;
- default and existing grants match an explicit least-privilege policy;
- tenant and staff authorization passes JWT-backed tests;
- legacy data migration is validated;
- property/module lifecycle guards work;
- hospitality inventory holds are atomic and race-tested;
- real-estate workflows remain isolated from hospitality inventory;
- public publication and private media access are tested;
- migration and test evidence is attached to the release PR;
- production deployment has a reviewed migration plan, backup/rollback strategy and explicit operator authorization.

## 15. Change control

This document records architecture and release requirements. It does not itself apply database changes or approve production deployment. Any executable migration must be reviewed against a fresh production schema snapshot and tested in an isolated environment first.


## 16. Fresh production audit addendum (2026-11-29)

This addendum records a fresh read-only inspection after the initial specification was opened. It supersedes earlier statements where the current catalog differs. No production changes were made.

### 16.1 Migration history and source recovery

The production migration registry still contains exactly 12 versions. The final entry is:

- `20261128181613_restrict_public_subscription_catalog_grants`

A fresh GitHub code search, commit search and branch-name search did not locate the corresponding source. A direct lookup at the conventional `supabase/migrations/...` path on `main` also returned not found. The original SQL remains unrecovered. Do not mark migration history reconciled until its exact source is found in an authoritative artifact or the gap is formally recorded and addressed with a new forward-only migration.

### 16.2 Confirmed default ACLs

The live `pg_default_acl` rows confirm these defaults in schema `public`:

| Object class | Creator role | anon | authenticated | service_role |
|---|---|---|---|---|
| Tables | postgres | ALL TABLE PRIVILEGES | ALL TABLE PRIVILEGES | ALL TABLE PRIVILEGES |
| Sequences | postgres | USAGE, SELECT, UPDATE | USAGE, SELECT, UPDATE | USAGE, SELECT, UPDATE |
| Functions | postgres | EXECUTE | EXECUTE | EXECUTE |
| Tables | supabase_admin | ALL TABLE PRIVILEGES | ALL TABLE PRIVILEGES | ALL TABLE PRIVILEGES |
| Sequences | supabase_admin | USAGE, SELECT, UPDATE | USAGE, SELECT, UPDATE | USAGE, SELECT, UPDATE |
| Functions | supabase_admin | EXECUTE | EXECUTE | EXECUTE |

The inspection session ran as `postgres`. Both creator roles therefore require explicit default-privilege treatment. The intended server-side role access must be preserved deliberately, not assumed.

### 16.3 Existing-object grants and RLS policy observations

All 19 previously inventoried public application tables still have RLS enabled. However, existing object grants remain broader than the desired least-privilege posture:

- `anon` retains broad table privileges on multiple operational tables, including activity events, calls, guests, phone-number channels, receptionist instances/routes, reservations, rooms and subscription entitlements. Most of those tables have no permissive anon policy, so this is not evidence that anonymous row reads currently succeed. It is still unnecessary and risky privilege exposure.
- `authenticated` retains broad table privileges on several operational tables. In particular, guest, reservation and room policies currently permit selected organization roles to insert/update rows. These direct-write paths need a deliberate transition to narrow grants and authoritative commands before revocation.
- `organization_subscriptions` currently has broad authenticated privileges in its table ACL while its visible RLS policy is read-only. The mismatch should be corrected.
- The subscription catalog tables intentionally have read-only grants for `anon` and `authenticated`, with public-read policies. Preserve that contract.
- `call_capacity_reservations` and `subscription_provider_events` have deny-client RLS policies and no anon/authenticated table grants in the inspected ACL.
- Public functions currently have explicit ACLs rather than inheriting the broad default in the displayed rows. `create_organization` is executable by authenticated and service_role; the other listed operational functions are service_role-only. The `rls_auto_enable` function is SECURITY DEFINER and is currently executable by service_role only. Preserve and test these exact intended caller contracts.

The function inventory at audit time was: `create_organization`, `create_receptionist_instance`, `register_verified_phone_number`, `release_call_capacity`, `reserve_call_capacity` and `rls_auto_enable`. All are owned by postgres. The SECURITY DEFINER function has a fixed safe search path per the earlier function review; retain that check in release tests.

### 16.4 Required implementation sequencing update

Do not apply a single broad `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated` as a shortcut. That would break the intended subscription catalog read contract and may disrupt current authenticated Owner Desk reads or profile/configuration operations.

The security implementation must be split into independently testable changes:

1. Reconstruct an explicit per-object privilege matrix from current grants, policies, frontend data access and intended API contracts.
2. Remove unnecessary anon privileges from operational objects, while preserving explicitly public subscription catalog SELECT access.
3. Replace broad authenticated grants with the narrow SELECT/INSERT/UPDATE privileges actually required. For sensitive guest, reservation, payment, tenant and inventory state, migrate writes to validated backend commands before removing direct browser write access.
4. Correct default privileges for both `postgres` and `supabase_admin`, including PUBLIC function EXECUTE defaults. Grant server-side access only where required.
5. Test new table, sequence and function creation under each actual creator role, and test real anon/authenticated JWT behavior.
6. Enable leaked-password protection as a separate Auth configuration change with its own verification record.

### 16.5 Current PR status

The documentation branch remains separate from `main`. At this addendum audit, PR #37 had no submitted reviews or inline review threads, and no workflow runs were returned for its documentation commit. It remains a draft documentation change, not a merged or released implementation.


## 17. Privilege and RLS reconciliation addendum (2026-11-29)

This section records a further read-only catalog inspection. It does not change the production database. The earlier migration-source search still found no exact SQL for `20261128181613_restrict_public_subscription_catalog_grants`.

### 17.1 Default ACLs confirmed again

The live catalog explicitly reports default grants for both `postgres` and `supabase_admin` in `public`:

- Tables: `anon`, `authenticated` and `service_role` receive `arwdDxtm` (all table privileges).
- Sequences: those roles receive `rwU` (SELECT, UPDATE and USAGE).
- Functions: those roles receive EXECUTE.
- The creator role retains owner privileges.

These are default ACLs, not proof that every object currently has those grants. They do mean future objects created by either role inherit an overly broad baseline unless corrected.

### 17.2 Current RLS policy contracts

The live policy inventory shows these important contracts:

| Table | Current authenticated policy | Current write implication |
|---|---|---|
| `activity_events` | Organization-member SELECT | No client write policy |
| `business_profiles` | Member SELECT; owner/manager UPDATE | Profile configuration update is intentionally browser-accessible |
| `calls` | Organization-member SELECT | No client write policy |
| `guests` | Member SELECT; owner/manager/operations INSERT and UPDATE | Direct operational writes are currently allowed |
| `organization_memberships` | Self or owner/manager SELECT | No client mutation policy |
| `organization_phone_numbers` | Member SELECT | No client write policy |
| `organization_subscriptions` | Member SELECT | Read-only policy; broad table grants are inconsistent with policy |
| `organizations` | Member SELECT; owner/manager UPDATE | Only the `name` column has authenticated UPDATE grant |
| `phone_number_channels` | Member SELECT | No client write policy |
| `profiles` | Self SELECT and UPDATE | Profile self-service update is intentionally browser-accessible |
| `receptionist_instances` | Member SELECT | No client write policy |
| `receptionist_number_routes` | Member SELECT | No client write policy |
| `reservations` | Member SELECT; owner/manager/operations INSERT and UPDATE | Direct reservation writes are currently allowed |
| `rooms` | Member SELECT; owner/manager/operations INSERT and UPDATE | Direct room writes are currently allowed |
| `subscription_plan_entitlements` | Public SELECT for listed plans | Preserve read-only public catalog contract |
| `subscription_plans` | Public SELECT for listed plans | Preserve read-only public catalog contract |
| `subscription_prices` | Public SELECT for active/effective prices | Preserve read-only public catalog contract |
| `call_capacity_reservations` | Explicit deny for anon/authenticated | Server-only operation |
| `subscription_provider_events` | Explicit deny for anon/authenticated | Server-only operation |

The policy list contains 19 tables. Every table in the earlier audit was RLS-enabled. A policy is not a grant: both the SQL privilege and the RLS policy must allow an operation for it to succeed.

### 17.3 Important column-level grant findings

- `business_profiles`: authenticated SELECT across business profile fields and UPDATE only on the editable profile columns. This is a deliberate narrow column grant and should be preserved unless the frontend is migrated to a command API.
- `organizations`: authenticated UPDATE is limited to `name`; do not broaden it to tenant identity, creator, status or timestamps.
- `profiles`: authenticated UPDATE is limited to `avatar_path`, `display_name` and `phone_e164`; preserve self-only RLS.
- `organization_subscriptions`: authenticated SELECT excludes provider references and sensitive metadata, but table-level grants and the RLS policy do not express the same intended contract. Remove unnecessary table-level write grants and preserve only intended safe reads.
- Operational tables such as `guests`, `reservations` and `rooms` currently have broad column-level grants in addition to permissive organization-role write policies. Those writes must move behind validated backend operations before client write privileges are removed.
- The subscription catalog's public SELECT grants are intentional. Do not remove them while hardening operational tables.

### 17.4 Proposed staged privilege target

This is the target for implementation planning, not an executable grant script:

1. **Anonymous role:** no direct access to operational tables. Keep SELECT only on the explicitly public subscription catalog objects and only where their public-read RLS policies apply.
2. **Authenticated role:** keep SELECT on tenant-scoped tables where the corresponding membership policy exists; keep narrow self/profile and business-profile configuration updates; keep organization name update only. Do not give authenticated users direct write access to calls, channel state, receptionist routing, subscription entitlements, reservation/payment state or audit events.
3. **Transition-required writes:** guests, reservations and rooms currently allow owner/manager/operations writes. Preserve the current behavior until equivalent authenticated Worker/domain commands exist and are tested. Then remove direct browser INSERT/UPDATE grants and policies in a coordinated release.
4. **Server role:** preserve service-role operations needed by server-side code, but avoid granting it indiscriminately to client-facing roles. Never expose its key in the browser.
5. **Function execution:** preserve the explicit caller contract found in the live catalog. `create_organization` is currently executable by authenticated and service_role; `create_receptionist_instance`, `register_verified_phone_number`, `release_call_capacity`, `reserve_call_capacity` and `rls_auto_enable` are service_role-only. `rls_auto_enable` is SECURITY DEFINER and must remain tightly restricted.

### 17.5 Frontend/API mapping remains a release blocker

The connected GitHub code-search operation returned no indexed matches for common direct Supabase access patterns (`supabase.from`, `createClient`, and relevant table names). Therefore this audit has not established which frontend screens currently issue direct table writes. The repository's relevant feature branches and PR diffs must be inspected directly before changing grants.

Do not infer that no direct frontend writes exist from an empty code-search result. The privilege migration remains blocked until the actual frontend data-access paths are mapped to the intended Worker/API commands and the required reads/configuration writes are covered.

### 17.6 Required next implementation artifact

Before an executable migration is authored, produce a machine-checkable privilege matrix with one row per table, sequence and function, including:

- object owner and creator role;
- current effective privileges for PUBLIC, anon, authenticated and service_role;
- RLS enabled state and policy commands;
- intended Data API exposure;
- frontend/API caller and required operation;
- target privileges and policy;
- migration dependency (whether a Worker command must ship first);
- JWT-backed positive and negative test cases.

Only after this matrix and the frontend/API mapping are reviewed should a forward-only migration be generated and tested in an isolated database.
