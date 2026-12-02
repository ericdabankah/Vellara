# VELLARA Check-out, Paystack and Receipts

## Current integration

The Check-out route is mounted inside the existing vanilla TypeScript/Vite Desk shell. Its markup and interaction script are retained as the page source, with CSS scoped under `.vlr-checkout` and the existing Desk theme applied.

The flow is now connected to server-side Paystack and receipt functions. The Desk supports Paystack-hosted Mobile Money and card checkout in GHS. The unsupported "Paid at the desk" option has been removed rather than pretending that a cash payment was verified.

After checkout, the desk displays a secure QR receipt link and can copy the link for sharing. The standalone `/receipt-verify.html?token=...` page verifies and renders the immutable receipt snapshot. WhatsApp, email and SMS sending are not activated yet; the UI does not claim a message was sent.

## Database

`organization_id` is the existing VELLARA tenant/business identifier.

- `folios` and `folio_items` hold the authoritative itemized stay bill.
- `payments` records pending, paid, failed and refunded transactions.
- `receipts` stores one immutable snapshot per stay and a unique receipt number per organization.
- `receipt_links` stores hashed 256-bit QR-link tokens, expiry and revocation metadata.
- `receipt_deliveries` is reserved for future WhatsApp, email and SMS delivery records.
- `pass_tokens` stores hashed guest-pass credentials.
- `checkout_manager_reviews` holds damage/missing-item reviews.
- `audit_log` is append-only.

RLS is enabled on the checkout tables. Authenticated users can read folios, items, payments, receipts and delivery records only where the existing property-role helper grants access. Pass and receipt-link token records are not readable from browser roles. Receipts cannot be updated or deleted, including by service-role code. Sensitive writes are performed by Edge Functions and service-role-only database RPCs.

The database enforces at most one pending Paystack payment per folio. This protects against concurrent clicks and duplicate payment sessions.

## Paystack payment flow

1. The authenticated desk calls `checkout-payment-start` with a stay ID and either `momo` or `card`.
2. The server checks the staff member's organization membership and property assignment, loads the guest email and open folio, and calculates the balance from saved folio items, deposit and already-paid transactions.
3. The server creates a pending payment record and initializes a Paystack transaction in GHS pesewas. The browser receives only the hosted checkout URL and VELLARA reference.
4. The guest pays on Paystack's hosted page. Mobile Money prompts may take up to three minutes.
5. `checkout-payment-status` independently calls Paystack's Verify Transaction API. The `paystack-webhook` endpoint verifies Paystack's signature and independently verifies the transaction before applying it.
6. `apply_paystack_payment` checks the reference, exact amount and currency before marking the payment paid. It is executable only by `service_role`.
7. A pending or failed browser state never reduces the folio balance.

Paystack credentials are server-side only. The Edge Functions require `PAYSTACK_SECRET_KEY`. For the current timestamped Paystack webhook signature, configure `PAYSTACK_WEBHOOK_SECRET` as well. Do not put either key in Git, browser code or a chat message.

Configure the webhook in Paystack Developers → API configuration with this HTTPS endpoint:

`https://iztktfglrvdpnwtvefdw.supabase.co/functions/v1/paystack-webhook`

Use Paystack test credentials for a controlled test transaction first, then replace them with live credentials only when ready to accept real payments. The test and live webhook signing secrets are separate.

## Atomic checkout and receipt

`checkout-complete` requires an authenticated, property-authorized staff member, confirmation that the key was returned, confirmation that the room was checked, and an idempotency key.

The service calls `checkout_finalize_stay`, which locks the reservation, folio and room in one database transaction. It refuses checkout if:

- The reservation is not checked in.
- The folio is not open.
- A damage/missing-item review remains pending.
- The folio has an unpaid balance or an unresolved overpayment.
- The room is not in the expected occupied state.

On success, the transaction marks the reservation `checked_out`, closes the folio, moves the room to `cleaning`, freezes the guest/property/room/charges/deposit/payment snapshot, issues a receipt number and seal, and stores a hash of a random 256-bit receipt-link token. A retry for an already checked-out stay returns the same immutable receipt and issues a fresh link token; it does not create a second receipt.

The public `receipt-verify` function checks the bearer token hash and expiry, then returns the immutable snapshot. The authenticated `receipt-link-issue` function lets authorized property staff generate a fresh link when the original has expired or is no longer available. Each token expires after 365 days. Anyone holding the link can view that receipt, so share it only with the guest.

## Deployed Edge Functions

| Function | Purpose | Gateway JWT |
|---|---|---|
| `issue-guest-pass` | Atomic check-in and guest pass issuance | Required |
| `checkout-verify` | QR or spoken-code verification | Required |
| `checkout-manager-review` | Submit damage/missing-item review | Required |
| `checkout-payment-start` | Create pending payment and initialize Paystack | Required |
| `checkout-payment-status` | Verify transaction with Paystack | Required |
| `paystack-webhook` | Validate webhook signature and settle verified payment | Disabled; signature checked in code |
| `checkout-complete` | Atomic stay close and immutable receipt issue | Required |
| `receipt-verify` | Public token-based read-only receipt lookup | Disabled; 256-bit token checked in code |
| `receipt-link-issue` | Authorized staff reissues a secure receipt QR link | Required |

## Not activated yet

- Paystack test/live keys and webhook signing secret must be added to Supabase Edge Function secrets before payment requests can run.
- The Paystack dashboard webhook endpoint must be configured to point to the deployed `paystack-webhook` function.
- WhatsApp, email and SMS receipt delivery providers and credentials are not configured. The current desk copies the secure receipt link instead of falsely reporting delivery.
- A live end-to-end payment test still requires a Paystack test key, a real guest profile with an email address, an authorized staff account, and a test reservation/folio.

## Test plan

- [ ] Run Paystack test-mode Mobile Money and card payments.
- [ ] Confirm the Paystack webhook is signature-verified and duplicate webhook delivery is idempotent.
- [ ] Confirm a wrong amount, currency or reference cannot mark a payment paid.
- [ ] Confirm pending/failed payments cannot close a folio or reservation.
- [ ] Confirm parallel payment starts cannot create multiple pending Paystack sessions for one folio.
- [ ] Confirm a pending damage review blocks checkout and room release.
- [ ] Confirm successful checkout closes the folio, marks the reservation checked out, and moves the room to cleaning atomically.
- [ ] Double-submit checkout and confirm only one immutable receipt exists.
- [ ] Open the public QR link, verify its snapshot, and reject expired/revoked/invalid tokens.
- [ ] Confirm unauthorized organizations/property staff cannot read another property's folios or receipts.
- [ ] Test Desk mobile layout and light/dark themes at phone width.

## Deployment boundary

The Paystack/receipt database functions and Edge Functions are deployed to the connected Supabase production project. The corresponding source, migration files and frontend changes are committed to `vellara-preview`. The production Git branch `main` has not been merged or changed by this work. Do not consider payment collection live until the Paystack secrets and webhook endpoint are configured and a test transaction passes.
