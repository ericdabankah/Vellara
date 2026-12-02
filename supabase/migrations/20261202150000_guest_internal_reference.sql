-- Give every guest a stable, human-readable VELLARA reference.
-- This is an internal guest reference, not a government identity number.
alter table public.guests
  add column if not exists guest_code text
  generated always as (
    'VLG-' || upper(substr(replace(id::text, '-', ''), 1, 10))
  ) stored;

create unique index if not exists guests_organization_guest_code_key
  on public.guests (organization_id, guest_code);

comment on column public.guests.guest_code is
  'Automatically generated human-readable VELLARA guest reference. Not a government identity number.';
