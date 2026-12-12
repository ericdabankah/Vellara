-- Customer-facing WhatsApp reservation primitives.
-- These RPCs are server-only. The webhook must verify Meta's signature and resolve
-- the tenant from the registered inbound phone route before invoking either RPC.

create table if not exists private.whatsapp_reservation_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider_event_id text not null,
  reservation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, provider_event_id),
  constraint whatsapp_reservation_requests_event_id_check
    check (char_length(provider_event_id) between 1 and 255),
  constraint whatsapp_reservation_requests_reservation_fk
    foreign key (organization_id, reservation_id)
    references public.reservations(organization_id, id)
    on delete cascade
);

create index if not exists whatsapp_reservation_requests_reservation_idx
  on private.whatsapp_reservation_requests(organization_id, reservation_id);

alter table private.whatsapp_reservation_requests enable row level security;

-- Expire only unapproved WhatsApp requests. Staff-created pending reservations are unaffected.
create or replace function private.expire_whatsapp_pending_reservations(
  p_organization_id uuid,
  p_room_id uuid,
  p_property_id uuid,
  p_exclude_reservation_id uuid
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_expired integer;
begin
  update public.reservations r
  set status = 'canceled'
  where r.organization_id = p_organization_id
    and r.source = 'whatsapp'
    and r.status = 'pending'
    and r.created_at <= now() - interval '15 minutes'
    and (p_room_id is null or r.room_id = p_room_id)
    and (p_property_id is null or r.property_id = p_property_id)
    and (p_exclude_reservation_id is null or r.id <> p_exclude_reservation_id);

  get diagnostics v_expired = row_count;
  return v_expired;
end;
$function$;

revoke all on function private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)
  from public, anon, authenticated;

create or replace function public.list_whatsapp_room_availability(
  p_organization_id uuid,
  p_property_id uuid,
  p_arrival_date date,
  p_departure_date date,
  p_adults integer default 1,
  p_children integer default 0
)
returns table (
  room_id uuid,
  room_number text,
  room_type text,
  capacity smallint,
  nightly_rate_minor bigint,
  total_amount_minor bigint,
  currency text,
  property_name text
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_nights integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_property_id is null
    or p_arrival_date is null or p_departure_date is null
    or p_arrival_date < current_date or p_departure_date <= p_arrival_date
    or p_adults is null or p_adults not between 1 and 30
    or p_children is null or p_children not between 0 and 30 then
    raise exception 'invalid availability request' using errcode = '22023';
  end if;

  perform private.expire_whatsapp_pending_reservations(p_organization_id, null, p_property_id, null);

  v_nights := p_departure_date - p_arrival_date;

  return query
  select
    r.id,
    r.room_number,
    coalesce(rt.name, r.room_type),
    r.capacity,
    price.nightly_rate_minor,
    price.nightly_rate_minor * v_nights,
    coalesce(p.currency_override, r.currency, 'GHS')::text,
    p.name
  from public.rooms r
  join public.properties p
    on p.organization_id = r.organization_id and p.id = r.property_id
  left join public.room_types rt
    on rt.organization_id = r.organization_id
    and rt.property_id = r.property_id
    and rt.id = r.room_type_id
  cross join lateral (
    select coalesce(r.nightly_rate_minor, rt.default_nightly_rate_minor, p.nightly_price_minor)::bigint
      as nightly_rate_minor
  ) price
  where r.organization_id = p_organization_id
    and r.property_id = p_property_id
    and p.vertical = 'hospitality'
    and p.status = 'active'
    and p.is_available = true
    and r.status = 'available'
    and (rt.id is null or (rt.is_active = true and rt.archived_at is null))
    and r.capacity >= p_adults + p_children
    and price.nightly_rate_minor > 0
    and not exists (
      select 1
      from public.reservations existing
      where existing.organization_id = r.organization_id
        and existing.room_id = r.id
        and (existing.status in ('confirmed','checked_in') or (existing.status = 'pending' and (existing.source <> 'whatsapp' or existing.created_at > now() - interval '15 minutes')))
        and existing.arrival_date < p_departure_date
        and existing.departure_date > p_arrival_date
    )
  order by price.nightly_rate_minor asc, r.room_number asc;
end;
$function$;

create or replace function public.create_whatsapp_reservation(
  p_organization_id uuid,
  p_property_id uuid,
  p_room_id uuid,
  p_guest_name text,
  p_guest_phone_e164 text,
  p_arrival_date date,
  p_departure_date date,
  p_adults integer,
  p_children integer,
  p_provider_event_id text
)
returns table (
  reservation_id uuid,
  confirmation_code text,
  reservation_status text,
  total_amount_minor bigint,
  currency text,
  property_name text,
  room_number text,
  arrival_date date,
  departure_date date
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_guest_id uuid;
  v_existing_reservation_id uuid;
  v_reservation_id uuid;
  v_confirmation_code text;
  v_total bigint;
  v_currency text;
  v_property_name text;
  v_room_number text;
  v_capacity smallint;
  v_room_status text;
  v_rate bigint;
  v_nights integer;
  v_name text := btrim(coalesce(p_guest_name, ''));
  v_phone text := btrim(coalesce(p_guest_phone_e164, ''));
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_organization_id is null or p_property_id is null or p_room_id is null
    or char_length(v_name) not between 2 and 160
    or v_phone !~ '^\+[1-9][0-9]{7,14}$'
    or p_arrival_date is null or p_departure_date is null
    or p_arrival_date < current_date or p_departure_date <= p_arrival_date
    or p_adults is null or p_adults not between 1 and 30
    or p_children is null or p_children not between 0 and 30
    or coalesce(p_provider_event_id, '') = ''
    or char_length(p_provider_event_id) > 255 then
    raise exception 'invalid customer reservation request' using errcode = '22023';
  end if;

  -- Expire stale WhatsApp holds before handling retries or new submissions.
  perform private.expire_whatsapp_pending_reservations(p_organization_id, null, null, null);

  -- Serialize retries of the same inbound provider event before checking the ledger.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':wa-reservation:' || p_provider_event_id, 0)
  );

  select request.reservation_id into v_existing_reservation_id
  from private.whatsapp_reservation_requests request
  where request.organization_id = p_organization_id
    and request.provider_event_id = p_provider_event_id;

  if v_existing_reservation_id is not null then
    return query
    select r.id, r.confirmation_code, r.status, r.total_amount_minor, r.currency::text,
      p.name, room.room_number, r.arrival_date, r.departure_date
    from public.reservations r
    join public.properties p on p.organization_id = r.organization_id and p.id = r.property_id
    left join public.rooms room on room.organization_id = r.organization_id and room.id = r.room_id
    where r.organization_id = p_organization_id and r.id = v_existing_reservation_id;
    return;
  end if;

  -- Use the same room lock as the existing reservation conflict trigger.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_room_id::text, 0));

  select r.capacity, r.status, r.room_number,
    coalesce(r.nightly_rate_minor, rt.default_nightly_rate_minor, p.nightly_price_minor)::bigint,
    coalesce(p.currency_override, r.currency, 'GHS'),
    p.name
  into v_capacity, v_room_status, v_room_number, v_rate, v_currency, v_property_name
  from public.rooms r
  join public.properties p
    on p.organization_id = r.organization_id and p.id = r.property_id
  left join public.room_types rt
    on rt.organization_id = r.organization_id
    and rt.property_id = r.property_id
    and rt.id = r.room_type_id
  where r.organization_id = p_organization_id
    and r.property_id = p_property_id
    and r.id = p_room_id
    and p.vertical = 'hospitality'
    and p.status = 'active'
    and p.is_available = true
    and (rt.id is null or (rt.is_active = true and rt.archived_at is null))
  for update of r;

  if v_capacity is null then
    raise exception 'selected room or property is unavailable' using errcode = 'P0002';
  end if;
  if v_room_status <> 'available' then
    raise exception 'selected room is not available' using errcode = '23514';
  end if;
  if p_adults + p_children > v_capacity then
    raise exception 'guest count exceeds room capacity' using errcode = '23514';
  end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'room rate is not configured' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.reservations existing
    where existing.organization_id = p_organization_id
      and existing.room_id = p_room_id
      and (existing.status in ('confirmed','checked_in') or (existing.status = 'pending' and (existing.source <> 'whatsapp' or existing.created_at > now() - interval '15 minutes')))
      and existing.arrival_date < p_departure_date
      and existing.departure_date > p_arrival_date
  ) then
    raise exception 'selected room has an overlapping reservation' using errcode = '23P01';
  end if;

  insert into public.guests (
    organization_id, full_name, phone_e164, source, last_seen_at
  ) values (
    p_organization_id, v_name, v_phone, 'whatsapp', now()
  )
  on conflict (organization_id, phone_e164) where phone_e164 is not null
  do update set
    full_name = excluded.full_name,
    source = 'whatsapp',
    last_seen_at = now(),
    updated_at = now()
  returning id into v_guest_id;

  v_nights := p_departure_date - p_arrival_date;
  v_total := v_rate * v_nights;
  v_confirmation_code := 'VL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.reservations (
    organization_id, property_id, room_id, guest_id, confirmation_code,
    status, source, arrival_date, departure_date, adults, children,
    total_amount_minor, currency, special_requests
  ) values (
    p_organization_id, p_property_id, p_room_id, v_guest_id, v_confirmation_code,
    'pending', 'whatsapp', p_arrival_date, p_departure_date, p_adults, p_children,
    v_total, v_currency, ''
  ) returning id into v_reservation_id;

  insert into private.whatsapp_reservation_requests (
    organization_id, provider_event_id, reservation_id
  ) values (
    p_organization_id, p_provider_event_id, v_reservation_id
  );

  return query
  select v_reservation_id, v_confirmation_code, 'pending'::text, v_total,
    v_currency, v_property_name, v_room_number, p_arrival_date, p_departure_date;
end;
$function$;

revoke all on function public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer) from public, anon, authenticated;
revoke all on function public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text) from public, anon, authenticated;
grant execute on function public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer) to service_role;
grant execute on function public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text) to service_role;
