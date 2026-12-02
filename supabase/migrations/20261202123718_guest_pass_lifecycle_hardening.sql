-- Production-safe guest pass lifecycle extensions.
-- Existing pass records and reservation data are preserved.
alter table public.pass_tokens
  alter column device_id drop not null;

alter table public.pass_tokens
  add column if not exists issued_by uuid,
  add column if not exists revoked_at timestamptz;

create index if not exists pass_tokens_active_stay_idx
  on public.pass_tokens (organization_id, property_id, stay_id, expires_at)
  where used_at is null and revoked_at is null;

comment on column public.pass_tokens.device_id is
  'Optional client device reference. Guest QR passes do not require device fingerprinting.';
comment on column public.pass_tokens.issued_by is
  'Authenticated staff user who issued the guest pass.';
comment on column public.pass_tokens.revoked_at is
  'Timestamp when an unused guest pass was replaced or revoked.';
