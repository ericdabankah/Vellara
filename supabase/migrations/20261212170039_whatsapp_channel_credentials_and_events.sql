-- Secure per-business WhatsApp Cloud API credentials and durable webhook idempotency.
-- Credentials are AES-256-GCM ciphertext produced by the Edge Function. The
-- encryption key remains in Supabase Edge Function secrets, never in Postgres.

alter table public.phone_number_channels
  add column if not exists provider_phone_number_ref text,
  add column if not exists provider_business_account_ref text,
  add column if not exists credentials_ciphertext text,
  add column if not exists credential_key_version smallint,
  add column if not exists credentials_updated_at timestamptz;

alter table public.phone_number_channels
  add constraint phone_number_channels_provider_phone_ref_format
    check (provider_phone_number_ref is null or provider_phone_number_ref ~ '^[0-9]{5,32}$'),
  add constraint phone_number_channels_credential_ciphertext_format
    check (credentials_ciphertext is null or (
      char_length(credentials_ciphertext) between 40 and 12000
      and credentials_ciphertext like 'v1.%'
    )),
  add constraint phone_number_channels_credential_version_check
    check (credential_key_version is null or credential_key_version = 1);

create unique index if not exists phone_number_channels_provider_phone_ref_uidx
  on public.phone_number_channels(provider_phone_number_ref)
  where provider_phone_number_ref is not null;

create table if not exists public.receptionist_channel_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  channel text not null check (channel in ('whatsapp','voice')),
  provider text not null check (provider in ('meta_whatsapp','voice')),
  provider_event_id text not null check (char_length(provider_event_id) between 1 and 255),
  event_type text not null check (char_length(event_type) between 1 and 80),
  conversation_id uuid,
  processing_status text not null default 'received'
    check (processing_status in ('received','processing','processed','failed','ignored')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  processing_started_at timestamptz,
  last_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, provider_event_id),
  foreign key (conversation_id, organization_id)
    references public.receptionist_conversations(id, organization_id) on delete set null (conversation_id)
);

create index if not exists receptionist_channel_events_org_recent_idx
  on public.receptionist_channel_events(organization_id, received_at desc);
create index if not exists receptionist_channel_events_retry_idx
  on public.receptionist_channel_events(processing_status, received_at)
  where processing_status in ('received','failed');

alter table public.receptionist_channel_events enable row level security;
revoke all on public.receptionist_channel_events from anon, authenticated;
grant all on public.receptionist_channel_events to service_role;

alter table public.receptionist_conversation_messages
  add column if not exists provider_message_id text;

alter table public.receptionist_conversation_messages
  add constraint receptionist_conversation_messages_provider_id_length
    check (provider_message_id is null or char_length(provider_message_id) between 1 and 255);

create unique index if not exists receptionist_conversation_messages_provider_id_uidx
  on public.receptionist_conversation_messages(organization_id, provider_message_id)
  where provider_message_id is not null;

-- The previous table-level SELECT grant would expose newly added ciphertext
-- columns through select(*). Replace it with an explicit safe column allowlist.
revoke select on public.phone_number_channels from authenticated;
grant select (
  id, organization_id, phone_number_id, channel, status,
  connected_at, created_at, updated_at
) on public.phone_number_channels to authenticated;
grant all on public.phone_number_channels to service_role;

comment on column public.phone_number_channels.credentials_ciphertext is
  'AES-256-GCM encrypted provider credentials. Only service-role Edge Functions may read them.';
comment on column public.phone_number_channels.provider_phone_number_ref is
  'Provider-assigned phone number identifier, such as Meta WhatsApp phone_number_id.';
comment on table public.receptionist_channel_events is
  'Server-only idempotency and processing ledger for inbound channel webhook events.';
