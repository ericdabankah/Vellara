# Proposed backend operations (not applied)

These operations are **not** in the database or Edge Functions today. The desk shows "Not connected yet" for each.
Nothing here has been run, reviewed or added as a migration. It is a starting point for the backend owner.

## 1. Cancel a reservation

Desk action: **Bookings → All bookings → Cancel reservation**.

The browser must not update `reservations.status` directly (the row-level policy would allow it, but refunds, room release and the audit trail belong in one transaction).

```sql
-- Proposed: public.cancel_reservation(p_reservation_id uuid, p_reason text)
-- Roles: owner, manager, operations on the reservation's property.
-- Rules:
--   * only status pending or confirmed can be cancelled (not checked_in, not checked_out)
--   * refuse when the folio has paid payments, until a refund operation exists
--   * set status = 'cancelled', close the folio, write an activity_events row
--   * return the updated reservation as jsonb
```

## 2. Change reservation dates

Desk action: **Bookings → All bookings → Edit dates**.

```sql
-- Proposed: public.reschedule_reservation(p_reservation_id uuid, p_arrival date, p_departure date)
-- Rules:
--   * same role and status rules as cancel
--   * reject when another pending/confirmed/checked_in reservation overlaps the same room
--   * recalculate total_amount_minor from rooms.nightly_rate_minor and the discount,
--     and replace the folio's accommodation item so folio total and reservation total stay equal
```

## 3. Send a receipt by WhatsApp or SMS

Desk action: **Front Desk → Receipts → send**. Today only `receipt-link-issue` exists, which issues a link.

* A new Edge Function (for example `receipt-deliver`) sends through the messaging provider and then inserts a `receipt_deliveries` row with the provider reference.
* The UI should say "sent" only when that row exists. Failed attempts are stored with `status = 'failed'` and an `error_code`.

## 4. Record a desk payment on an existing folio

`create_walkin_booking` records a cash payment for walk-ins. There is no operation for taking a payment later (for example collecting a balance at check-out).

```sql
-- Proposed: public.record_desk_payment(p_folio_id uuid, p_amount numeric, p_method text, p_idempotency_key text)
-- Roles: owner, manager, operations. Inserts a payments row with status 'paid' and provider 'cash' or 'desk',
-- idempotent on p_idempotency_key. The browser never inserts payments itself.
```

## 5. Handover rules, desk hours and notifications (Settings)

Desk action: **Settings → Handover and hours**. The receptionist settings only store a greeting, a language and a free-form `configuration` object, so these three have nowhere to be saved today and the desk shows "Not connected yet".

* **Handover rules:** when to pass a call to a person and to whom (for example a `receptionist_handover_rules` table with a condition, a target phone number or user, and an order).
* **Desk hours:** opening hours per weekday and time zone (for example a `desk_hours` table per property, or a documented shape inside `receptionist_instances.configuration`).
* **Notifications:** per-user preferences for missed calls, new bookings and unpaid balances, plus a delivery channel.

Writes should go through an RPC that checks the owner or manager role, as `checkout_finalize_stay` does, and not through a direct table update.

## 6. Add or verify a phone number (Settings → Numbers)

Numbers and their routes are read-only on the desk. Adding a number, verifying it and routing it to a receptionist needs backend operations; none exist for the desk today.