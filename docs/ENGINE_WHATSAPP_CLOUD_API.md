# VELLARA WhatsApp Cloud API ingress

## Scope

The `engine-whatsapp-webhook` Edge Function is the Meta WhatsApp Cloud API ingress for guest conversations. It verifies Meta's webhook handshake and HMAC signature, resolves the destination to one active VELLARA tenant, stores inbound messages idempotently, builds a reply from that tenant's business profile and approved knowledge, and sends a text response through the tenant's own WhatsApp Cloud API access token.

It does not create or confirm reservations, collect payments, or claim that an operational action succeeded. Those actions must wait for the engine's separately tested tool layer.

## Meta webhook security

- GET verification uses `WHATSAPP_VERIFY_TOKEN`.
- Every POST is verified against the exact raw request bytes using `X-Hub-Signature-256` and `WHATSAPP_APP_SECRET`.
- A missing, malformed, or incorrect signature is rejected before JSON parsing or database access.
- Meta's `metadata.phone_number_id` is matched against the channel's stored `provider_phone_number_ref`, as well as the normalized E.164 destination.
- Message IDs are recorded in the server-only `receptionist_channel_events` ledger. Duplicate processed events are ignored.
- Outbound delivery uses the Graph API `/{version}/{phone-number-id}/messages` endpoint. The version is configurable through `WHATSAPP_GRAPH_API_VERSION` and currently defaults to `v27.0`.

## Tenant credential storage

Each WhatsApp channel stores its own access token as AES-256-GCM ciphertext in `phone_number_channels.credentials_ciphertext`. The encryption key is the Edge Function secret `WHATSAPP_CREDENTIALS_ENCRYPTION_KEY`, encoded as base64 for exactly 32 random bytes. The ciphertext is versioned (`v1`) and uses authenticated additional data.

The credential ciphertext and provider identifiers are not selectable by the `authenticated` database role. Only trusted server-side functions using the service role can read them. Never place a Meta access token, app secret, or encryption key in frontend code, repository files, SQL migrations, logs, or chat.

The authenticated `engine-whatsapp-connect` Edge Function provisions the channel. It verifies the caller's active owner/manager membership, checks that the selected VELLARA number is active and verified, validates the Meta phone-number ID and WABA ID against Graph API, subscribes the WABA to the app, encrypts the tenant access token, and activates the route. Its JWT-protected POST body accepts `organization_id`, the VELLARA `phone_number_id`, `receptionist_instance_id`, Meta's `provider_phone_number_ref`, `provider_business_account_ref`, and `access_token`. The browser sends the token over HTTPS to the function; it is never stored in browser storage or logged. Do not manually write plaintext tokens into the database.

## Required Edge Function secrets

- `SUPABASE_URL` (provided by Supabase Edge Functions)
- `SUPABASE_SERVICE_ROLE_KEY` (provided by Supabase Edge Functions)
- `GEMINI_API_KEY` (or a configured primary model provider key)
- `WHATSAPP_VERIFY_TOKEN` (random secret chosen by VELLARA; same value entered in Meta)
- `WHATSAPP_APP_SECRET` (Meta App Secret)
- `WHATSAPP_CREDENTIALS_ENCRYPTION_KEY` (base64-encoded 32-byte random key)
- `WHATSAPP_RETRY_WORKER_SECRET` (high-entropy internal secret shared only by the retry worker and webhook)
- `SUPABASE_ANON_KEY` (provided by Supabase Edge Functions for authenticated channel connection)

Optional:
- `WHATSAPP_GRAPH_API_VERSION` (defaults to `v27.0`)

The Meta app callback URL must point to the deployed `engine-whatsapp-webhook` function. Configure the callback URL and verify token in Meta App Dashboard, then subscribe the `messages` webhook field. The connection endpoint also subscribes each WABA to the Meta app through Graph API.

## Current limits and next work

- Handles text, button, and list-reply messages. Other inbound message types are acknowledged and recorded as ignored.
- Persists inbound/outbound messages and updates sent/delivered/read/failed delivery states.
- The current reply layer is informational only. Booking, availability, payment and owner-escalation tools are not invoked yet.
- The 24-hour customer-service window applies to free-form text replies. Business-initiated messages outside that window require approved templates and explicit opt-in.
- The owner-facing WhatsApp connection workspace is implemented in the desk frontend and calls `engine-whatsapp-connect`.
- `engine-whatsapp-retry` atomically claims due failed events, replays their minimal stored Meta envelope through the signature-verified webhook, and uses bounded exponential backoff with a five-attempt limit. It also recovers processing leases left stale by a worker interruption.
- The retry worker is not scheduled automatically. Configure the documented Supabase Cron call after the required secrets are provisioned.
- `supabase/config.toml` disables gateway JWT verification only for the Meta webhook and internal retry worker. Both authenticate requests themselves. The owner connection function keeps Supabase JWT verification enabled.
- No real Meta message has been sent as part of CI. Provider requests must be tested with a Meta test number after credentials are provisioned.
