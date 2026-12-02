-- Prevent parallel requests from opening multiple unpaid Paystack sessions for one folio.
create unique index if not exists payments_one_pending_paystack_per_folio_idx
on public.payments (folio_id)
where provider = 'paystack' and status = 'pending';