-- VELLARA checkout and immutable receipt foundation.
-- organization_id is the tenant/business identifier used by the existing VELLARA schema.
-- Sensitive writes are reserved for trusted server/Edge Function code using service_role.

alter table public.rooms drop constraint if exists rooms_status_check;
alter table public.rooms add constraint rooms_status_check
  check (status = any (array['available','occupied','cleaning','maintenance','out_of_service']::text[]));

create table if not exists public.folios (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  stay_id uuid not null unique references public.reservations(id) on delete restrict,
  status text not null default 'open' check (status in ('open','settlement_pending','closed')),
  currency text not null default 'GHS' check (currency ~ '^[A-Z]{3}$'),
  deposit_held numeric(12,2) not null default 0 check (deposit_held >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.folio_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  folio_id uuid not null references public.folios(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 240),
  amount numeric(12,2) not null,
  item_type text not null default 'charge' check (item_type in ('charge','tax','discount','adjustment')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  folio_id uuid not null references public.folios(id) on delete restrict,
  method text not null check (method in ('momo','card','desk')),
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','paid','failed','refunded')),
  provider text,
  provider_ref text unique,
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  stay_id uuid not null unique references public.reservations(id) on delete restrict,
  receipt_no text not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  seal_hash text not null check (seal_hash ~ '^[0-9a-f]{64}$'),
  idempotency_key text unique,
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (organization_id, receipt_no)
);
create table if not exists public.receipt_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  receipt_id uuid not null references public.receipts(id) on delete restrict,
  channel text not null check (channel in ('whatsapp','email','sms','qr')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  bound_device_id text,
  opened_count integer not null default 0 check (opened_count >= 0),
  failed_attempts smallint not null default 0 check (failed_attempts between 0 and 3),
  locked_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.receipt_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  receipt_id uuid not null references public.receipts(id) on delete restrict,
  channel text not null check (channel in ('whatsapp','email','sms')),
  status text not null default 'pending' check (status in ('pending','sent','delivered','opened','failed')),
  provider_ref text,
  error_code text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.pass_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  stay_id uuid not null references public.reservations(id) on delete restrict,
  device_id text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  nonce text not null unique,
  expires_at timestamptz not null,
  failed_attempts smallint not null default 0 check (failed_attempts between 0 and 3),
  locked_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.checkout_manager_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  stay_id uuid not null references public.reservations(id) on delete restrict,
  report text not null check (char_length(btrim(report)) between 1 and 4000),
  status text not null default 'pending' check (status in ('pending','resolved','rejected')),
  resolution text,
  created_by uuid references auth.users(id) on delete set null,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  actor text not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  prev_hash text,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index if not exists folios_property_status_idx on public.folios (organization_id, property_id, status);
create index if not exists folio_items_folio_created_idx on public.folio_items (folio_id, created_at);
create index if not exists payments_folio_status_idx on public.payments (folio_id, status);
create index if not exists receipts_property_issued_idx on public.receipts (organization_id, property_id, issued_at desc);
create index if not exists receipt_deliveries_receipt_idx on public.receipt_deliveries (receipt_id, created_at desc);
create index if not exists pass_tokens_stay_expiry_idx on public.pass_tokens (stay_id, expires_at);
create index if not exists checkout_manager_reviews_queue_idx on public.checkout_manager_reviews (organization_id, property_id, status, created_at);
create index if not exists audit_log_property_at_idx on public.audit_log (organization_id, property_id, at desc);
alter table public.folios enable row level security;
alter table public.folio_items enable row level security;
alter table public.payments enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_links enable row level security;
alter table public.receipt_deliveries enable row level security;
alter table public.pass_tokens enable row level security;
alter table public.checkout_manager_reviews enable row level security;
alter table public.audit_log enable row level security;
drop policy if exists checkout_folios_read on public.folios;
create policy checkout_folios_read on public.folios for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations','verification']::text[])));
drop policy if exists checkout_folio_items_read on public.folio_items;
create policy checkout_folio_items_read on public.folio_items for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations','verification']::text[])));
drop policy if exists checkout_payments_read on public.payments;
create policy checkout_payments_read on public.payments for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations','verification']::text[])));
drop policy if exists checkout_receipts_read on public.receipts;
create policy checkout_receipts_read on public.receipts for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations','verification']::text[])));
drop policy if exists checkout_receipt_deliveries_read on public.receipt_deliveries;
create policy checkout_receipt_deliveries_read on public.receipt_deliveries for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations','verification']::text[])));
drop policy if exists checkout_manager_reviews_read on public.checkout_manager_reviews;
create policy checkout_manager_reviews_read on public.checkout_manager_reviews for select to authenticated using ((select private.has_property_role(organization_id, property_id, array['owner','manager','operations']::text[])));
revoke all on public.folios, public.folio_items, public.payments, public.receipts, public.receipt_links, public.receipt_deliveries, public.pass_tokens, public.checkout_manager_reviews, public.audit_log from anon, authenticated;
grant select on public.folios, public.folio_items, public.payments, public.receipts, public.receipt_deliveries, public.checkout_manager_reviews to authenticated;
grant all on public.folios, public.folio_items, public.payments, public.receipts, public.receipt_links, public.receipt_deliveries, public.pass_tokens, public.checkout_manager_reviews, public.audit_log to service_role;
grant usage, select on sequence public.audit_log_id_seq to service_role;
