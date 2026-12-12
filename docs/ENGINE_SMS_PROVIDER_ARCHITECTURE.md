# VELLARA provider-neutral SMS architecture

## Design boundary

The receptionist engine calls only the shared `sendSms` dispatcher. It does not call MNotify, Twilio, Hubtel, Termii, or any SMS vendor directly. Provider credentials and API details remain inside vetted server-side adapters.

Every adapter implements `SmsProviderAdapter` with a stable code, credential validation and a send method that maps VELLARA's normalized request to the provider API and maps the provider response back to `SmsSendResult`.

## Supported adapters

### MNotify (Ghana-first)

- Adapter code: `mnotify`
- Endpoint: `POST https://api.mnotify.com/api/sms/quick`
- Authentication: API key in the query parameter, as required by the published BMS API.
- Request body: one local-format recipient, sender ID, message, and non-scheduled flags.
- VELLARA E.164 Ghana numbers (`+233XXXXXXXXX`) are converted to the local `0XXXXXXXXX` format expected by the documented quick-send examples.
- This quick-send endpoint does not support arbitrary international destinations. The adapter rejects non-Ghana numbers rather than silently accepting a partial send. International destinations require a separately reviewed provider capability/approved template.

### Twilio

- Adapter code: `twilio`
- Endpoint: Twilio Programmable Messaging Messages resource.
- Authentication: HTTP Basic using Account SID and Auth Token.
- Request: form-encoded `To`, `From`, and `Body` fields.
- Supports E.164 destination numbers; sender availability and country-specific restrictions remain controlled by Twilio account configuration.

## Error and duplicate-send policy

- HTTP 429 and 5xx responses are retryable.
- Provider validation/authentication 4xx responses are non-retryable.
- Network failures after a request is transmitted have an ambiguous outcome. Adapters currently classify them as non-retryable to avoid blind duplicate messages. A later reconciliation workflow should check provider delivery status before any resend.
- The VELLARA idempotency key is part of the normalized contract. The current provider APIs do not both guarantee native idempotency for this send operation; VELLARA must enforce idempotency in its own transactional outbox before calling an adapter.
- Provider acceptance is not proof of handset delivery. Delivery receipts are a separate verified event flow.

## Adding another provider

1. Add an adapter under `supabase/functions/_shared/engine/sms-providers/`.
2. Implement the same `SmsProviderAdapter` contract.
3. Add it to `sms-provider-registry.ts`.
4. Add mocked contract tests for success, permanent errors, retryable errors and ambiguous network outcomes.
5. Add provider-specific credentials to the secure connection workflow. Never store secrets in browser storage, plain JSON configuration, migrations or logs.

Hubtel, Termii, Arkesel, and other providers can be added without changing the receptionist engine. Provider support is a deployment capability; provider choice is per tenant.

## Credential handling

Provider credentials are serialized and encrypted with AES-256-GCM. The existing WhatsApp credential context remains compatible; SMS uses a separate authenticated-encryption context so ciphertext cannot be interchanged between WhatsApp and SMS. API keys, auth tokens and account passwords must remain encrypted at rest and readable only by trusted Edge Functions.

The `provider_code` is non-secret. `provider_config` may contain non-secret settings only. Do not expose the encrypted credential column or secret values to authenticated browser clients.

## Current scope

This PR establishes the common contract, explicit registry, MNotify and Twilio outbound adapters, mocked adapter tests, channel-bound SMS credential encryption, and SMS channel schema support. It does not yet enable a tenant-facing provider connection screen, SMS outbound orchestration, transactional outbox, inbound SMS webhook, delivery receipt processor, and durable retry worker. No real SMS has been sent and no provider account credentials are configured.


## Ambiguous MNotify outcome recovery

An SMS row with `status = unknown` and a real `provider_message_id` can be checked by the MNotify reconciliation worker. The worker polls the provider campaign report and applies a matching recipient status. Unknown rows without a provider campaign reference cannot be reconciled automatically.

Those rows remain visible in the reconciliation worker's `unknown_without_provider_reference` count and require an operator to inspect the MNotify account before taking action. The service-role-only `resolve_unknown_sms_outbox` RPC supports two audited actions:

- `retry_authorized`: re-queues the original outbox row only after an operator has verified in MNotify that the original send was not accepted.
- `provider_reference_recovered`: records a real campaign reference recovered from MNotify so normal status polling can continue.

The RPC requires a reason and writes a private audit record. Never retry an unknown send merely because a campaign reference is missing. This manual path is currently an operational backend control, not an Owner Desk UI.

## WhatsApp inbound and outbound delivery reliability

WhatsApp inbound event claiming now runs through a single row-locking database function. Duplicate deliveries cannot both reclaim the same stale event lease.

Before a WhatsApp reply is sent, VELLARA persists the assistant reply intent with the inbound provider message ID. The Meta send request includes that assistant-message UUID as `biz_opaque_callback_data`. Meta can return that opaque value in status webhooks, allowing the status handler to correlate a delivery receipt even if the send response was accepted but the database update was interrupted.

The persisted intent prevents an inbound retry from blindly sending the same reply again. A send whose outcome cannot be confirmed remains `unknown` and requires reconciliation or operator review; the system does not claim exactly-once delivery or automatically resend an ambiguous WhatsApp request.


## Manual recovery identity and WhatsApp ambiguity

Manual SMS and WhatsApp resolution is restricted to the service role and requires the ID of an active tenant owner or manager. The audit rows retain that actor, action, provider reference where applicable, reason, timestamp, and the previous/resulting delivery states. A service-role caller must authenticate the operator and verify their active tenant membership before invoking the recovery RPC; the database repeats the membership check.

For WhatsApp, an ambiguous assistant reply is not automatically resent. The operator can either:
- authorize one retry only after confirming in Meta that the original message was not accepted; the existing reply intent is marked for one-time retry and its inbound event is returned to the durable retry queue; or
- record a real Meta message reference recovered from provider records, which marks the original send accepted and closes the inbound event without another send.

The authenticated Edge Function `engine-delivery-recovery` is the server-side entry point for an Owner Desk recovery workflow. It validates the Supabase user JWT, derives the operator identity from the verified session, validates the request, and invokes the service-role-only recovery RPC. The database independently verifies active owner/manager membership and records the audit. The service-role key remains server-side. The authenticated queue endpoint `engine-delivery-recovery-queue` returns only the current tenant's unresolved SMS sends without provider references and WhatsApp replies in ambiguous outbound states. It requires a verified JWT and active owner/manager membership. The Owner Desk now has a Delivery review workspace that loads this queue and submits reviewed decisions through `engine-delivery-recovery`; it never invokes the database RPCs directly. The UI remains unverified against a deployed environment until both Edge Functions are deployed and browser-tested.
