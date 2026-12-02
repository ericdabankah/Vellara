# VELLARA Engine Architecture & Integration Contract

**Version:** 1.0.0  
**Status:** Draft for product, backend, frontend and database/security review  
**Prepared:** 2026-12-02  
**Base:** `vellara-preview` at `ea630b36ed150e70790afcb6d1a1053a986c7c20`  
**Scope:** Architecture and contracts only. This document does not authorize schema changes, provider provisioning, secret changes, merges or deployments.

## 1. Purpose

Define one authoritative backend engine for VELLARA. Voice, WhatsApp and customer mini-websites are channels into the same business operations and transaction services. They must not implement separate booking, availability, guest, payment or receipt logic.

The AI may interpret requests and propose tool calls. VELLARA's server-side domain services and database enforce identity, tenant scope, permissions, business rules and state transitions. Supabase remains the durable source of truth.

## 2. Audit baseline and implementation status

Status labels:
- **LIVE:** inspected in the connected Supabase project.
- **IN REPOSITORY:** source or contract exists in a GitHub branch, but this does not prove deployment.
- **PARTIAL:** a foundation exists; the end-to-end capability is incomplete.
- **MISSING / UNVERIFIED:** not established by this audit.

### 2.1 Live Supabase baseline

Read-only inspection on 2026-12-02 found:
- 38 recorded migrations.
- 34 public application tables.
- 10 active Supabase Edge Functions.
- Public tables include organizations, memberships, business profiles, subscription catalogue/entitlements/prices, organization subscriptions, provider events, phone numbers/channels, receptionist instances/routes, calls/call capacity, properties, room types, rooms, real-estate units, property media, guests, reservations, folios, folio items, payments, receipts, receipt links/deliveries, guest pass tokens, checkout manager reviews, activity events and audit logs.
- Active Edge Functions include checkout-payment-start, checkout-payment-status, checkout-verify, checkout-complete, checkout-manager-review, issue-guest-pass, paystack-webhook, receipt-verify, receipt-link-issue and public-property-catalog.

Existing database operations identified include atomic walk-in booking, check-in/guest-pass issuance, checkout/payment finalization and Paystack payment application. Reuse and verify these operations before adding alternatives.

### 2.2 Repository baseline

The application working branch is `vellara-preview`. The default `main` branch is not the active application integration base.

The separate `feat/receptionist-orchestration-core` branch contains:
- normalized voice/WhatsApp contracts;
- Retell and Meta signature-verification helpers;
- normalized event validation and tests;
- a provider-event inbox design.

Its PR #25 is closed and unmerged. It is useful source material, not an integrated or deployed receptionist runtime.

The separate `feat/owner-desk-operational-commands` branch is PR #38, currently open and unmerged. It contains an expanded Worker command foundation and operational command work. Review and reconcile it before porting anything into the working application branch.

The Paystack webhook ingress PR #27 and subscription payment-attempt ledger PR #28 are open and unmerged. PR #28 is explicitly a reference design, not an applied migration. Do not treat either PR as live functionality.

The inspected receptionist Worker entrypoint currently exposes only:
- GET /health
- GET /v1/me
- GET /v1/organizations
- POST /v1/organizations

The Worker entrypoint inspected on the receptionist branch does not yet implement the AI orchestration loop, provider webhook routes or operational tool execution.

### 2.3 Important billing discrepancy

The live subscription catalogue currently has four listed plans and active monthly price rows, but the inspected price provider is `manual`. Starter has a configured phone-number entitlement; Growth, Premium and Enterprise have pending/incomplete entitlement configuration. The payment-attempt-ledger PR documentation describes an earlier catalogue state. The live database must be treated as current, and the discrepancy must be reconciled before subscription checkout is enabled.

Hotel/customer checkout and VELLARA subscription billing are separate payment domains. Do not conflate their references, ledgers, activation rules or settlement destinations.

## 3. Target architecture

```
VOICE (Retell)       WHATSAPP (Meta)       MINI-WEBSITE
     |                    |                     |
     +--------------------+---------------------+
                          |
                 CHANNEL ADAPTERS
       signature verification / normalization
                          |
                 VELLARA API GATEWAY
       authentication / tenant resolution / rate limits
                          |
                 CONVERSATION ENGINE
       context / state / human handoff / idempotency
                          |
                 AI ORCHESTRATOR
       OpenAI reasoning / approved tool selection
                          |
                 DOMAIN TOOL GATEWAY
       schema validation / permission / confirmation
                          |
              BUSINESS OPERATIONS SERVICES
       inventory / availability / guests / reservations
       check-in / checkout / folios / receipts
                          |
                  PAYMENT SERVICES
       customer checkout / subscription billing
                          |
                  SUPABASE SOURCE OF TRUTH
       RLS / RPCs / durable records / audit trail
                          |
              EVENT + NOTIFICATION SERVICES
       WhatsApp / voice response / receipts / alerts
```

These are logical modules, not a requirement to deploy many independent microservices. Start with the existing Cloudflare Worker and Supabase Edge Functions as a modular system. Split deployment units only when a concrete security, scaling or reliability need justifies it.

## 4. Trust boundaries and non-negotiable rules

1. Browser sessions authenticate through Supabase Auth. User identity is derived from a verified token, never from request JSON.
2. Tenant membership, organization status, property assignment, role and module entitlements are resolved from trusted database state for each protected operation.
3. Ordinary user-scoped reads and commands use the caller's JWT and remain subject to RLS.
4. Provider callbacks and privileged server workflows use narrowly scoped server credentials. Service-role access is never a shortcut for browser requests.
5. Provider webhook signatures are verified against the untouched raw request body before parsing or trusting the payload.
6. Organization identity is resolved from a server-owned provider-connection registry. Never trust a tenant ID supplied by a provider payload or customer.
7. Every state-changing command validates current state, actor permission, tenant ownership and idempotency.
8. AI output is untrusted input. Tool names and JSON arguments are validated against a server-owned allowlist and schemas.
9. The AI cannot directly write database rows, set payment status, override availability, issue refunds, change entitlements or bypass staff approval.
10. Never expose provider secrets, service-role keys, hidden prompts, private reasoning or raw infrastructure errors to the browser or customer.
11. Money is stored as integer minor units (GHS pesewas). Currency, expected amount, provider reference and transaction identity are checked server-side.
12. Business checkout and VELLARA subscription checkout have separate ledgers and settlement configuration.
13. Every external event and retryable command has a stable idempotency key and durable processing outcome.
14. Live dashboard state is driven by persisted records or authorized backend events, never timers or optimistic assumptions presented as fact.

## 5. Canonical request and response conventions

### 5.1 API version

Canonical prefix: `/v1`. Preserve the existing direct JSON success-object convention and the current error shape:

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "The requested operation conflicts with the current state.",
    "request_id": "server-generated-id"
  }
}
```

Use stable HTTP status and error codes. Add `CONFLICT`, `PRECONDITION_FAILED`, `IDEMPOTENCY_CONFLICT`, `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` and `INVALID_UPSTREAM_RESPONSE` where required by the command contract. Never return raw SQL or provider errors.

### 5.2 Request metadata

- Server-generated `request_id` on every request.
- Optional validated client trace hint, never used as identity or authorization.
- `Idempotency-Key` required for retryable state-changing commands.
- Bounded JSON body size, strict content type and schema validation.
- Explicit timezone for date interpretation; organization timezone is the default for business operations.

### 5.3 Normalized event envelope

```ts
type VellaraEvent<T> = {
  event_id: string;          // stable unique provider or VELLARA event ID
  event_type: string;
  organization_id: string;   // server-resolved, never trusted from payload
  occurred_at: string;       // ISO 8601 UTC
  received_at: string;       // ISO 8601 UTC
  schema_version: 1;
  source: "retell" | "meta" | "vellara" | "paystack";
  correlation_id: string;
  data: T;
};
```

Persist event receipt before acknowledging where the provider contract permits. Deduplicate on provider + provider event ID. Use recoverable processing leases so a worker crash cannot strand an event permanently.

## 6. Logical service responsibilities

| Module | Owns | Must not own |
|---|---|---|
| Identity & tenant resolver | verified actor, active membership, organization and property scope | AI-selected tenant identity |
| Business context | business profile, timezone, currency, approved knowledge and enabled modules | arbitrary cross-tenant search |
| Conversation manager | channel conversation, participants, context version, AI/human control mode | booking or payment state |
| AI orchestrator | intent interpretation, response generation, proposing allowlisted tools | direct database writes or permission decisions |
| Tool gateway | tool schemas, authorization, confirmation, execution and result normalization | model-generated authority |
| Inventory & booking | availability, holds, reservations, amendments and cancellations | channel-specific booking rules |
| Guest service | canonical guest identity and guest profile linkage | unrestricted contact harvesting |
| Front-desk operations | check-in, check-out, folio, pass and receipt workflows | bypassing existing atomic RPC rules |
| Customer payment | customer payment attempt, Paystack verification, folio settlement | subscription activation |
| Subscription billing | plan/price snapshot, subscription attempt, activation and renewal | hotel folio settlement |
| Channel adapters | Retell/Meta payload validation, send/receive and call/message state | domain business rules |
| Notification & automation | durable jobs, retries, opt-outs, delivery outcomes | unverified payment confirmation |
| Audit & observability | actor, event, command, state transition and correlation trail | secrets or unnecessary sensitive content |

## 7. Proposed API surface

These are target route groups, not claims that the routes already exist. Before implementation, register exact request/response JSON schemas and permission requirements in the API contract.

### Existing Worker routes to preserve
- GET /health
- GET /v1/me
- GET /v1/organizations
- POST /v1/organizations

### Authenticated business operations
- GET /v1/organizations/{organizationId}/context
- GET /v1/properties and GET /v1/properties/{propertyId}
- GET /v1/availability
- POST /v1/reservations/holds
- POST /v1/reservations
- POST /v1/reservations/{reservationId}/cancel
- POST /v1/front-desk/check-in
- POST /v1/front-desk/check-out/quote
- POST /v1/front-desk/check-out/complete
- GET /v1/guests/{guestId}
- GET /v1/reservations/{reservationId}
- POST /v1/payments/customer/attempts
- GET /v1/payments/customer/attempts/{attemptId}

Use existing database RPCs and Edge Functions where they already implement the required atomic operation. Do not create route aliases that duplicate an existing function.

### AI and conversation orchestration
- POST /v1/ai/turns: accept a normalized inbound turn after identity/context resolution; return response and proposed tool calls.
- POST /v1/ai/tool-executions: validate and execute an approved tool call; require confirmation where policy demands.
- POST /v1/conversations/{conversationId}/handoff: request human control.
- POST /v1/conversations/{conversationId}/resume-ai: resume AI only when staff policy allows.
- GET /v1/conversations/{conversationId}: authorized conversation snapshot.

### Provider ingress and egress
- POST /v1/webhooks/retell
- POST /v1/webhooks/whatsapp
- GET /v1/webhooks/whatsapp: Meta subscription verification challenge
- POST /v1/webhooks/paystack/customer
- POST /v1/webhooks/paystack/subscriptions

Webhook endpoints authenticate provider signatures, resolve server-owned connections and persist events. They do not trust provider-supplied organization IDs.

### Subscription management
- POST /v1/subscriptions/checkout-attempts
- GET /v1/subscriptions/current
- POST /v1/subscriptions/cancel
- POST /v1/subscriptions/reconcile

The subscription checkout endpoints remain disabled until product prices, entitlements, billing policy and Paystack settlement configuration are explicitly approved.

## 8. AI orchestration contract

### 8.1 Turn lifecycle

1. Receive normalized channel event.
2. Verify provider authenticity (for provider ingress).
3. Resolve active provider connection and organization from server-owned records.
4. Deduplicate and persist inbound event.
5. Resolve or create conversation and participant.
6. Check conversation control mode. If human-controlled or closed, do not let AI respond automatically.
7. Load minimum necessary business context and conversation history.
8. Build model input from trusted server data and clearly delimit untrusted customer/provider content.
9. Ask OpenAI for a response and zero or more allowlisted tool proposals.
10. Validate tool name, schema, tenant/property scope and permission on the server.
11. Require customer confirmation or staff approval for sensitive operations.
12. Execute domain operation through existing RPC/Worker command.
13. Persist tool result and conversation state.
14. Generate final customer-facing response from verified result only.
15. Send through the originating channel adapter.
16. Persist outbound message/call outcome and delivery status.

### 8.2 Initial allowlisted hospitality tools

- `get_business_information`
- `search_properties`
- `get_property_details`
- `check_room_availability`
- `get_room_quote`
- `create_reservation_hold`
- `create_reservation`
- `get_reservation_status`
- `request_reservation_change`
- `request_reservation_cancellation`
- `get_guest_profile`
- `create_or_match_guest`
- `initiate_customer_payment`
- `get_payment_status`
- `request_human_handoff`

Check-in, checkout, refund, price override, room reassignment and staff/tenant administration are not autonomous AI tools in the first release. They require authenticated staff commands or explicit approval policy.

### 8.3 Confirmation policy

- Read-only information: no confirmation beyond normal conversational clarification.
- Availability and quote: no mutation; clearly state quote expiry and availability timestamp if applicable.
- Reservation hold: create a time-limited hold; do not represent it as confirmed.
- Reservation creation: summarize property, dates, room, guest and total; require explicit customer confirmation before commit.
- Payment: customer must complete provider checkout; AI cannot mark paid.
- Cancellation, refund, check-in/out and staff administration: authenticated staff workflow and applicable approval.
- Human takeover: immediately suspend automated replies until staff releases control.

### 8.4 AI safety and reliability

- Model may only call tools provided for that turn.
- Tool arguments are validated using strict JSON schema and server-side business rules.
- Never place secrets, payment credentials or unnecessary personal data in model context.
- Keep prompts and tool definitions versioned.
- Log model/provider, model version, latency, token/cost metrics and tool outcomes, not hidden chain-of-thought.
- Use timeouts, bounded retries and a safe fallback response.
- If a domain tool fails or returns uncertain status, the AI must say it could not complete the action and must not claim success.

## 9. Voice call tunnel

Target inbound flow:

1. Carrier/provider receives business number call.
2. Retell identifies the configured assistant/connection.
3. Retell webhook or call-control event reaches VELLARA.
4. VELLARA verifies signature against raw bytes and replay window.
5. VELLARA resolves the number/receptionist connection to one active organization.
6. VELLARA checks subscription entitlement and concurrency capacity.
7. VELLARA creates/updates the durable call and conversation record idempotently.
8. Conversation manager loads business context and control mode.
9. AI orchestrator returns speech text and approved tool proposals.
10. Tool gateway executes permitted business operation.
11. VELLARA returns the response using the provider's supported call-control interface.
12. Call lifecycle events update the desk and durable call record.
13. End-of-call processing stores permitted transcript/summary, duration, outcome and activity events.

The exact Retell transport mode (webhook, custom LLM WebSocket, call-control API or a combination) must be confirmed against the selected Retell product configuration before coding. Do not assume a webhook alone provides a real-time voice turn loop.

Capacity reservations must be acquired atomically and released on every terminal path, including timeout and provider failure.

## 10. WhatsApp message tunnel

1. Meta sends webhook to VELLARA.
2. VELLARA verifies `X-Hub-Signature-256` against raw body.
3. Normalize inbound messages, statuses and media references.
4. Resolve the receiving phone number to an active verified organization connection.
5. Deduplicate by provider event/message ID.
6. Persist message and conversation participant.
7. Respect AI/human/closed control mode and customer opt-out state.
8. Invoke the same conversation manager, AI orchestrator and domain tools used by voice.
9. Send reply through Meta Cloud API adapter.
10. Persist provider message ID and delivery/read/failure statuses.

Voice and WhatsApp share domain tools and context rules. They do not share provider payload formats or channel-specific delivery state.

## 11. Payment architecture

### 11.1 Customer business payments

Customer payment sequence:
1. Create a payment attempt from a server-calculated folio/booking amount.
2. Snapshot organization, reservation/folio, currency, amount in pesewas, business settlement destination, expiry and unique VELLARA reference.
3. Initialize Paystack from server using the approved business settlement arrangement.
4. Return only authorization URL and public reference to the client/channel.
5. Receive signed Paystack event and persist it idempotently.
6. Independently verify the reference with Paystack.
7. Compare exact amount, currency, status and transaction identity against the stored attempt.
8. Apply payment through the existing atomic database function.
9. Update folio/reservation according to explicit payment policy.
10. Generate immutable receipt snapshot and deliver through the selected channel.

A browser redirect is never proof of payment. Duplicate webhook deliveries must not double-settle a folio.

### 11.2 VELLARA subscription payments

Separate flow:
1. Resolve organization and authorized billing actor.
2. Read active plan, price and entitlement snapshot from database.
3. Create a dedicated subscription payment attempt and unique Paystack reference.
4. Verify the transaction server-side.
5. Atomically mark attempt and activate/update subscription.
6. Apply plan entitlements from trusted catalogue.
7. Reconcile provider events and renewal outcomes.

The proposed subscription attempt ledger in PR #28 is not live. Review it, reconcile against current live catalogue facts, generate a CLI migration, test locally and only then consider a migration PR.

### 11.3 Commercial rules requiring product approval

- VELLARA platform commission on customer business transactions: current stated requirement is 0%.
- Paystack provider fees are separate from VELLARA commission.
- Confirm whether business settlement uses each merchant's Paystack subaccount/dedicated merchant account and exactly how fees are borne.
- Approve subscription plan pricing, billing interval, grace period, cancellation, refunds, late-payment and renewal policies.
- Do not enable checkout for a plan with incomplete entitlements or unapproved provider price configuration.

## 12. Mini-website and channel handoff

Mini-sites are a public presentation and checkout channel over the same business inventory and transaction services.

- Public catalogue exposes only explicitly published business/property/room fields.
- Public availability is computed by the same inventory engine as staff and AI tools.
- Handoff links use opaque, signed, expiring tokens scoped to organization, conversation, customer session and permitted action.
- Never expose database IDs or broad organization authority as bearer access.
- Customer checkout uses the same payment-attempt service and webhook verification as other channels.
- The mini-site cannot mark payment successful or bypass reservation rules.
- After checkout, a normalized event returns the result to the conversation manager so the receptionist can send a follow-up.

## 13. Event, notification and automation processing

Use durable event records and recoverable jobs. Each job has:
- stable event/job ID;
- organization scope resolved by backend;
- event type and schema version;
- attempt count and next retry time;
- processing lease/lock expiry;
- terminal state and safe error category;
- correlation ID.

Retry transient provider/network failures with bounded exponential backoff and jitter. Do not retry permanent validation/authorization failures. Provide dead-letter/review handling and operational alerts.

Initial event reactions:
- reservation confirmed -> guest confirmation + business notification;
- payment verified -> folio settlement + receipt issue + guest notification;
- call missed -> missed-call activity + configured follow-up;
- human handoff -> notify assigned staff and pause AI;
- subscription entitlement changed -> update effective access;
- guest check-in/out -> update operational state and notify where configured.

Respect opt-outs, consent, provider messaging windows and channel-specific templates.

## 14. Security, privacy and operational controls

- Enforce RLS and test with real JWT roles, including cross-tenant and property-assignment cases.
- Verify every Edge Function's JWT mode and provider authentication method.
- Keep named Supabase secret keys narrowly scoped; a named key is not a restricted key if it still bypasses RLS.
- Store provider credentials only in server-side secrets.
- Add rate limits to public and authenticated endpoints.
- Protect against webhook replay, duplicate messages, duplicate reservations and duplicate payment settlement.
- Encrypt or minimize sensitive identity data; define retention and deletion policy.
- Record consent and privacy settings for recordings/transcripts.
- Never expose hidden chain-of-thought. Store operational summaries only.
- Monitor webhook lag, queue age, provider failures, call capacity, AI latency/cost, payment verification mismatch and notification delivery.
- Resolve current Supabase leaked-password protection warning before production sign-off.

## 15. Delivery phases and exit criteria

| Phase | Deliverable | Exit criteria |
|---|---|---|
| 0. Reconcile branches | Reviewed inventory of PR #25, #27, #28, #38 and current preview | Decide what to cherry-pick/rebase/rewrite; no blind merges |
| 1. Contracts | Approved OpenAPI/types, event envelope, permission matrix, state machines | Frontend/backend/database owners agree on exact contracts |
| 2. Domain core | Context, availability, holds, reservations, guest and front-desk commands | Integration tests prove tenant isolation and atomic transitions |
| 3. Payment core | Customer payment attempt ledger and verification/reconciliation | Duplicate, mismatch, expiry and retry tests pass |
| 4. Subscription billing | Separate subscription ledger and entitlement activation | Product pricing/policy approved; test-mode lifecycle passes |
| 5. Conversation store | Contacts, conversations, messages, control state, event inbox | Durable dedupe, human handoff and tenant scoping pass |
| 6. AI orchestrator | OpenAI turn loop and controlled tool gateway | Tool allowlist, confirmation and failure handling pass |
| 7. WhatsApp | Meta ingress/egress and status updates | Full enquiry-to-booking flow passes in test environment |
| 8. Voice | Retell call routing, real-time turn loop, call controls | Full inbound call and terminal-state tests pass |
| 9. Mini-sites | Published listings, scoped handoff and shared checkout | Customer journey passes without duplicate domain logic |
| 10. Notifications | Durable jobs, retries, templates, opt-outs | Delivery and recovery tests pass |
| 11. Production readiness | Security, monitoring, cost controls, runbooks and load tests | Formal release approval; no unreviewed production changes |

## 16. First implementation priorities

After contract review, implementation should proceed in this order:

1. Reconcile the open PR dependency chain and current preview source. In particular, review PR #38 before separately porting overlapping operational commands.
2. Verify live database function signatures, grants, RLS policies and exact Edge Function request/response payloads.
3. Finalize the tenant/organization context resolver and permission matrix.
4. Define and test canonical domain commands for availability, reservation holds, booking, check-in/out and folio.
5. Finalize the customer payment attempt ledger and webhook reconciliation.
6. Only then wire the AI tool gateway to those tested domain commands.

No new schema migration is proposed by this architecture document.

## 17. Open product decisions

These must be resolved before the relevant capability is enabled:
- Exact subscription prices and plan entitlements for all four plans.
- Business merchant settlement model and fee responsibility.
- Reservation hold duration and expiry policy.
- Deposit/full-payment rules and when a reservation becomes confirmed.
- Cancellation, refund, no-show and late-payment policies.
- Human handoff routing, staffing hours and escalation timeout.
- Voice recording/transcript consent, retention and deletion.
- WhatsApp template ownership, opt-out and messaging policy.
- Supported business categories and the exact first-release hospitality scope.

## 18. Acceptance and approval

This is an architecture contract draft, not evidence of implementation or production readiness.

| Reviewer | Approval |
|---|---|
| Product owner | Pending |
| Backend / AI | Pending |
| Database / security | Pending |
| Frontend | Pending |
| Operations / payment policy | Pending |

No migration, secret rotation, provider provisioning, branch merge or deployment is authorized by this document.
