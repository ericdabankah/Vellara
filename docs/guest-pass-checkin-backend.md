# VELLARA guest pass and checkout backend

## Production rollout

The guest-pass schema extensions and Edge Functions are deployed to the connected production Supabase project. Matching SQL migrations and source files are committed to `vellara-preview`. The production `main` branch has not been merged or deployed from this work.

## Check-in and pass issuance

### `issue-guest-pass`

Authenticated Edge Function. Request:

```json
{ "reservation_id": "UUID" }
```

The function checks the caller's active organization membership and property assignment. Owners can act across their organization; assigned managers and operations staff can issue passes for their assigned property.

The database RPC `checkin_issue_guest_pass` performs the critical writes in one transaction:

1. Locks the reservation and assigned room.
2. Accepts only a confirmed or already checked-in reservation.
3. Requires a guest and room assignment, and requires the room to be ready for a first check-in.
4. Changes a confirmed reservation to `checked_in` and marks the room occupied.
5. Opens the reservation's folio if one does not exist.
6. Adds the saved `total_amount_minor` as the accommodation charge when a non-zero reservation total exists. It does not guess a price from images or room rates.
7. Revokes the previous unused pass and issues a new QR token plus a spoken fallback code.

Only token hashes and manual-code hashes are stored. The raw QR token and spoken code are returned once to the authorized desk client. Reissuing a pass invalidates the previous unused pass.

## Checkout verification

### `checkout-verify`

Authenticated Edge Function. Accepts either:

- `{ "token": "<64-character-hex-token>" }`
- `{ "code": "<spoken-code>", "last4": "<guest-phone-last-four>" }`

The function validates the active pass, expiry, reservation status, guest record, and the caller's property-scoped role. Three failed last-four checks lock the spoken fallback. Verification does not consume the QR token; final checkout must do that.

A QR screenshot cannot be reliably distinguished from a live QR display. The desk therefore tells staff to match the guest's name to their ID rather than claiming screenshot detection or device/location verification. No browser fingerprint or GPS check is used.

## Damage and missing-item review

### `checkout-manager-review`

Authenticated Edge Function. Accepts `{ "stayId": "UUID", "report": "..." }`. Only owners and assigned managers/operations staff may submit a report. Repeated submissions return the existing pending review. A database partial unique index enforces at most one pending review per stay.

A pending review leaves the reservation checked in and the room occupied. Manager resolution workflow remains a separate task.

## Data access

- `pass_tokens` has RLS enabled and no browser policies. Browser roles have no table grants; privileged operations run server-side.
- The failure-counter and atomic check-in RPCs are executable only by `service_role`.
- Folios, folio items, payments and manager reviews remain property-scoped for authenticated reads.
- Generated frontend database types are regenerated from the live schema.

## Not yet activated

The payment provider has not been selected. Therefore `checkout-payment-start`, `checkout-payment-status`, and `checkout-complete` are not deployed as working payment flows. Receipt delivery is also not activated. Do not simulate a paid result or mark a folio settled from the browser. These functions must verify payment server-side and complete checkout atomically before a receipt is issued.
