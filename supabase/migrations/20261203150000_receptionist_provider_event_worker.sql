begin;

-- Atomic, concurrent-safe claiming. Expired leases are returned to the retry
-- queue; exhausted events are moved to dead-letter before new claims are made.
create or replace function public.claim_receptionist_provider_events(
  p_batch_size integer default 10,
  p_lease_seconds integer default 60
)
returns table (
  event_id uuid,
  organization_id uuid,
  phone_number_id uuid,
  channel text,
  provider text,
  provider_event_id text,
  receptionist_instance_id uuid,
  event_type text,
  normalized_payload jsonb,
  correlation_id uuid,
  lease_token uuid,
  attempt_count integer,
  lease_expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_batch_size is null or p_batch_size not between 1 and 50
     or p_lease_seconds is null or p_lease_seconds not between 15 and 300
  then
    raise exception using errcode = '22023', message = 'Invalid receptionist event claim limits';
  end if;

  update private.receptionist_provider_events e
  set processing_status = case
        when e.attempt_count >= 8 then 'dead_letter'
        else 'retryable_failed'
      end,
      next_attempt_at = case
        when e.attempt_count >= 8 then null
        else v_now + interval '30 seconds'
      end,
      last_error_code = coalesce(e.last_error_code, 'LEASE_EXPIRED'),
      claimed_at = null,
      lease_expires_at = null,
      lease_token = null
  where e.processing_status = 'processing'
    and e.lease_expires_at <= v_now;

  return query
  with candidates as (
    select e.id
    from private.receptionist_provider_events e
    where e.processing_status in ('received', 'retryable_failed')
      and (e.next_attempt_at is null or e.next_attempt_at <= v_now)
      and e.attempt_count < 8
    order by e.received_at asc, e.id asc
    for update skip locked
    limit p_batch_size
  ),
  claimed as (
    update private.receptionist_provider_events e
    set processing_status = 'processing',
        attempt_count = e.attempt_count + 1,
        claimed_at = v_now,
        lease_expires_at = v_now + make_interval(secs => p_lease_seconds),
        lease_token = gen_random_uuid(),
        next_attempt_at = null
    from candidates c
    where e.id = c.id
    returning
      e.id as event_id,
      e.organization_id,
      e.phone_number_id,
      e.channel,
      e.provider,
      e.provider_event_id,
      e.receptionist_instance_id,
      e.event_type,
      e.normalized_payload,
      e.correlation_id,
      e.lease_token,
      e.attempt_count,
      e.lease_expires_at,
      e.received_at
  )
  select
    claimed.event_id,
    claimed.organization_id,
    claimed.phone_number_id,
    claimed.channel,
    claimed.provider,
    claimed.provider_event_id,
    claimed.receptionist_instance_id,
    claimed.event_type,
    claimed.normalized_payload,
    claimed.correlation_id,
    claimed.lease_token,
    claimed.attempt_count,
    claimed.lease_expires_at
  from claimed
  order by claimed.received_at asc, claimed.event_id asc;
end;
$function$;

create or replace function public.complete_receptionist_provider_event(
  p_event_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_event_id is null or p_lease_token is null then
    raise exception using errcode = '22023', message = 'Event ID and lease token are required';
  end if;

  update private.receptionist_provider_events e
  set processing_status = 'processed',
      processed_at = v_now,
      next_attempt_at = null,
      claimed_at = null,
      lease_expires_at = null,
      lease_token = null,
      last_error_code = null
  where e.id = p_event_id
    and e.processing_status = 'processing'
    and e.lease_token = p_lease_token
    and e.lease_expires_at > v_now;

  return found;
end;
$function$;

create or replace function public.renew_receptionist_provider_event_lease(
  p_event_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_event_id is null or p_lease_token is null
     or p_lease_seconds is null or p_lease_seconds not between 15 and 300
  then
    raise exception using errcode = '22023', message = 'Invalid receptionist event lease renewal input';
  end if;

  update private.receptionist_provider_events e
  set lease_expires_at = v_now + make_interval(secs => p_lease_seconds)
  where e.id = p_event_id
    and e.processing_status = 'processing'
    and e.lease_token = p_lease_token
    and e.lease_expires_at > v_now;

  return found;
end;
$function$;

create or replace function public.fail_receptionist_provider_event(
  p_event_id uuid,
  p_lease_token uuid,
  p_error_code text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_attempt_count integer;
  v_state text;
begin
  if p_event_id is null or p_lease_token is null
     or p_error_code is null
     or p_error_code !~ '^[A-Z0-9_]{1,64}$'
  then
    raise exception using errcode = '22023', message = 'Invalid receptionist event failure input';
  end if;

  select e.attempt_count
  into v_attempt_count
  from private.receptionist_provider_events e
  where e.id = p_event_id
    and e.processing_status = 'processing'
    and e.lease_token = p_lease_token
    and e.lease_expires_at > v_now
  for update;

  if v_attempt_count is null then
    return 'lease_lost';
  end if;

  v_state := case when v_attempt_count >= 8 then 'dead_letter' else 'retryable_failed' end;

  update private.receptionist_provider_events e
  set processing_status = v_state,
      next_attempt_at = case
        when v_state = 'dead_letter' then null
        else v_now + make_interval(
          secs => least(3600, (15 * power(2, least(v_attempt_count - 1, 8)))::integer)
        )
      end,
      last_error_code = p_error_code,
      claimed_at = null,
      lease_expires_at = null,
      lease_token = null
  where e.id = p_event_id;

  return v_state;
end;
$function$;

revoke all on function public.claim_receptionist_provider_events(integer, integer)
  from public, anon, authenticated;
revoke all on function public.complete_receptionist_provider_event(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.fail_receptionist_provider_event(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.renew_receptionist_provider_event_lease(uuid, uuid, integer)
  from public, anon, authenticated;

grant execute on function public.claim_receptionist_provider_events(integer, integer)
  to service_role;
grant execute on function public.complete_receptionist_provider_event(uuid, uuid)
  to service_role;
grant execute on function public.fail_receptionist_provider_event(uuid, uuid, text)
  to service_role;
grant execute on function public.renew_receptionist_provider_event_lease(uuid, uuid, integer)
  to service_role;

comment on function public.claim_receptionist_provider_events(integer, integer) is
  'Atomically claims a bounded batch of receptionist events using SKIP LOCKED and expiring per-event leases. Service-role only.';
comment on function public.complete_receptionist_provider_event(uuid, uuid) is
  'Completes an event only when the caller presents its current, unexpired lease token. Service-role only.';
comment on function public.fail_receptionist_provider_event(uuid, uuid, text) is
  'Releases a current event lease with bounded exponential retry or dead-letters after eight attempts. Error codes only, no raw exception text. Service-role only.';
comment on function public.renew_receptionist_provider_event_lease(uuid, uuid, integer) is
  'Extends only a current unexpired event lease held by the supplied token. Service-role only.';

commit;
