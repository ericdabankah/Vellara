-- Atomic conversion of a temporary room hold into a pending reservation allocation.
-- This command assigns inventory only. It does not verify payment or confirm a booking.

create or replace function public.owner_desk_allocate_held_room(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_hold_id uuid,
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
  current_reservation public.reservations;
  current_hold public.reservation_inventory_holds;
  current_room public.rooms;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot allocate reservation inventory for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'reservation.allocate_hold:' || p_reservation_id::text,
    p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'hold_id',p_hold_id,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  -- Lock order: reservation, hold, room, then the shared room advisory lock.
  select * into current_reservation
  from public.reservations
  where id = p_reservation_id and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Reservation was not found in this property' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status not in ('inquiry','pending') or current_reservation.room_id is not null then
    raise exception 'Only an unassigned enquiry or pending reservation can consume a room hold' using errcode = '23514';
  end if;

  select * into current_hold
  from public.reservation_inventory_holds
  where id = p_hold_id and organization_id = p_organization_id
    and property_id = p_property_id and reservation_id = p_reservation_id
  for update;
  if not found then
    raise exception 'The inventory hold does not belong to this reservation' using errcode = 'P0002';
  end if;
  if current_hold.status <> 'active' or current_hold.expires_at <= pg_catalog.now() then
    raise exception 'This room hold has expired or is no longer active. Create a new hold.' using errcode = '23514';
  end if;

  select * into current_room
  from public.rooms
  where id = current_hold.room_id and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'The held room is no longer part of this property' using errcode = '23503';
  end if;
  if current_room.status <> 'available' then
    raise exception 'The held room is no longer operationally available' using errcode = '23514';
  end if;
  if current_reservation.adults + current_reservation.children > current_room.capacity then
    raise exception 'Guest count exceeds the held room capacity' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(current_room.id::text, 0));

  if exists (
    select 1 from public.reservations other_reservation
    where other_reservation.organization_id = p_organization_id
      and other_reservation.property_id = p_property_id
      and other_reservation.room_id = current_room.id
      and other_reservation.id <> p_reservation_id
      and other_reservation.status in ('pending','confirmed','checked_in')
      and other_reservation.arrival_date < current_reservation.departure_date
      and other_reservation.departure_date > current_reservation.arrival_date
  ) then
    raise exception 'The held room now conflicts with another reservation' using errcode = '23P01';
  end if;

  if exists (
    select 1 from public.reservation_inventory_holds other_hold
    join public.reservations held_reservation
      on held_reservation.organization_id = other_hold.organization_id
     and held_reservation.id = other_hold.reservation_id
    where other_hold.organization_id = p_organization_id
      and other_hold.property_id = p_property_id
      and other_hold.room_id = current_room.id
      and other_hold.reservation_id <> p_reservation_id
      and other_hold.status = 'active'
      and other_hold.expires_at > pg_catalog.now()
      and held_reservation.arrival_date < current_reservation.departure_date
      and held_reservation.departure_date > current_reservation.arrival_date
  ) then
    raise exception 'The held room now conflicts with another active inventory hold' using errcode = '23P01';
  end if;

  -- The reservation becomes pending, never confirmed. The existing reservation
  -- availability trigger re-checks the room and excludes this reservation's own hold.
  update public.reservations
  set room_id = current_room.id, status = 'pending'
  where id = p_reservation_id and organization_id = p_organization_id
  returning * into updated_reservation;

  update public.reservation_inventory_holds
  set status = 'consumed', updated_at = pg_catalog.now()
  where id = current_hold.id and organization_id = p_organization_id;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'reservation.room_allocated',
    'reservation', p_reservation_id,
    'Held room assigned to a pending reservation',
    pg_catalog.jsonb_build_object(
      'room_id',current_room.id,'hold_id',current_hold.id,
      'reservation_status','pending','payment_verified',false
    )
  );

  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'room_id',updated_reservation.room_id,
      'status',updated_reservation.status,'updated_at',updated_reservation.updated_at
    ),
    'hold',pg_catalog.jsonb_build_object('id',current_hold.id,'status','consumed')
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.allocate_hold:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_release_reservation_hold(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_hold_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_hold public.reservation_inventory_holds;
  cached_response jsonb;
  response jsonb;
  next_status text;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot release reservation inventory for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'reservation.release_hold:' || p_reservation_id::text,
    p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,'hold_id',p_hold_id
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform 1 from public.reservations
  where id = p_reservation_id and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Reservation was not found in this property' using errcode = 'P0002';
  end if;

  select * into current_hold
  from public.reservation_inventory_holds
  where id = p_hold_id and organization_id = p_organization_id
    and property_id = p_property_id and reservation_id = p_reservation_id
  for update;
  if not found then
    raise exception 'The inventory hold does not belong to this reservation' using errcode = 'P0002';
  end if;
  if current_hold.status = 'consumed' then
    raise exception 'An allocated room hold cannot be released as a temporary hold' using errcode = '23514';
  end if;

  next_status := case
    when current_hold.status <> 'active' then current_hold.status
    when current_hold.expires_at <= pg_catalog.now() then 'expired'
    else 'released'
  end;
  if current_hold.status = 'active' then
    update public.reservation_inventory_holds
    set status = next_status, updated_at = pg_catalog.now()
    where id = current_hold.id and organization_id = p_organization_id;

    perform private.append_owner_desk_activity_event(
      p_organization_id,p_property_id,'reservation.inventory_hold_released',
      'reservation',p_reservation_id,'Temporary room hold released',
      pg_catalog.jsonb_build_object('hold_id',current_hold.id,'room_id',current_hold.room_id,'status',next_status)
    );
  end if;

  response := pg_catalog.jsonb_build_object(
    'hold',pg_catalog.jsonb_build_object('id',current_hold.id,'status',next_status)
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.release_hold:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)
  to authenticated;

-- A canceled enquiry must not keep a live hold until its timer expires.
create or replace function private.release_canceled_reservation_inventory_holds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'canceled' and old.status is distinct from new.status then
    update public.reservation_inventory_holds
    set status = case when expires_at <= pg_catalog.now() then 'expired' else 'released' end,
        updated_at = pg_catalog.now()
    where organization_id = new.organization_id
      and reservation_id = new.id and status = 'active';
  end if;
  return new;
end;
$function$;

revoke all on function private.release_canceled_reservation_inventory_holds()
  from public, anon, authenticated, service_role;
drop trigger if exists reservations_release_canceled_inventory_holds on public.reservations;
create trigger reservations_release_canceled_inventory_holds
after update of status on public.reservations
for each row execute function private.release_canceled_reservation_inventory_holds();
