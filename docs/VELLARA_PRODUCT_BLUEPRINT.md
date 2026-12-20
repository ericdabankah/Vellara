# VELLARA Product Blueprint

**Version:** 1.0  
**Status:** Working product baseline  
**Prepared:** 12 December 2026  
**Repository:** https://github.com/ericdabankah/Vellara

## 1. Executive summary

VELLARA is a multi-tenant business communications and operations platform built around an AI receptionist. It connects customer conversations to real business workflows: answering enquiries, handling inbound and outbound calls, managing WhatsApp and SMS conversations, presenting business offerings through customer-facing mini-websites, processing bookings or sales, verifying payments, issuing receipts, and escalating exceptional cases to people.

VELLARA is not merely a chatbot, call-answering tool or dashboard. Its value is the connected journey from customer enquiry to an authorized and verifiable business outcome.

## 2. Vision

Make professional customer communication and essential business operations accessible to businesses that cannot afford, staff or manage a full-time reception and customer-service operation. Give each business a dependable digital receptionist and connected operating desk while preserving human control over sensitive decisions.

## 3. Problem being solved

Many small and growing businesses lose customers and revenue because calls and messages are missed, enquiries are answered slowly, business information is inconsistent, and bookings or payments require manual follow-up. Conversations are scattered across phone calls, WhatsApp and SMS, while prices, property details, availability and customer records are maintained separately.

This causes slow responses, repeated staff work, outdated quotes, missed leads, weak payment verification and poor visibility into customer interactions. Different industries also have different operational needs, so one generic dashboard and workflow cannot serve every business well.

## 4. Product goals

1. Improve customer response coverage through reliable inbound calls, outbound calls and messaging.
2. Convert enquiries into measurable outcomes: qualified leads, viewings, bookings and paid orders.
3. Keep the business desk, AI receptionist and mini-website synchronized with one authoritative set of business data.
4. Provide secure, logically isolated workspaces for multiple businesses and their authorized staff.
5. Automate routine tasks while escalating uncertain, sensitive or approval-required actions to a human.
6. Give owners visibility into conversations, bookings, payments, service activity and exceptions.
7. Support business-specific templates on shared, reusable platform foundations.

## 5. Success measures

Measure call answer and missed-call rates, response latency, conversation resolution, lead-to-booking conversion, message delivery, payment verification and reconciliation exceptions, stale-data incidents, cross-tenant security test results, queue health, uptime, onboarding completion and active business usage. Set numerical targets only after collecting pilot baselines.

## 6. Users and roles

- **Owner / administrator:** owns workspace, configures business, channels, staff, listings, policies and approvals.
- **Staff:** performs permitted operational tasks.
- **AI receptionist:** handles customer interactions and actions within explicit business permissions.
- **Customer:** calls, messages, browses the mini-site, requests services/bookings, pays and receives updates.
- **Platform operator:** maintains platform health and support with least-privilege access to tenant information.

## 7. Onboarding and account flow

1. Account creation or sign-in.
2. Email verification, forgot-password and secure password recovery.
3. Business profile setup.
4. Business type and, where needed, subtype selection.
5. Subscription plan and trial selection. A 10-day trial is a proposal and must be configurable, not hardcoded.
6. Workspace provisioning, owner membership, default roles and selected template.
7. Guided channel setup for voice/SIP, WhatsApp and SMS.
8. Business setup: properties, rooms, services, products, prices, availability, policies and media.
9. Guided test calls, messages, bookings and payment scenarios.
10. Setup summary and entry to the business desk.

Authentication must use a trusted auth provider. Workspace selection is not authorization: every backend operation must independently verify membership and role. Users may belong to multiple workspaces and need explicit workspace switching.

## 8. Business templates

Build shared platform foundations with configurable vertical-specific modules, rather than separate codebases or physical databases for every business.

### Hospitality / hotels
Properties, room types, rooms, capacity, amenities, images, rates, availability, occupancy, reservations, guest profiles, arrival/departure dates, check-in/check-out, room assignment, deposits, balances and receipts. Define cancellation, no-show, extension and overbooking rules.

### Real estate
Listings, property types, locations, images, prices, descriptions, features, listing status, leads, viewing requests, agent assignment, follow-up and negotiation records. Distinguish enquiry, viewing, offer, reservation, deposit and completed sale/lease.

Add other verticals only after their records, workflows, permissions, payment rules and customer journey are specified and tested.

## 9. Business desk

The desk should provide:
- Overview of activity, channel status, urgent items and tasks needing human attention.
- Calls and records with direction, timestamps, duration, outcome, staff assignment and recording/transcript availability subject to consent and law.
- Unified customer inbox with channel identity and conversation assignment.
- Bookings, reservations, leads and their lifecycle.
- Properties, rooms, services or products with images, prices, capacity and availability.
- Payments, receipts, provider references and reconciliation state.
- Business settings, operating hours, AI permissions, channel connections, team access, notifications and billing.
- Secure logout and workspace switching.

Show tools appropriate to the selected business template. Production UI must use real records, not placeholder/sample data.

## 10. Voice and telephony

Voice is the highest-priority customer communication channel. The existing AI voice implementation is a foundation, not a final quality sign-off.

Requirements:
- Receive inbound calls and make authorized outbound sales, reminder and follow-up calls.
- Answer from current tenant-scoped business information.
- Support human transfer or callback/task escalation with context.
- Handle interruptions, silence, corrections, accents, noisy environments and uncertain speech gracefully.
- Confirm critical details before creating/changing bookings, quoting exceptional prices or initiating payments.
- Persist call lifecycle and outcomes; do not report a dropped call as completed.
- Validate SIP provider authentication, connectivity, codecs, DTMF, caller ID, routing, concurrency, failover, billing and SLA before provider commitment.
- Test naturalness, latency, speech recognition, turn-taking, interruption handling and safe action execution independently of SIP connectivity.

Outbound calls must respect consent, permitted calling windows and opt-out rules. Call recording and retention need explicit policy.

## 11. WhatsApp and SMS

### WhatsApp
Connect each business's authorized WhatsApp Business channel through a supported API/provider. Verify webhook signatures, deduplicate events, retry safely, track delivery/read/failure states where available, support approved media and templates, customer identity matching, staff takeover and mini-website sharing.

### SMS
Use a provider-neutral adapter. Support payment prompts, booking confirmations, reminders, receipts and follow-ups. Track queued/submitted/sent/delivered/failed/unknown where supported. Never blindly retry ambiguous sends; reconcile using provider references or audited manual review. Enforce consent, opt-out and local/provider rules.

## 12. Mini-website and customer conversion

Each business receives a customer-facing mini-website generated from approved, published business data. Show current listings, rooms, services, images, descriptions, prices, capacity and availability. Customers can enquire, request a viewing, select a service/room or begin approved checkout.

Negotiation must be controlled: record requested price, allowed range, approver and final agreed amount. Show terms, cancellation/refund policies, business contact and privacy information. Never expose private desk data, customer records or unpublished listings. Propagate updates and invalidate stale cached content.

## 13. Payments and receipts

Paystack was previously selected for secure checkout and receipt work; MTN payment options are also being evaluated. Keep payment integration behind a provider adapter until the provider decision is validated against APIs, webhooks, settlement, refunds, reconciliation and commercial terms.

- Create payment intents server-side, tied to tenant, customer, amount, currency and business transaction.
- Verify provider callbacks or query provider from backend using trusted credentials.
- Validate signatures, references, amount, currency and expected state.
- Use idempotency keys and unique provider references.
- Keep payment state separate from booking/order state.
- Only fulfil a booking/order after configured verification and authorization pass.
- Generate receipts from verified transaction data.
- Reconcile accepted payments with missing/delayed callbacks.
- Never store raw card data or expose provider secrets in frontend code.

A frontend success screen or customer claim is not proof of payment.

## 14. Human support and AI permissions

Escalate when a customer requests a person, confidence is low, misunderstandings repeat, a complaint arises, or the request involves exceptional pricing, refunds, sensitive data or unsupported actions. Staff need a queue with priority, reason, customer context and conversation history. Support live transfer where feasible; otherwise create callback/task workflows.

AI permissions must be configurable per business and action. Default refunds, exceptional discounts, sensitive changes and consequential commitments to human approval. Record approvals and overrides with actor, timestamp, reason and before/after values.

## 15. Tenant data architecture

Recommended initial model: shared PostgreSQL with tenant-scoped records, strong row-level security (RLS), backend authorization and carefully controlled service-role operations. A separate physical database per business is not required initially and adds operational complexity. Logical isolation must nevertheless be strict.

- Every tenant-owned record must be associated with the correct tenant.
- Use RLS for user-facing access and explicit membership/role checks in backend functions.
- Never expose service-role credentials to clients.
- Background jobs, webhooks, AI tools and provider callbacks must resolve tenant from trusted server-side references, not untrusted client-supplied IDs alone.
- Test cross-tenant reads/writes, storage, search, exports, realtime and AI retrieval.
- Keep tenant data, platform configuration and provider credentials separate.

## 16. Synchronization and source of truth

The database is the source of truth. Desk, mini-website, AI knowledge context and messaging workflows consume the same canonical records.

When an owner changes a property, room, price or availability:
1. Save the change transactionally.
2. Emit a durable domain event/change signal.
3. Update dependent views, mini-site and AI context reliably.
4. Show freshness/processing state if propagation is delayed.
5. Prevent stale data from overwriting newer versions.
6. Handle unpublishing/deletion so cached content is not resurrected.

Use transactional outbox patterns for external side effects. Event handlers must be idempotent, observable and safely replayable. Retrieve volatile facts such as price and availability from current structured data at request time, not solely from static AI summaries.

## 17. Security, privacy and reliability

Apply least privilege, encryption in transit/at rest, encrypted provider credentials, signed webhooks, replay protection, rate limits, idempotency and audit trails. Define retention, deletion and export policies for business records, recordings, transcripts and messages. Provide appropriate notices and consent for recording, automated calls and marketing messages. Review applicable Ghanaian data protection, communications, consumer and payment obligations with qualified advisers.

Monitor database health, API errors, queue depth, webhook failures, provider latency, call failures and payment exceptions. Use structured logs and correlation IDs without unnecessary personal/payment data. Document backup scope, frequency, retention, restore procedure and recovery objectives. A JSON/table export is not a full database backup. Test restoration outside production. Separate development, staging and production credentials.

## 18. Delivery phases

1. Product/architecture baseline and acceptance criteria.
2. Secure platform foundation: authentication, workspace membership, tenant isolation, business profile and audit.
3. Complete one vertical, preferably hospitality, end to end.
4. Canonical business data and mini-site synchronization.
5. Payment state machine, verification, receipts and reconciliation.
6. WhatsApp and SMS connections, webhooks, durable queues and safe retry/manual review.
7. Voice pilot: SIP connectivity, natural conversation, handoff, consent and failure recovery.
8. Controlled real-business pilot, measurement and expansion to other verticals.

## 19. Definition of done

- Authentication, recovery, logout and workspace switching pass browser tests.
- Automated tests prove users and AI cannot access another tenant's records/files.
- First vertical works with real database records and no production placeholders.
- Create/edit/unpublish/delete changes propagate to desk, mini-site and receptionist context.
- Payment success, failure, duplicate/delayed callbacks, reversals and reconciliation are tested.
- Messaging duplicate webhooks, timeouts, ambiguous sends, callbacks and retries are tested.
- Voice inbound/outbound, quality, interruptions, handoff and failure recovery are tested.
- Monitoring, alerts, backup/restore, support and rollback are documented.
- CI passes, migrations reviewed, provider tests complete, and explicit release approval recorded.

## 20. Senior developer recommendations

1. Finish one complete hospitality journey before building many verticals.
2. Keep shared multi-tenant foundations and configurable templates; enforce isolation in the database and backend, not only the frontend.
3. Prove call connectivity separately from AI voice quality.
4. Treat payments as a state machine, not a success screen.
5. Give AI explicit permissions and require human approval for sensitive actions.
6. Pilot with a small number of real businesses before scaling.
7. Do not deploy on CI alone; verify browser flows, provider behavior, tenant security, reconciliation, backups and rollback.

## 21. Open product decisions

- Confirm hospitality as the first production vertical.
- Confirm MTN Unicom SIP Trunk direct-connect capability, technical requirements, pricing and SLA.
- Decide whether to retain or replace the current AI voice runtime after measured tests.
- Decide Paystack versus MTN payment options after technical/commercial validation.
- Confirm trial duration and plan rules.
- Decide whether live call transfer is required for pilot or callback is acceptable.
- Define negotiation limits and approval roles.
- Define staff roles and call recording/retention policy.
- Select initial pilot businesses.

## 22. Known implementation context (must be revalidated)

This is a continuity snapshot, not a live audit:
- Repository: `ericdabankah/Vellara`; stack: Cloudflare, GitHub and Supabase.
- Supabase project ID: `iztktfglrvdpnwtvefdw`.
- PR #55 release candidate was squash-merged into `feat/production-desk-shell-migration` at `83e781b6c12063278bf27fc0e6b5d0549e3d7cbc`.
- PR #56, `fix/delivery-reliability-hardening`, was open/draft at last check. Latest known head: `905bf53dd105a2d25a04ceebf15abef972fa9ea5`. It hardens WhatsApp event claims and outbound reply intent/status correlation, and adds SMS ambiguous-outcome reconciliation/manual resolution. It was not merged or deployed at last check.
- Earlier CI passed on an intermediate PR #56 commit; latest head CI needed rechecking at last check.
- Six WhatsApp/SMS migrations and nine channel Edge Functions were pending production promotion at last known review. No claim of production deployment should be made without rechecking.
- Production receptionist functions are protected; never overwrite them casually.
- Paystack integration was planned; only the secret/configuration explicitly verified in the current project should be assumed present.
- MTN Unicom SIP Trunk is under investigation; direct AI-app connectivity is unconfirmed.
- Current voice experience was judged too robotic and needs quality evaluation.
- Manual table JSON export exists but is not a complete PostgreSQL backup or restore-tested.
- No live provider E2E should be claimed until credentials, test accounts and delivery/call tests have actually been run.

## 23. Immediate next steps

1. Recheck PR #56 status and CI on its current head.
2. Build a requirements-to-implementation matrix: Implemented, Partially implemented, Missing, Blocked or Not verified, with evidence.
3. Audit production schema, RLS, Edge Functions, frontend and provider configuration against the first hospitality journey.
4. Agree exact acceptance criteria for that end-to-end journey.
5. Complete tenant/auth authorization review.
6. Validate MTN SIP and choose payment provider from documented evidence.
7. Test in staging before production migration/provider activation.
8. Promote only through a separately approved release plan with backup, rollback and post-deployment verification.

## Appendix: Product boundary

VELLARA coordinates customer communication and approved business workflows. It does not replace a business's legal, accounting, property-management or payment-provider obligations. The business remains responsible for its policies, prices, inventory accuracy and final authorization.
