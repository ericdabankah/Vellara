# VELLARA provider-neutral SMS architecture

## Design boundary

The receptionist engine uses the shared `sendSms` dispatcher. It does not call MNotify, Twilio, Hubtel, Termii, or any SMS vendor directly. Provider credentials and API details remain inside server-side adapters.

Every adapter implements `SmsProviderAdapter` with a stable code, credential validation, and a send method that maps VELLARA's normalized request to the provider API and maps the provider response back to `SmsSendResult`.

## Supported adapters

### MNotify (Ghana-first)

- Adapter code: `mnotify`.
- Endpoint: `POST https://api.mnotify.com/api/sms/quick`.
- Authentication: API key in the query parameter, as required by the documented BMS API. Never log the request URL because it contains the tenant's API key.
- Request body: one local-format recipient, sender ID, message, and non-scheduled flags.
- VELLARA E.164 Ghana numbers (`+233XXXXXXXXX`) are converted to local `0XXXXXXXXX` format.
- The quick-send adapter accepts Ghana destinations only. It rejects other destinations instead of silently attempting a partial send.
- Delivery reports are polled by the protected `engine-sms-reconcile` worker using the MNotify campaign report endpoint.

### Twilio

- Adapter code: `twilio`.
- Endpoint: Twilio Programmable Messaging Messages resource.
- Authentication: HTTP Basic using Account SID and Auth Token.
- Request: form-encoded `To`, `From`, and `Body` fields.
- Supports E.164 destinations; sender availability and country-specific restrictions remain controlled by the Twilio account configuration.
- Inbound messages and outbound status callbacks are received by `engine-sms-webhook`, which validates Twilio's `X-Twilio-Signature` before accepting events.

## Implemented message lifecycle

1. A trusted server-side operation writes the assistant/owner message and an `sms_outbox` row in one database transaction.
2. The protected `engine-sms-dispatch` worker claims queued rows using a database lease and calls the selected provider adapter.
3. Provider acceptance is recorded separately from handset delivery. A provider-accepted message is `sent`, not necessarily `delivered`.
4. Twilio status callbacks are signature-verified and applied to the matching outbox record. MNotify delivery reports are polled by `engine-sms-reconcile`.
5. Unknown send outcomes are not automatically resent. They require reconciliation because a timeout can occur after the provider accepted the message.

The outbox uses tenant-scoped idempotency keys and database constraints to prevent duplicate enqueue operations and cross-tenant associations. Provider calls are never made inside a database transaction.

## Inbound SMS scope

- Twilio inbound messages are accepted only after signature validation and destination-number route validation.
- Verified events are stored in the channel-event ledger and processed asynchronously by `engine-sms-inbound`.
- The inbound worker resolves the tenant and active receptionist, stores the guest turn, generates a response, and queues the reply through the transactional outbox.
- MNotify inbound SMS is **not supported** by this implementation. The available MNotify integration covers outbound sending and delivery-report polling only. Do not advertise MNotify inbound support unless the provider supplies a documented inbound API and authentication/signature contract.

## Owner Desk replies

The `engine-sms-owner-send` endpoint accepts an authenticated Supabase user session. It verifies the user's identity, while the database enqueue function independently checks active owner/manager membership. The browser supplies the conversation and message text; the server/database derives the recipient, sender, provider, and verified business number from the tenant's records.

Owner replies and automated receptionist replies use the same outbox and dispatch worker.

## Error and duplicate-send policy

- HTTP 429 and 5xx provider responses are classified as retryable where the adapter can establish that the provider rejected the request.
- Provider validation/authentication errors are non-retryable.
- Network failures after transmission can have an ambiguous outcome. They are classified as `unknown` and must not be blindly resent.
- The VELLARA idempotency key prevents duplicate enqueue operations. The current provider APIs do not both guarantee native idempotency for the send operation, so this does not prove that a provider-side duplicate is impossible after an ambiguous network failure.
- Provider acceptance is not proof of handset delivery. Delivery status is updated only from the provider-specific verified callback or report flow.

## Credential handling

Provider credentials are serialized and encrypted with AES-256-GCM. SMS credentials use a distinct authenticated-encryption context from WhatsApp credentials so ciphertext cannot be interchanged between channels.

- API keys, auth tokens, and passwords must remain encrypted at rest.
- The `provider_code` is non-secret.
- `provider_config` may contain non-secret settings only, such as the sender ID.
- Authenticated browser clients must not be able to read the ciphertext column.
- Never put credentials in browser storage, plain JSON configuration, migrations, GitHub, or logs.

## Adding another provider

1. Add an adapter under `supabase/functions/_shared/engine/sms-providers/`.
2. Implement the existing `SmsProviderAdapter` contract.
3. Register it in `sms-provider-registry.ts`.
4. Add mocked contract tests for success, permanent errors, retryable errors, and ambiguous network outcomes.
5. Add provider-specific credentials to the secure connection workflow.
6. Confirm the provider's country coverage, sender-ID rules, delivery-report behavior, webhook security, and commercial terms before enabling it.

Hubtel, Termii, Arkesel, and other providers can be evaluated without changing the receptionist engine. Provider support is a deployment capability; provider choice is per tenant.

## Deployment status and prerequisites

The merged implementation includes:

- The common provider contract and explicit registry.
- MNotify and Twilio outbound adapters.
- Tenant-scoped encrypted provider credential connection.
- Transactional SMS outbox and protected dispatch worker.
- Twilio inbound webhook and asynchronous inbound processing.
- Twilio delivery callbacks and MNotify delivery-report reconciliation.
- Owner Desk SMS replies.
- Database security, queue, and provider contract tests.

This is implementation scope, not a statement that SMS is live in production. The production database migrations and nine new Edge Functions have not been deployed. No provider credentials or worker schedules have been configured in production, and no live SMS has been sent. Before activation, configure the required secrets, provision and verify a provider sender, configure callbacks where applicable, schedule protected workers, and complete staging tests.

MNotify inbound SMS is not included. No owner-facing manual resolution workflow for `unknown` outcomes is included yet.
