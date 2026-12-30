-- CI trigger: coverage is in supabase/tests/020_receptionist_voice_usage_limits.test.sql.
-- Atomic per-user limits for the authenticated voice utility endpoint.
begin;

create table if not exists private.receptionist_voice_quota_buckets (
  user_id uuid not null,
  action text not null check (action in ('transcribe', 'speak')),
  window_kind text not null check (window_kind in ('minute', 'day')),
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, action, window_kind, window_start)
);

create table if not exists private.receptionist_voice_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  action text not null check (action in ('transcribe', 'speak')),
  outcome text not null check (outcome in ('allowed', 'rate_limited', 'success', 'upstream_error', 'empty_response')),
  detail_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists receptionist_voice_usage_user_created_idx
  on private.receptionist_voice_usage_events (user_id, created_at desc);
create index if not exists receptionist_voice_usage_created_idx
  on private.receptionist_voice_usage_events (created_at desc);

alter table private.receptionist_voice_quota_buckets enable row level security;
alter table private.receptionist_voice_usage_events enable row level security;

revoke all on private.receptionist_voice_quota_buckets from public, anon, authenticated;
revoke all on private.receptionist_voice_usage_events from public, anon, authenticated;
grant all on private.receptionist_voice_quota_buckets to service_role;
grant all on private.receptionist_voice_usage_events to service_role;

create or replace function public.consume_receptionist_voice_quota(
  p_user_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_minute_start timestamptz;
  v_day_start timestamptz;
  v_minute_limit integer;
  v_daily_limit integer;
  v_minute_count integer;
  v_daily_count integer;
  v_retry_after integer;
  v_usage_id uuid;
begin
  if p_user_id is null or p_action is null or p_action not in ('transcribe', 'speak') then
    raise exception 'Invalid voice quota request.' using errcode = '22023';
  end if;

  if p_action = 'transcribe' then
    v_minute_limit := 5;
    v_daily_limit := 100;
  else
    v_minute_limit := 10;
    v_daily_limit := 200;
  end if;

  v_minute_start := date_trunc('minute', v_now);
  v_day_start := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';

  -- Serialize a user's counters for this action to prevent concurrent overspend.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_action, 0)
  );

  select coalesce(b.request_count, 0)
    into v_minute_count
    from private.receptionist_voice_quota_buckets b
   where b.user_id = p_user_id and b.action = p_action
     and b.window_kind = 'minute' and b.window_start = v_minute_start;

  select coalesce(b.request_count, 0)
    into v_daily_count
    from private.receptionist_voice_quota_buckets b
   where b.user_id = p_user_id and b.action = p_action
     and b.window_kind = 'day' and b.window_start = v_day_start;

  if coalesce(v_minute_count, 0) >= v_minute_limit then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_minute_start + interval '1 minute' - v_now))::numeric)::integer);
    insert into private.receptionist_voice_usage_events (user_id, action, outcome, detail_code)
    values (p_user_id, p_action, 'rate_limited', 'minute_limit')
    returning id into v_usage_id;
    return jsonb_build_object('allowed', false, 'retry_after_seconds', v_retry_after, 'usage_id', v_usage_id);
  end if;

  if coalesce(v_daily_count, 0) >= v_daily_limit then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_day_start + interval '1 day' - v_now))::numeric)::integer);
    insert into private.receptionist_voice_usage_events (user_id, action, outcome, detail_code)
    values (p_user_id, p_action, 'rate_limited', 'daily_limit')
    returning id into v_usage_id;
    return jsonb_build_object('allowed', false, 'retry_after_seconds', v_retry_after, 'usage_id', v_usage_id);
  end if;

  insert into private.receptionist_voice_quota_buckets
    (user_id, action, window_kind, window_start, request_count, updated_at)
  values
    (p_user_id, p_action, 'minute', v_minute_start, 1, v_now),
    (p_user_id, p_action, 'day', v_day_start, 1, v_now)
  on conflict (user_id, action, window_kind, window_start)
  do update set request_count = private.receptionist_voice_quota_buckets.request_count + 1,
                updated_at = excluded.updated_at;

  insert into private.receptionist_voice_usage_events (user_id, action, outcome)
  values (p_user_id, p_action, 'allowed')
  returning id into v_usage_id;

  return jsonb_build_object(
    'allowed', true,
    'usage_id', v_usage_id,
    'minute_limit', v_minute_limit,
    'daily_limit', v_daily_limit,
    'minute_used', coalesce(v_minute_count, 0) + 1,
    'daily_used', coalesce(v_daily_count, 0) + 1
  );
end;
$$;

create or replace function public.complete_receptionist_voice_usage(
  p_usage_id uuid,
  p_outcome text,
  p_detail_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if p_outcome is null or p_outcome not in ('success', 'upstream_error', 'empty_response') then
    raise exception 'Invalid voice usage outcome.' using errcode = '22023';
  end if;

  update private.receptionist_voice_usage_events
     set outcome = p_outcome,
         detail_code = nullif(left(coalesce(p_detail_code, ''), 80), ''),
         completed_at = clock_timestamp()
   where id = p_usage_id
     and outcome = 'allowed';

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke all on function public.consume_receptionist_voice_quota(uuid, text) from public, anon, authenticated;
revoke all on function public.complete_receptionist_voice_usage(uuid, text, text) from public, anon, authenticated;
grant execute on function public.consume_receptionist_voice_quota(uuid, text) to service_role;
grant execute on function public.complete_receptionist_voice_usage(uuid, text, text) to service_role;

commit;
