-- Delivery reliability hardening: atomic WhatsApp event claims and auditable
-- operator resolution for SMS sends whose provider acceptance is ambiguous.
-- Source-only migration. No production database is changed by this commit.

create or replace function public.claim_whatsapp_channel_event(
  p_organization_id uuid,
  p_event_id text,
  p_event_type text,
  p_retry_payload jsonb,
  p_preclaimed_event_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.receptionist_channel_events%rowtype;
  v_inserted_id uuid;
begin
  if p_organization_id is null
    or coalesce(p_event_id,'') = ''
    or char_length(p_event_id) > 255
    or coalesce(p_event_type,'') = ''
    or char_length(p_event_type) > 80 then
    raise exception 'invalid WhatsApp event claim' using errcode = '22023';
  end if;

  if p_preclaimed_event_id is not null then
    select * into v_event
    from public.receptionist_channel_events
    where id = p_preclaimed_event_id
      and organization_id = p_organization_id
      and provider = 'meta_whatsapp'
      and provider_event_id = p_event_id
      and processing_status = 'processing'
    for update;
    if not found then return null; end if;
    return v_event.id;
  end if;

  insert into public.receptionist_channel_events (
    organization_id, channel, provider, provider_event_id, event_type,
    retry_payload, processing_status, processing_started_at, attempt_count
  ) values (
    p_organization_id, 'whatsapp', 'meta_whatsapp', p_event_id, p_event_type,
    p_retry_payload, 'processing', now(), 1
  )
  on conflict (provider, provider_event_id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null then return v_inserted_id; end if;

  select * into v_event
  from public.receptionist_channel_events
  where provider = 'meta_whatsapp'
    and provider_event_id = p_event_id
  for update;

  if not found or v_event.organization_id <> p_organization_id then
    return null;
  end if;
  if v_event.processing_status in ('processed','ignored') then
    return null;
  end if;
  if v_event.processing_status = 'processing'
    and v_event.processing_started_at > now() - interval '5 minutes' then
    return null;
  end if;

  update public.receptionist_channel_events
  set processing_status = 'processing',
      processing_started_at = now(),
      retry_payload = coalesce(p_retry_payload, retry_payload),
      next_retry_at = null,
      attempt_count = attempt_count + 1,
      last_error = null
  where id = v_event.id;

  return v_event.id;
end;
$$;

revoke all on function public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid) to service_role;

comment on function public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid) is
  'Atomically creates or reclaims a Meta WhatsApp event under a row lock; concurrent duplicate webhook deliveries cannot claim the same lease.';

create table if not exists public.sms_outbox_resolution_events (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references public.sms_outbox(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  action text not null check (action in ('retry_authorized','provider_reference_recovered')),
  provider_message_id text,
  reason text not null check (char_length(btrim(reason)) between 8 and 1000),
  created_at timestamptz not null default now()
);

alter table public.sms_outbox_resolution_events enable row level security;
revoke all on public.sms_outbox_resolution_events from public, anon, authenticated;
grant all on public.sms_outbox_resolution_events to service_role;

create or replace function public.resolve_unknown_sms_outbox(
  p_outbox_id uuid,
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
  if coalesce(p_action,'') not in ('retry_authorized','provider_reference_recovered')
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
    outbox_id, organization_id, action, provider_message_id, reason
  ) values (
    p_outbox_id, v_organization_id, p_action, p_provider_message_id, btrim(p_reason)
  );
end;
$$;

revoke all on function public.resolve_unknown_sms_outbox(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.resolve_unknown_sms_outbox(uuid,text,text,text) to service_role;

comment on table public.sms_outbox_resolution_events is
  'Private audit trail for human-reviewed ambiguous SMS outcomes. A retry is only re-queued after an explicit operator attestation.';
comment on function public.resolve_unknown_sms_outbox(uuid,text,text,text) is
  'Service-role-only manual recovery for ambiguous SMS outcomes; retry_authorized requires provider-side verification, while provider_reference_recovered requires a real campaign reference.';


create or replace function public.apply_whatsapp_delivery_status(
  p_organization_id uuid,
  p_provider_message_id text,
  p_provider_status text,
  p_message_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  if coalesce(p_provider_message_id,'') = ''
    or char_length(p_provider_message_id) > 255
    or lower(coalesce(p_provider_status,'')) not in ('sent','delivered','read','failed') then
    raise exception 'invalid WhatsApp delivery status' using errcode = '22023';
  end if;

  v_status := case
    when lower(p_provider_status) in ('delivered','read') then 'delivered'
    when lower(p_provider_status) = 'failed' then 'failed'
    else 'sent'
  end;

  update public.receptionist_conversation_messages m
  set provider_message_id = coalesce(m.provider_message_id, p_provider_message_id),
      delivery_status = case
        when m.delivery_status in ('delivered','failed') then m.delivery_status
        when v_status in ('delivered','failed') then v_status
        else 'sent'
      end
  where m.organization_id = p_organization_id
    and m.role = 'assistant'
    and (
      (p_message_id is not null and m.id = p_message_id)
      or (p_message_id is null and m.provider_message_id = p_provider_message_id)
    )
    and (m.provider_message_id is null or m.provider_message_id = p_provider_message_id);
end;
$$;

revoke all on function public.apply_whatsapp_delivery_status(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.apply_whatsapp_delivery_status(uuid,text,text,uuid) to service_role;

comment on function public.apply_whatsapp_delivery_status(uuid,text,text,uuid) is
  'Correlates Meta WhatsApp status callbacks to prepared assistant replies and prevents delivery-state downgrades from out-of-order webhooks.';
