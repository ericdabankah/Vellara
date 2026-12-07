-- Transactional, tenant-scoped SMS outbox and service-role-only dispatch primitives.
-- The enqueue RPC writes the assistant conversation message and outbox row in
-- one database transaction. No provider call occurs inside a database txn.

alter table public.receptionist_conversation_messages
  drop constraint if exists receptionist_conversation_messages_delivery_status_check;
alter table public.receptionist_conversation_messages
  add constraint receptionist_conversation_messages_delivery_status_check
  check (delivery_status in ('stored','queued','sent','delivered','failed','unknown'));

-- The message primary key is globally unique, but the composite FK below also
-- proves that an outbox row cannot cross tenant boundaries.
alter table public.receptionist_conversation_messages
  add constraint receptionist_conversation_messages_id_org_key unique (id, organization_id);

create table public.sms_outbox (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null,
  phone_number_id uuid not null,
  recipient_e164 text not null check (recipient_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  sender_id text not null check (char_length(btrim(sender_id)) between 1 and 20),
  message_text text not null check (char_length(btrim(message_text)) between 1 and 1600),
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  status text not null default 'queued'
    check (status in ('queued','processing','sent','delivered','failed','unknown')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  next_attempt_at timestamptz,
  processing_started_at timestamptz,
  provider_code text not null check (provider_code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  provider_message_id text,
  provider_status text,
  accepted_at timestamptz,
  delivered_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (conversation_id, organization_id)
    references public.receptionist_conversations(id, organization_id) on delete cascade,
  foreign key (message_id, organization_id)
    references public.receptionist_conversation_messages(id, organization_id) on delete cascade,
  foreign key (organization_id, phone_number_id)
    references public.organization_phone_numbers(organization_id, id) on delete cascade,
  unique (organization_id, idempotency_key),
  unique (provider_code, provider_message_id),
  check ((status = 'processing' and processing_started_at is not null) or status <> 'processing'),
  check (
    (status in ('sent','delivered') and provider_message_id is not null and accepted_at is not null)
    or status not in ('sent','delivered')
  ),
  check (status <> 'delivered' or delivered_at is not null)
);

create index sms_outbox_due_idx
  on public.sms_outbox(next_attempt_at, created_at)
  where status in ('queued','failed') and attempt_count < 5;
create index sms_outbox_stale_idx
  on public.sms_outbox(processing_started_at)
  where status = 'processing';
create index sms_outbox_org_recent_idx
  on public.sms_outbox(organization_id, created_at desc);

alter table public.sms_outbox enable row level security;
revoke all on public.sms_outbox from public, anon, authenticated;
grant all on public.sms_outbox to service_role;

create or replace function public.enqueue_sms_outbox(
  p_organization_id uuid,
  p_conversation_id uuid,
  p_phone_number_id uuid,
  p_recipient_e164 text,
  p_message_text text,
  p_idempotency_key text
)
returns table(outbox_id uuid, message_id uuid, outbox_status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_provider_code text;
  v_sender_id text;
  v_message_id uuid;
  v_outbox_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_conversation_id is null or p_phone_number_id is null
    or coalesce(p_recipient_e164,'') !~ '^\+[1-9][0-9]{7,14}$'
    or char_length(btrim(coalesce(p_message_text,''))) not between 1 and 1600
    or coalesce(p_idempotency_key,'') !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid SMS outbox request' using errcode = '22023';
  end if;

  -- Serialize duplicate enqueue attempts for the same tenant/key. This makes
  -- retries idempotent even when two server requests race.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || p_idempotency_key, 0));

  select o.id, o.message_id, o.status
    into v_outbox_id, v_message_id, outbox_status
  from public.sms_outbox o
  where o.organization_id = p_organization_id
    and o.idempotency_key = p_idempotency_key;
  if v_outbox_id is not null then
    outbox_id := v_outbox_id;
    message_id := v_message_id;
    return next;
    return;
  end if;

  select c.provider_code, c.provider_config ->> 'sender_id'
    into v_provider_code, v_sender_id
  from public.phone_number_channels c
  join public.receptionist_number_routes r
    on r.organization_id = c.organization_id
   and r.phone_number_id = c.phone_number_id
   and r.channel = 'sms'
   and r.is_enabled
  join public.receptionist_instances ri
    on ri.organization_id = r.organization_id
   and ri.id = r.receptionist_instance_id
   and ri.status = 'active'
  where c.organization_id = p_organization_id
    and c.phone_number_id = p_phone_number_id
    and c.channel = 'sms'
    and c.status = 'active'
    and c.provider_code is not null
    and c.credentials_ciphertext is not null
  order by r.priority asc
  limit 1;

  if v_provider_code is null or v_sender_id is null then
    raise exception 'active SMS provider route is not configured' using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.organizations o
    join public.organization_phone_numbers p
      on p.organization_id = o.id
    where o.id = p_organization_id
      and o.status = 'active'
      and p.id = p_phone_number_id
      and p.status = 'active'
      and p.verification_status = 'verified'
  ) then
    raise exception 'SMS business number is not active and verified' using errcode = '23514';
  end if;

  -- Recipient is derived from the tenant's saved guest record, not trusted
  -- from an arbitrary client-supplied destination.
  if not exists (
    select 1
    from public.receptionist_conversations c
    join public.guests g
      on g.organization_id = c.organization_id
     and g.id = c.guest_id
    where c.id = p_conversation_id
      and c.organization_id = p_organization_id
      and c.channel = 'sms'
      and c.actor_type = 'guest'
      and c.status = 'open'
      and g.phone_e164 = p_recipient_e164
  ) then
    raise exception 'SMS conversation guest and recipient do not match' using errcode = '23514';
  end if;

  insert into public.receptionist_conversation_messages (
    conversation_id, organization_id, role, content, delivery_status, metadata
  ) values (
    p_conversation_id, p_organization_id, 'assistant', p_message_text,
    'queued', jsonb_build_object('channel','sms','outbox_idempotency_key',p_idempotency_key)
  ) returning id into v_message_id;

  insert into public.sms_outbox (
    organization_id, conversation_id, message_id, phone_number_id,
    recipient_e164, sender_id, message_text, idempotency_key, provider_code,
    status, next_attempt_at
  ) values (
    p_organization_id, p_conversation_id, v_message_id, p_phone_number_id,
    p_recipient_e164, v_sender_id, p_message_text, p_idempotency_key, v_provider_code,
    'queued', now()
  ) returning id into v_outbox_id;

  update public.receptionist_conversations
    set last_message_at = now(), updated_at = now()
  where id = p_conversation_id and organization_id = p_organization_id;

  outbox_id := v_outbox_id;
  message_id := v_message_id;
  outbox_status := 'queued';
  return next;
end;
$$;

create or replace function public.claim_sms_outbox(p_batch_size integer default 10)
returns table(
  outbox_id uuid, organization_id uuid, conversation_id uuid, message_id uuid,
  phone_number_id uuid, recipient_e164 text, sender_id text, message_text text,
  provider_code text, idempotency_key text, attempt_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  -- A worker that vanished while holding a lease may have already transmitted
  -- the message. Such rows become unknown, never automatically re-queued.
  update public.sms_outbox o
    set status = 'unknown', processing_started_at = null, next_attempt_at = null,
        last_error = 'Worker lease expired; provider acceptance is unknown.', updated_at = now()
  where o.status = 'processing'
    and o.processing_started_at < now() - interval '3 minutes';

  update public.receptionist_conversation_messages m
    set delivery_status = 'unknown'
  from public.sms_outbox o
  where o.message_id = m.id and o.status = 'unknown' and m.delivery_status = 'queued';

  return query
  with candidates as (
    select o.id
    from public.sms_outbox o
    where o.attempt_count < 5
      and (
        (o.status = 'queued' and coalesce(o.next_attempt_at, o.created_at) <= now())
        or
        (o.status = 'failed' and o.next_attempt_at is not null and o.next_attempt_at <= now())
      )
    order by coalesce(o.next_attempt_at, o.created_at), o.created_at
    limit greatest(1, least(coalesce(p_batch_size,10),25))
    for update skip locked
  )
  update public.sms_outbox o
    set status = 'processing', processing_started_at = now(), next_attempt_at = null,
        attempt_count = o.attempt_count + 1, last_error = null, updated_at = now()
  from candidates c
  where o.id = c.id
  returning o.id, o.organization_id, o.conversation_id, o.message_id,
    o.phone_number_id, o.recipient_e164, o.sender_id, o.message_text,
    o.provider_code, o.idempotency_key, o.attempt_count;
end;
$$;

create or replace function public.complete_sms_outbox(
  p_outbox_id uuid, p_provider_message_id text, p_provider_status text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_provider_message_id is null or char_length(p_provider_message_id) not between 1 and 255 then
    raise exception 'provider message ID is required' using errcode = '22023';
  end if;

  update public.sms_outbox
    set status = 'sent', provider_message_id = p_provider_message_id,
        provider_status = left(p_provider_status,80), accepted_at = now(),
        processing_started_at = null, next_attempt_at = null, last_error = null, updated_at = now()
  where id = p_outbox_id and status = 'processing';
  if not found then raise exception 'SMS outbox lease is no longer active'; end if;

  update public.receptionist_conversation_messages m
    set delivery_status = 'sent'
  from public.sms_outbox o
  where o.id = p_outbox_id and m.id = o.message_id;
end;
$$;

create or replace function public.fail_sms_outbox(
  p_outbox_id uuid, p_error text, p_retryable boolean default false, p_outcome_unknown boolean default false
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_message_id uuid;
  v_attempt_count integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  select o.message_id, o.attempt_count into v_message_id, v_attempt_count
  from public.sms_outbox o where o.id = p_outbox_id and o.status = 'processing' for update;
  if not found then raise exception 'SMS outbox lease is no longer active'; end if;

  v_status := case when p_outcome_unknown then 'unknown' else 'failed' end;
  update public.sms_outbox
    set status = v_status, processing_started_at = null,
        next_attempt_at = case
          when p_retryable and not p_outcome_unknown and v_attempt_count < 5
            then now() + make_interval(secs => least(3600, 30 * power(2, greatest(v_attempt_count - 1,0))::integer))
          else null
        end,
        last_error = left(coalesce(p_error,'SMS delivery failed'),500), updated_at = now()
  where id = p_outbox_id;

  update public.receptionist_conversation_messages
    set delivery_status = v_status where id = v_message_id;
end;
$$;

revoke all on function public.enqueue_sms_outbox(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.claim_sms_outbox(integer) from public, anon, authenticated;
revoke all on function public.complete_sms_outbox(uuid,text,text) from public, anon, authenticated;
revoke all on function public.fail_sms_outbox(uuid,text,boolean,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_sms_outbox(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.claim_sms_outbox(integer) to service_role;
grant execute on function public.complete_sms_outbox(uuid,text,text) to service_role;
grant execute on function public.fail_sms_outbox(uuid,text,boolean,boolean) to service_role;

comment on table public.sms_outbox is
  'Service-role-only transactional SMS delivery queue. Message bodies and recipient numbers are sensitive tenant data.';
comment on function public.enqueue_sms_outbox(uuid,uuid,uuid,text,text,text) is
  'Atomically persists an SMS assistant message and its idempotent outbox record after validating an active tenant SMS route.';
comment on function public.claim_sms_outbox(integer) is
  'Claims due SMS rows with SKIP LOCKED; expired processing leases become unknown to prevent duplicate sends.';
