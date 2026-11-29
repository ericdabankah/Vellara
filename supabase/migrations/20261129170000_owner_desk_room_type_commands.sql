-- Audited room-type commands.

-- Serialize every room assignment against room-type archiving, including
-- inserts/updates that may still originate outside the Owner Desk UI.
create or replace function private.enforce_active_room_type()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  perform 1
  from public.room_types room_type
  where room_type.organization_id = new.organization_id
    and room_type.property_id = new.property_id
    and room_type.id = new.room_type_id
    and room_type.is_active
    and room_type.archived_at is null
  for share;

  if not found then
    raise exception 'A room must use an active room type belonging to the same property'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.enforce_active_room_type() from public, anon, authenticated;

-- Browser clients retain read access only;
-- all room-type mutations pass through the authenticated Owner Desk Worker.
create or replace function public.owner_desk_save_room_type(
  p_organization_id uuid,
  p_property_id uuid,
  p_room_type_id uuid,
  p_idempotency_key text,
  p_fields jsonb,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  target_property public.properties;
  current_type public.room_types;
  saved_type public.room_types;
  cached_response jsonb;
  response jsonb;
  command_scope text;
  bed_key text;
  amenity text;
  capacity_value integer;
  rate_value bigint;
  module_enabled boolean;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot manage room types for this property' using errcode = '42501';
  end if;

  if p_fields is null or pg_catalog.jsonb_typeof(p_fields) <> 'object'
     or p_fields = '{}'::jsonb
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)
       where key_name <> all(array[
         'name','description','default_capacity','bed_configuration',
         'amenities','default_nightly_rate_minor'
       ]::text[])
     ) then
    raise exception 'Room type fields are invalid' using errcode = '22023';
  end if;

  if not (p_fields ? 'name') or pg_catalog.jsonb_typeof(p_fields -> 'name') <> 'string'
     or char_length(pg_catalog.btrim(p_fields ->> 'name')) not between 1 and 80 then
    raise exception 'Room type name must contain between 1 and 80 characters' using errcode = '22023';
  end if;
  if p_fields ? 'description' and (
    pg_catalog.jsonb_typeof(p_fields -> 'description') <> 'string'
    or char_length(p_fields ->> 'description') > 4000
  ) then
    raise exception 'Room type description is invalid or too long' using errcode = '22023';
  end if;
  if p_fields ? 'default_capacity' then
    if pg_catalog.jsonb_typeof(p_fields -> 'default_capacity') <> 'number'
       or (p_fields ->> 'default_capacity') !~ '^[0-9]+$' then
      raise exception 'Default capacity must be a whole number' using errcode = '22023';
    end if;
    capacity_value := (p_fields ->> 'default_capacity')::integer;
    if capacity_value not between 1 and 30 then
      raise exception 'Default capacity must be between 1 and 30' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'bed_configuration' then
    if pg_catalog.jsonb_typeof(p_fields -> 'bed_configuration') <> 'object'
       or exists (
         select 1 from pg_catalog.jsonb_object_keys(p_fields -> 'bed_configuration') as keys(key_name)
         where key_name <> all(array['king','queen','double','single','bunk']::text[])
       ) then
      raise exception 'Bed configuration is invalid' using errcode = '22023';
    end if;
    for bed_key in select pg_catalog.jsonb_object_keys(p_fields -> 'bed_configuration')
    loop
      if pg_catalog.jsonb_typeof(p_fields -> 'bed_configuration' -> bed_key) <> 'number'
         or (p_fields -> 'bed_configuration' ->> bed_key) !~ '^[0-9]+$'
         or (p_fields -> 'bed_configuration' ->> bed_key)::integer not between 0 and 20 then
        raise exception 'Bed counts must be whole numbers between 0 and 20' using errcode = '22023';
      end if;
    end loop;
  end if;
  if p_fields ? 'amenities' then
    if pg_catalog.jsonb_typeof(p_fields -> 'amenities') <> 'array'
       or pg_catalog.jsonb_array_length(p_fields -> 'amenities') > 40
       or exists (
         select 1 from pg_catalog.jsonb_array_elements(p_fields -> 'amenities') as items(value)
         where pg_catalog.jsonb_typeof(items.value) <> 'string'
            or char_length(pg_catalog.btrim(items.value #>> '{}')) not between 1 and 80
       ) then
      raise exception 'Amenities must contain at most 40 non-empty labels of 80 characters or fewer' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'default_nightly_rate_minor' and p_fields -> 'default_nightly_rate_minor' <> 'null'::jsonb then
    if pg_catalog.jsonb_typeof(p_fields -> 'default_nightly_rate_minor') <> 'number'
       or (p_fields ->> 'default_nightly_rate_minor') !~ '^[0-9]+$' then
      raise exception 'Default nightly rate must be a non-negative whole number in minor currency units' using errcode = '22023';
    end if;
    rate_value := (p_fields ->> 'default_nightly_rate_minor')::bigint;
  end if;

  command_scope := case when p_room_type_id is null
    then 'room_type.create:' || p_property_id::text
    else 'room_type.update:' || p_room_type_id::text end;
  cached_response := private.begin_owner_desk_command(
    p_organization_id, command_scope, p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'room_type_id',p_room_type_id,
      'fields',p_fields,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into target_property
  from public.properties
  where id = p_property_id and organization_id = p_organization_id
  for share;
  if not found or target_property.vertical <> 'hospitality' or target_property.status <> 'active' then
    raise exception 'An active hospitality property is required' using errcode = '23514';
  end if;
  select module.is_enabled into module_enabled
  from public.organization_modules module
  where module.organization_id = p_organization_id
    and module.module_key = 'hospitality'
  for share;
  if not found or module_enabled is distinct from true then
    raise exception 'The hospitality module is not enabled' using errcode = '23514';
  end if;

  if p_room_type_id is null then
    if p_expected_updated_at is not null then
      raise exception 'A new room type must not include an expected timestamp' using errcode = '22023';
    end if;
    insert into public.room_types (
      organization_id, property_id, name, description, default_capacity,
      bed_configuration, amenities, default_nightly_rate_minor
    ) values (
      p_organization_id, p_property_id, pg_catalog.btrim(p_fields ->> 'name'),
      coalesce(p_fields ->> 'description',''),
      coalesce((p_fields ->> 'default_capacity')::smallint,2),
      coalesce(p_fields -> 'bed_configuration','{}'::jsonb),
      coalesce(array(
        select pg_catalog.btrim(items.value #>> '{}')
        from pg_catalog.jsonb_array_elements(coalesce(p_fields -> 'amenities','[]'::jsonb)) as items(value)
      ),'{}'::text[]),
      case when p_fields ? 'default_nightly_rate_minor'
        then nullif(p_fields ->> 'default_nightly_rate_minor','')::bigint else null end
    ) returning * into saved_type;
  else
    select * into current_type
    from public.room_types
    where id = p_room_type_id
      and organization_id = p_organization_id
      and property_id = p_property_id
    for update;
    if not found then
      raise exception 'Room type was not found' using errcode = 'P0002';
    end if;
    if current_type.is_active is distinct from true or current_type.archived_at is not null then
      raise exception 'Archived room types cannot be edited' using errcode = '23514';
    end if;
    if p_expected_updated_at is null or current_type.updated_at is distinct from p_expected_updated_at then
      raise exception 'Room type changed since it was loaded; refresh and retry' using errcode = '40001';
    end if;

    update public.room_types
    set name = pg_catalog.btrim(p_fields ->> 'name'),
        description = case when p_fields ? 'description' then p_fields ->> 'description' else description end,
        default_capacity = case when p_fields ? 'default_capacity' then (p_fields ->> 'default_capacity')::smallint else default_capacity end,
        bed_configuration = case when p_fields ? 'bed_configuration' then p_fields -> 'bed_configuration' else bed_configuration end,
        amenities = case when p_fields ? 'amenities' then array(
          select pg_catalog.btrim(items.value #>> '{}')
          from pg_catalog.jsonb_array_elements(p_fields -> 'amenities') as items(value)
        ) else amenities end,
        default_nightly_rate_minor = case when p_fields ? 'default_nightly_rate_minor'
          then nullif(p_fields ->> 'default_nightly_rate_minor','')::bigint else default_nightly_rate_minor end
    where id = p_room_type_id and organization_id = p_organization_id and property_id = p_property_id
    returning * into saved_type;
  end if;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id,
    case when p_room_type_id is null then 'room_type.created' else 'room_type.updated' end,
    'room_type', saved_type.id,
    case when p_room_type_id is null then 'Room type created' else 'Room type updated' end,
    pg_catalog.jsonb_build_object(
      'name',saved_type.name,
      'changed_fields',pg_catalog.to_jsonb(array(
        select key_name from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)
      ))
    )
  );

  response := pg_catalog.jsonb_build_object('room_type',pg_catalog.jsonb_build_object(
    'id',saved_type.id,'organization_id',saved_type.organization_id,
    'property_id',saved_type.property_id,'name',saved_type.name,
    'description',saved_type.description,'default_capacity',saved_type.default_capacity,
    'bed_configuration',saved_type.bed_configuration,'amenities',saved_type.amenities,
    'default_nightly_rate_minor',saved_type.default_nightly_rate_minor,
    'is_active',saved_type.is_active,'archived_at',saved_type.archived_at,
    'updated_at',saved_type.updated_at
  ));
  return private.finish_owner_desk_command(
    p_organization_id, command_scope, p_idempotency_key, response
  );
end;
$function$;

create or replace function public.owner_desk_archive_room_type(
  p_organization_id uuid,
  p_property_id uuid,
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
  current_type public.room_types;
  archived_type public.room_types;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot archive room types for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'room_type.archive:' || p_room_type_id::text, p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'room_type_id',p_room_type_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_type
  from public.room_types
  where id = p_room_type_id
    and organization_id = p_organization_id
    and property_id = p_property_id
  for update;
  if not found then
    raise exception 'Room type was not found' using errcode = 'P0002';
  end if;
  if current_type.is_active is distinct from true or current_type.archived_at is not null then
    raise exception 'Room type is already archived' using errcode = '23514';
  end if;
  if p_expected_updated_at is null or current_type.updated_at is distinct from p_expected_updated_at then
    raise exception 'Room type changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;

  -- Room creation locks the selected room type FOR SHARE. This row lock
  -- serializes archive against new inventory creation.
  if exists (
    select 1 from public.rooms room
    where room.organization_id = p_organization_id
      and room.property_id = p_property_id
      and room.room_type_id = p_room_type_id
      and room.status <> 'out_of_service'
  ) then
    raise exception 'Move or retire all active rooms using this type before archiving it' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.reservations reservation
    join public.rooms room
      on room.organization_id = reservation.organization_id
     and room.property_id = reservation.property_id
     and room.id = reservation.room_id
    where reservation.organization_id = p_organization_id
      and reservation.property_id = p_property_id
      and room.room_type_id = p_room_type_id
      and (
        reservation.status = 'checked_in'
        or (reservation.status in ('inquiry','pending','confirmed') and reservation.departure_date >= current_date)
      )
  ) then
    raise exception 'This room type still has current or future reservations' using errcode = '23514';
  end if;

  update public.room_types
  set is_active = false, archived_at = pg_catalog.now()
  where id = p_room_type_id and organization_id = p_organization_id and property_id = p_property_id
  returning * into archived_type;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'room_type.archived', 'room_type', p_room_type_id,
    'Room type archived',
    pg_catalog.jsonb_build_object('name',archived_type.name)
  );

  response := pg_catalog.jsonb_build_object('room_type',pg_catalog.jsonb_build_object(
    'id',archived_type.id,'name',archived_type.name,
    'is_active',archived_type.is_active,'archived_at',archived_type.archived_at,
    'updated_at',archived_type.updated_at
  ));
  return private.finish_owner_desk_command(
    p_organization_id, 'room_type.archive:' || p_room_type_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamptz)
  to authenticated;
revoke all on function public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamptz)
  to authenticated;
