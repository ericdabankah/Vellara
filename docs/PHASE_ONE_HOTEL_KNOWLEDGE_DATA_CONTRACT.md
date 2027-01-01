# Phase One: Hotel Knowledge Data Contract

**Status:** Proposed contract for review  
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
| `properties` | Hotel/property identity, description, address, city, region, country, timezone and currency overrides | Canonical property profile |
| `room_types` | Room type name, description, capacity, bed configuration, amenities, default nightly rate, active/archive state | Canonical room-category facts |
| `rooms` | Individual room number, room type, floor, capacity, status, nightly rate and currency | Canonical operational room facts; not guest availability |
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
- Property name, description and vertical.
- Address lines, city, region, postal code and country.
- Property timezone and currency overrides.
- Property status and bookability flags already present in the schema.
- Any other structured property field already defined in the live schema.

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
- Bed configuration.
- Amenities.
- Default nightly rate in minor currency units.
- Active and archived state.

Room-type data describes the category, not a promise that a room is available for a requested date.

### 3.4 Individual room facts

Source: `rooms`.

Canonical fields include:
- Room number/label and floor.
- Room type relationship.
- Capacity and any room-level nightly rate override.
- Operational status.

Room status is an operational state. It is not, by itself, a date-range availability answer. Availability must come from the reservation/availability backend logic.

### 3.5 Media facts

Source: `property_media` and private Storage bucket `property-assets`.

Canonical metadata includes the tenant/property relationship, optional room or unit relationship, storage path, alt text, display order, cover flag, uploader and timestamps.

Rules:
- Storage remains private. Never expose raw storage paths as guest image URLs.
- Generate signed URLs server-side after verifying tenant, property and media authorization.
- Only return media belonging to the selected active property and valid linked room/type context.
- Confirm that media metadata and the storage object path agree on organization/property/object identifiers.
- Do not introduce a public bucket as a shortcut.
- Existing policies do not provide a general authenticated DELETE path. Do not add direct deletion casually. Prefer a reviewed archive/hide lifecycle or a narrowly scoped server-side cleanup design.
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
- Property and room-type access must continue to respect existing property roles.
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

- Structured records use their existing `updated_at`, active/status and archive fields.
- Knowledge entries must be active to appear in retrieval.
- Media must be linked to an active, in-scope property and remain accessible in private storage.
- Editing a fact must update its timestamp and invalidate or bypass stale caches.
- Archiving a property, room type, room, media record or knowledge entry must remove it from guest-facing retrieval immediately or within a defined, tested cache invalidation window.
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
