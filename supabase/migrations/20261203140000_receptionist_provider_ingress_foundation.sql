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

-- Trusted ingress RPC. The Worker calls this with service_role after verifying
-- the provider signature and normalizing the event. Tenant identity is resolved
-- only from the server-managed connection registry and current VELLARA routing.
create or replace function public.ingest_receptionist_provider_event(
  p_provider text,
  p_provider_connection_id text,
  p_provider_event_id text,
  p_event_type text,
  p_normalized_payload jsonb,
  p_raw_payload_sha256 text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_connection_id uuid;
  v_organization_id uuid;
  v_phone_number_id uuid;
  v_channel text;
  v_receptionist_instance_id uuid;
  v_event_id uuid;
  v_processing_status text;
begin
  if p_provider is null
     or p_normalized_payload is null
     or p_provider not in ('retell', 'meta')
     or p_provider_connection_id is null
     or char_length(btrim(p_provider_connection_id)) not between 1 and 255
     or p_provider_event_id is null
     or char_length(btrim(p_provider_event_id)) not between 1 and 255
     or p_event_type is null
     or char_length(btrim(p_event_type)) not between 1 and 120
     or jsonb_typeof(p_normalized_payload) <> 'object'
     or pg_column_size(p_normalized_payload) > 65536
     or (p_raw_payload_sha256 is not null and p_raw_payload_sha256 !~ '^[a-f0-9]{64}$')
  then
    raise exception using errcode = '22023', message = 'Invalid receptionist provider event input';
  end if;

  select
    c.id,
    c.organization_id,
    c.phone_number_id,
    c.channel,
    active_route.receptionist_instance_id
  into
    v_connection_id,
    v_organization_id,
    v_phone_number_id,
    v_channel,
    v_receptionist_instance_id
  from private.receptionist_provider_connections c
  join public.phone_number_channels pnc
    on pnc.organization_id = c.organization_id
   and pnc.phone_number_id = c.phone_number_id
   and pnc.channel = c.channel
   and pnc.status = 'active'
  join public.organization_phone_numbers opn
    on opn.organization_id = c.organization_id
   and opn.id = c.phone_number_id
   and opn.status = 'active'
   and opn.verification_status = 'verified'
  left join lateral (
    select r.receptionist_instance_id
    from public.receptionist_number_routes r
    join public.receptionist_instances ri
      on ri.organization_id = r.organization_id
     and ri.id = r.receptionist_instance_id
     and ri.status = 'active'
    where r.organization_id = c.organization_id
      and r.phone_number_id = c.phone_number_id
      and r.channel = c.channel
      and r.is_enabled = true
    order by r.priority asc, r.created_at asc
    limit 1
  ) active_route on true
  where c.provider = p_provider
    and c.provider_connection_id = p_provider_connection_id
    and c.status = 'active'
    and c.verified_at is not null
    and (
      (p_provider = 'retell' and c.channel = 'voice')
      or (p_provider = 'meta' and c.channel = 'whatsapp')
    )
  limit 1;

  if v_connection_id is null then
    return jsonb_build_object('result', 'unroutable');
  end if;

  -- A valid active connection without an enabled active receptionist route is
  -- durably recorded as ignored. It is never acknowledged without persistence.
  v_processing_status := case
    when v_receptionist_instance_id is null then 'ignored'
    else 'received'
  end;

  insert into private.receptionist_provider_events (
    connection_id,
    organization_id,
    phone_number_id,
    channel,
    provider,
    provider_event_id,
    receptionist_instance_id,
    event_type,
    normalized_payload,
    raw_payload_sha256,
    processing_status
  )
  values (
    v_connection_id,
    v_organization_id,
    v_phone_number_id,
    v_channel,
    p_provider,
    p_provider_event_id,
    v_receptionist_instance_id,
    p_event_type,
    p_normalized_payload,
    p_raw_payload_sha256,
    v_processing_status
  )
  on conflict (provider, provider_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('result', 'duplicate');
  end if;

  return jsonb_build_object(
    'result', v_processing_status,
    'event_id', v_event_id,
    'correlation_id', (
      select correlation_id
      from private.receptionist_provider_events
      where id = v_event_id
    )
  );
end;
$function$;

revoke all on function public.ingest_receptionist_provider_event(text, text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.ingest_receptionist_provider_event(text, text, text, text, jsonb, text)
  to service_role;

commit;
)
  then
    raise exception using errcode = '22023', message = 'Invalid receptionist provider event input';
  end if;

  select
    c.id,
    c.organization_id,
    c.phone_number_id,
    c.channel,
    active_route.receptionist_instance_id
  into
    v_connection_id,
    v_organization_id,
    v_phone_number_id,
    v_channel,
    v_receptionist_instance_id
  from private.receptionist_provider_connections c
  join public.phone_number_channels pnc
    on pnc.organization_id = c.organization_id
   and pnc.phone_number_id = c.phone_number_id
   and pnc.channel = c.channel
   and pnc.status = 'active'
  join public.organization_phone_numbers opn
    on opn.organization_id = c.organization_id
   and opn.id = c.phone_number_id
   and opn.status = 'active'
   and opn.verification_status = 'verified'
  left join lateral (
    select r.receptionist_instance_id
    from public.receptionist_number_routes r
    join public.receptionist_instances ri
      on ri.organization_id = r.organization_id
     and ri.id = r.receptionist_instance_id
     and ri.status = 'active'
    where r.organization_id = c.organization_id
      and r.phone_number_id = c.phone_number_id
      and r.channel = c.channel
      and r.is_enabled = true
    order by r.priority asc, r.created_at asc
    limit 1
  ) active_route on true
  where c.provider = p_provider
    and c.provider_connection_id = p_provider_connection_id
    and c.status = 'active'
    and c.verified_at is not null
    and (
      (p_provider = 'retell' and c.channel = 'voice')
      or (p_provider = 'meta' and c.channel = 'whatsapp')
    )
  limit 1;

  if v_connection_id is null then
    return jsonb_build_object('result', 'unroutable');
  end if;

  -- A valid active connection without an enabled active receptionist route is
  -- durably recorded as ignored. It is never acknowledged without persistence.
  v_processing_status := case
    when v_receptionist_instance_id is null then 'ignored'
    else 'received'
  end;

  insert into private.receptionist_provider_events (
    connection_id,
    organization_id,
    phone_number_id,
    channel,
    provider,
    provider_event_id,
    receptionist_instance_id,
    event_type,
    normalized_payload,
    raw_payload_sha256,
    processing_status
  )
  values (
    v_connection_id,
    v_organization_id,
    v_phone_number_id,
    v_channel,
    p_provider,
    p_provider_event_id,
    v_receptionist_instance_id,
    p_event_type,
    p_normalized_payload,
    p_raw_payload_sha256,
    v_processing_status
  )
  on conflict (provider, provider_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('result', 'duplicate');
  end if;

  return jsonb_build_object(
    'result', v_processing_status,
    'event_id', v_event_id,
    'correlation_id', (
      select correlation_id
      from private.receptionist_provider_events
      where id = v_event_id
    )
  );
end;
$function$;

revoke all on function public.ingest_receptionist_provider_event(text, text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.ingest_receptionist_provider_event(text, text, text, text, jsonb, text)
  to service_role;

commit;
