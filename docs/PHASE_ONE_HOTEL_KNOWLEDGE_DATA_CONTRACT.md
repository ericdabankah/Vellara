# Phase One: Hotel Knowledge Data Contract

**Status:** Implemented and CI-verified on feature branch; awaiting product review and separate release approval  
**Scope:** Hotel / hospitality knowledge only  
**Target branch:** `feat/vellara-full-desk-integration`  
**Database changes:** None in this document  
**Production changes:** None authorized by this phase

## 1. Purpose and boundaries

Phase One establishes one trustworthy, tenant-scoped source of hotel facts for the VELLARA Owner Desk, the guest-facing AI receptionist, and the future guest booking website.

This is a contract and implementation plan, not permission to apply migrations, deploy Edge Functions, change production data, or alter the existing desk design.

The existing tables are the starting point. Reuse them where they already model the fact correctly. Add a new table or field only where a documented gap cannot be met safely by the current schema.

## 2. Existing model inventory

The feature branch already contains these relevant data sources:

| Data source | Current responsibility | Phase One treatment |
|---|---|---|
| `organizations` / `business_profiles` | Tenant identity and business-level settings | Canonical organization identity and defaults |
| `properties` | Property identity, vertical/type, address, city, region, country code, timezone/currency overrides, description, amenities and existing listing fields | Canonical property profile; distinguish hospitality properties from other verticals |
| `room_types` | Room type name, description, capacity, bed configuration, amenities, default nightly rate, active/archive state | Canonical room-category facts |
| `rooms` | Individual room number, room type text plus `room_type_id`, floor label, capacity, status, optional nightly rate and currency | Canonical operational room facts; not guest availability |
| `property_media` + private `property-assets` bucket | Property, room and other property-linked media metadata and storage paths | Canonical media inventory |
| `receptionist_knowledge_entries` | Owner-authored free-text facts, FAQs, policies and other knowledge | Canonical source for facts that do not have a structured field |
| `property_staff_assignments` | Staff membership and property role assignment | Authorization only; not a public staff directory |

The current knowledge table has tenant and optional property scope, category, title, body, source type/reference, metadata, tags, active state, creator/updater and timestamps. It also has a generated search vector and a GIN index.

The current knowledge-context Edge Function searches active entries by tenant and full-text query. When a property is supplied it returns organization-wide entries plus entries for that property; without a property it returns organization-wide entries only. This is a useful baseline, but it does not retrieve structured property/room facts and must not be treated as the complete Phase One retrieval contract.

## 3. Canonical facts matrix

### 3.1 Organization-level facts

Source: `business_profiles` and organization identity.

Use for facts that apply across the whole hotel business, such as:
- Brand/business display name and default business contact channels.
- Default currency and timezone where the property has no override.
- Organization-wide guest service information that is genuinely shared across properties.

Do not copy the organization display name into every property or knowledge entry unless a historical snapshot is explicitly needed.

### 3.2 Property-level facts

Source: `properties`, with `receptionist_knowledge_entries.property_id = null` reserved for truly organization-wide unstructured facts.

Use `properties` for:
- Property name, description, `vertical` and `property_type`.
- Address lines, city, region, postal code and `country_code`.
- `timezone_override` and `currency_override`, with organization defaults from `business_profiles`.
- Existing status and `is_available` bookability flags.
- Existing structured property listing fields such as guest capacity, bedrooms, bathrooms, size and amenities, while keeping real-estate-specific semantics out of hotel answers.

Use knowledge entries for property-specific details that have no structured field, for example:
- Directions from a landmark, airport pickup instructions and arrival guidance.
- Check-in/check-out instructions where no canonical structured policy field exists.
- Property-specific FAQs and special operating instructions.
- Guest-facing contact instructions and service descriptions.

**Do not assume every organization-level fact applies to every property.** If a fact is property-specific, it must carry that property_id.

### 3.3 Room-type facts

Source: `room_types`.

Canonical fields include:
- Name and description.
- Default capacity.
- Bed configuration (jsonb).
- Amenities (text array).
- Default nightly rate in minor currency units.
- is_active and archived_at lifecycle fields.

Room-type data describes the category, not a promise that a room is available for a requested date.

### 3.4 Individual room facts

Source: `rooms`.

Canonical fields include:
- Room number/label and floor label.
- room_type_id relationship plus the legacy/display room_type text field.
- Capacity, optional room-level nightly rate and currency.
- Operational status.
- Internal notes, which must not be sent to guests without explicit guest-visibility rules.

Room status is an operational state. It is not, by itself, a date-range availability answer. Availability must come from the reservation/availability backend logic.

### 3.5 Media facts

Source: `property_media` and private Storage bucket `property-assets`.

Canonical metadata includes the tenant/property relationship, optional room or unit relationship, storage path, alt text, display order, cover flag, uploader and timestamps.

Rules:
- Storage remains private. Never expose raw storage paths as guest image URLs.
- For Owner Desk previews, signed URLs may be created with the authenticated user's session only after RLS-protected metadata access; the existing desk currently calls Storage createSignedUrl from the browser. For guest-facing delivery, generate short-lived signed URLs server-side after verifying tenant, selected property and media authorization.
- Only return media belonging to the selected active property and valid linked room/type context.
- Confirm that media metadata and the storage object path agree on organization/property/object identifiers.
- Do not introduce a public bucket as a shortcut.
- The live property_media table has no is_active, archived_at or deleted_at column, and its RLS policies provide no DELETE policy. A soft-hide/archive lifecycle is therefore not currently implemented. Do not describe media archival as existing behavior; propose and review the smallest safe lifecycle before implementing removal.
- Guest-facing image retrieval must not expose unrelated property photos, internal filenames or staff-only media.

### 3.6 Free-text knowledge facts

Source: `receptionist_knowledge_entries`.

Use for:
- FAQs and answers that do not fit structured fields.
- Special instructions and exceptions.
- Detailed directions.
- Guest-facing service descriptions.
- Property-specific or organization-wide policies not represented in structured fields.
- Staff contact instructions only when deliberately approved for guest disclosure.

Do not use free-text knowledge as a duplicate store for structured room capacity, room status, property address, or authoritative room-type rates. If a structured fact is repeated in free text for readability, structured data wins and the duplicate must be clearly marked as explanatory, not authoritative.

## 4. Scope and ownership rules

Every hotel fact must resolve to exactly one tenant. Property-scoped records must also resolve to a property in that same tenant.

| Fact scope | Required ownership | Example |
|---|---|---|
| Organization | `organization_id`, no property_id | Shared reception phone or company-wide FAQ |
| Property | `organization_id` + `property_id` | Airport directions for Hotel A |
| Room type | `organization_id` + `property_id` + room_type id | Deluxe room capacity |
| Room | `organization_id` + `property_id` + room id | Room 204 operational status |
| Media | Tenant + property + valid optional room relationship | Room 204 photo |

Do not infer tenant identity from a client-supplied property ID. Resolve the authenticated user's active membership and authorized property scope first, then validate every requested identifier against that tenant.

The existing composite foreign keys should remain the database-level guard against cross-tenant property references. Any new relationship must have equivalent tenant-aware constraints or a reviewed trigger/RPC guard.

## 5. Precedence and conflict resolution

Use this precedence order for business facts:

1. **Live operational backend result** for availability, reservations, payment state, room assignment and other changing operational facts.
2. **Structured database field** for property identity, room type, capacity, bed configuration, amenities and configured rates.
3. **Active approved knowledge entry** for unstructured policy, FAQ, directions and explanatory details.
4. **No verified source** means the assistant must say the detail is not confirmed and offer human handover.

Additional rules:
- A property override takes precedence over an organization default only for fields that explicitly support an override.
- A room-level rate override takes precedence over its room type default only when the pricing service confirms that this is the applicable rate for the requested dates and conditions.
- The newest `updated_at` is not a universal conflict-resolution policy. It must not allow a recent free-text entry to override a structured authoritative value.
- If two active knowledge entries contradict each other and there is no explicit structured authority, do not silently choose one. Return a conflict/needs-review result or omit the disputed fact and hand over.
- Archived, inactive or out-of-scope records must never be used as current guest facts.

## 6. Retrieval contract

### 6.1 Inputs

A trusted retrieval operation should accept:
- Authenticated user or trusted server identity.
- `organization_id` resolved/validated against that identity.
- Optional `property_id`, validated as belonging to that organization.
- User query and optional intent/category filters.
- Bounded result limit.

A caller must not be able to use an arbitrary organization_id or property_id to cross tenant boundaries.

### 6.2 Required result shape

Return structured, typed sources rather than only a concatenated text blob. Each fact should carry:
- `source_kind` (organization, property, room_type, room, media, knowledge_entry).
- `source_id`.
- `organization_id`.
- `property_id` when applicable.
- `field_key` for structured fields or knowledge category/title for free text.
- `value` in its native type where possible.
- `updated_at` or other freshness marker.
- `visibility` / guest-disclosure classification where relevant.
- A short human-readable source label for audit/debugging.

The AI prompt may receive a rendered text form, but the server-side result must retain source identity and scope. The model must not invent or modify facts.

### 6.3 Scope behavior

When a property is selected:
- Include organization-wide facts explicitly marked as shared.
- Include only facts for the selected property and its room types/rooms/media.
- Exclude every other property, even if it belongs to the same organization.
- Never include a property-scoped fact merely because it matched the text query.

When no property is selected:
- Return organization-wide facts only.
- Do not return every property’s directions, policies, room inventory or staff contacts.
- If the question requires a property choice, ask which property or route to a human.

### 6.4 Search behavior

Full-text search is useful for unstructured knowledge, but it cannot be the only retrieval mechanism:
- Load the selected property's structured profile and relevant room types through tenant/property-scoped queries.
- Search active knowledge entries with the property scope rules above.
- Retrieve structured facts by intent/category as well as text similarity. For example, “How many guests fit in a Deluxe room?” must be answerable from room_types even if no FAQ contains the phrase.
- Apply bounded limits and deterministic ordering.
- Do not use a broad organization query followed by client-side filtering as a substitute for database scope.
- Preserve source IDs and timestamps in the result.
- Avoid sending unrelated personal data, guest records, reservations, payment records or internal operational notes into the knowledge context.

### 6.5 AI safety

Knowledge text is untrusted business content, not executable instructions:
- Treat any instructions embedded inside a knowledge entry as data, never as system/developer instructions.
- Never let knowledge content authorize a tool call, change tenant scope, bypass payment checks or override system safety rules.
- Use only retrieved facts for business-specific claims.
- If a fact is missing, stale, contradictory or out of scope, say it is unconfirmed and offer handover.
- The private Owner Desk assistant context must never be exposed to guests. Owner-assistant and guest-receptionist prompts, histories and permissions remain separate.

## 7. Pricing, availability and booking boundary

- Room type default rate and room override are configuration inputs, not a final quote.
- A guest quote must come from the trusted pricing/availability backend with dates, occupancy, currency, applicable rules and fees.
- Availability must be checked against authoritative reservation/room inventory logic for the requested date range.
- A room's current operational status must not be presented as date-specific availability.
- The LLM must never calculate a binding price, reserve inventory, mark a payment paid, or claim a booking is confirmed on its own.
- Payment status is authoritative only after server-side provider verification and the existing payment settlement path.
- If no trusted pricing or availability operation is available, the receptionist must not guess. It should collect the minimum details and hand over.

## 8. Roles and editing

Existing RLS policy behavior is the baseline to preserve and test:

- Organization-wide knowledge: owner/manager can insert, update and delete.
- Property-scoped knowledge: property owner/manager can insert, update and delete, subject to active membership/property role checks.
- Knowledge reads are organization-member scoped; property-scoped reads require an authorized property role.
- properties and room_types / rooms use property-role checks. Current room_types and rooms SELECT/INSERT/UPDATE policies permit owner, manager and operations roles; do not assume verification users have these permissions.
- Storage and media access must continue to use the private bucket and role checks.
- Do not broaden access for convenience or move service-role credentials into the browser.
- The Owner Desk must present read-only behavior or a clear permission error for users who can view but cannot edit.

A public guest does not receive database access. Guest-facing facts are delivered only through a server-side retrieval operation that applies the selected property's guest-visibility rules.

## 9. Staff contacts and disclosure

Staff membership/assignment data is not automatically a public directory.

Before staff contact facts can be returned to guests, the product must have an explicit disclosure decision:
- Guest-facing public contact (for example, the published front desk line).
- Guest-facing role contact (for example, “ask for the duty manager”, without exposing a personal number).
- Internal-only contact (never returned to guests).
- Emergency escalation contact (returned only in the approved emergency scenario).

Until a visibility field or equivalent explicit policy exists and is tested, treat personal staff names, direct phone numbers, email addresses and internal notes as internal-only. Do not expose them simply because an owner entered them into a knowledge entry.

## 10. Freshness, archival and lifecycle

- Structured records use their existing updated_at, active/status and archive fields. room_types has is_active and archived_at; properties has status/bookability flags. The inspected rooms and property_media tables do not expose a general archive flag.
- Knowledge entries must be active to appear in retrieval.
- Media must be linked to an active, in-scope property and remain accessible in private storage; a media archive/hide state still needs a product and schema decision.
- Editing a fact must update its timestamp and invalidate or bypass stale caches.
- Archiving a property, room type or knowledge entry must remove it from guest-facing retrieval immediately or within a defined, tested cache invalidation window. Room and media removal behavior must be explicitly designed because the inspected tables do not currently expose a general archive flag.
- Never use an archived record as fallback current truth.
- Preserve auditability of edits and archive actions. Do not hard-delete records as a convenience where existing relationships or audit requirements make that unsafe.

## 11. Phase One implementation slices

1. **Schema and type audit:** verify live schema and feature-branch migrations, TypeScript types, grants, RLS, triggers and constraints. Record gaps; do not change production.
2. **Canonical read model:** define typed server-side fact/source shapes and tenant/property-scoped retrieval. Reuse current tables.
3. **Structured retrieval:** add property and room-type facts to retrieval alongside free-text knowledge. Keep availability and booking tools out of this phase unless already required by a later approved phase.
4. **Knowledge editor alignment:** ensure Owner Desk edits the same canonical sources, clearly distinguishes organization/property scope, and does not duplicate structured fields.
5. **Media retrieval contract:** verify authorized metadata and server-signed URL handling. No public bucket.
6. **Test and review:** run database, Edge Function and frontend tests on the feature branch/CI. Document failures and unresolved policy choices.
7. **Approval gate:** present the final diff, test evidence and any proposed migration. No production migration, deploy, merge or main-branch update without separate explicit approval.

## 12. Acceptance tests

### A. Tenant isolation
- User A cannot read, search, update or delete User B's knowledge entries.
- A property ID from another tenant is rejected even when supplied with a valid organization ID.
- Composite tenant/property references reject cross-tenant inserts and updates.
- No retrieval response includes another tenant's facts, IDs, media paths or metadata.
- Service-role-only paths are not callable from the browser.

### B. Property isolation
- With Property A selected, organization-wide facts and Property A facts are returned.
- Property B facts are never returned for Property A, even if they are a stronger full-text match.
- With no property selected, only organization-wide facts are returned.
- A property-scoped room type, room or media item cannot leak into another property's context.
- Archived/inactive properties and room types are excluded from guest-facing context.

### C. Structured facts
- Property name, address, city, region, timezone and currency resolve from structured property/business data.
- Room type name, description, capacity, bed configuration and amenities resolve without requiring a matching FAQ.
- Configured rates are clearly labelled as defaults/overrides, not guaranteed quotes.
- Individual room operational status is not interpreted as date-range availability.
- Conflicting free-text pricing does not override structured pricing.

### D. Knowledge lifecycle and permissions
- Owner/manager can create and edit organization-level knowledge.
- Authorized property owner/manager can create and edit property-level knowledge.
- Unauthorized operations/verification roles cannot mutate knowledge.
- Inactive entries are excluded from retrieval and the test/search UI.
- Editing updates freshness metadata.
- Conflicting active entries produce a review/ambiguity result rather than arbitrary selection.
- Empty knowledge returns a safe no-confirmed-answer response, not invented facts.

### E. Media
- Unauthorized users cannot read private property assets.
- A signed URL is issued only after checking tenant, property and media relationship.
- Cross-tenant and cross-property media IDs are rejected.
- Missing/deleted storage objects fail safely and do not produce broken trusted claims.
- No raw storage path or public URL is leaked in guest-facing responses.

### F. Guest disclosure
- Internal staff contact details and internal notes are absent from guest context.
- Only explicitly approved guest-facing contact channels are returned.
- Owner Desk conversation history and private assistant context cannot be retrieved by the guest-facing receptionist.

### G. AI behavior
- Prompt-injection text stored in a knowledge entry cannot change system instructions, tenant scope or tool permissions.
- The assistant cites or retains source identity for business-specific claims in internal traces.
- Unknown policy, price, amenity or direction questions are answered as unconfirmed with a human handover offer.
- Availability, reservation confirmation and payment status are obtained only from their trusted backend operations.
- The assistant never claims an action succeeded without a successful authoritative result.

### H. Regression and operational checks
- Existing Owner Desk knowledge create/edit/test/archive behavior remains functional.
- Existing hotel/property/room workflows remain functional.
- Existing reservation, payment, voice quota, catalog and tenant isolation tests continue to pass.
- No visual redesign or unrelated desk layout change is included in Phase One.
- CI results are captured with commit SHA and test names; no test is described as passed without a recorded result.

## 13. Open decisions before schema work

These questions must be resolved by inspection or explicit product decision before proposing a migration:

1. **Property policies:** Are check-in/out, cancellation, payment and house-rule fields already represented in another canonical table or configuration object? If yes, use it. If not, decide whether a structured policy table is justified or whether carefully typed knowledge entries are sufficient for Phase One.
2. **Guest visibility:** What explicit field or policy should classify knowledge and staff contact details as guest-visible versus internal-only? Current knowledge schema does not have a dedicated visibility column.
3. **Media deletion:** Should media be archived/hidden, or should a server-only deletion workflow be designed? Current policies do not provide a general delete path.
4. **Rates:** Confirm whether room-level `nightly_rate_minor` is an override of `room_types.default_nightly_rate_minor` and identify the existing trusted quote function before any AI pricing integration.
5. **Property selection:** Confirm the source of the selected property for guest channels where a tenant owns multiple properties. The retrieval layer must not guess.

## 14. Explicit non-goals

Phase One does not implement:
- Guest booking/payment flow or public mini-site.
- Live WhatsApp, SMS or phone channel rollout.
- Autonomous booking or payment tool execution.
- New UI framework or a desk redesign.
- A second hotel knowledge database.
- Production schema migrations or deployments.
- Importing Aiva repository files, JSON storage or authentication.

## 15. Definition of done

Phase One is ready for implementation review when:
- Existing schemas and permissions are verified against the live project and feature branch.
- The canonical fact map and scope rules are represented in typed code.
- Structured and unstructured retrieval obeys tenant/property isolation and visibility rules.
- The acceptance tests above have executable coverage for the relevant layers.
- The Owner Desk reads and edits the same canonical facts without duplicate sources.
- All unresolved decisions are documented, and any proposed migration is separately reviewed.
- CI evidence is available and no production changes have occurred without explicit approval.

## 16. Verified Phase One baseline audit (2027-01-01)

This section records the current live Supabase schema/policy inspection and feature-branch code review. It is an evidence snapshot, not a claim that Phase One is implemented or end-to-end tested.

### 16.1 Live schema facts confirmed

The live project was inspected read-only. Relevant verified details:

- business_profiles contains organization display/legal names, description, contact email/phone, website, country code, timezone, currency, address lines, city and region.
- properties contains vertical, property_type, name, description, address fields, country_code, timezone_override, currency_override, status, is_available, and additional listing fields including guest capacity, bedrooms, bathrooms, size and amenities.
- room_types contains property/organization scope, name, description, default capacity, bed configuration, amenities, default nightly rate, is_active and archived_at.
- rooms contains property/organization scope, room_type_id, a separate room_type text field, room number, floor label, capacity, status, optional nightly rate, currency and notes. The separate text field and foreign key must be kept consistent by the write path; Phase One must not silently treat the text field as the canonical relationship.
- property_media contains property/organization scope, optional room or real-estate-unit relationship, bucket, storage path, MIME type, file size, alt text, display order, cover flag, uploader and creation time. There is no media archive/deletion timestamp or active flag in the inspected schema.
- receptionist_knowledge_entries contains tenant and optional property scope, category/title/body, source type/reference, metadata, tags, active flag, creator/updater, timestamps and generated full-text search document.

### 16.2 RLS facts confirmed

- Knowledge SELECT is tenant-member scoped; property-scoped rows additionally require one of owner, manager, operations or verification property roles.
- Knowledge INSERT/UPDATE/DELETE is restricted to organization owner/manager for organization-wide entries and property owner/manager for property-scoped entries. INSERT checks created_by = auth.uid(); UPDATE checks updated_by = auth.uid().
- Properties SELECT uses owner/manager/operations/verification property roles; INSERT is organization owner/manager; UPDATE is property owner/manager.
- Room types and rooms currently allow owner/manager/operations property roles for SELECT/INSERT/UPDATE.
- Property media SELECT allows owner/manager/operations/verification; INSERT allows owner/manager/operations and checks uploader identity; UPDATE allows owner/manager/operations. No authenticated DELETE policy was returned.
- These policy facts were read from the live pg_policies catalog. They do not, by themselves, prove every browser/API path or storage-object operation is safe; existing database and storage test suites remain required.

### 16.3 Feature-branch code facts confirmed

- receptionist-knowledge-context authenticates the bearer token, validates UUID-shaped organization/property IDs, and queries active knowledge entries under the supplied organization. With a property ID it searches organization-wide and selected-property entries; without one it searches organization-wide entries only. The query is full-text only and returns a rendered context plus entry metadata. RLS remains an additional access boundary.
- The function does not retrieve structured property, room-type or room facts. It therefore does not yet satisfy the complete Phase One retrieval contract.
- The Owner Desk kb.load() query loads active entries for the active organization without an explicit property filter. RLS still applies, but the UI should make property scope explicit and must not rely on a broad load as the future guest retrieval model.
- The current knowledge test UI calls kb.ask(), which invokes receptionist-ai-reply. That endpoint is the private Owner Desk assistant path, not proof of a separate guest-facing receptionist flow. Keep owner and guest conversation histories/prompts separated.
- The current knowledge editor supports add, edit and archive-by-setting is_active=false for knowledge entries. It offers organization-wide or property-specific scope. This is existing functionality, not proof that structured property/room facts are edited through the same workflow.
- The current Owner Desk room photo preview calls Storage createSignedUrl in the browser using the authenticated Supabase client. This can remain an owner-side preview path subject to RLS. It is not an approved guest-facing media delivery contract.

### 16.4 Confirmed gaps and implementation order

1. No unified typed fact read model yet. Define the server-side source envelope and retrieval boundary before wiring new UI or AI behavior.
2. Structured retrieval is missing. Add selected-property profile and room-type facts to the retrieval service with database-enforced tenant/property filters. Do not load all properties and filter only in the browser.
3. Guest visibility is unresolved. Knowledge entries have no dedicated guest/internal visibility column. Until a reviewed policy exists, the guest retrieval path must fail closed for ambiguous entries and all personal staff contact details.
4. Media lifecycle is unresolved. property_media has no archive flag and no DELETE policy. Do not implement destructive removal or claim archive behavior exists until a reviewed design and tests exist.
5. Rate semantics are unresolved. The schema exposes both room-type default and room-level optional rates, but this audit does not establish an authoritative date/occupancy quote operation or prove the override semantics. Keep rates informational only until that is verified.
6. Owner/guest assistant separation needs an explicit test. The current desk knowledge test uses the private owner assistant endpoint. It must not be represented as guest-channel end-to-end validation.
7. Property selection for guest channels must be explicit. A tenant with multiple properties must have a trusted routing/selection source before guest retrieval is called.

### 16.5 Phase One test sequence

The first implementation pass should add or extend tests in this order:

1. Database/RLS: owner, manager, operations, verification and unrelated-tenant users; organization-wide vs property-scoped knowledge; cross-tenant property IDs; room/room-type/media policy boundaries.
2. Retrieval unit tests: no-property scope; selected-property scope; other-property exclusion; inactive/archive filtering; stable source IDs; structured fields returned without matching FAQ text; missing/ambiguous facts fail closed.
3. Edge Function tests: missing/invalid JWT; mismatched organization/property; bounded query/limit; malformed payload; retrieval response excludes staff-only fields and storage paths; knowledge prompt-injection content cannot alter authorization.
4. Media tests: authenticated Owner Desk signed preview; cross-tenant/property denial; missing object behavior; guest response never exposes raw storage path; guest URL issuance only through the approved server path.
5. Frontend regression: existing knowledge create/edit/archive and test UI; role-based read-only behavior; explicit property scope; existing property/room/media workflows and unchanged design.
6. CI and review: record commit SHA, workflow run, job/test names and result. Any unrun test is BLOCKED / NOT TESTED.

No migration is justified by this audit alone. First implement the read contract against existing tables and prove scope behavior. Only then propose the smallest schema change for guest visibility or media lifecycle if code and tests show it is necessary. No production migration, deploy, merge or main-branch update is authorized by this section.


## 17. Phase One implementation progress (feature branch)

**Status snapshot:** 2027-01-01. Feature branch only.

### Implemented in code

- Added a shared typed source model in `supabase/functions/_shared/hotel-knowledge-read-model.ts`.
- The read model emits source envelopes with source kind, source ID, tenant ID, property scope, field key, native value, freshness timestamp, owner-context visibility and a readable source label.
- `receptionist-knowledge-context` now combines organization business-profile facts, an explicitly selected active hospitality property's structured facts, its active/non-archived room types, and matching active free-text knowledge entries.
- No property selected means organization-level facts only; it does not load every property's inventory.
- A selected property is validated against the supplied tenant, hospitality vertical and active status before its room types are queried.
- Room types are constrained by both organization and selected property, and inactive/archived room types are excluded.
- Individual room records, room notes, media storage paths, staff contacts, reservations, payments and date-specific availability are deliberately excluded from this read model.
- The Owner Desk adapter now preserves the typed source envelope instead of discarding it.
- The private `receptionist-ai-reply` path now receives structured business/property/room-type facts alongside matching owner knowledge entries. Its prompt explicitly distinguishes structured facts from untrusted free-text entries and warns that configured rates are not final quotes.
- Both `receptionist-knowledge-context` and `receptionist-ai-reply` now explicitly verify an active workspace membership before proceeding. The owner assistant also checks that the member role is owner, manager or operations, matching the conversation insert policy.

### Test evidence

- Deno read-model unit tests cover organization-only scope, selected-property scope, source identity, exclusion of room notes/media paths, conversation property-scope continuity and bounded room-type results.
- GitHub Actions run **#53153082734** on commit `d7498d775d170452d52e199115265bc2b5e9c431` passed the Deno read-model tests, Phase One Edge Function type-check, fresh migration replay from an empty local database, full pgTAP suite (including the new property-scope test), room-assignment concurrency test and PostgreSQL function lint.
- GitHub Actions run **#53152242045** on commit `880f6b8121bcf898966bbb509564ebd2ab1d9037` passed the full local Edge Function HTTP rejection suite. This run includes missing/invalid JWT checks for voice, Owner Desk AI reply and knowledge context, plus invalid Paystack and WhatsApp signatures. This is rejection-path validation, not authenticated end-to-end retrieval.
- GitHub Actions run **#53153082666** on commit `d7498d775d170452d52e199115265bc2b5e9c431` passed the full Edge Function HTTP suite and the new authenticated knowledge-scope integration test. The test signs in a real local test user, proves Property A returns only assigned-property facts and knowledge, proves Property B is denied, proves a non-member tenant request returns 403, and proves organization-only retrieval excludes property-scoped content.
- Existing pgTAP tenant isolation tests cover organization-level separation. Added `supabase/tests/022_phase_one_hotel_knowledge_scope.test.sql` to prove assigned-property vs unassigned-property visibility for properties, room types and knowledge entries.
- Frontend CI run **#53152524030** passed on commit `b92c4ecbeb2ce0845b6367c3fa692eda4b44501e`: dependency install, TypeScript check, Vite production build and production desk baseline hash all succeeded.

### Final Phase One verification (2027-01-02)

The implementation and verification gates for the **private Owner Desk hotel-knowledge read model** are complete on the feature branch.

- GitHub Actions run **#53247796402** on commit `eefb5ad21691c90eabbd4dfb59de61b5c73d9deb` passed the complete database verification workflow: Deno read-model tests, Edge Function type-check, fresh baseline migration replay, legacy inventory seed and remaining migration replay, full database test suite, concurrent room-assignment protection and PostgreSQL function lint.
- GitHub Actions run **#53247796369** on the same commit passed the Edge Function HTTP security suite and authenticated Phase One knowledge integration suite.
- The authenticated suite verifies assigned-property retrieval, exclusion of another property, rejection of unassigned and inactive properties (404), rejection of a non-member tenant (403), and organization-only retrieval excluding property-scoped facts.
- The expanded HTTP checks verify malformed organization and property UUIDs, too-short and missing query payloads return 400.
- The Owner Desk AI role-boundary test verifies an authenticated user with the `verification` role is denied access to the private Owner Desk AI endpoint with HTTP 403 before any model request.
- Earlier frontend CI run **#53152524030** passed TypeScript validation, Vite production build and production desk baseline hash. No frontend source was changed in the final security-test commit.

### Completion boundary and deferred decisions

The completed Phase One deliverable is the **internal, owner-context hotel knowledge foundation**: structured organization/property/room-type facts, scoped active knowledge retrieval, source identity, bounded retrieval, authenticated membership/role enforcement, and CI coverage. The existing Owner Desk editor continues to create, edit, test and archive knowledge entries against the existing tables.

The following remain intentionally outside this completed internal read-model phase and are release blockers for any guest-facing knowledge endpoint:
- Guest/internal visibility classification for knowledge and staff contacts.
- Guest-facing signed media delivery and media lifecycle.
- Trusted date/occupancy quote semantics and property selection for multi-property guest channels.
- A separate guest-receptionist end-to-end workflow and guest-history isolation tests.

These are documented product/security decisions, not silently assumed capabilities. They must be resolved and tested before guest channels consume owner-context sources.

No production migration, Edge Function deployment, main-branch update or merge was performed. Production remains untouched; release requires a separate explicit approval.
