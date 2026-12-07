-- Twilio inbound SMS queue, provider delivery callbacks, and MNotify report reconciliation.
-- This migration is source-only until an explicitly approved deployment.

alter table public.guests
  drop constraint if exists guests_source_check;
alter table public.guests
  add constraint guests_source_check
  check (source in ('owner_desk','voice','whatsapp','sms','import','other'));

alter table public.sms_outbox
  add column if not exists delivery_checked_at timestamptz,
  add column if not exists delivery_error_code text;

create index if not exists sms_outbox_mnotify_reconcile_idx
  on public.sms_outbox(delivery_checked_at, accepted_at)
  where provider_code = 'mnotify' and status in ('sent','unknown');

create index if not exists receptionist_channel_events_sms_inbound_due_idx
  on public.receptionist_channel_events(next_retry_at, received_at)
  where provider = 'twilio' and channel = 'sms'
    and event_type = 'inbound_message'
    and processing_status in ('received','failed');

create or replace function public.claim_sms_inbound_events(p_batch_size integer default 10)
returns table(event_id uuid, organization_id uuid, retry_payload jsonb, attempt_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  return query
  with candidates as (
    select e.id
    from public.receptionist_channel_events e
    where e.provider = 'twilio'
      and e.channel = 'sms'
      and e.event_type = 'inbound_message'
      and e.retry_payload is not null
      and e.attempt_count < 5
      and (
        e.processing_status = 'received'
        or (e.processing_status = 'failed' and e.next_retry_at is not null and e.next_retry_at <= now())
        or (e.processing_status = 'processing' and e.processing_started_at < now() - interval '5 minutes')
      )
    order by coalesce(e.next_retry_at, e.received_at), e.received_at
    limit greatest(1, least(coalesce(p_batch_size,10),25))
    for update skip locked
  )
  update public.receptionist_channel_events e
    set processing_status = 'processing',
        processing_started_at = now(),
        next_retry_at = null,
        attempt_count = e.attempt_count + 1,
        last_error = null
  from candidates c
  where e.id = c.id
  returning e.id, e.organization_id, e.retry_payload, e.attempt_count;
end;
$$;

create or replace function public.fail_sms_inbound_event(p_event_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  update public.receptionist_channel_events
    set processing_status = 'failed',
        last_error = left(coalesce(p_error,'SMS inbound processing failed'),500),
        next_retry_at = case
          when attempt_count < 5 and retry_payload is not null
            then now() + make_interval(secs => least(3600, 30 * power(2, greatest(attempt_count - 1,0))::integer))
          else null
        end
  where id = p_event_id
    and provider = 'twilio'
    and channel = 'sms'
    and processing_status = 'processing';
end;
$$;

create or replace function public.apply_sms_delivery_status(
  p_outbox_id uuid,
  p_provider_code text,
  p_provider_message_id text,
  p_provider_status text,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_message_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_provider_code not in ('twilio','mnotify')
    or p_provider_message_id is null
    or char_length(p_provider_message_id) not between 1 and 255 then
    raise exception 'invalid SMS delivery reference' using errcode = '22023';
  end if;

  case lower(coalesce(p_provider_status,''))
    when 'delivered' then v_status := 'delivered';
    when 'failed' then v_status := 'failed';
    when 'undelivered' then v_status := 'failed';
    when 'rejected' then v_status := 'failed';
    when 'canceled' then v_status := 'failed';
    when 'queued' then v_status := 'sent';
    when 'accepted' then v_status := 'sent';
    when 'sending' then v_status := 'sent';
    when 'sent' then v_status := 'sent';
    when 'submitted' then v_status := 'sent';
    else return;
  end case;

  update public.sms_outbox o
    set provider_message_id = coalesce(o.provider_message_id, p_provider_message_id),
        provider_status = left(p_provider_status,80),
        status = case
          when o.status = 'delivered' then 'delivered'
          when o.status = 'failed' then 'failed'
          when v_status = 'delivered' then 'delivered'
          when v_status = 'failed' then 'failed'
          else 'sent'
        end,
        accepted_at = case when v_status in ('sent','delivered') then coalesce(o.accepted_at, now()) else o.accepted_at end,
        delivered_at = case
          when o.status = 'delivered' or v_status = 'delivered' then coalesce(o.delivered_at, now())
          else o.delivered_at
        end,
        delivery_checked_at = now(),
        delivery_error_code = case when v_status = 'failed' then left(p_error_code,80) else null end,
        last_error = case when v_status = 'failed' then left(coalesce(p_error_code,p_provider_status),500) else null end,
        processing_started_at = null,
        next_attempt_at = null,
        updated_at = now()
  where o.id = p_outbox_id
    and o.provider_code = p_provider_code
    and (o.provider_message_id is null or o.provider_message_id = p_provider_message_id)
  returning o.message_id, o.status into v_message_id, v_status;

  if not found then
    raise exception 'SMS delivery event does not match an outbox record' using errcode = 'P0002';
  end if;

  update public.receptionist_conversation_messages
    set delivery_status = v_status
  where id = v_message_id;
end;
$$;

revoke all on function public.claim_sms_inbound_events(integer) from public, anon, authenticated;
revoke all on function public.fail_sms_inbound_event(uuid,text) from public, anon, authenticated;
revoke all on function public.apply_sms_delivery_status(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.claim_sms_inbound_events(integer) to service_role;
grant execute on function public.fail_sms_inbound_event(uuid,text) to service_role;
grant execute on function public.apply_sms_delivery_status(uuid,text,text,text,text) to service_role;

comment on function public.claim_sms_inbound_events(integer) is
  'Claims verified Twilio inbound SMS events for server-side receptionist processing.';
comment on function public.apply_sms_delivery_status(uuid,text,text,text,text) is
  'Applies authenticated provider delivery status without downgrading terminal delivered/failed states.';
