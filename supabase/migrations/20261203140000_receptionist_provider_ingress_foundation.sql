-- Durable provider connection registry and receptionist event inbox.
-- Internal-only tables: provider webhooks never receive tenant authority from payload fields.

begin;

create table if not exists private.receptionist_provider_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  phone_number_id uuid not null,
  channel text not null,
  provider text not null,
  provider_connection_id text not null,
  provider_account_id text,
  status text not null default 'pending',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint receptionist_provider_connections_provider_check
    check (provider in ('retell', 'meta')),
  constraint receptionist_provider_connections_channel_check
    check (
      (provider = 'retell' and channel = 'voice')
      or (provider = 'meta' and channel = 'whatsapp')
    ),
  constraint receptionist_provider_connections_status_check
    check (status in ('pending', 'active', 'suspended', 'revoked')),
  constraint receptionist_provider_connections_active_verified_check
    check (status <> 'active' or verified_at is not null),
  constraint receptionist_provider_connections_external_id_check
    check (
      char_length(btrim(provider_connection_id)) between 1 and 255
      and (provider_account_id is null or char_length(btrim(provider_account_id)) between 1 and 255)
    ),
  constraint receptionist_provider_connections_provider_external_id_key
    unique (provider, provider_connection_id),
  constraint receptionist_provider_connections_tenant_identity_key
    unique (id, organization_id, phone_number_id, channel, provider),
  constraint receptionist_provider_connections_channel_fkey
    foreign key (organization_id, phone_number_id, channel)
    references public.phone_number_channels (organization_id, phone_number_id, channel)
    on delete cascade
);

create table if not exists private.receptionist_provider_events (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null,
  organization_id uuid not null,
  phone_number_id uuid not null,
  channel text not null,
  provider text not null,
  provider_event_id text not null,
  receptionist_instance_id uuid,
  event_type text not null,
  normalized_payload jsonb not null,
  raw_payload_sha256 text,
  processing_status text not null default 'received',
  attempt_count integer not null default 0,
  received_at timestamptz not null default now(),
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  lease_expires_at timestamptz,
  lease_token uuid,
  processed_at timestamptz,
  last_error_code text,
  correlation_id uuid not null default gen_random_uuid(),

  constraint receptionist_provider_events_connection_fkey
    foreign key (connection_id, organization_id, phone_number_id, channel, provider)
    references private.receptionist_provider_connections
      (id, organization_id, phone_number_id, channel, provider)
    on delete cascade,
  constraint receptionist_provider_events_receptionist_fkey
    foreign key (organization_id, receptionist_instance_id)
    references public.receptionist_instances (organization_id, id)
    on delete set null (receptionist_instance_id),
  constraint receptionist_provider_events_provider_event_key
    unique (provider, provider_event_id),
  constraint receptionist_provider_events_provider_check
    check (provider in ('retell', 'meta')),
  constraint receptionist_provider_events_channel_check
    check (
      (provider = 'retell' and channel = 'voice')
      or (provider = 'meta' and channel = 'whatsapp')
    ),
  constraint receptionist_provider_events_external_id_check
    check (char_length(btrim(provider_event_id)) between 1 and 255),
  constraint receptionist_provider_events_type_check
    check (char_length(btrim(event_type)) between 1 and 120),
  constraint receptionist_provider_events_payload_check
    check (
      jsonb_typeof(normalized_payload) = 'object'
      and pg_column_size(normalized_payload) <= 65536
    ),
  constraint receptionist_provider_events_hash_check
    check (raw_payload_sha256 is null or raw_payload_sha256 ~ '^[a-f0-9]{64}$'),
  constraint receptionist_provider_events_status_check
    check (processing_status in (
      'received', 'processing', 'processed', 'retryable_failed', 'dead_letter', 'ignored'
    )),
  constraint receptionist_provider_events_attempts_check
    check (attempt_count between 0 and 100),
  constraint receptionist_provider_events_lease_check
    check (
      (processing_status = 'processing'
        and claimed_at is not null
        and lease_expires_at is not null
        and lease_token is not null)
      or
      (processing_status <> 'processing'
        and claimed_at is null
        and lease_expires_at is null
        and lease_token is null)
    ),
  constraint receptionist_provider_events_processed_check
    check (processing_status <> 'processed' or processed_at is not null),
  constraint receptionist_provider_events_retry_check
    check (processing_status <> 'retryable_failed' or next_attempt_at is not null)
);

create index receptionist_provider_connections_tenant_idx
  on private.receptionist_provider_connections (organization_id, status);

create index receptionist_provider_events_ready_idx
  on private.receptionist_provider_events (next_attempt_at, received_at)
  where processing_status in ('received', 'retryable_failed');

create index receptionist_provider_events_expired_lease_idx
  on private.receptionist_provider_events (lease_expires_at)
  where processing_status = 'processing';

create index receptionist_provider_events_tenant_history_idx
  on private.receptionist_provider_events (organization_id, received_at desc);

create index receptionist_provider_events_connection_history_idx
  on private.receptionist_provider_events (connection_id, received_at desc);

alter table private.receptionist_provider_connections enable row level security;
alter table private.receptionist_provider_connections force row level security;
alter table private.receptionist_provider_events enable row level security;
alter table private.receptionist_provider_events force row level security;

-- Preserve existing private-schema usage grants: existing RLS policies call private helpers.
-- Restrict only the two new tables below, not the schema or existing helper functions.
grant usage on schema private to service_role;

revoke all on private.receptionist_provider_connections from public, anon, authenticated;
revoke all on private.receptionist_provider_events from public, anon, authenticated;

grant select, insert, update, delete
  on private.receptionist_provider_connections to service_role;
grant select, insert, update, delete
  on private.receptionist_provider_events to service_role;

comment on table private.receptionist_provider_connections is
  'Server-managed mapping from provider connection identifiers to verified VELLARA tenant channels. Never writable by browser clients.';
comment on table private.receptionist_provider_events is
  'Durable, idempotent inbox for verified and normalized Retell/Meta events. Contains no raw webhook body or provider credentials.';

commit;
