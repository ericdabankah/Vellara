-- Durable retry queue for transient WhatsApp processing failures.
alter table public.receptionist_channel_events
  add column if not exists retry_payload jsonb,
  add column if not exists next_retry_at timestamptz;

create index if not exists receptionist_channel_events_due_retry_idx
  on public.receptionist_channel_events(next_retry_at, received_at)
  where processing_status = 'failed' and retry_payload is not null;

create index if not exists receptionist_channel_events_stale_lease_idx
  on public.receptionist_channel_events(processing_started_at)
  where processing_status = 'processing' and retry_payload is not null;

create or replace function public.claim_whatsapp_retry_events(p_batch_size integer default 10)
returns table(event_id uuid, retry_payload jsonb, attempt_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  return query
  with candidates as (
    select e.id
    from public.receptionist_channel_events e
    where e.provider = 'meta_whatsapp'
      and e.retry_payload is not null
      and e.attempt_count < 5
      and (
        (e.processing_status = 'failed' and e.next_retry_at is not null and e.next_retry_at <= now())
        or
        (e.processing_status = 'processing' and e.processing_started_at <= now() - interval '5 minutes')
      )
    order by coalesce(e.next_retry_at, e.processing_started_at), e.received_at
    limit greatest(1, least(coalesce(p_batch_size, 10), 25))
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
  returning e.id, e.retry_payload, e.attempt_count;
end;
$$;

create or replace function public.fail_whatsapp_channel_event(p_event_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  update public.receptionist_channel_events
  set processing_status = 'failed',
      last_error = left(coalesce(p_error, 'Transient WhatsApp processing failure'), 500),
      next_retry_at = case
        when attempt_count < 5 and retry_payload is not null
          then now() + make_interval(secs => least(3600, 30 * power(2, greatest(attempt_count - 1, 0))::integer))
        else null
      end
  where id = p_event_id
    and provider = 'meta_whatsapp';
end;
$$;

revoke all on function public.claim_whatsapp_retry_events(integer) from public, anon, authenticated;
revoke all on function public.fail_whatsapp_channel_event(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_retry_events(integer) to service_role;
grant execute on function public.fail_whatsapp_channel_event(uuid, text) to service_role;

comment on column public.receptionist_channel_events.retry_payload is
  'Minimal signed-provider message envelope retained for bounded server-side retry; contains guest message PII and is service-role only.';
comment on function public.claim_whatsapp_retry_events(integer) is
  'Atomically claims due failed WhatsApp events with SKIP LOCKED for the service-role retry worker.';
