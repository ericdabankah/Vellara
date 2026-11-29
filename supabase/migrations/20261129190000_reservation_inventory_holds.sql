-- Time-boxed, property-scoped room inventory holds.
-- Holds are separate from reservation status and payment state. They expire by
-- timestamp, and do not confirm a booking or claim that payment was received.

create table public.reservation_inventory_holds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid not null,
  room_id uuid not null,
  status text not null default 'active'
    check (status in ('active','released','expired','consumed')),
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  foreign key (organization_id, reservation_id)
    references public.reservations(organization_id, id) on delete cascade,
  foreign key (organization_id, room_id)
    references public.rooms(organization_id, id) on delete restrict,
  unique (organization_id, id),
  check (expires_at > created_at)
);

create unique index reservation_inventory_holds_one_active_per_reservation
  on public.reservation_inventory_holds(organization_id, reservation_id)
  where status = 'active';
create index reservation_inventory_holds_room_dates_idx
  on public.reservation_inventory_holds(organization_id, property_id, room_id, expires_at)
  where status = 'active';

alter table public.reservation_inventory_holds enable row level security;
revoke all privileges on table public.reservation_inventory_holds from public, anon, authenticated, service_role;
grant select on table public.reservation_inventory_holds to authenticated;
create policy reservation_inventory_holds_property_read
  on public.reservation_inventory_holds
  for select to authenticated
  using (private.has_property_role(organization_id, property_id, array['owner','manager','operations']::text[]));

create or replace function private.create_reservation_inventory_hold(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_room_id uuid,
  p_hold_minutes integer
)
returns public.reservation_inventory_holds
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  target_reservation public.reservations;
  target_room public.rooms;
  target_property public.properties;
  module_enabled boolean;
  target_hold public.reservation_inventory_holds;
  property_timezone text;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot hold inventory for this property' using errcode = '42501';
  end if;
  if p_hold_minutes is null or p_hold_minutes not between 5 and 30 then
    raise exception 'Inventory holds must be between 5 and 30 minutes' using errcode = '22023';
  end if;

  select * into target_property
  from public.properties
  where id = p_property_id and organization_id = p_organization_id
    and vertical = 'hospitality' and status = 'active'
  for share;
  if not found then
    raise exception 'An active hospitality property is required' using errcode = '23514';
  end if;

  select module.is_enabled into module_enabled
  from public.organization_modules module
  where module.organization_id = p_organization_id and module.module_key = 'hospitality'
  for share;
  if not found or module_enabled is distinct from true then
    raise exception 'The hospitality module is not enabled' using errcode = '23514';
  end if;

  select * into target_reservation
  from public.reservations
  where id = p_reservation_id and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Reservation was not found in this property' using errcode = 'P0002';
  end if;
  if target_reservation.status <> 'inquiry' then
    raise exception 'Only an open reservation enquiry can receive a temporary room hold' using errcode = '23514';
  end if;

  select coalesce(target_property.timezone_override, profile.timezone, 'Africa/Accra')
    into property_timezone
  from public.business_profiles profile
  where profile.organization_id = p_organization_id;
  property_timezone := coalesce(property_timezone, target_property.timezone_override, 'Africa/Accra');
  if target_reservation.arrival_date < (pg_catalog.now() at time zone property_timezone)::date then
    raise exception 'A room hold cannot be created for a stay that has already started' using errcode = '22023';
  end if;

  select * into target_room
  from public.rooms
  where id = p_room_id and organization_id = p_organization_id and property_id = p_property_id
  for share;
  if not found then
    raise exception 'Room was not found in this property' using errcode = 'P0002';
  end if;
  if target_room.status <> 'available' then
    raise exception 'Only an available room can be held' using errcode = '23514';
  end if;
  if target_reservation.adults + target_reservation.children > target_room.capacity then
    raise exception 'Guest count exceeds this room capacity' using errcode = '23514';
  end if;

  -- Match the advisory lock used by the existing reservation conflict trigger.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_room_id::text, 0));

  if exists (
    select 1 from public.reservations existing
    where existing.organization_id = p_organization_id
      and existing.property_id = p_property_id
      and existing.room_id = p_room_id
      and existing.id <> p_reservation_id
      and existing.status in ('pending','confirmed','checked_in')
      and existing.arrival_date < target_reservation.departure_date
      and existing.departure_date > target_reservation.arrival_date
  ) then
    raise exception 'Room already has an overlapping reservation' using errcode = '23P01';
  end if;

  if exists (
    select 1 from public.reservation_inventory_holds existing
    where existing.organization_id = p_organization_id
      and existing.property_id = p_property_id
      and existing.room_id = p_room_id
      and existing.reservation_id <> p_reservation_id
      and existing.status = 'active'
      and existing.expires_at > pg_catalog.now()
      and target_reservation.arrival_date < (
        select held.departure_date from public.reservations held
        where held.id = existing.reservation_id and held.organization_id = p_organization_id
      )
      and target_reservation.departure_date > (
        select held.arrival_date from public.reservations held
        where held.id = existing.reservation_id and held.organization_id = p_organization_id
      )
  ) then
    raise exception 'Room already has an active overlapping inventory hold' using errcode = '23P01';
  end if;

  update public.reservation_inventory_holds
  set status = case when expires_at <= pg_catalog.now() then 'expired' else 'released' end,
      updated_at = pg_catalog.now()
  where organization_id = p_organization_id
    and reservation_id = p_reservation_id
    and status = 'active';

  insert into public.reservation_inventory_holds (
    organization_id, property_id, reservation_id, room_id, status, expires_at, created_by
  )
  values (
    p_organization_id, p_property_id, p_reservation_id, p_room_id, 'active',
    pg_catalog.now() + pg_catalog.make_interval(mins => p_hold_minutes), actor_id
  )
  returning * into target_hold;

  return target_hold;
end;
$function$;

revoke all on function private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)
  to authenticated;

create or replace function public.owner_desk_hold_reservation_room(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_room_id uuid,
  p_hold_minutes integer,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  target_reservation public.reservations;
  created_hold public.reservation_inventory_holds;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot hold inventory for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'reservation.inventory_hold:' || p_reservation_id::text,
    p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'room_id',p_room_id,'hold_minutes',p_hold_minutes,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into target_reservation
  from public.reservations
  where id = p_reservation_id and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Reservation was not found in this property' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or target_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;

  created_hold := private.create_reservation_inventory_hold(
    p_organization_id,p_property_id,p_reservation_id,p_room_id,p_hold_minutes
  );

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.inventory_held','reservation',p_reservation_id,
    'Room inventory temporarily held for reservation enquiry',
    pg_catalog.jsonb_build_object(
      'hold_id',created_hold.id,'room_id',created_hold.room_id,
      'expires_at',created_hold.expires_at,'hold_minutes',p_hold_minutes
    )
  );

  response := pg_catalog.jsonb_build_object(
    'hold',pg_catalog.jsonb_build_object(
      'id',created_hold.id,'reservation_id',created_hold.reservation_id,
      'room_id',created_hold.room_id,'status',created_hold.status,
      'expires_at',created_hold.expires_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.inventory_hold:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamptz)
  to authenticated;

-- Active holds participate in all later room allocations and operational changes.
create or replace function private.guard_reservation_room_availability()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_capacity smallint;
  v_room_status text;
begin
  if new.room_id is null or new.status not in ('pending','confirmed','checked_in') then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.room_id::text, 0));

  select r.capacity, r.status into v_capacity, v_room_status
  from public.rooms r
  where r.organization_id = new.organization_id and r.id = new.room_id;

  if v_capacity is null then
    raise exception 'Room does not belong to this workspace' using errcode = '23503';
  end if;
  if new.adults + new.children > v_capacity then
    raise exception 'Guest count exceeds this room capacity' using errcode = '23514';
  end if;
  if new.status in ('pending','confirmed') and v_room_status <> 'available' then
    raise exception 'Room is not currently available for a new reservation' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.reservations r
    where r.organization_id = new.organization_id
      and r.room_id = new.room_id and r.id <> new.id
      and r.status in ('pending','confirmed','checked_in')
      and r.arrival_date < new.departure_date
      and r.departure_date > new.arrival_date
  ) then
    raise exception 'Room already has an overlapping reservation' using errcode = '23P01';
  end if;

  if exists (
    select 1 from public.reservation_inventory_holds h
    join public.reservations held on held.organization_id = h.organization_id and held.id = h.reservation_id
    where h.organization_id = new.organization_id
      and h.room_id = new.room_id and h.reservation_id <> new.id
      and h.status = 'active' and h.expires_at > pg_catalog.now()
      and held.arrival_date < new.departure_date
      and held.departure_date > new.arrival_date
  ) then
    raise exception 'Room already has an active overlapping inventory hold' using errcode = '23P01';
  end if;

  return new;
end;
$function$;

create or replace function private.guard_room_against_active_inventory_holds()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if new.status in ('maintenance','out_of_service') and new.status is distinct from old.status
     and exists (
       select 1 from public.reservation_inventory_holds hold
       where hold.organization_id = old.organization_id and hold.room_id = old.id
         and hold.status = 'active' and hold.expires_at > pg_catalog.now()
     ) then
    raise exception 'Room has an active reservation inventory hold' using errcode = '23514';
  end if;

  if new.room_type_id is distinct from old.room_type_id
     and exists (
       select 1 from public.reservation_inventory_holds hold
       where hold.organization_id = old.organization_id and hold.room_id = old.id
         and hold.status = 'active' and hold.expires_at > pg_catalog.now()
     ) then
    raise exception 'Room has an active reservation inventory hold and cannot change room type' using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_room_against_active_inventory_holds() from public, anon, authenticated, service_role;
drop trigger if exists rooms_guard_active_inventory_holds on public.rooms;
create trigger rooms_guard_active_inventory_holds
before update of status, room_type_id on public.rooms
for each row execute function private.guard_room_against_active_inventory_holds();

do $block$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'reservation_inventory_holds'
     ) then
    alter publication supabase_realtime add table public.reservation_inventory_holds;
  end if;
end
$block$;
