# Proposed backend work for the production desk

This proposal is based on a read-only inspection of the connected VELLARA Supabase project. It does not create or alter database objects.

## Existing operations to reuse

- Guest profiles: `public.guests`, scoped by `organization_id`.
- Reservations and room inventory: `public.reservations`, `public.rooms`, `public.room_types`, `public.properties`.
- Walk-in booking: `private.create_walkin_booking`, exposed through the existing `create_walkin_booking` RPC. It atomically finds/creates the guest, checks room overlap and capacity, creates the reservation and folio, and records cash as paid. It accepts only `cash` and `later`.
- Check-in: `issue-guest-pass` Edge Function and `public.checkin_issue_guest_pass`. The RPC performs the reservation/room/folio/pass state changes and returns the reservation confirmation code. The browser must not write to `pass_tokens` or handle token hashes.
- Check-out: `checkout-complete` Edge Function, `public.checkout_finalize_stay`, and the existing receipt-link workflow. The finalization routine checks hand-back flags, open folio, room state, pending manager review and outstanding balance before creating an immutable receipt.
- Paystack: `checkout-payment-start`, `checkout-payment-status`, and `paystack-webhook`. Payment status is confirmed by the backend/webhook, never by the browser.
- Manager review: `checkout-manager-review` and the existing `checkout_manager_reviews` records.
- Receipts: `public.receipts`, `public.receipt_links`, and `public.receipt_deliveries`. The stored `snapshot` and `seal_hash` are authoritative.
- Property images: private `property-assets` storage bucket plus `public.property_media`. The existing upload flow uses organization/property-prefixed paths and validates JPEG, PNG, WebP and AVIF up to 20 MB.
- Desk activity: `public.activity_events` and append-only `public.audit_log`.

## Confirmed gaps and proposed work

### 1. AI knowledge entries

There is no knowledge-entry table in the inspected public schema. The supplied desk UI keeps a page-local `KB` array and can call save/remove hooks, but it does not call the adapter's `kb.load()` hook to hydrate saved entries.

Proposed table: `public.receptionist_knowledge_entries`

Suggested columns:
- `id uuid primary key`
- `organization_id uuid not null`
- `property_id uuid null` (null means shared across the organization)
- `category text not null`
- `title text not null`
- `body text not null`
- `is_active boolean not null default true`
- `created_by uuid`, `updated_by uuid`
- `created_at timestamptz`, `updated_at timestamptz`

Suggested controls:
- RLS requires active organization membership and, for property-scoped entries, an active property assignment.
- Owners/managers can create, edit and delete; other roles receive only the read access their desk role requires.
- Validate category, title/body length and property ownership in a server-side RPC or Edge Function.
- Keep a change audit event for create/update/delete.

Suggested operations: `knowledge-list`, `knowledge-save`, `knowledge-remove`. Do not store these entries in browser-only state.

### 2. Receptionist settings write operation

`public.receptionist_instances` already stores `greeting`, `language_code`, `timezone` and a `configuration jsonb` value. The inspected RLS policies expose reads but do not provide an approved update path for the desk.

Proposed operation: `receptionist-settings-save` Edge Function or a narrowly scoped security-definer RPC.

Requirements:
- Require an authenticated owner/manager with active organization membership.
- Validate allowed configuration keys and value types server-side.
- Update only the selected organization's receptionist instance.
- Preserve unrelated configuration keys.
- Record the actor and change in `activity_events` / `audit_log`.
- Never accept arbitrary organization IDs without verifying membership.

### 3. Call transcript history

`public.calls` stores caller/callee metadata, timestamps, duration, outcome and summary. It does not contain transcript messages or a transcript relation in the inspected schema.

Proposed table: `public.call_transcript_messages`

Suggested columns:
- `id uuid primary key`
- `organization_id uuid not null`
- `call_id uuid not null references public.calls(id)`
- `sequence_number integer not null`
- `speaker text not null` (AI, guest, human)
- `message text not null`
- `occurred_at timestamptz not null`
- `created_at timestamptz not null default now()`

Requirements:
- RLS follows the parent call's organization and property/line access.
- Add uniqueness on (`call_id`, `sequence_number`).
- Apply a retention policy and avoid storing payment credentials or unnecessary sensitive data.
- If the telephony provider already has transcript webhooks, ingest them server-side and expose a read-only transcript query.

Until this exists, the desk must show call metadata and summary only, with transcript detail marked unavailable.

### 4. Active guest-pass status lookup

The `pass_tokens` table has no authenticated SELECT policy, and no read-only pass-status RPC was found. The adapter therefore does not bypass RLS to populate the UI's active-pass map.

Proposed operation: `guest-pass-status` Edge Function or a narrow read-only RPC that returns only reservation ID, issued-at, expires-at and active/revoked/used state. It must never return token hashes, nonces, raw tokens or manual-code hashes. Enforce active membership and property assignments server-side.

### 5. Receipt delivery execution

`public.receipt_deliveries` already records channel, status, provider reference and delivery timestamps. The inspected Edge Function inventory contains no WhatsApp/SMS receipt-send operation.

Proposed operation: `receipt-delivery-send` Edge Function.

Requirements:
- Accept a receipt ID and requested channel, not a client-supplied receipt snapshot or receipt URL.
- Verify organization membership, property assignment and receipt access.
- Obtain the immutable receipt and issue a short-lived receipt link server-side.
- Send through the configured provider.
- Insert/update `receipt_deliveries` with the provider reference and truthful status.
- Use idempotency and record failures without claiming delivery.
- The UI may say sent/delivered only when the corresponding delivery row confirms it.

### 6. Reservation cancellation and edits

The inspected schema has reservation rows and overlap protections, but the existing desk backend inventory did not expose approved cancellation or date/room-edit operations.

Proposed operations: `reservation-cancel` and `reservation-amend`.

Requirements:
- Enforce organization role and property assignment.
- Lock the reservation and affected room rows.
- Recheck room availability and overlap inside the transaction for date/room changes.
- Apply explicit cancellation rules and payment/refund handling.
- Write an immutable audit event with before/after values and actor.
- Do not expose direct browser updates to reservation status, room or dates.

### 7. Walk-in mobile-money/card checkout and existing-stay cash recording

The existing walk-in RPC explicitly accepts only `cash` and `later`. It creates a paid `desk` payment for cash, or no payment for later. It does not accept `momo` or `card`.

The existing Paystack checkout functions operate on an existing stay/folio, but the supplied walk-in UI does not expose a payment authorization/redirect lifecycle. Therefore the adapter must reject walk-in `momo` and `card` before creating a reservation. It must not create a reservation and then strand a pending payment.

If mobile-money/card walk-ins are required, add a server-controlled workflow that creates the reservation and folio, starts Paystack checkout, returns an authorization URL/reference, and relies on the webhook for paid status. Add idempotency and explicit expiry/cancellation for abandoned checkouts.

The inspected desk backend also has no dedicated operation for recording cash received against an already-open folio. If that is required, add a role-checked, idempotent server-side cash-payment operation that writes the payment and audit event atomically. Never let the browser set `payments.status = 'paid'`.

## Not proposed

- No changes to existing guest, reservation, folio, payment, receipt, pass, property-media or audit tables are proposed where the live backend already provides the required operation.
- No migrations, RPCs, Edge Functions, secrets or production data were changed during this audit.

## Additional integration constraints found during implementation

- The `rooms` SELECT policy includes owner, manager and operations, but not verification. The adapter relies on RLS and supplies an explicit "Room details restricted" placeholder for reservation room references that the verification role cannot read. It does not query assignment rows directly because the assignment-table SELECT policy is limited to owners/managers.
- The supplied HTML computes its initial `TODAY` value from the browser's local clock before asynchronous adapter initialization. The adapter formats loaded timestamps using the property's timezone, but the unchanged HTML does not expose a hook to replace that initial date calculation. A strict per-property date override would require a small source change or a pre-script timezone bootstrap; this remains unverified for properties outside the browser's timezone.
- The supplied AI knowledge UI has a local `KB` array and save/remove hooks but no call to `kb.load()`. The host cannot hydrate existing knowledge entries without changing the supplied page script. The knowledge methods therefore remain disconnected rather than implying persistence.
