-- Audited operator recovery for ambiguous SMS and WhatsApp delivery outcomes.
-- Provider-ambiguous sends remain unknown until reconciled or explicitly resolved.

alter table public.sms_outbox_resolution_events
  add column if not exists actor_user_id uuid references auth.users(id),
  add column if not exists previous_status text not null default 'unknown' check (previous_status = 'unknown'),
  add column if not exists new_status text check (new_status in ('queued','sent'));

drop function if exists public.resolve_unknown_sms_outbox(uuid,text,text,text);

create or replace function public.resolve_unknown_sms_outbox(
  p_outbox_id uuid,
  p_operator_user_id uuid,
  p_action text,
  p_reason text,
  p_provider_message_id text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
  v_message_id uuid;
  v_existing_provider_message_id text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_operator_user_id is null
    or coalesce(p_action,'') not in ('retry_authorized','provider_reference_recovered')
    or char_length(btrim(coalesce(p_reason,''))) not between 8 and 1000 then
    raise exception 'invalid SMS resolution request' using errcode = '22023';
  end if;

  select organization_id, message_id, provider_message_id
    into v_organization_id, v_message_id, v_existing_provider_message_id
  from public.sms_outbox
  where id = p_outbox_id and status = 'unknown'
  for update;
  if not found then
    raise exception 'SMS outbox row is not awaiting manual resolution' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.organization_memberships
    where organization_id = v_organization_id
      and user_id = p_operator_user_id
      and status = 'active'
      and role in ('owner','manager')
  ) then
    raise exception 'active tenant owner or manager membership required' using errcode = '42501';
  end if;

  if p_action = 'retry_authorized' then
    if v_existing_provider_message_id is not null then
      raise exception 'known provider reference must be reconciled, not retried' using errcode = '23514';
    end if;
    if p_provider_message_id is not null then
      raise exception 'provider reference must be empty when authorizing a retry' using errcode = '22023';
    end if;
    update public.sms_outbox
      set status = 'queued', next_attempt_at = now(),
          processing_started_at = null,
          attempt_count = 0,
          last_error = 'Manual retry authorized after provider-side verification.',
          updated_at = now()
    where id = p_outbox_id and status = 'unknown';
    update public.receptionist_conversation_messages
      set delivery_status = 'queued'
    where id = v_message_id;
  else
    if coalesce(p_provider_message_id,'') = ''
      or char_length(p_provider_message_id) > 255 then
      raise exception 'a real provider campaign reference is required' using errcode = '22023';
    end if;
    if v_existing_provider_message_id is not null
      and v_existing_provider_message_id <> p_provider_message_id then
      raise exception 'recovered provider reference conflicts with the saved reference' using errcode = '23514';
    end if;
    update public.sms_outbox
      set status = 'sent',
          provider_message_id = p_provider_message_id,
          provider_status = 'manually_reconciled',
          accepted_at = coalesce(accepted_at, now()),
          processing_started_at = null,
          next_attempt_at = null,
          last_error = null,
          updated_at = now()
    where id = p_outbox_id and status = 'unknown';
    update public.receptionist_conversation_messages
      set delivery_status = 'sent'
    where id = v_message_id;
  end if;

  insert into public.sms_outbox_resolution_events (
    outbox_id, organization_id, actor_user_id, action, provider_message_id, reason, previous_status, new_status
  ) values (
    p_outbox_id, v_organization_id, p_operator_user_id, p_action, p_provider_message_id, btrim(p_reason), 'unknown',
    case when p_action = 'retry_authorized' then 'queued' else 'sent' end
  );
end;
$$;

revoke all on function public.resolve_unknown_sms_outbox(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.resolve_unknown_sms_outbox(uuid,uuid,text,text,text) to service_role;

create table if not exists public.whatsapp_outbox_resolution_events (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.receptionist_conversation_messages(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id),
  previous_status text not null default 'unknown' check (previous_status = 'unknown'),
  new_status text not null check (new_status in ('queued','sent')),
  action text not null check (action in ('retry_authorized','provider_reference_recovered')),
  provider_message_id text,
  reason text not null check (char_length(btrim(reason)) between 8 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_outbox_resolution_events_org_recent_idx
  on public.whatsapp_outbox_resolution_events(organization_id, created_at desc);

alter table public.whatsapp_outbox_resolution_events enable row level security;
revoke all on public.whatsapp_outbox_resolution_events from public, anon, authenticated;
grant all on public.whatsapp_outbox_resolution_events to service_role;

create or replace function public.resolve_unknown_whatsapp_reply(
  p_message_id uuid,
  p_operator_user_id uuid,
  p_action text,
  p_reason text,
  p_provider_message_id text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
  v_metadata jsonb;
  v_existing_provider_message_id text;
  v_source_provider_message_id text;
  v_event_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_operator_user_id is null
    or coalesce(p_action,'') not in ('retry_authorized','provider_reference_recovered')
    or char_length(btrim(coalesce(p_reason,''))) not between 8 and 1000 then
    raise exception 'invalid WhatsApp resolution request' using errcode = '22023';
  end if;

  select organization_id, metadata, provider_message_id
    into v_organization_id, v_metadata, v_existing_provider_message_id
  from public.receptionist_conversation_messages
  where id = p_message_id
    and role = 'assistant'
    and delivery_status = 'unknown'
  for update;

  if not found then
    raise exception 'WhatsApp reply is not awaiting manual resolution' using errcode = 'P0002';
  end if;

  if coalesce(v_metadata ->> 'outbound_state','') not in ('prepared','outcome_unknown') then
    raise exception 'WhatsApp reply is not in an ambiguous outbound state' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.organization_memberships
    where organization_id = v_organization_id
      and user_id = p_operator_user_id
      and status = 'active'
      and role in ('owner','manager')
  ) then
    raise exception 'active tenant owner or manager membership required' using errcode = '42501';
  end if;

  v_source_provider_message_id := v_metadata ->> 'source_provider_message_id';
  if coalesce(v_source_provider_message_id,'') = '' then
    raise exception 'WhatsApp reply has no source inbound message reference' using errcode = '23514';
  end if;

  select id into v_event_id
  from public.receptionist_channel_events
  where organization_id = v_organization_id
    and provider = 'meta_whatsapp'
    and provider_event_id = v_source_provider_message_id
    and processing_status = 'failed'
  for update;

  if not found then
    raise exception 'Inbound WhatsApp event must be failed before manual resolution' using errcode = '55000';
  end if;

  if p_action = 'retry_authorized' then
    if v_existing_provider_message_id is not null then
      raise exception 'known provider reference must be reconciled, not retried' using errcode = '23514';
    end if;
    if p_provider_message_id is not null then
      raise exception 'provider reference must be empty when authorizing a retry' using errcode = '22023';
    end if;

    update public.receptionist_conversation_messages
    set delivery_status = 'queued',
        metadata = jsonb_set(
          coalesce(metadata,'{}'::jsonb),
          '{outbound_state}',
          '"retry_authorized"'::jsonb,
          true
        )
    where id = p_message_id and organization_id = v_organization_id;

    update public.receptionist_channel_events
    set processing_status = 'failed',
        processing_started_at = null,
        next_retry_at = now(),
        attempt_count = 0,
        last_error = 'Manual retry authorized after provider-side non-acceptance verification.'
    where id = v_event_id and organization_id = v_organization_id;
  else
    if coalesce(p_provider_message_id,'') = ''
      or char_length(p_provider_message_id) > 255 then
      raise exception 'a real Meta provider message reference is required' using errcode = '22023';
    end if;
    if v_existing_provider_message_id is not null
      and v_existing_provider_message_id <> p_provider_message_id then
      raise exception 'recovered provider reference conflicts with the saved reference' using errcode = '23514';
    end if;

    update public.receptionist_conversation_messages
    set provider_message_id = p_provider_message_id,
        delivery_status = 'sent',
        metadata = jsonb_set(
          coalesce(metadata,'{}'::jsonb),
          '{outbound_state}',
          '"accepted"'::jsonb,
          true
        )
    where id = p_message_id and organization_id = v_organization_id;

    update public.receptionist_channel_events
    set processing_status = 'processed',
        processed_at = now(),
        processing_started_at = null,
        next_retry_at = null,
        last_error = null
    where id = v_event_id and organization_id = v_organization_id;
  end if;

  insert into public.whatsapp_outbox_resolution_events (
    message_id, organization_id, actor_user_id, action, provider_message_id, reason, previous_status, new_status
  ) values (
    p_message_id, v_organization_id, p_operator_user_id, p_action, p_provider_message_id, btrim(p_reason), 'unknown',
    case when p_action = 'retry_authorized' then 'queued' else 'sent' end
  );
end;
$$;

revoke all on function public.resolve_unknown_whatsapp_reply(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.resolve_unknown_whatsapp_reply(uuid,uuid,text,text,text) to service_role;

comment on table public.whatsapp_outbox_resolution_events is
  'Private audit trail for human-reviewed ambiguous WhatsApp assistant replies, including the tenant owner/admin actor.';
comment on function public.resolve_unknown_whatsapp_reply(uuid,uuid,text,text,text) is
  'Service-role-only recovery. Retry requires provider-side proof of non-acceptance; recovered provider references mark the original send accepted without resending.';
