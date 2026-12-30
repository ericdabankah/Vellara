# VELLARA Project Source of Truth

> **Purpose:** This document is the canonical handoff and execution record for VELLARA. Read it before making project changes or continuing work in a new ChatGPT conversation, coding-agent session, or contributor handoff.
>
> **Repository:** https://github.com/ericdabankah/Vellara  
> **Current branch for this document:** `main`  
> **Last recorded update:** 2026-12-28  
> **Project state:** Phase 0 audit completed; Phase 0 setup/acceptance is still open. Phase 1 is NOT authorized.

---

## 1. How every future session must work

1. Start by reading this file from the repository's current working branch.
2. Read the latest relevant commits, open pull requests, and changed files before editing code. Do not assume this document is newer than the code or vice versa.
3. Read the specific implementation files related to the task. This document is a handoff and roadmap, not a substitute for inspecting the live code.
4. Reconcile this file with verified repository, Supabase, Cloudflare, and provider state. If facts conflict, report the conflict and investigate; do not silently guess.
5. Update this file whenever a phase status, decision, architecture, test result, blocker, or next action changes. Record evidence and commit references where possible.
6. At the end of each work session, update the **Current checkpoint** and **Decision / change log** before handing off.
7. Never claim a task, deployment, migration, payment, message, or test succeeded unless the relevant system returned evidence and the result was checked.
8. A new conversation does not automatically read this file. The person or agent resuming work must explicitly open this file first. Keep this file easy to find and linked from the repository README.

## 2. Product definition

VELLARA is a 24/7 AI hotel receptionist and digital operations workforce. It serves hotel guests across WhatsApp, SMS, and phone; answers hotel questions; checks live availability; manages room holds and reservations; creates payment links; verifies payments; sends confirmations and receipts; handles follow-ups; and hands exceptions to hotel staff.

The hotel owner and staff supervise operations through the VELLARA Owner Desk. Humans primarily handle physical walk-in guests and exceptional or sensitive cases. VELLARA should autonomously complete routine tasks within hotel-approved policies, not merely chat about tasks it cannot perform.

The initial product focus is hotels and hospitality. The broader platform may later support real estate and other business categories, but this roadmap is for the hotel receptionist product.

### Core outcomes

- Guests receive accurate, timely answers and can complete routine booking journeys.
- The AI can take real actions through controlled server-side tools.
- Owners can see and manage the hotel's actual operational records.
- Payments go directly to the hotel through its configured provider. VELLARA must never hold guest funds.
- Staff can take over conversations and receive clear escalations.
- The same trusted business logic is reused across chat, SMS, and voice channels.

## 3. Approved technology and architecture constraints

Keep the existing project stack and reuse working infrastructure:

- Frontend: Vite, TypeScript, HTML, CSS, and vanilla JavaScript where already used.
- Backend/data: Supabase (PostgreSQL, Auth, RLS, Edge Functions).
- Hosting: Cloudflare Pages.
- AI: Groq.
- Payments: Paystack, including supported Mobile Money flows.
- WhatsApp: Meta WhatsApp Cloud API.
- SMS: provider adapter; mNotify has been considered as an initial provider, but the design must not hard-code one SMS vendor.
- Phone: intended MTN SIP trunk, with LiveKit or Pipecat as the possible SIP/media runtime. This is not yet connected or approved as a final implementation choice.

Do not introduce a new frontend framework, replace providers, create a new Supabase project, create a Supabase development branch, or change the production architecture without explicit approval. Do not assume local Supabase CLI or Docker is available.

### Non-negotiable architecture rules

1. **Tool-mediated AI:** The model may act only through explicitly approved server-side tools. It must never access the database directly, generate arbitrary SQL, or invent RPC calls.
2. **Tenant isolation:** Every hotel can access only its own data. Enforce this on the server and database, not merely in the UI.
3. **Secret handling:** Provider keys and privileged credentials stay server-side. Never expose them in browser code, logs, prompts, or client responses.
4. **Source of truth:** Prices, room inventory, availability, booking state, and payment state come from trusted server-side functions/database records, not model memory or user-supplied claims.
5. **Booking confirmation:** Confirm a booking only after server-side payment verification, unless an explicitly configured hotel policy permits pay-later.
6. **Payments:** Verify transactions with the payment provider. A screenshot or guest claim is not proof of payment. Funds go directly to the hotel.
7. **Idempotency:** Webhooks, payment application, message processing, booking creation, and retries must resist duplicate delivery and repeated actions.
8. **Auditability:** Record important agent actions, payment events, booking changes, handovers, and failures with tenant context and traceable identifiers.
9. **Human handover:** Escalate uncertainty, complaints or sensitive situations, policy exceptions, provider failures, and requests outside the agent's approved authority.
10. **No fabricated completion:** The AI must not say a booking, payment, message, refund, cancellation, or staff transfer is complete until the relevant tool confirms it.

## 4. Delivery rules and phase gates

- Work on **one phase at a time**.
- Do not start the next phase until the current phase's deliverables are implemented, tested against real services or controlled test fixtures as appropriate, evidence is recorded, and the owner explicitly approves the phase gate.
- A code review, a successful deployment, or a visual demo alone does not prove an end-to-end feature works.
- Distinguish clearly between **implemented**, **deployed**, **configured**, and **verified end-to-end**.
- Never modify production data, apply migrations, deploy, or change provider configuration without the required explicit approval.
- Keep test data clearly labelled and isolated. Never turn internal QA fixtures into public guest inventory.
- If a test cannot be run because credentials, provider access, a phone number, a webhook, or owner input is missing, mark it **BLOCKED / NOT TESTED**, not passed.
- Preserve existing working code and UI. Make the smallest safe change that satisfies the approved phase.

---

## 5. Phased roadmap

### Phase 0 — Audit, environment confirmation, and safe test-hotel setup

**Goal:** Establish exactly what exists, what works, what is broken, and a safe environment for real testing before building further.

Deliverables:
- Confirm the correct Supabase project and account.
- Inventory existing schema, RLS, migrations, Edge Functions, secrets/configuration presence (never reveal secret values), provider connections, frontend, deployment, and current branches.
- Identify existing reusable features and gaps.
- Establish a separate, clearly labelled test hotel with safe tenant isolation and owner access. Do not repurpose an internal QA property as live inventory without explicit approval.
- Define a repeatable test plan and baseline evidence.

**Acceptance gate:**
- Project identity and target environment are verified.
- Existing code and infrastructure are mapped.
- Test hotel is safely isolated and owner-accessible.
- Risks and blockers are documented.
- Baseline smoke tests are run and their results recorded.
- Owner reviews the report and explicitly approves Phase 1.

### Phase 1 — Hotel knowledge and configuration

**Goal:** Give each hotel owner control over the verified information the receptionist needs.

Deliverables:
- Editable hotel profile, location, directions, contact details, check-in/check-out rules.
- Room types, room descriptions, photos, occupancy/capacity, amenities, rates, and availability rules.
- Hotel policies: deposits, cancellation, refunds, children, pets, visitors, quiet hours, payment options, and other hotel-specific rules.
- Common questions and approved answers.
- Staff contacts, escalation routes, operating hours, and handover rules.
- Tenant-scoped knowledge retrieval and clear owner preview.

**Acceptance gate:** Owner can create, edit, and remove knowledge; the correct hotel retrieves only its own current information; AI answers are grounded in that information and safely says when information is missing.

### Phase 2 — Unified agent loop and approved tools

**Goal:** Build one controlled receptionist brain shared by all channels.

Required server-side tools:
- Search hotel information and policies.
- Check live availability and pricing.
- Create, inspect, extend, and release temporary room holds.
- Create payment links.
- Verify payment status with the provider.
- Confirm a reservation only when policy and verified payment allow it.
- Find, change, and cancel reservations under hotel policy.
- Send approved guest communications and receipts.
- Escalate to staff and record handover.
- Retrieve conversation context and maintain tenant-scoped session memory.

**Acceptance gate:** Tool calls are authorized, validated, tenant-scoped, logged, idempotent where needed, and tested for failures, retries, malicious instructions, and cross-tenant access. The model cannot bypass tools.

### Phase 3 — WhatsApp guest channel

**Goal:** Deliver the agent through the hotel's approved WhatsApp number.

Deliverables:
- Meta webhook verification and secure inbound processing.
- Text, voice notes, and image handling where supported and safely interpreted.
- Interactive buttons and approved message templates.
- Conversation continuity, delivery status, retries, and duplicate protection.
- Staff takeover and return-to-agent controls.
- Guest booking journey that can hand off to the mini booking website.

**Acceptance gate:** Real inbound and outbound WhatsApp tests pass, including failed delivery, duplicate webhook, unsupported content, template restrictions, staff takeover, and tenant isolation.

### Phase 4 — Mini booking website and payment journey

**Goal:** Let a guest move from a WhatsApp conversation to a secure booking and payment experience.

Deliverables:
- Secure, expiring or otherwise protected guest link.
- Hotel-branded mini booking page showing verified room types, rates, capacity, and availability.
- Date, guest-count, and room filters.
- Server-side room holds with expiry and safe release of unpaid holds.
- Paystack card and supported Mobile Money checkout.
- Server-side payment verification and idempotent booking confirmation.
- Prevention of double booking and duplicate payment application.
- Guest confirmation and receipt delivery.

**Acceptance gate:** Complete real test bookings for successful, failed, abandoned, delayed, duplicated, and invalid payment cases. Confirm no booking is marked paid without provider verification and no inventory is double-booked.

### Phase 5 — SMS channel

**Goal:** Provide reliable SMS notifications and supported guest interactions.

Deliverables:
- Provider-neutral SMS adapter.
- Booking confirmations, payment/booking updates, reminders, follow-ups, and operational alerts as approved.
- Delivery receipts, retry/reconciliation, rate limits, and failure handling.
- Opt-out and consent handling appropriate to the applicable rules.
- Tenant-specific sender/configuration and audit records.

**Acceptance gate:** Real SMS send, delivery/failure, retry, opt-out, and tenant-isolation tests pass.

### Phase 6 — Owner Desk and staff operations

**Goal:** Give owners and staff a reliable live control center for hotel operations.

Deliverables:
- Arrivals, departures, reservations, rooms, guests, and occupancy.
- Payments and reconciliation status.
- Conversations, AI actions, call records, escalations, and staff handover.
- Alerts, daily summaries, and operational trends.
- Staff roles and permissions.
- Responsive mobile layout and consistent dark/light themes.
- Real records only. No fake demo data or misleading placeholder statuses.

**Acceptance gate:** Desk actions work against real tenant-scoped backend records; permissions are verified; key workflows are tested on desktop and mobile; payment and booking states match backend truth.

### Phase 7 — Phone receptionist through MTN SIP

**Goal:** Add inbound and approved outbound voice calls using the same agent brain and server tools.

Deliverables:
- Confirm MTN SIP trunk provisioning, routing, credentials, costs, and requirements.
- Select and implement the approved SIP/media runtime (LiveKit or Pipecat) after a technical decision.
- Real-time speech recognition and speech generation.
- Natural turn-taking, interruptions, latency handling, and recovery from silence/noise.
- Ghanaian English/accent robustness testing.
- Staff transfer and fallback routing.
- Necessary outbound calls only within approved policies.
- Clear caller disclosure that they are speaking with AI and whether calls are recorded.

**Acceptance gate:** Real calls through the intended MTN route pass end-to-end tests, including interruptions, poor network, misrecognition, transfer, failed transfer, disclosure, and logging.

### Phase 8 — Security hardening, pilot, and launch

**Goal:** Prove the system is safe and reliable for a controlled hotel pilot.

Deliverables:
- Adversarial tests: prompt injection, fake payment screenshots, false payment claims, malformed inputs, abuse, and cross-tenant attempts.
- Rate limits, quotas, spending caps, and provider-failure controls.
- Monitoring, alerting, audit review, backups, and recovery procedures.
- Data protection, retention, consent, and access review.
- End-to-end regression suite across all enabled channels.
- Pilot runbook, staff training, support process, and rollback plan.
- One-hotel controlled pilot before broader rollout.

**Acceptance gate:** All critical tests pass, no unresolved critical security issues remain, operational owners approve the pilot, and the rollback/recovery plan is usable.

---

## 6. Phase Zero audit record (2026-12-26)

**Audit method:** Read-only inspection of the connected Supabase project, database records, deployed Edge Function inventory/source, and available security/performance advisor output. No database writes, migrations, deployments, or provider configuration changes were made during the audit.

### Supabase project identity

- Project name: `VELLARA`
- Project ref: `iztktfglrvdpnwtvefdw`
- Status: `ACTIVE_HEALTHY`
- Region: EU West (Ireland)
- PostgreSQL: 17.12
- Applied migrations: 59
- Supabase development branches: 0
- Active Edge Functions: 17
- Correct connected account was identified as the account associated with the user's project access. Do not expose or store credential values in this document.

### Existing organization data

1. **VELLARA Developer Workspace**
   - Organization ID: `6c8de980-25c4-4697-acbc-54c5dece0903`
   - Active; business type `hotel`
   - At audit time: 1 property, 3 rooms, 2 guests, 6 reservations, 3 payments, 5 conversations, 80 messages, 0 calls, 0 knowledge entries, and 0 SMS outbox records.
2. **Dark Dev**
   - Organization ID: `57957190-5fe5-43fc-ac6c-a6a88ce394b0`
   - Active; business type `company`
   - No hotel records in the inspected data.

The inspected owner membership records showed an owner membership for the connected user in each organization.

### Existing QA property warning

The property under VELLARA Developer Workspace is named **VELLARA TEST ONLY - PAYMENT QA**. Its description explicitly says it is an internal test property, not a real hotel, and must not be published or accept guest bookings. It is marked unavailable and has internal test/temporary QA room fixtures. It must not be repurposed as guest-facing inventory.

A separate, dedicated test hotel is still required. The owner initially confirmed **Amanson Box Rooms**, then selected **Aurelia Grand Hotel** as the replacement name. The existing isolated organization tenant was renamed in place; its organization ID and owner membership remain unchanged. It is explicitly labelled internal test only and must not be published or accept guest bookings.

### Edge Function observations

The following deployed functions were inspected at source/inventory level:

- `receptionist-ai-reply`: Uses Groq and conversation/knowledge context. The inspected implementation did not show a complete model tool-calling execution loop for operational actions.
- `receptionist-voice`: Supports audio transcription through Groq Whisper and text-to-speech through Groq Orpheus. This is not proof of a live real-time phone receptionist.
- `engine-whatsapp-webhook`: Contains Meta webhook signature verification and duplicate/retry/reply-intent handling, plus deterministic booking-turn logic. This is not proof that a hotel's live WhatsApp number is configured and working end-to-end.
- `checkout-payment-start`: Payment-start flow with duplicate protection in the inspected implementation.
- `checkout-verify`: Checkout/payment verification flow.
- `paystack-webhook`: Inspected code verifies the Paystack webhook signature, calls Paystack transaction verification, and applies payment through a server-side database function.
- `engine-sms-reconcile`: SMS delivery recovery/reconciliation infrastructure; live end-to-end SMS was not demonstrated.

Other deployed functions cover guest passes, receipts, catalog/checkout, delivery recovery, knowledge context, and manager review/status. Treat these as existing implementation to validate, not as proof that the full guest journey works.

### Channels and knowledge readiness

- No live phone-number channel configuration was found in the inspected channel data.
- Calls table count was zero at audit time.
- No receptionist instance was found for VELLARA Developer Workspace in the inspected query.
- One receptionist instance existed for Dark Dev, in draft status, with business type company and knowledge not ready.
- Knowledge entries were empty for both inspected organizations.
- SMS outbox was empty.
- Meta WhatsApp webhook code exists, but a configured live hotel WhatsApp number and successful end-to-end test were not established.

### Security and performance advisor observations

- 10 tables had RLS enabled but no policies. These may be intentionally service-only; each table and access path needs review before classifying as a vulnerability.
- Leaked password protection was disabled at audit time.
- 50 foreign keys lacked covering indexes.
- 37 indexes were reported unused.
- No database health lints were returned by the inspected advisor.
- These are audit findings, not authorization to change settings or schema.

Reference: https://supabase.com/docs/guides/database/database-linter

### Repository and frontend inspection status

The repository `ericdabankah/Vellara` was located and is accessible with push permission on the connected GitHub account. This handoff file is being added to its `main` branch. The frontend package/build configuration was subsequently inspected on the active development branches (see the follow-up repository audit below). The `main` branch itself currently contains only the project README and `docs/` handoff; application source is maintained on development branches.

### Phase Zero limitations

- No end-to-end guest booking, WhatsApp, SMS, phone, or real payment test was executed during the read-only audit.
- The audit does not prove that deployed functions are correctly configured with production secrets or external provider accounts.
- No migrations, data mutations, secret changes, deployments, or provider changes were made.

---

## 7. Current checkpoint and next action

**Current phase:** Phase 0 — Audit, environment confirmation, and safe test-hotel setup.  
**Audit portion:** Completed. Dedicated internal test inventory created and verified by database read-back.  
**Phase 0 overall:** OPEN / NOT PASSED. Authenticated UI access and tenant-isolation tests are still outstanding.  
**Phase 1:** NOT STARTED and NOT AUTHORIZED.

### Immediate next action

1. Owner selected **Aurelia Grand Hotel** as the final test-hotel name, replacing the initially confirmed Amanson Box Rooms.
2. Created a dedicated organization tenant, hotel business profile, owner membership for the connected account, and enabled the existing hospitality module. The tenant and profile were renamed in place. No schema changes or migrations were needed.
3. Completed: created the internal-only property and one room type/room fixture for Aurelia Grand Hotel. Database read-back verified the owner membership and all test-only inventory flags.
4. Still required: verify owner access through the authenticated application and execute tenant-isolation smoke tests. Do not claim these tests passed based on service-role SQL read-back. The desk preview code has now been corrected to select Aurelia Grand Hotel explicitly; see section 14.
5. Present the Phase Zero results and request explicit approval to begin Phase 1 only after the remaining tests and audit blockers are addressed.

### Known blockers

- Authenticated owner access through the application and tenant-isolation smoke tests remain outstanding. The Aurelia workspace-selection code fix is committed to the preview branch, but its build/deployment and browser acceptance are pending.
- Live provider/channel configuration and end-to-end tests remain unverified.
- The active development branch and open PR require reconciliation with the intended next implementation target before any code changes.

---

## 8. Decision and change log

| Date | Decision / finding | Status |
|---|---|---|
| 2026-12-26 | Use this repository document as the canonical VELLARA project handoff and roadmap. | Recorded |
| 2026-12-26 | Keep the existing Vite, TypeScript, Supabase, Cloudflare Pages, Groq, and Paystack stack; reuse existing working code. | Owner requirement |
| 2026-12-26 | AI actions must run only through approved server-side tools; enforce tenant isolation and keep secrets server-side. | Non-negotiable |
| 2026-12-26 | Payment confirmation must be provider-verified; VELLARA does not hold guest funds. | Non-negotiable |
| 2026-12-26 | Complete one phase, test it, report evidence, and wait for owner approval before the next phase. | Non-negotiable |
| 2026-12-26 | Supabase project `iztktfglrvdpnwtvefdw` confirmed as VELLARA. | Audit finding |
| 2026-12-26 | Existing VELLARA payment QA property must remain internal and unavailable to guest bookings. | Safety constraint |
| 2026-12-26 | Owner initially confirmed “Amanson Box Rooms”, then selected “Aurelia Grand Hotel” as the replacement test-hotel name. | Renamed in place |
| 2026-12-26 | Created isolated organization `32c43bc7-7fa2-4715-9072-ae93976cadcc`, hotel business profile, active owner membership for the connected account, and enabled `hospitality` module. | Verified by read-back query |
| 2026-12-26 | Renamed the test tenant and business profile from “Amanson Box Rooms” to “Aurelia Grand Hotel” without changing its organization ID or membership. | Verified by read-back query |
| 2026-12-26 | Created internal-only QA property, Standard QA Room type, and QA-001 room under Aurelia Grand Hotel. Property availability is false, room is out of service, and all inventory is marked not for guest booking. | Verified by database read-back; authenticated UI/RLS tests still pending |
| 2026-12-26 | Test tenant description explicitly marks it internal-only and prohibits publication or guest bookings. No property, rooms, reservations, payments, or receptionist instance created yet. | Safety boundary |

## 9. Session handoff template

Append or update this section at the end of each work session:

- **Date:**
- **Phase:**
- **Task performed:**
- **Files / functions / database objects inspected or changed:**
- **Branch and commit / PR:**
- **Deployment or migration performed:** (yes/no; include evidence)
- **Tests run:** (exact commands or test cases)
- **Results:** (pass/fail/blocked; include evidence)
- **Risks / unresolved questions:**
- **Owner decision required:**
- **Next permitted action:**

Do not erase earlier decision history. Add a new dated entry when a decision changes, explaining what changed and why.


## 10. Follow-up repository audit (2026-12-26)

The GitHub repository was re-inspected after this handoff was created.

### Branch layout

- The repository default branch is `main`. At this inspection, its root contains `README.md` and `docs/`; the canonical project handoff is on this branch.
- Application code is present on development branches, including `feat/production-desk-shell-migration` and `feat/reservation-details-light-design-system`.
- The inspected development branch contains `frontend/`, `supabase/`, and `.github/workflows/`.
- Do not assume that `main` is the current deployable application branch. Confirm the intended branch and deployment source before any code changes or deployments.

### Frontend configuration verified on `feat/production-desk-shell-migration`

- Frontend package is `frontend/package.json`, not repository-root `package.json`.
- Vite and TypeScript are used; `@supabase/supabase-js` is the frontend dependency.
- Scripts include `dev`, `build` (TypeScript check then Vite build), `preview`, and `typecheck`.
- Frontend README specifies Node.js 22.12 or newer.
- Supabase browser configuration uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; it explicitly warns never to put service-role or secret keys in Vite variables.
- Frontend README describes the authenticator at `/` and owner desk at `/desk.html`, with supplied HTML as visual source of truth and no React replacement.
- The frontend README warns that the desk prototype still contains sample/demo content and that sample values must not be represented as live business data.
- The Vite configuration exists at `frontend/vite.config.ts`.

### Supabase and CI configuration verified on `feat/production-desk-shell-migration`

- Supabase config is at `supabase/config.toml`.
- It includes function JWT verification settings for WhatsApp and SMS webhook/worker/owner endpoints. Each endpoint still requires runtime and provider-level validation; config alone does not prove secure end-to-end behavior.
- GitHub Actions includes frontend CI (Node.js 22.12, install, type-check/build, desk HTML hash) and database migration verification (isolated local Supabase, migration replay, database tests, PostgreSQL lint).
- CI workflow definitions exist; their existence is not proof that the latest relevant commit passed all checks. Check the exact PR commit's check runs before relying on CI status.

### Open PR 87

- PR: https://github.com/ericdabankah/Vellara/pull/87
- Title: **Apply Reservation Details Light design system**
- Head branch: `feat/reservation-details-light-design-system`
- Base branch: `feat/production-desk-shell-migration`
- Status at inspection: open, not merged.
- PR description says frontend CI and database migration verification passed for commit `ecd1e0d`; authenticated desktop/browser acceptance checks remain pending.
- The PR description says its database migration has not been applied remotely and requests keeping the PR in draft until authenticated desktop acceptance checks pass.
- Do not merge, apply the migration, or deploy this PR as part of Phase Zero without separate explicit owner approval.

### Updated Phase Zero assessment

The source tree and frontend stack are now verified at repository level. Phase Zero remains **OPEN / NOT PASSED** because a dedicated test hotel has not been confirmed/created and the baseline owner-access and tenant-isolation smoke tests have not been executed. Live channel and provider tests also remain outstanding.


## 11. Phase Zero test-hotel tenant setup (2026-12-26)

The owner first confirmed **Amanson Box Rooms**, then chose **Aurelia Grand Hotel** as the replacement name. The existing tenant was renamed in place. The following records were created in the existing VELLARA Supabase project using existing tables; no migration, schema change, deployment, or provider configuration was performed:

- Organization: `Aurelia Grand Hotel` (formerly `Amanson Box Rooms`)
- Organization ID: `32c43bc7-7fa2-4715-9072-ae93976cadcc`
- Organization status: `active`
- Business profile: `hotel`, display name `Aurelia Grand Hotel`
- Description: `INTERNAL TEST HOTEL ONLY. Fictional test property. Do not publish or accept guest bookings.`
- Country / timezone / currency: `GH` / `Africa/Accra` / `GHS`
- Owner membership: active `owner` role for the connected user account
- Organization module: `hospitality`, enabled

A read-back query confirmed the organization, profile, owner membership, and hospitality module all exist and are linked to the same organization ID.

**Not yet created:** property record, room type, room fixtures, receptionist instance, knowledge entries, guest records, reservations, or payment records. These require a deliberately internal-only inventory setup and safe test details. No guest-facing availability is enabled. This tenant creation alone does not prove authenticated UI owner access or cross-tenant RLS isolation; those tests remain outstanding.


## 12. Test-hotel name update (2026-12-26)

The owner selected **Aurelia Grand Hotel** as the replacement name for the dedicated internal test hotel. The existing organization and business profile were renamed in place from `Amanson Box Rooms` to `Aurelia Grand Hotel`; the organization ID remains `32c43bc7-7fa2-4715-9072-ae93976cadcc`. The business profile description now states that this is a fictional internal test property and must not be published or accept guest bookings. No new organization was created and no schema or migrations were changed. Property and room fixtures were created later, as documented in section 13.


## 13. Internal QA property and inventory created (2026-12-26)

The owner approved the proposed test-only defaults. The following inventory fixtures were created under Aurelia Grand Hotel in the existing Supabase project:

- Property: `Aurelia Grand Hotel QA Property`
- Property ID: `a901e335-820d-43d6-af46-46274ba78fff`
- Vertical / type: `hospitality` / `hotel`
- Property status: `active` (required by the existing hospitality inventory constraint)
- Guest-facing availability: `false`
- Property markers: `INTERNAL_TEST_ONLY`, `NOT_FOR_GUEST_BOOKING`
- Description explicitly states it is a fictional internal QA fixture with no real address and must not be published, advertised, or accept guest bookings.
- Room type: `Standard QA Room`, ID `464fe527-03f6-4ce4-af35-b951b151b8d0`, active because the existing database constraint requires a room to reference an active room type.
- Room type default nightly rate: 0 minor units (GHS 0.00 test fixture only).
- Room: `QA-001`, ID `93a3fc93-2eec-40c7-8612-dc79fc1f30fc`.
- Room status: `out_of_service`; nightly rate 0 minor units; notes explicitly say it is not a real room and must never be assigned to a guest.

The existing database constraint `private.enforce_hospitality_property()` requires a hospitality property to have status `active`, so the property uses status active while its separate `is_available=false` flag keeps it unavailable. The existing `private.enforce_active_room_type()` constraint requires the room type to be active, so the room itself is kept `out_of_service`. No constraint was bypassed or modified.

A follow-up database read-back verified the property, room type, room, and active owner membership all belong to organization `32c43bc7-7fa2-4715-9072-ae93976cadcc`. A separate query returned zero guest-bookable properties under this tenant. These were database-level checks using the connected administrative SQL tool; they do **not** prove that the owner can access the records through the authenticated frontend or that cross-tenant RLS isolation passes. Those tests remain outstanding.

No schema changes, migrations, deployments, provider configuration changes, guest records, reservations, payments, or public listings were created.


## 14. Aurelia Grand Hotel desk-preview workspace selection fix (2026-12-27)

The owner reported that the full desk preview at `https://fdc55722.vellara-37a.pages.dev/vellara-owner-desk#console` continued to show the old VELLARA Developer Workspace rather than Aurelia Grand Hotel.

### Root cause

Inspection of `frontend/src/desk-runtime.ts` on `feat/vellara-full-desk-integration` found that `loadWorkspace()` explicitly preferred the workspace named `VELLARA Developer Workspace`, then fell back to the first hotel organization. The workspace switcher was also removed from the desk. This meant the newly created Aurelia tenant could exist in Supabase but never be selected by this preview.

### Change made

- Updated `loadWorkspace()` to select the dedicated Aurelia Grand Hotel organization ID `32c43bc7-7fa2-4715-9072-ae93976cadcc`.
- Removed the silent fallback to VELLARA Developer Workspace or another tenant. If Aurelia is not available to the signed-in account, the desk now shows an explicit workspace-membership error instead of silently opening the wrong tenant.
- Existing property loading already queries active properties by the selected organization ID and does not filter out `is_available=false`; the QA property status is active, so the current Properties data path should include it when authenticated reads are permitted.
- No database changes, migrations, provider changes, or production deployment were made.

### Git and preview status

- Branch: `feat/vellara-full-desk-integration`
- Commit: `c0f85256b243cbd716eeead49aac67c07cec29fd`
- Changed file: `frontend/src/desk-runtime.ts`
- Cloudflare Pages build and deploy completed successfully for commit `c0f85256b243cbd716eeead49aac67c07cec29fd`.
- New immutable preview URL: `https://1823aa63.vellara-37a.pages.dev`.
- Branch alias: `https://feat-vellara-full-desk-integ.vellara-37a.pages.dev`.
- Previous preview `fdc55722` remains on commit `a308b533`; it is not updated in place.
- Deployment success proves the frontend build and asset deployment completed. It does not yet prove authenticated owner reads or browser-level display of Aurelia's property.

### Verification results

- Cloudflare build and preview deployment succeeded for commit `c0f85256b243cbd716eeead49aac67c07cec29fd`.
- The owner opened the new preview while signed in and confirmed the desk identifies Aurelia Grand Hotel.
- The owner confirmed that Properties displays `Aurelia Grand Hotel QA Property`.
- This is user-confirmed authenticated frontend visibility for the Aurelia workspace and property. QA-001 remains configured as `out_of_service`, and the property remains `is_available=false` in the previously verified database state.

### Verification still required

- Exercise tenant-isolation tests through authenticated frontend contexts, including confirming the Aurelia session cannot read or modify another organization's records and vice versa.
- Confirm QA-001's out-of-service state in the live desk UI if the room detail surface exposes it. Do not enable guest availability.
- Phase Zero remains open until the remaining security/tenant-isolation checks are completed.


## 15. Phase Zero RLS review and limited access simulation (2026-12-27)

A read-only review was performed against the existing production Supabase project. No policies, grants, functions, tables, migrations, or data were changed.

### Policy review

- Organization-scoped read/write policies on the core tables inspected generally call `private.is_organization_member`, `private.has_organization_role`, or `private.has_property_role`.
- These helper functions are `SECURITY DEFINER`, use an empty search path, and resolve the caller through `auth.uid()`; their definitions check active memberships and the required organization/property role.
- Seven public RLS-enabled tables with no policies were checked: `audit_log`, `pass_tokens`, `receipt_links`, `receptionist_channel_events`, `sms_outbox`, `sms_outbox_resolution_events`, and `whatsapp_outbox_resolution_events`. Neither `anon` nor `authenticated` has SELECT privilege on these tables. This is restrictive by default, not evidence of public exposure.
- Other private-schema RLS tables with no policies were also observed. They remain inaccessible to ordinary clients unless privileges or server-side service-role paths allow access; those paths need separate review before launch.

### Limited authenticated-role simulation

Using a transaction with PostgreSQL role `authenticated` and the Supabase JWT subject setting:

- The known Aurelia owner user could read the Aurelia organization, QA property, and QA-001 room (one row each).
- A synthetic UUID with no membership could read zero Aurelia organization, property, and room rows.
- The role simulation was read-only and rolled back. It did not modify data.

### Limitations and outstanding work

- This is a database-role simulation, not a test using a real second user's signed JWT through the deployed frontend.
- The current owner account is an active owner of three organizations, including Aurelia, VELLARA Developer Workspace, and Dark Dev. Therefore, this account cannot serve as the non-member/other-tenant test identity.
- A separate authenticated test account with membership in a different test organization is still needed to prove real cross-tenant isolation in both directions through the frontend/API.
- The attempted combined read against a no-policy table was rejected with PostgreSQL permission denied, consistent with the catalog privilege check; no grant was added.
- Phase Zero remains open. Do not begin Phase One until the separate-account tenant-isolation test and remaining Phase Zero checks pass.


## 16. Tenant-aware workspace selection for independent Phase Zero account (2026-12-28)

The second independent test identity was created in Supabase Auth and signed in successfully:

- Email: `ericdabankah23@gmail.com`
- Auth user ID: `7f06838b-a03a-41dd-a17c-32f1cbb9f4e0`
- Independent workspace: `VELLARA Isolation QA Workspace`
- Organization ID: `83c8934a-4e7e-48ab-8ace-788b36c13223`
- Membership: active owner
- Subscription rows: zero; no paid plan was created.
- Aurelia Grand Hotel membership: none.

The user then opened the desk while signed in with this second account. The deployed preview showed the expected error because the previous workspace loader hardcoded Aurelia Grand Hotel. This confirmed the loader was not tenant-aware.

### Code correction

Updated `frontend/src/desk-runtime.ts` on `feat/vellara-full-desk-integration`:

- Honor a saved workspace ID only if it belongs to the current user's active workspace options.
- Otherwise prefer Aurelia Grand Hotel only when the current user is actually a member.
- If the user has exactly one active workspace, select that workspace.
- If the user has multiple workspaces and no valid saved selection, stop with an explicit selection error rather than silently selecting a tenant.
- The existing hidden workspace switcher behavior is unchanged. This correction does not yet implement a visible multi-workspace picker.

Commit: `045d268683ef2e7c2b6fd4307423d443f6f33618`.

### Preview deployment

Cloudflare Pages project `vellara`, preview environment:

- Deployment ID: `7592a355-9c80-4cda-a192-e37fcc35a8fc`
- Preview URL: `https://7592a355.vellara-37a.pages.dev`
- Source branch: `feat/vellara-full-desk-integration`
- Source commit: `045d268683ef2e7c2b6fd4307423d443f6f33618`
- Queued, initialize, clone, build, and deploy stages all reported success.
- No production deployment, migration, schema change, or additional database write was made as part of this code correction.

### Next verification

Open the new preview URL while signed in as `ericdabankah23@gmail.com`. Confirm that the desk opens `VELLARA Isolation QA Workspace` rather than showing the Aurelia membership error. Then test actual cross-tenant API access in both directions using the two authenticated browser sessions. A successful preview build alone does not prove RLS isolation.

Phase Zero remains open until the authenticated second-account workspace load and cross-tenant read/write denial checks pass. Do not begin Phase One before those tests pass.


## 17. Walk-in availability guard and public catalog hardening (2026-12-28)

The owner approved implementing both fixes and deploying them to production only after isolated CI verification passed.

### Changes and CI evidence

- Added migration `20261228120000_require_bookable_property_for_walkin.sql` on `feat/vellara-full-desk-integration`. It adds a database trigger that rejects `source='walk_in'` reservations unless the associated property belongs to the organization, is hospitality, has active status, and has `is_available=true`. Non-walk-in reservation sources are not changed by this trigger.
- Added pgTAP coverage in `supabase/tests/019_walkin_property_availability.test.sql` for unavailable-property rejection, available-property acceptance, and non-walk-in unaffected behavior.
- The public catalog Edge Function source was corrected to filter properties by both `status='active'` and `is_available=true`; signed media IDs are derived only from the filtered rows.
- CI workflow: [Database migration verification](https://github.com/ericdabankah/Vellara/actions/runs/52295786323), run ID `52295786323`, commit `731566eb7cc06d11001a98f55930dce0036a454d`.
- Result: **SUCCESS**. All 11 workflow steps completed successfully, including fresh isolated database startup, baseline migration replay, legacy inventory seed, all remaining migration replay, database tests, PostgreSQL function lint, and stack shutdown.

### Production rollout and verification

The owner had explicitly authorized production rollout once tests passed. Following the successful CI result:

- Applied production migration version `20261228123547`, name `require_bookable_property_for_walkin`, to Supabase project `iztktfglrvdpnwtvefdw`.
- Production database read-back confirmed trigger `reservations_require_bookable_property_for_walkin` exists on `public.reservations`, invokes `private.enforce_walkin_property_availability`, and is enabled.
- Ran a production SQL transactional guard check using the internal-only Aurelia property `a901e335-820d-43d6-af46-46274ba78fff`, which has `is_available=false`. The attempted walk-in insert was rejected with the expected message: `Walk-in bookings require an active, guest-bookable hotel property.` The exception was caught inside a PL/pgSQL test block; no reservation was committed.
- Deployed `public-property-catalog` to production as Edge Function version **5**, status `ACTIVE`, `verify_jwt=false` retained. Read-back of deployed function source confirms the query includes `.eq("is_available", true)` alongside `.eq("status", "active")`.
- The public endpoint's live HTTP response could not be fetched from the execution environment because outbound DNS resolution was unavailable. Therefore, endpoint-level response verification remains **BLOCKED / NOT TESTED**. Do not claim the live public catalog response has been verified yet.
- No guest-facing availability was enabled for Aurelia QA property. No guest reservation or payment was created.

### Current Phase Zero checkpoint

- CI migration replay, pgTAP tests, and PostgreSQL function lint: **PASS**.
- Production walk-in guard migration and trigger: **DEPLOYED; production transactional rejection check PASS**.
- Public catalog availability filter: **DEPLOYED as Edge Function v5; deployed source verified**.
- Live public catalog HTTP response test: **BLOCKED / NOT TESTED** due execution-environment DNS resolution failure.
- The separate-account tenant isolation SQL simulations previously passed for the tested owner/workspace/property read paths in both directions, but they are not a full authenticated browser/API penetration test.
- Other channel/provider end-to-end tests (WhatsApp, SMS, phone, real payment) remain unverified.
- Leaked password protection remains unavailable on the current Supabase plan; Supabase returned an explicit message that HaveIBeenPwned-based protection requires Pro or above. No upgrade was made.
- **Phase Zero remains OPEN. Phase 1 is NOT authorized.** Continue Phase Zero verification only. Next useful check is a live HTTP request to the public catalog endpoint from a network that can resolve the Supabase project host, confirming Aurelia's unavailable QA property is absent from the returned `properties` array.

### Relevant source references

- Migration: `supabase/migrations/20261228120000_require_bookable_property_for_walkin.sql`
- Database test: `supabase/tests/019_walkin_property_availability.test.sql`
- Edge Function: `supabase/functions/public-property-catalog/index.ts`
- Feature branch: `feat/vellara-full-desk-integration`
- CI run: https://github.com/ericdabankah/Vellara/actions/runs/52295786323


## 18. Follow-up Phase Zero isolation and advisor recheck (2026-12-28)

### Cross-tenant write-denial simulations

Additional read-only/rollback-only PostgreSQL role simulations were run against production using the two test identities:

- Second account `7f06838b-a03a-41dd-a17c-32f1cbb9f4e0` attempted a no-op update of Aurelia Grand Hotel's QA property under role `authenticated`. The RLS-filtered UPDATE returned **0 affected rows**.
- Primary account `1f12e648-453d-48a8-bf56-cc742c1bae28` attempted a no-op update of the second account's organization row under role `authenticated`. The RLS-filtered UPDATE returned **0 affected rows**.
- Both checks used transactions and were rolled back. No row was changed.

These results extend the earlier cross-tenant SELECT simulations to UPDATE denial for these specific property/organization paths. They are still SQL role simulations, not signed-JWT browser/API penetration tests and do not prove every table, RPC, Edge Function, or storage path.

### Advisor recheck after production rollout

Supabase security, performance, and health checks all returned status `complete`. Findings remained:

- Leaked password protection disabled (warning; Supabase plan restriction previously confirmed).
- 10 RLS-enabled tables with no policies (info; ordinary client privileges on the previously inspected public tables were absent; private service-only paths still warrant review).
- 50 unindexed foreign keys (info).
- 35 unused indexes (info).
- No new critical issue was reported in the returned findings.

No advisor remediation, index changes, grants, policies, or Auth configuration changes were made.

### Public catalog request status

No Edge Function invocation logs were found for `public-property-catalog` in the inspected log window, so there is no live request result available from logs. A direct HTTP request from the current execution environment also failed before reaching Supabase because DNS resolution failed. The function's deployed version/source and database QA property's `is_available=false` state are verified, but the actual public HTTP payload is still **NOT TESTED**.

### Current next action

The remaining practical Phase Zero browser checks are:
1. Open `https://7592a355.vellara-37a.pages.dev/vellara-owner-desk#console` while signed in as `ericdabankah23@gmail.com` and confirm it opens `VELLARA Isolation QA Workspace`.
2. From a network/browser that can reach Supabase, open the public catalog endpoint for Aurelia using organization ID `32c43bc7-7fa2-4715-9072-ae93976cadcc` and confirm the response's `properties` array does not contain `Aurelia Grand Hotel QA Property` (ID `a901e335-820d-43d6-af46-46274ba78fff`).

Phase Zero remains OPEN; Phase One remains unauthorized.


## 19. Live public catalog check and voice usage limiter rollout (2026-12-30)

### Public property catalog live response

The owner manually opened the deployed public-property-catalog endpoint for Aurelia Grand Hotel and supplied the actual JSON response. It returned the Aurelia business profile with owner:false and an empty properties array. This confirmed the unavailable internal QA property was not exposed by the public catalog. The owner also tested a malformed workspace UUID and received: {"error":"A valid workspace ID is required."}

These are owner-confirmed live endpoint checks, superseding the earlier not-tested status in sections 17 and 18.

### Voice quota implementation and CI

The owner approved implementing per-user usage limits for the authenticated receptionist-voice utility endpoint. The feature-branch migration and Edge Function source implement:

- Transcription: 5 requests per minute and 100 per UTC day per user.
- Speech generation: 10 requests per minute and 200 per UTC day per user.
- Atomic quota consumption serialized by user and action.
- Separate private quota buckets and usage-event records. Audio and transcript content are not stored in these records.
- Service-role-only table and RPC access; RLS enabled on both private tables.
- HTTP 429 responses with retry guidance when a quota is exceeded.
- Usage outcomes recorded for successful, empty, and upstream-failure results.
- The Edge Function authenticates the user before consuming quota and does not call Groq when the quota is denied.

The migration and pgTAP test are on feat/vellara-full-desk-integration. Isolated database CI run 52696567288 passed all 11 workflow steps. PR #94 was merged into the feature branch only; this was not a merge to main.

### Production rollout

After the owner explicitly approved both production actions:

- Applied migration 20261230064513_receptionist_voice_usage_limits to production Supabase project iztktfglrvdpnwtvefdw.
- Read-back confirmed both private tables and both quota RPCs exist.
- Read-back confirmed service_role can execute the consume RPC, authenticated cannot execute it, authenticated cannot read the usage table, and RLS is enabled on the usage table.
- Ran a rollback-only production RPC behavior test under role service_role: five transcription requests were allowed and the sixth was denied; ten speech requests were allowed and the eleventh was denied. The transaction was rolled back, so no test quota usage or usage events were retained.
- Deployed receptionist-voice as Edge Function version 4, status ACTIVE, with verify_jwt=true retained.
- Read back deployed source and confirmed it contains both quota RPC calls, HTTP 429 handling, and the existing authenticated-user check.

No Groq credentials were changed. No production hotel data, reservations, payments, or guest records were created or modified.

### Current Phase Zero checkpoint

- Public catalog live response and malformed-ID rejection: OWNER-CONFIRMED PASS.
- Voice quota migration: PRODUCTION APPLIED; schema and privilege read-back PASS.
- Voice quota behavior: PRODUCTION ROLLBACK-ONLY RPC TEST PASS for the minute limits.
- receptionist-voice version 4: ACTIVE; deployed source read-back PASS.
- A full signed-in browser request to receptionist-voice and an actual Groq transcription/speech request have not yet been performed after deployment. End-to-end voice functionality and real HTTP 429 behavior remain NOT TESTED.
- Cross-tenant signed-JWT/API penetration tests, storage upload/read denial tests, webhook signature/replay tests, and real booking/payment E2E remain outstanding.
- Phase Zero remains OPEN. Phase 1 is NOT authorized. Continue Phase Zero only.
