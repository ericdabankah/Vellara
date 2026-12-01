-- Safe room-type assignment and transfer commands.
-- Reservation assignment takes a shared lock on the room. A transfer takes an
-- exclusive lock, so the two operations serialize instead of racing.

create or replace function private.guard_reservation_room_assignment()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  target_room public.rooms;
begin
  if new.room_id is null then return new; end if;

  select * into target_room
  from public.rooms
  where id = new.room_id
    and organization_id = new.organization_id
    and property_id = new.property_id
  for share;

  if not found then
    raise exception 'The assigned room does not belong to this reservation property'
      using errcode = '23503';
  end if;
  if target_room.status = 'out_of_service' then
    raise exception 'A room taken out of service cannot receive a reservation assignment'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_reservation_room_assignment() from public, anon, authenticated, service_role;
drop trigger if exists reservations_guard_room_assignment on public.reservations;
create trigger reservations_guard_room_assignment
before insert or update of organization_id, property_id, room_id on public.reservations
for each row execute function private.guard_reservation_room_assignment();

create or replace function public.owner_desk_assign_room_type(
  p_organization_id uuid,
  p_property_id uuid,
  p_room_id uuid,
  p_room_type_id uuid,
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
  current_room public.rooms;
  target_type public.room_types;
  target_property public.properties;
  module_enabled boolean;
  cached_response jsonb;
  response jsonb;
  previous_type_id uuid;
  previous_type_name text;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot assign room types for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'room.type_assignment:' || p_room_id::text, p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'room_id',p_room_id,
      'room_type_id',p_room_type_id,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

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

  select * into current_room
  from public.rooms
  where id = p_room_id and organization_id = p_organization_id and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Room was not found in this property' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or current_room.updated_at is distinct from p_expected_updated_at then
    raise exception 'Room changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_room.status <> 'out_of_service' then
    raise exception 'Take the room out of service before changing its room type' using errcode = '23514';
  end if;
  if current_room.room_type_id = p_room_type_id then
    raise exception 'The room already uses this room type' using errcode = '22023';
  end if;

  select * into target_type
  from public.room_types
  where id = p_room_type_id and organization_id = p_organization_id
    and property_id = p_property_id and is_active and archived_at is null
  for share;
  if not found then
    raise exception 'Choose an active room type belonging to this property' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.reservations reservation
    where reservation.organization_id = p_organization_id
      and reservation.property_id = p_property_id
      and reservation.room_id = p_room_id
      and (
        reservation.status = 'checked_in'
        or (reservation.status in ('inquiry','pending','confirmed')
            and reservation.departure_date >= current_date)
      )
  ) then
    raise exception 'This room has a current or future reservation and cannot be transferred' using errcode = '23514';
  end if;

  previous_type_id := current_room.room_type_id;
  previous_type_name := current_room.room_type;
  update public.rooms
  set room_type_id = target_type.id, room_type = target_type.name
  where id = p_room_id and organization_id = p_organization_id and property_id = p_property_id
  returning * into current_room;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'room.type_transferred', 'room', p_room_id,
    'Room transferred to another room type',
    pg_catalog.jsonb_build_object(
      'room_number',current_room.room_number,
      'from_room_type_id',previous_type_id,'from_room_type_name',previous_type_name,
      'to_room_type_id',target_type.id,'to_room_type_name',target_type.name
    )
  );

  response := pg_catalog.jsonb_build_object('room',pg_catalog.jsonb_build_object(
    'id',current_room.id,'property_id',current_room.property_id,
    'room_type_id',current_room.room_type_id,'room_type',current_room.room_type,
    'status',current_room.status,'updated_at',current_room.updated_at
  ));
  return private.finish_owner_desk_command(
    p_organization_id, 'room.type_assignment:' || p_room_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamptz)
  to authenticated;
