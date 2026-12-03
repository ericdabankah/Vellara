# VELLARA receptionist provider ingress: backend design

**Status:** ingress and leased inbox primitives implemented in draft PR #45; not deployed  
**Baseline:** `vellara-preview` + `feat/vellara-engine-integration-foundation`  
**Inspection date:** 2026-12-03

## Purpose

Define the trusted boundary between Retell voice / Meta WhatsApp webhooks and the VELLARA orchestration runtime. This document is a backend implementation contract. It does not introduce UI work, live database changes, provider credentials, or production endpoints.

## Live-schema findings

The current Supabase project already contains:

- `organization_phone_numbers`: tenant-owned E.164 number, verification state, lifecycle status.
- `phone_number_channels`: per-number channel and connection status.
- `receptionist_number_routes`: organization, phone number, receptionist instance, channel, priority and enabled state.
- `receptionist_instances`: tenant-owned receptionist configuration.
- `calls`: voice-call records with provider and provider call ID.
- `call_capacity_reservations`: leased call-capacity reservations.
- `subscription_provider_events`: a subscription-billing event ledger only.

The live schema does **not** currently contain the dedicated provider-connection registry or receptionist event inbox. The migration in PR #45 adds both under the private schema. The subscription event table must not be reused for customer voice or WhatsApp traffic.

## Trust boundaries

1. Provider webhooks are unauthenticated input until the exact raw request body has passed provider-specific signature verification.
2. The webhook payload is not allowed to choose `organization_id`, `receptionist_instance_id`, or a VELLARA phone-number row.
3. Tenant resolution comes only from a server-owned provider-connection registry joined to an active, verified `phone_number_channels` row and an enabled `receptionist_number_routes` row.
4. The provider's connection identifier must map to exactly one active VELLARA channel connection. Zero or multiple matches are rejected and logged without creating a tenant event.
5. The normalized event is created only after signature verification, payload validation, provider-connection resolution, route validation and channel entitlement checks.
6. AI-generated tool calls are proposals, not authority. Each tool must independently authorize the organization, property, actor, customer confirmation requirement and current business state.

## Required connection registry

Migration target: `private.receptionist_provider_connections`.

| Column | Type | Requirement |
|---|---|---|
| `id` | uuid | Primary key |
| `organization_id` | uuid | Tenant owner |
| `phone_number_id`, `channel` | uuid, text | Composite FK to the matching `phone_number_channels` row |
| `provider` | text | Allowlisted: `retell`, `meta` |
| `provider_connection_id` | text | Retell agent / Meta phone-number identifier used for inbound mapping |
| `provider_account_id` | text nullable | Provider account / WABA identifier where relevant |
| `status` | text | `pending`, `active`, `suspended`, `revoked` |
| `verified_at` | timestamptz nullable | Set only after trusted verification/provisioning |
| `created_at`, `updated_at` | timestamptz | Audit timestamps |

Constraints and controls:

- Unique `(provider, provider_connection_id)` to prevent ambiguous tenant resolution.
- Composite integrity must ensure the linked channel belongs to the same organization. Use a composite foreign key or a trusted provisioning function; do not rely on application convention alone.
- No direct client writes. Provisioning is a privileged backend operation after owner/manager authorization.
- No provider access token, webhook secret or API key is stored in plaintext in this table. Keep signing secrets in Cloudflare secret bindings or an approved encrypted secret store.
- Deactivation/suspension must immediately stop new events from being accepted for that connection.

## Required durable event inbox

Migration target: `private.receptionist_provider_events`.

| Column | Type | Requirement |
|---|---|---|
| `id` | uuid | Primary key / VELLARA event ID |
| `provider` | text | `retell` or `meta`, constrained to the linked connection |
| `provider_event_id` | text | Provider idempotency key |
| `connection_id` | uuid | FK to the server-owned provider connection row |
| `organization_id` | uuid | Resolved server-side tenant |
| `phone_number_id`, `channel` | uuid, text | Resolved VELLARA channel identity |
| `receptionist_instance_id` | uuid nullable | Resolved enabled route target |
| `channel` | text | `voice` or `whatsapp` |
| `event_type` | text | Normalized allowlisted event type |
| `normalized_payload` | jsonb | Bounded normalized event only |
| `raw_payload_sha256` | text | Integrity / troubleshooting fingerprint, not raw body |
| `processing_status` | text | `received`, `processing`, `processed`, `retryable_failed`, `dead_letter`, `ignored` (connections with no active route are durably recorded as `ignored`) |
| `attempt_count` | integer | Retry accounting, bounded to 100 |
| `received_at` | timestamptz | Server receipt time |
| `next_attempt_at` | timestamptz nullable | Retry scheduling |
| `processed_at` | timestamptz nullable | Completion time |
| `last_error_code` | text nullable | Safe machine-readable failure |
| `correlation_id` | uuid | End-to-end trace ID |

Constraints and controls:

- Unique `(provider, provider_event_id)` for webhook replay protection.
- Index pending/retryable events by `(processing_status, next_attempt_at, received_at)`.
- Index tenant history by `(organization_id, received_at desc)`.
- Both tables live in the non-Data-API `private` schema, have forced RLS, and grant table access only to `service_role`. Existing `private` schema usage grants are deliberately preserved because existing RLS policies call private helper functions.
- Never store provider access tokens, authorization headers, raw audio, full media URLs, or unbounded raw webhook bodies.
- Keep only fields required for orchestration and operational debugging. Define explicit retention and deletion rules for message content and call metadata before launch.

## Implemented ingress boundary in PR #45

- `POST /v1/webhooks/retell` verifies Retell's raw-body signature, accepts the three stable lifecycle events (`call_started`, `call_ended`, `call_analyzed`), normalizes bounded metadata and calls the trusted database RPC.
- `GET /v1/webhooks/meta` performs the subscription challenge using a separate VELLARA verify token.
- `POST /v1/webhooks/meta` verifies the raw-body HMAC and normalizes WhatsApp message and delivery-status events. Media IDs remain opaque references; no media URL is fetched.
- `public.ingest_receptionist_provider_event` is executable only by `service_role`. It resolves organization and phone channel from the private registry, verifies the phone number and channel are active/verified, selects the highest-priority enabled active receptionist route, and writes the event atomically.
- If the provider connection is valid but no active route exists, the event is durably recorded as `ignored`. If the provider connection cannot be resolved, the RPC returns `unroutable` and the Worker responds with a retryable 503 instead of acknowledging an unpersisted event.
- The Worker requires Cloudflare secrets `SUPABASE_SERVICE_ROLE_KEY`, `RETELL_WEBHOOK_API_KEY`, `META_APP_SECRET`, and `META_VERIFY_TOKEN`. The endpoint remains unavailable until these are configured. No secret values are committed.
- The inbox stores normalized event data and a SHA-256 fingerprint, not the raw webhook body. Retell transcripts/recording URLs are not copied into this first ingress payload. WhatsApp text is retained because it is the customer message needed for downstream processing; retention and deletion policy remain a launch gate.

## Durable event worker implementation in PR #45

The worker migration adds four service-role-only RPCs:

- `claim_receptionist_provider_events(batch_size, lease_seconds)` atomically claims at most 50 ready events using row locks with `SKIP LOCKED`. It returns only rows claimed by that invocation.
- `renew_receptionist_provider_event_lease(event_id, lease_token, lease_seconds)` extends a current, unexpired lease. Worker heartbeats use this while a processor is still running.
- `complete_receptionist_provider_event(event_id, lease_token)` marks an event processed only when the current lease token matches and has not expired.
- `fail_receptionist_provider_event(event_id, lease_token, error_code)` releases a failed event with bounded exponential backoff and dead-letters after eight attempts. Only a short machine error code is stored, never an exception message or customer data.

Lease windows are bounded to 15-300 seconds, batch sizes to 1-50, and retry delays to at most one hour. Expired leases are reclaimed by the next claim call. The Worker batch runner is implemented and tested, but it requires an explicit event processor. No cron trigger is enabled yet: events must not be claimed and repeatedly failed while the AI orchestration handler is still under construction.

## Ingress lifecycle

1. Enforce method, content type and strict body-size limit before parsing.
2. Read the raw body once. Verify Retell's timestamped signature or Meta's HMAC signature against the untouched bytes.
3. For Meta, handle GET subscription challenge separately from POST event ingestion. Meta signatures do not carry a timestamp, so the durable unique event key is mandatory for replay suppression.
4. Parse and normalize the provider-specific payload. Reject unsupported event types and malformed identifiers. Never fetch provider-supplied URLs during webhook processing.
5. Resolve provider connection ID against the active server-owned registry.
6. Resolve the active channel and enabled receptionist route. Confirm subscription entitlement / channel capacity before accepting a billable voice session.
7. Insert the normalized event into the durable inbox with a unique provider/event key. Duplicate key means acknowledge the already accepted event without reprocessing.
8. Acknowledge the provider only after durable persistence succeeds. Return retryable 5xx for transient persistence failures; do not acknowledge an event that was never stored.
9. A worker claims events with a lease / row lock, increments attempts and dispatches the normalized event to orchestration.
10. Successful handling marks the event processed. Transient failures schedule bounded retries with backoff. Permanent schema/authorization failures go to dead letter and alert operations.
11. All downstream side effects (messages, bookings, payments, notifications) require their own idempotency key. Inbox deduplication alone does not make downstream actions exactly-once.

## Provider-specific safeguards

### Retell voice

- Verify the documented Retell webhook signature and timestamp against the exact raw body.
- Enforce a small timestamp tolerance and reject malformed/stale signatures.
- Map the Retell agent/connection identifier through the registry, not caller/callee values supplied in the payload.
- Use provider call ID as the call-level idempotency key; event ID remains the inbox idempotency key.
- Validate call lifecycle transitions before updating `calls`; late or duplicate events must not regress a terminal call state.

### Meta WhatsApp

- Verify `X-Hub-Signature-256` using the Meta app secret and exact raw body.
- Handle webhook subscription challenge using a separate VELLARA verification token.
- Resolve Meta phone-number ID through the provider connection registry and match the active WhatsApp channel.
- Normalize message IDs as idempotency keys. A webhook may contain multiple messages/status updates, so each independently addressable provider event must be persisted and deduplicated.
- Do not download media during initial webhook acknowledgement. Store an opaque media reference and fetch it later through a controlled worker using the provider API token.

## Runtime and delivery gates

- [x] Migration reviewed against the live schema and existing composite constraints.
- [x] Migration and pgTAP isolation tests added to PR #45; execution is pending GitHub Actions.
- [ ] RLS and explicit grants tested with anon, authenticated and service_role.
- [ ] Provider connection provisioning derives tenant and actor from verified server context.
- [ ] Retell and Meta signature fixtures include valid, invalid, stale and replay cases.
- [ ] Duplicate webhook delivery creates one inbox event.
- [ ] Ambiguous, inactive or unverified connection is rejected.
- [ ] Provider acknowledgement occurs only after durable insert.
- [ ] Worker lease prevents concurrent processing of the same event.
- [ ] Retry/dead-letter behaviour is bounded and observable.
- [ ] No live provider credentials or real customer events used in automated tests.

## Explicit non-goals for this slice

- No AI model calls or prompt orchestration.
- No outbound WhatsApp or voice provider calls.
- No booking, payment, receipt or guest mutation tools.
- No changes to the existing guest Paystack checkout flow.
- No use of `subscription_provider_events` for receptionist events.
- No live database mutation or deployment.
