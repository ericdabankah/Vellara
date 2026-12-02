# VELLARA Universal Desk Engine Architecture

## Product principle

VELLARA is the platform provider. Each customer workspace is the customer's own business operating desk, generated and configured by VELLARA.

A signed-in business must see its own identity, language, navigation, modules, workflows and operational data. The workspace must not present itself as a VELLARA hotel desk by default.

**Business type selects the Desk template. Subscription selects the entitlements available inside that template. Business profile supplies the business identity and operating defaults.**

## Architecture layers

1. **VELLARA Core Engine**
   - Authentication, workspace and staff membership
   - Tenant isolation and audit trail
   - AI receptionist runtime and channel routing
   - Notifications, integrations and shared settings
   - Subscription catalogue, billing state and entitlement enforcement
   - Shared search, reporting primitives and activity history

2. **Business Template Registry**
   - Maps a validated business type to a versioned template.
   - Defines the workspace navigation, terminology, dashboard widgets, workflows, data modules and permitted actions.
   - A template is configuration plus business-specific modules, not a separately forked application.
   - Templates must declare dependencies and migrations. A template cannot expose a module whose required backend capability is unavailable.

3. **Subscription Entitlements**
   - Controls capacity and paid capabilities such as phone-number slots, AI receptionist instances, concurrent calls, team seats, automation and reporting.
   - Entitlements are checked server-side. Hiding a button is not enforcement.
   - A plan must not change a business from one vertical template into another.
   - Pending or unapproved limits/prices must remain unavailable and must not be invented in the UI.

4. **Business Workspace Identity**
   - Business display name, logo/brand assets, contact details, location, timezone and currency.
   - The business name is the workspace identity. VELLARA is shown only as the platform/technology provider where appropriate.
   - Branding preferences must never be allowed to alter tenant authorization or entitlements.

## Workspace resolution

After authentication, the application resolves the user's active organization through active membership, then loads:

- organization identity and status;
- business profile and validated business type;
- selected template and template version;
- active subscription state and entitlement snapshot;
- enabled modules and module dependencies;
- business branding and operating preferences.

The client may request a workspace ID, but the backend must validate membership and access. A browser-supplied business type, module list, subscription status or entitlement value is never an authorization source.

If the profile/template is missing or inconsistent, show a safe setup/recovery state. Do not silently fall back to the hospitality desk.

## Onboarding journey

1. Create account and verify email.
2. Enter the business/workspace name.
3. Select a supported business type (and subtype where the template requires it).
4. Complete business profile details needed by that template.
5. Select an available subscription plan.
6. Create the organization, business profile, template selection and an incomplete/pending subscription record through a secure server-side transaction.
7. Start billing only through the approved provider and only after pricing/provider decisions are approved.
8. Activate paid entitlements only from a verified server-side billing event.
9. Provision the generated Desk using the resolved template, profile, subscription and module configuration.

The workspace may be created before payment if product policy allows, but paid capabilities remain unavailable until a verified entitlement is active.

## Template direction

- **Hospitality** is the first fully developed template and must preserve the current hotel operations experience.
- **Real estate** is an existing second template direction and must keep its property/listing workflows distinct from hospitality rooms and stays.
- Other verticals are added through the registry only after their initial scope, terminology, core records and workflows are agreed. Do not treat every unsupported business as a generic 'other' workspace with hotel screens.

The template registry should support future categories such as food service, retail and appointment-based services without committing to their exact scope or launch date prematurely.

## Shared versus template-specific capabilities

Shared capabilities should be implemented once where their semantics are genuinely common: workspace identity, staff access, AI receptionist configuration, phone/channel management, notification delivery, subscription enforcement, audit events and shared integration infrastructure.

Template-specific modules own their business records and workflows. For example, hospitality owns rooms, stays, check-in and checkout; real estate owns listings, units, enquiries and viewings. Similar-looking actions must not be forced into a shared abstraction if their business rules differ.

## Current repository/database findings (2026-12-02)

- The tenant foundation already has `organizations`, `organization_memberships`, `business_profiles` and `organization_modules`.
- `business_profiles.business_type` currently accepts only `hotel`, `real_estate` and `other`.
- `organization_modules.module_key` currently accepts only `hospitality` and `real_estate`.
- The signup screen currently offers Hotel / hospitality, Real estate and Other. It collects business name and business type.
- Authentication stores the selected plan code and business type in signup user metadata. The current workspace creation path calls `create_organization` with business name/type. It does not yet complete the full subscription-selection-to-organization-subscription provisioning flow.
- The existing subscription model separates plan catalogue, prices, entitlement definitions, organization subscription state and verified provider events. Starter has a configured baseline. Growth and Premium capacity and prices remain pending; Enterprise is custom. Do not add invented prices or limits.
- The current desk runtime contains hospitality-specific workflows and a real-estate property creation branch. The workspace/template selection needs to become an explicit, validated runtime contract rather than a set of scattered business-type checks.
- The current Hospitality Desk is the reference implementation. It must remain functional while the shared shell and template resolution are introduced.

## Implementation sequence

### Phase 1 — Stabilize the contract
- Agree the initial supported business types and their exact labels/subtypes.
- Define stable template keys and versioning.
- Define a capability manifest for each template: navigation, modules, required tables/RPCs, permissions and dashboard widgets.
- Decide which shared settings/branding fields are required at onboarding.

### Phase 2 — Secure provisioning
- Extend business type validation only for agreed launch types.
- Create or update the server-side workspace provisioning transaction so organization, business profile, template/module assignment and pending subscription selection cannot drift apart.
- Persist the chosen plan code as a pending selection without pretending payment is complete.
- Keep payment initiation disabled until provider/pricing decisions are approved.

### Phase 3 — Universal Desk shell
- Build a stable shared shell for identity, navigation frame, staff/session handling, notifications and common settings.
- Resolve template and entitlements from trusted backend data.
- Render only the selected template's navigation and permitted modules.
- Preserve the current Hospitality template and regression-test it.

### Phase 4 — Add vertical templates incrementally
- Implement each template's data model, workflows, dashboard and AI receptionist knowledge/actions.
- Add migrations, RLS, server-side authorization and tests with each template.
- Do not expose a template to signup until its core workflows are real and supportable.

### Phase 5 — Entitlement enforcement and launch checks
- Enforce all subscription limits server-side.
- Verify billing webhook idempotency and entitlement snapshots.
- Test multi-tenant isolation, plan transitions, suspended subscriptions and template-specific access.
- Only then enable paid self-service onboarding.

## Non-negotiable rules

- No business sees another business's data or operational modules.
- No hotel-only screen is shown to a restaurant, shop or salon.
- No plan selection is treated as payment or an active subscription.
- No paid capability is granted from browser metadata or a redirect.
- No unapproved price, quota or feature limit is displayed as fact.
- Existing hospitality operations and data are not discarded during the transition.
- All development proceeds on `vellara-preview`; production changes require explicit approval.
