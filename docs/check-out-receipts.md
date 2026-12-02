# VELLARA Check-out and Receipts

## Current integration

The Check-out route is mounted inside the existing vanilla TypeScript/Vite Desk shell. Its supplied vellara-checkout.html main markup and interaction script are retained as the page source. The sample sidebar, brand block, theme control and sample menu button are not mounted. Its CSS is scoped under .vlr-checkout, and the page follows the Desk data-theme value.

The Desk navigation order is now: existing workspace items, Check-in, Check-out, Receipts, Settings. The Receipt design-system export also contains a combined Desk: Check-in and Check-out artboard in dark and light variants. It is a bundled artboard rather than a standalone Check-in HTML page. The Check-in navigation item remains a placeholder until that embedded artboard is confirmed as the intended Check-in workflow.

The Check-out completion panel includes an Open full receipt action to move into the separate Receipts route. That route reads issued receipt snapshots and delivery records. It does not recalculate a bill or edit an issued receipt. A QR link is shown only when the secure completion response supplied a link during the current browser session.

## Database

organization_id is the existing VELLARA tenant/business identifier. The schema adds:

- folios and folio_items for the itemized stay bill.
- payments for pending/paid/failed/refunded payment records.
- receipts for one frozen snapshot per stay and a unique receipt number per organization.
- receipt_links for hashed 128-bit verification tokens, expiry, device binding, lockout and revocation metadata.
- receipt_deliveries for WhatsApp, email and SMS delivery state.
- pass_tokens for hashed, device-bound stay passes.
- checkout_manager_reviews for damage/missing-item review.
- audit_log for a hash-linked audit chain.

RLS is enabled on every new table. Composite foreign keys bind each folio, payment, receipt, delivery, pass and review record to the same organization, property and stay, preventing cross-tenant/property mismatches even if a server write is malformed. Authenticated users can read folios, items, payments, receipts, delivery records and manager-review records only where the existing property-role helper grants access. Token tables and audit writes are not exposed to the browser. Receipts have no authenticated update or delete grant and database triggers reject updates/deletes even from service-role code. Audit events are append-only as well. Trusted server functions use the service role for inserts and controlled operational writes.

The existing rooms.status constraint now accepts cleaning as well as the previous states. Existing reservations.status already supports checked_out.

## Browser data layer and server contracts

frontend/src/checkout-runtime.ts provides the API adapter. getFolio(stayId) reads the folio and paid payments through Supabase under RLS. All security-sensitive operations invoke Edge Functions:

| Function | Request | Required response |
|---|---|---|
| checkout-verify | { token } or { code, last4 } | { stay, seal, risk, checks } |
| checkout-payment-start | { stayId, method } | { ref } |
| checkout-payment-status | { ref } | { status: paid / pending / failed } |
| checkout-complete | { stayId }, Idempotency-Key header | { events, receipt: { no, seal, url } } |
| receipt-deliver | { stayId, channel } | { ok: true } |
| checkout-manager-review | { stayId, report } | { id, status: pending } |

These six Edge Functions are not deployed yet. The current project has only public-property-catalog. Calls to missing functions therefore fail safely. No browser-side demo pass, fake payment, fake completion, fake receipt or fake delivery is enabled.

### Server implementation requirements

1. checkout-verify must validate the pass signature, expiry, replay status, stay status, payment records, device binding and on-site evidence. The manual code path must apply a three-attempt lockout.
2. checkout-payment-start must create the pending payment server-side. Paystack/card secrets and provider credentials must remain server-side. The desk method must create a staff-attributed manual payment record, not accept a browser assertion.
3. checkout-payment-status must report paid only after trusted provider verification/webhook processing.
4. checkout-complete must run in one database transaction, enforce the idempotency key, require the folio to be fully settled, mark the reservation checked_out, set the room to cleaning, close the folio, issue the frozen receipt, revoke pass/link credentials, and append the chained audit event. Generate the readable receipt number, HMAC-SHA256 seal and random 128-bit verification token on the server. Store only the token hash. Do not put the HMAC secret or raw token in the database.
5. receipt-deliver must record each delivery attempt and provider status. SMS must contain a one-time 24-hour receipt link only, never a QR, spoken pass code or booking details. Enforce device binding, alternate-channel approval for new devices, three-try lockout, SIM-change checks where available, and owner SMS settings.
6. checkout-manager-review must create a manager review and leave the stay open and room unavailable until resolution.

## Receipt snapshot contract

The receipts.snapshot JSON must be a complete, immutable, server-generated transaction snapshot. The viewer tolerates these field names: guest.name, property.name, room.name, check_in, check_out, payment_method, currency, items and total_paid. Keep the authoritative snapshot contract stable when implementing the server.

Corrections must be represented by a credit note or adjustment record, never by updating an issued receipt.

## Test plan

- [ ] Scan a valid live QR pass and verify all six server-returned checks.
- [ ] Enter the spoken code and last four phone digits; confirm three failed attempts lock the code.
- [ ] Reject an expired, replayed, invalid-signature or wrong-device pass.
- [ ] Confirm a failed verification cannot proceed to Bill.
- [ ] Load a folio and verify items, deposit and previously paid amounts.
- [ ] Confirm pending payment never changes the balance to zero.
- [ ] Confirm only a trusted paid status changes the balance to zero.
- [ ] Confirm payment failure leaves the stay open and permits retry.
- [ ] Double-tap Complete with the same idempotency key; only one receipt and one completion event chain must exist.
- [ ] Confirm the room moves to cleaning only after server-confirmed completion.
- [ ] Submit a damage report; verify it enters manager review and the stay remains open.
- [ ] Block camera permission and verify manual entry remains available.
- [ ] Test the existing Desk mobile navigation at phone width, plus Check-out layout at 860px and 520px.
- [ ] Switch Desk dark/light themes while Check-out and Receipts are open.
- [ ] Verify receipts are read-only, the receipt snapshot is unchanged, and delivery statuses reflect provider callbacks.
- [ ] Verify unauthorized organizations/property staff cannot read another property's folios or receipts.

## Known boundary

The frontend and schema foundation are connected. The secure Edge Functions, payment webhook verification, receipt verification page and delivery providers are backend work and are not represented as complete. The UI will not claim those operations succeeded until those services are deployed.
