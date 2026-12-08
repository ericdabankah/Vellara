# VELLARA SMS channel operations

## Runtime endpoints

- `engine-sms-connect`: authenticated Owner Desk connection endpoint.
- `engine-sms-owner-send`: authenticated Owner Desk manual-reply endpoint. It accepts the active organization, SMS conversation, message text and a client idempotency UUID. The database derives the recipient, sender, provider and verified business number from the conversation and active route, then writes the owner message and outbox row atomically.
- `engine-sms-webhook`: public Twilio inbound-message and outbound-status callback endpoint. It validates the Twilio signature using the connected tenant's encrypted Auth Token.
- `engine-sms-inbound`: protected worker that processes verified inbound Twilio messages, resolves the tenant and receptionist, stores the guest turn, generates a concise response, and enqueues the reply transactionally.
- `engine-sms-dispatch`: protected worker that claims and sends queued SMS outbox messages.
- `engine-sms-reconcile`: protected worker that polls MNotify campaign delivery reports and updates the outbox.

The owner-send endpoint requires a valid Supabase user JWT. Only active organization owners and managers can send manual SMS replies. Its database enqueue RPC is service-role-only and independently verifies the actor's membership. All webhook and worker functions use Supabase service-role access only inside the Edge Function runtime. Never expose service-role credentials or decrypted provider credentials to the browser.

## Supabase Edge Function secrets and variables

The existing `WHATSAPP_CREDENTIALS_ENCRYPTION_KEY` remains the AES-256-GCM key for both channel credential stores, with distinct WhatsApp and SMS additional-authenticated-data contexts.

Add the following before staging tests:

- `SMS_WORKER_SECRET`: long random secret used by inbound, dispatch, and reconciliation workers.
- `SMS_TWILIO_STATUS_CALLBACK_URL`: HTTPS base URL for `/functions/v1/engine-sms-webhook`. The dispatch worker appends the specific outbox ID to each Twilio status callback URL.

Do not put secrets in GitHub, frontend environment variables, or chat messages.

## Owner Desk manual replies

- Open the SMS inbox and select an open or escalated guest conversation.
- Write a reply of up to 1,600 characters and submit it. The endpoint returns after the message and outbox row are committed, not after handset delivery.
- Replies use the same provider-neutral outbox and dispatch worker as automated receptionist messages.
- A client-generated idempotency UUID is retained when a send attempt has an ambiguous response, so retrying the same submission cannot enqueue a second message.
- Closed conversations are read-only. Reopen them through the conversation workflow before replying.
- Message history labels owner-authored replies as **Business team**, separate from **VELLARA receptionist** messages.

## Twilio setup

1. Connect Twilio from the VELLARA Owner Desk using the tenant's Account SID, Auth Token, and Twilio-capable business number.
2. In the Twilio number's Messaging configuration, set the incoming-message webhook to the HTTPS `engine-sms-webhook` endpoint using POST.
3. Set `SMS_TWILIO_STATUS_CALLBACK_URL` to that same endpoint base URL. VELLARA adds an `outbox_id` query parameter per outbound message.
4. Schedule `engine-sms-inbound` and `engine-sms-dispatch` with POST requests and `Authorization: Bearer <SMS_WORKER_SECRET>`.
5. The webhook acknowledges valid inbound messages immediately. The inbound worker creates/updates the guest conversation and queues the assistant reply; the dispatch worker sends it.
6. Twilio status callbacks are signature-verified and idempotently update provider acceptance, delivery, or failure.

Twilio signs form-encoded webhook requests with `X-Twilio-Signature`. VELLARA includes every received form parameter and validates the exact URL, including query parameters. The public endpoint does not trust a caller-supplied organization ID.

## MNotify behavior

- Outbound sending uses the documented BMS quick-SMS API.
- The reconciler polls the documented campaign delivery-report endpoint and maps each single-recipient campaign report to the matching outbox record.
- The public BMS documentation currently describes SMS sending and delivery-report retrieval, but does not specify an inbound SMS webhook contract. VELLARA therefore does **not** pretend that MNotify inbound SMS is supported. Add it only after MNotify confirms a documented inbound-SMS API and its authentication/signature contract.
- MNotify report polling is a worker operation, not a push callback. Schedule `engine-sms-reconcile` with the same worker authorization.

## Delivery state meanings

- `queued`: persisted and waiting to be sent.
- `processing`: leased by a dispatch worker.
- `sent`: provider accepted the message. It does not mean handset delivery.
- `delivered`: authenticated provider evidence confirms delivery.
- `failed`: provider reports a permanent rejection or delivery failure.
- `unknown`: provider acceptance cannot safely be determined. Never automatically resend an unknown outcome.

Twilio callbacks may arrive before the dispatch worker persists its provider response. The delivery RPC supports that race and the dispatch completion RPC is idempotent for the same provider message ID.

## Not yet included

- No live provider credentials or staging tenant has been configured.
- No live SMS has been sent.
- No inbound SMS support is claimed for MNotify.
- No owner-facing reconciliation action for `unknown` outcomes exists yet.
- No production database migration, Edge Function deployment, worker schedule, or PR merge has been performed.
