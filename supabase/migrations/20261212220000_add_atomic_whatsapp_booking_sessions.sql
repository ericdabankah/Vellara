-- Atomic, tenant-scoped persistence for WhatsApp customer booking turns.
-- Called only by the signature-verified Meta webhook using the service-role client.

create table if not exists private.whatsapp_booking_sessions (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.receptionist_conversations(id) on delete cascade,
  session_state jsonb,
  revision bigint not null default 0 check (revision >= 0),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, conversation_id),
  constraint whatsapp_booking_sessions_state_check check (
    session_state is null or (
      jsonb_typeof(session_state) = 'object'
      and session_state ->> 'version' is not distinct from '1'
      and coalesce(session_state ->> 'phase', '') in (
        'collecting', 'choosing_room', 'awaiting_confirmation', 'submitting', 'completed'
      )
      and octet_length(session_state::text) <= 65536
    )
  )
);

create table if not exists private.whatsapp_booking_session_events (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.receptionist_conversations(id) on delete cascade,
  provider_event_id text not null,
  committed_revision bigint not null check (committed_revision > 0),
  created_at timestamptz not null default now(),
  primary key (organization_id, conversation_id, provider_event_id),
  constraint whatsapp_booking_session_events_event_id_check
    check (char_length(provider_event_id) between 1 and 255)
);

create index if not exists whatsapp_booking_session_events_created_idx
  on private.whatsapp_booking_session_events(created_at);

alter table private.whatsapp_booking_sessions enable row level security;
alter table private.whatsapp_booking_session_events enable row level security;

revoke all on private.whatsapp_booking_sessions from public, anon, authenticated;
revoke all on private.whatsapp_booking_session_events from public, anon, authenticated;
grant all on private.whatsapp_booking_sessions to service_role;
grant all on private.whatsapp_booking_session_events to service_role;

create or replace function public.get_whatsapp_booking_session(
  p_organization_id uuid,
  p_conversation_id uuid
)
returns table (
  current_revision bigint,
  current_session_state jsonb,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_revision bigint;
  v_state jsonb;
  v_expiry timestamptz;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_conversation_id is null then
    raise exception 'organization and conversation are required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.receptionist_conversations c
    where c.id = p_conversation_id
      and c.organization_id = p_organization_id
      and c.channel = 'whatsapp'
      and c.status = 'open'
  ) then
    raise exception 'WhatsApp conversation not found or not open' using errcode = 'P0002';
  end if;

  select s.revision, s.session_state, s.expires_at
  into v_revision, v_state, v_expiry
  from private.whatsapp_booking_sessions s
  where s.organization_id = p_organization_id
    and s.conversation_id = p_conversation_id;

  if not found then
    return query select 0::bigint, null::jsonb, now() + interval '30 minutes';
    return;
  end if;

  return query select v_revision,
    case when v_expiry > now() then v_state else null end,
    v_expiry;
end;
$function$;

revoke all on function public.get_whatsapp_booking_session(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.get_whatsapp_booking_session(uuid,uuid)
  to service_role;

create or replace function public.commit_whatsapp_booking_turn(
  p_organization_id uuid,
  p_conversation_id uuid,
  p_provider_event_id text,
  p_expected_revision bigint,
  p_session_state jsonb
)
returns table (
  outcome text,
  current_revision bigint,
  current_session_state jsonb
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_revision bigint;
  v_state jsonb;
  v_expires_at timestamptz;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_organization_id is null
    or p_conversation_id is null
    or coalesce(p_provider_event_id, '') = ''
    or char_length(p_provider_event_id) > 255
    or p_expected_revision is null
    or p_expected_revision < 0
    or (p_session_state is not null and (
      jsonb_typeof(p_session_state) <> 'object'
      or p_session_state ->> 'version' is distinct from '1'
      or coalesce(p_session_state ->> 'phase', '') not in (
        'collecting', 'choosing_room', 'awaiting_confirmation', 'submitting', 'completed'
      )
      or octet_length(p_session_state::text) > 65536
    )) then
    raise exception 'invalid WhatsApp booking session transition' using errcode = '22023';
  end if;

  -- Lock the parent conversation first. Every turn for this conversation
  -- serializes here, including the first turn before a session row exists.
  perform 1
  from public.receptionist_conversations c
  where c.id = p_conversation_id
    and c.organization_id = p_organization_id
    and c.channel = 'whatsapp'
    and c.status = 'open'
  for update;

  if not found then
    raise exception 'WhatsApp conversation not found or not open' using errcode = 'P0002';
  end if;

  insert into private.whatsapp_booking_sessions (
    organization_id, conversation_id, session_state, revision, expires_at
  ) values (
    p_organization_id, p_conversation_id, null, 0, now()
  )
  on conflict (organization_id, conversation_id) do nothing;

  select s.revision,
    case when s.expires_at > now() then s.session_state else null end,
    s.expires_at
  into v_revision, v_state, v_expires_at
  from private.whatsapp_booking_sessions s
  where s.organization_id = p_organization_id
    and s.conversation_id = p_conversation_id
  for update;

  -- A duplicate provider event is acknowledged without applying its state twice.
  if exists (
    select 1 from private.whatsapp_booking_session_events e
    where e.organization_id = p_organization_id
      and e.conversation_id = p_conversation_id
      and e.provider_event_id = p_provider_event_id
  ) then
    return query select 'duplicate'::text, v_revision, v_state;
    return;
  end if;

  -- A stale caller must reload the authoritative state and re-run the reducer.
  if v_revision <> p_expected_revision then
    return query select 'conflict'::text, v_revision, v_state;
    return;
  end if;

  v_revision := v_revision + 1;
  update private.whatsapp_booking_sessions s
  set session_state = p_session_state,
      revision = v_revision,
      expires_at = case when p_session_state is null then now()
        else now() + interval '30 minutes' end,
      updated_at = now()
  where s.organization_id = p_organization_id
    and s.conversation_id = p_conversation_id;

  insert into private.whatsapp_booking_session_events (
    organization_id, conversation_id, provider_event_id, committed_revision
  ) values (
    p_organization_id, p_conversation_id, p_provider_event_id, v_revision
  );

  return query select 'committed'::text, v_revision, p_session_state;
end;
$function$;

revoke all on function public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)
  to service_role;
