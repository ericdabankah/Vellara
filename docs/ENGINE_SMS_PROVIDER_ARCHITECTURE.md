# VELLARA provider-neutral SMS architecture

## Design boundary

The receptionist engine must not call MNotify, Twilio, Hubtel, Termii, or any SMS vendor directly. It calls the shared `sendSms` dispatcher with a provider code, normalized send request, and credentials supplied by trusted server-side configuration.

Each provider implements `SmsProviderAdapter`:

- `code`: stable internal provider identifier
- `validateCredentials`: fail-fast validation of the provider's required secrets
- `send`: maps VELLARA's normalized request to the vendor API and maps the vendor response back to `SmsSendResult`

The engine receives only a provider message ID and acceptance timestamp. Vendor response bodies and credentials must not be logged or returned to the browser.

## Adding another provider

1. Create an adapter module under `supabase/functions/_shared/engine/sms-providers/`.
2. Implement `SmsProviderAdapter` and provider-specific authentication, request mapping, response parsing, timeout and error classification.
3. Register the adapter in the server-side registry.
4. Add adapter contract tests using mocked fetch responses.
5. Add provider-specific configuration fields to the secure connection flow, without changing the engine contract.

A provider adapter must classify transient rate limits, network errors and 5xx responses as retryable. Invalid credentials, invalid sender IDs, malformed requests and blocked destinations are non-retryable unless the provider explicitly documents otherwise.

## Tenant and channel configuration

Provider selection is tenant configuration, not a code-level global. Each business can select an available provider independently. Credentials must be encrypted at rest and readable only by server-side Edge Functions. A provider change must not rewrite conversation history or change the normalized guest identity.

The provider identifier is not a secret. API keys, auth tokens, signing secrets and account passwords are secrets and must never be placed in frontend bundles, browser storage, migrations, logs or chat.

## Normalized message contract

- Recipient: E.164
- Sender: verified sender ID or provider-owned sender number
- Text: 1 to 1600 characters at the engine boundary; adapters may segment according to provider limits
- Idempotency key: stable VELLARA-generated key for the logical outbound message
- Result: provider message ID and acceptance timestamp

Provider acceptance is not proof of handset delivery. Delivery receipts are separate provider events and must update the normalized message status only after signature/authenticity checks.

## Current implementation scope

This change establishes the shared contract, explicit registry, dispatcher and contract tests. It does not claim that any vendor is connected, that SMS inbound webhooks are live, or that a message has been sent. Provider adapters and the tenant-facing connection workflow are separate implementation steps and must be tested against each vendor's current API documentation before activation.

MNotify remains a supported future adapter candidate, not a hard-coded dependency. Twilio, Hubtel, Termii or a future vendor can be added without changing the receptionist engine.
