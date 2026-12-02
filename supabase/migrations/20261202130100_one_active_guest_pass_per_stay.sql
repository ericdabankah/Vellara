-- Enforce a single live QR pass per reservation.
-- Existing data was checked for duplicate unused, unrevoked passes before applying.
create unique index if not exists pass_tokens_one_active_per_stay_idx
  on public.pass_tokens (stay_id)
  where used_at is null and revoked_at is null;
