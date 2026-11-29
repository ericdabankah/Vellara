-- VELLARA authenticated Owner Desk domain commands.
-- This migration is part of the feature branch only. It has NOT been applied to production.
-- Commands use the caller's Supabase JWT, enforce current tenant/property roles,
-- persist the domain mutation and append its activity event in one transaction.
-- Retryable commands require an Idempotency-Key supplied by the trusted API layer.

create table private.owner_desk_command_idempotency (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  operation text not null check (char_length(operation) between 3 and 100),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  response jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (organization_id, actor_user_id, operation, idempotency_key),
  check (response is null or pg_catalog.jsonb_typeof(response) = 'object')
);

revoke all on table private.owner_desk_command_idempotency from public, anon, authenticated, service_role;

create or replace function private.begin_owner_desk_command(
  p_organization_id uuid,
  p_operation text,
  p_idempotency_key text,
  p_request jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  request_hash text;
  stored_hash text;
  stored_response jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if not private.has_organization_role(
    p_organization_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot execute commands in this workspace' using errcode = '42501';
  end if;
  if p_organization_id is null
     or p_operation is null
     or char_length(p_operation) not between 3 and 100
     or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$'
     or p_request is null
     or pg_catalog.jsonb_typeof(p_request) <> 'object' then
    raise exception 'A valid idempotency key and JSON request are required' using errcode = '22023';
  end if;

  request_hash := pg_catalog.md5(p_request::text);

  insert into private.owner_desk_command_idempotency (
    organization_id, actor_user_id, operation, idempotency_key, request_hash
  )
  values (p_organization_id, actor_id, p_operation, p_idempotency_key, request_hash)
  on conflict (organization_id, actor_user_id, operation, idempotency_key) do nothing;

  select entry.request_hash, entry.response
    into stored_hash, stored_response
  from private.owner_desk_command_idempotency entry
  where entry.organization_id = p_organization_id
    and entry.actor_user_id = actor_id
    and entry.operation = p_operation
    and entry.idempotency_key = p_idempotency_key
  for update;

  if stored_hash is distinct from request_hash then
    raise exception 'Idempotency key was already used with a different request'
      using errcode = '23505';
  end if;

  return stored_response;
end;
$function$;

revoke all on function private.begin_owner_desk_command(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.begin_owner_desk_command(uuid, text, text, jsonb) to authenticated;

create or replace function private.finish_owner_desk_command(
  p_organization_id uuid,
  p_operation text,
  p_idempotency_key text,
  p_response jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if not private.has_organization_role(
    p_organization_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot complete commands in this workspace' using errcode = '42501';
  end if;
  if p_response is null or pg_catalog.jsonb_typeof(p_response) <> 'object' then
    raise exception 'Invalid command completion' using errcode = '22023';
  end if;

  update private.owner_desk_command_idempotency
  set response = p_response
  where organization_id = p_organization_id
    and actor_user_id = actor_id
    and operation = p_operation
    and idempotency_key = p_idempotency_key
    and response is null;

  if not found then
    raise exception 'Command idempotency record was not found' using errcode = 'P0002';
  end if;

  return p_response;
end;
$function$;

revoke all on function private.finish_owner_desk_command(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.finish_owner_desk_command(uuid, text, text, jsonb) to authenticated;

create or replace function private.append_owner_desk_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_entity_type text,
  p_entity_id uuid,
  p_summary text,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  event_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_property_id is null then
    if not private.has_organization_role(
      p_organization_id, array['owner','manager','operations']::text[]
    ) then
      raise exception 'You cannot record activity for this workspace' using errcode = '42501';
    end if;
  elsif not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot record activity for this property' using errcode = '42501';
  end if;

  if p_event_type is null or char_length(p_event_type) not between 2 and 100
     or p_summary is null or char_length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Invalid activity event' using errcode = '22023';
  end if;

  insert into public.activity_events (
    organization_id, actor_user_id, event_type, entity_type, entity_id, summary, metadata
  )
  values (
    p_organization_id, actor_id, p_event_type, p_entity_type, p_entity_id, p_summary, p_metadata
  )
  returning id into event_id;

  return event_id;
end;
$function$;

revoke all on function private.append_owner_desk_activity_event(uuid, uuid, text, text, uuid, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.append_owner_desk_activity_event(uuid, uuid, text, text, uuid, text, jsonb)
  to authenticated;

-- Guest create. The caller cannot choose tenant, source, actor or timestamps.
create or replace function public.owner_desk_create_guest(
  p_organization_id uuid,
  p_idempotency_key text,
  p_guest jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  cached_response jsonb;
  created_guest public.guests;
  guest_name text;
  guest_phone text;
  guest_email text;
  guest_notes text;
  guest_tags text[] := '{}'::text[];
  response jsonb;
begin
  if actor_id is null or not private.has_organization_role(
    p_organization_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot create guests in this workspace' using errcode = '42501';
  end if;
  if p_guest is null or pg_catalog.jsonb_typeof(p_guest) <> 'object'
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_guest) as keys(key_name)
       where key_name <> all(array['full_name','phone_e164','email','notes','tags']::text[])
     ) then
    raise exception 'Guest fields are invalid' using errcode = '22023';
  end if;

  guest_name := pg_catalog.btrim(coalesce(p_guest ->> 'full_name',''));
  guest_phone := nullif(pg_catalog.btrim(p_guest ->> 'phone_e164'),'');
  guest_email := nullif(pg_catalog.btrim(p_guest ->> 'email'),'');
  guest_notes := coalesce(p_guest ->> 'notes','');

  if char_length(guest_name) not between 2 and 160 then
    raise exception 'Guest name must contain between 2 and 160 characters' using errcode = '22023';
  end if;
  if guest_phone is not null and guest_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Guest phone must use E.164 format' using errcode = '22023';
  end if;
  if guest_email is not null and (char_length(guest_email) > 254 or guest_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'Guest email address is invalid' using errcode = '22023';
  end if;
  if char_length(guest_notes) > 4000 then
    raise exception 'Guest notes are too long' using errcode = '22023';
  end if;
  if p_guest ? 'tags' then
    if pg_catalog.jsonb_typeof(p_guest -> 'tags') <> 'array'
       or pg_catalog.jsonb_array_length(p_guest -> 'tags') > 30
       or exists (select 1 from pg_catalog.jsonb_array_elements(p_guest -> 'tags') as items(value) where pg_catalog.jsonb_typeof(items.value) <> 'string') then
      raise exception 'Guest tags must be an array of at most 30 strings' using errcode = '22023';
    end if;
    select coalesce(array_agg(pg_catalog.left(pg_catalog.btrim(items.value), 40)), '{}'::text[])
      into guest_tags
    from pg_catalog.jsonb_array_elements_text(p_guest -> 'tags') as items(value)
    where pg_catalog.btrim(items.value) <> '';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'guest.create', p_idempotency_key, p_guest
  );
  if cached_response is not null then return cached_response; end if;

  insert into public.guests (
    organization_id, full_name, phone_e164, email, notes, tags, source
  )
  values (
    p_organization_id, guest_name, guest_phone, guest_email, guest_notes, guest_tags, 'owner_desk'
  )
  returning * into created_guest;

  perform private.append_owner_desk_activity_event(
    p_organization_id, null, 'guest.created', 'guest', created_guest.id,
    'Guest profile created', pg_catalog.jsonb_build_object('source','owner_desk')
  );

  response := pg_catalog.jsonb_build_object('guest', pg_catalog.jsonb_build_object('id',created_guest.id,'updated_at',created_guest.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'guest.create', p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_create_guest(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_create_guest(uuid, text, jsonb) to authenticated;

-- Guest update. Optimistic concurrency prevents overwriting another staff member's edit.
create or replace function public.owner_desk_update_guest(
  p_organization_id uuid,
  p_guest_id uuid,
  p_idempotency_key text,
  p_guest jsonb,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_guest public.guests;
  updated_guest public.guests;
  cached_response jsonb;
  guest_name text;
  guest_phone text;
  guest_email text;
  guest_notes text;
  guest_tags text[];
  request_payload jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_organization_role(
    p_organization_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot update guests in this workspace' using errcode = '42501';
  end if;
  if p_guest is null or pg_catalog.jsonb_typeof(p_guest) <> 'object'
     or p_expected_updated_at is null
     or p_guest = '{}'::jsonb
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_guest) as keys(key_name)
       where key_name <> all(array['full_name','phone_e164','email','notes','tags']::text[])
     ) then
    raise exception 'Guest update fields are invalid' using errcode = '22023';
  end if;

  select * into current_guest
  from public.guests
  where id = p_guest_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Guest was not found' using errcode = 'P0002';
  end if;

  request_payload := pg_catalog.jsonb_build_object(
    'guest', p_guest, 'expected_updated_at', p_expected_updated_at
  );
  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'guest.update:' || p_guest_id::text, p_idempotency_key, request_payload
  );
  if cached_response is not null then return cached_response; end if;

  if current_guest.updated_at is distinct from p_expected_updated_at then
    raise exception 'Guest was changed by another request; refresh and retry' using errcode = '40001';
  end if;

  guest_name := case when p_guest ? 'full_name' then pg_catalog.btrim(coalesce(p_guest ->> 'full_name','')) else current_guest.full_name end;
  guest_phone := case when p_guest ? 'phone_e164' then nullif(pg_catalog.btrim(p_guest ->> 'phone_e164'),'') else current_guest.phone_e164 end;
  guest_email := case when p_guest ? 'email' then nullif(pg_catalog.btrim(p_guest ->> 'email'),'') else current_guest.email end;
  guest_notes := case when p_guest ? 'notes' then coalesce(p_guest ->> 'notes','') else current_guest.notes end;

  if char_length(guest_name) not between 2 and 160
     or (guest_phone is not null and guest_phone !~ '^\+[1-9][0-9]{7,14}$')
     or (guest_email is not null and (char_length(guest_email) > 254 or guest_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
     or char_length(guest_notes) > 4000 then
    raise exception 'Guest fields are invalid' using errcode = '22023';
  end if;

  guest_tags := current_guest.tags;
  if p_guest ? 'tags' then
    if pg_catalog.jsonb_typeof(p_guest -> 'tags') <> 'array'
       or pg_catalog.jsonb_array_length(p_guest -> 'tags') > 30
       or exists (select 1 from pg_catalog.jsonb_array_elements(p_guest -> 'tags') as items(value) where pg_catalog.jsonb_typeof(items.value) <> 'string') then
      raise exception 'Guest tags must be an array of at most 30 strings' using errcode = '22023';
    end if;
    select coalesce(array_agg(pg_catalog.left(pg_catalog.btrim(value), 40)), '{}'::text[])
      into guest_tags
    from pg_catalog.jsonb_array_elements_text(p_guest -> 'tags') as items(value)
    where pg_catalog.btrim(items.value) <> '';
  end if;

  update public.guests
  set full_name = guest_name,
      phone_e164 = guest_phone,
      email = guest_email,
      notes = guest_notes,
      tags = guest_tags
  where id = p_guest_id and organization_id = p_organization_id
  returning * into updated_guest;

  perform private.append_owner_desk_activity_event(
    p_organization_id, null, 'guest.updated', 'guest', updated_guest.id,
    'Guest profile updated', pg_catalog.jsonb_build_object('updated_fields', (select pg_catalog.jsonb_agg(keys.key_name) from pg_catalog.jsonb_object_keys(p_guest) as keys(key_name)))
  );

  response := pg_catalog.jsonb_build_object('guest', pg_catalog.jsonb_build_object('id',updated_guest.id,'updated_at',updated_guest.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'guest.update:' || p_guest_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_update_guest(uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_update_guest(uuid, uuid, text, jsonb, timestamptz) to authenticated;

-- Business profile update. business_type is intentionally immutable through this command.
create or replace function public.owner_desk_update_business_profile(
  p_organization_id uuid,
  p_idempotency_key text,
  p_fields jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_profile public.business_profiles;
  updated_profile public.business_profiles;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_organization_role(
    p_organization_id, array['owner','manager']::text[]
  ) then
    raise exception 'You cannot update this business profile' using errcode = '42501';
  end if;
  if p_fields is null or pg_catalog.jsonb_typeof(p_fields) <> 'object'
     or p_fields = '{}'::jsonb
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)
       where key_name <> all(array[
         'display_name','legal_name','description','contact_email','contact_phone_e164',
         'website_url','country_code','timezone','currency','address_line_1',
         'address_line_2','city','region','postal_code'
       ]::text[])
     ) then
    raise exception 'Business profile fields are invalid' using errcode = '22023';
  end if;

  select * into current_profile
  from public.business_profiles
  where organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Business profile was not found' using errcode = 'P0002';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'business_profile.update', p_idempotency_key, p_fields
  );
  if cached_response is not null then return cached_response; end if;

  select pg_catalog.jsonb_populate_record(current_profile, p_fields) into updated_profile;

  if char_length(pg_catalog.btrim(coalesce(updated_profile.display_name,''))) not between 2 and 120 then
    raise exception 'Business display name must contain between 2 and 120 characters' using errcode = '22023';
  end if;

  update public.business_profiles
  set display_name = updated_profile.display_name,
      legal_name = updated_profile.legal_name,
      description = updated_profile.description,
      contact_email = updated_profile.contact_email,
      contact_phone_e164 = updated_profile.contact_phone_e164,
      website_url = updated_profile.website_url,
      country_code = updated_profile.country_code,
      timezone = updated_profile.timezone,
      currency = updated_profile.currency,
      address_line_1 = updated_profile.address_line_1,
      address_line_2 = updated_profile.address_line_2,
      city = updated_profile.city,
      region = updated_profile.region,
      postal_code = updated_profile.postal_code
  where organization_id = p_organization_id
  returning * into updated_profile;

  perform private.append_owner_desk_activity_event(
    p_organization_id, null, 'business_profile.updated', 'business_profile', p_organization_id,
    'Business profile updated',
    pg_catalog.jsonb_build_object('updated_fields', (select pg_catalog.jsonb_agg(keys.key_name) from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)))
  );

  response := pg_catalog.jsonb_build_object('business_profile', pg_catalog.jsonb_build_object('organization_id',updated_profile.organization_id,'updated_at',updated_profile.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'business_profile.update', p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_update_business_profile(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_update_business_profile(uuid, text, jsonb) to authenticated;

-- Room creation is property-scoped. A caller cannot choose the denormalized room type name.
create or replace function public.owner_desk_create_room(
  p_organization_id uuid,
  p_property_id uuid,
  p_idempotency_key text,
  p_room jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  target_property public.properties;
  target_room_type public.room_types;
  target_profile public.business_profiles;
  created_room public.rooms;
  cached_response jsonb;
  room_number text;
  floor_label text;
  room_capacity smallint;
  room_rate bigint;
  room_notes text;
  room_currency char(3);
  module_enabled boolean;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot create rooms for this property' using errcode = '42501';
  end if;
  if p_room is null or pg_catalog.jsonb_typeof(p_room) <> 'object'
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_room) as keys(key_name)
       where key_name <> all(array[
         'room_number','room_type_id','floor_label','capacity','nightly_rate_minor','notes'
       ]::text[])
     ) then
    raise exception 'Room fields are invalid' using errcode = '22023';
  end if;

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

  select * into target_room_type
  from public.room_types
  where id = (p_room ->> 'room_type_id')::uuid
    and organization_id = p_organization_id
    and property_id = p_property_id
    and is_active
    and archived_at is null
  for share;
  if not found then
    raise exception 'An active room type for this property is required' using errcode = '23514';
  end if;

  room_number := pg_catalog.btrim(coalesce(p_room ->> 'room_number',''));
  if char_length(room_number) not between 1 and 32 then
    raise exception 'Room number must contain between 1 and 32 characters' using errcode = '22023';
  end if;
  room_capacity := coalesce((p_room ->> 'capacity')::smallint, target_room_type.default_capacity);
  if room_capacity not between 1 and 30 then
    raise exception 'Room capacity must be between 1 and 30' using errcode = '22023';
  end if;
  room_rate := case when p_room ? 'nightly_rate_minor' then nullif(p_room ->> 'nightly_rate_minor','')::bigint else target_room_type.default_nightly_rate_minor end;
  if room_rate is not null and room_rate < 0 then
    raise exception 'Nightly rate cannot be negative' using errcode = '22023';
  end if;
  floor_label := nullif(pg_catalog.btrim(p_room ->> 'floor_label'),'');
  room_notes := coalesce(p_room ->> 'notes','');
  if char_length(room_notes) > 2000 then
    raise exception 'Room notes are too long' using errcode = '22023';
  end if;

  select * into target_profile from public.business_profiles where organization_id = p_organization_id;
  room_currency := coalesce(target_property.currency_override, target_profile.currency, 'GHS');

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'room.create:' || p_property_id::text, p_idempotency_key,
    pg_catalog.jsonb_build_object('property_id',p_property_id,'room',p_room)
  );
  if cached_response is not null then return cached_response; end if;

  insert into public.rooms (
    organization_id, property_id, room_type_id, room_number, room_type, floor_label,
    capacity, status, nightly_rate_minor, currency, notes
  )
  values (
    p_organization_id, p_property_id, target_room_type.id, room_number, target_room_type.name,
    floor_label, room_capacity, 'available', room_rate, room_currency, room_notes
  )
  returning * into created_room;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'room.created', 'room', created_room.id,
    'Room added to property inventory',
    pg_catalog.jsonb_build_object('room_number',created_room.room_number,'room_type_id',created_room.room_type_id)
  );

  response := pg_catalog.jsonb_build_object('room', pg_catalog.jsonb_build_object('id',created_room.id,'room_number',created_room.room_number,'status',created_room.status,'updated_at',created_room.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'room.create:' || p_property_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_create_room(uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_create_room(uuid, uuid, text, jsonb) to authenticated;

-- Room operational status transition with concurrency and checked-in guest protection.
create or replace function public.owner_desk_transition_room_status(
  p_organization_id uuid,
  p_room_id uuid,
  p_idempotency_key text,
  p_new_status text,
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
  updated_room public.rooms;
  cached_response jsonb;
  request_payload jsonb;
  allowed boolean := false;
  response jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select * into current_room
  from public.rooms
  where id = p_room_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Room was not found' using errcode = 'P0002';
  end if;
  if not private.has_property_role(
    p_organization_id, current_room.property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot update this room' using errcode = '42501';
  end if;

  request_payload := pg_catalog.jsonb_build_object(
    'room_id',p_room_id,'new_status',p_new_status,'expected_updated_at',p_expected_updated_at
  );
  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'room.status:' || p_room_id::text, p_idempotency_key, request_payload
  );
  if cached_response is not null then return cached_response; end if;

  if p_expected_updated_at is null or current_room.updated_at is distinct from p_expected_updated_at then
    raise exception 'Room changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;

  allowed := case current_room.status
    when 'available' then p_new_status in ('occupied','maintenance','out_of_service')
    when 'occupied' then p_new_status in ('available','maintenance','out_of_service')
    when 'maintenance' then p_new_status in ('available','out_of_service')
    when 'out_of_service' then p_new_status in ('available','maintenance')
    else false
  end;
  if allowed is distinct from true then
    raise exception 'Room status transition is not allowed' using errcode = '22023';
  end if;

  if p_new_status <> 'occupied' and exists (
    select 1 from public.reservations reservation
    where reservation.organization_id = p_organization_id
      and reservation.property_id = current_room.property_id
      and reservation.room_id = p_room_id
      and reservation.status = 'checked_in'
  ) then
    raise exception 'A checked-in guest is assigned to this room' using errcode = '23514';
  end if;

  update public.rooms
  set status = p_new_status
  where id = p_room_id and organization_id = p_organization_id
  returning * into updated_room;

  perform private.append_owner_desk_activity_event(
    p_organization_id, current_room.property_id, 'room.status_changed', 'room', p_room_id,
    'Room operational status changed',
    pg_catalog.jsonb_build_object('from',current_room.status,'to',updated_room.status)
  );

  response := pg_catalog.jsonb_build_object('room', pg_catalog.jsonb_build_object('id',updated_room.id,'status',updated_room.status,'updated_at',updated_room.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'room.status:' || p_room_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_transition_room_status(uuid, uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_transition_room_status(uuid, uuid, text, text, timestamptz) to authenticated;

-- A reservation enquiry is not an inventory hold and never allocates a room.
create or replace function public.owner_desk_create_reservation_enquiry(
  p_organization_id uuid,
  p_property_id uuid,
  p_idempotency_key text,
  p_enquiry jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  target_property public.properties;
  target_profile public.business_profiles;
  created_reservation public.reservations;
  cached_response jsonb;
  guest_id uuid;
  arrival date;
  departure date;
  adults_count smallint;
  children_count smallint;
  requests text;
  module_enabled boolean;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot create reservations for this property' using errcode = '42501';
  end if;
  if p_enquiry is null or pg_catalog.jsonb_typeof(p_enquiry) <> 'object'
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_enquiry) as keys(key_name)
       where key_name <> all(array[
         'guest_id','arrival_date','departure_date','adults','children','special_requests'
       ]::text[])
     ) then
    raise exception 'Reservation enquiry fields are invalid' using errcode = '22023';
  end if;

  select * into target_property from public.properties
  where id = p_property_id and organization_id = p_organization_id
    and vertical = 'hospitality' and status = 'active'
  for share;
  if not found then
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

  select * into target_profile from public.business_profiles where organization_id = p_organization_id;

  guest_id := nullif(p_enquiry ->> 'guest_id','')::uuid;
  arrival := (p_enquiry ->> 'arrival_date')::date;
  departure := (p_enquiry ->> 'departure_date')::date;
  adults_count := coalesce(nullif(p_enquiry ->> 'adults','')::smallint,1);
  children_count := coalesce(nullif(p_enquiry ->> 'children','')::smallint,0);
  requests := coalesce(p_enquiry ->> 'special_requests','');

  if arrival is null or departure is null or departure <= arrival
     or arrival < (pg_catalog.now() at time zone coalesce(target_property.timezone_override, target_profile.timezone, 'Africa/Accra'))::date
     or adults_count not between 1 and 30
     or children_count not between 0 and 30
     or char_length(requests) > 2000 then
    raise exception 'Reservation dates or guest counts are invalid' using errcode = '22023';
  end if;
  if guest_id is not null and not exists (
    select 1 from public.guests guest
    where guest.id = guest_id and guest.organization_id = p_organization_id
  ) then
    raise exception 'Guest does not belong to this workspace' using errcode = '23503';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'reservation.enquiry:' || p_property_id::text, p_idempotency_key,
    pg_catalog.jsonb_build_object('property_id',p_property_id,'enquiry',p_enquiry)
  );
  if cached_response is not null then return cached_response; end if;

  insert into public.reservations (
    organization_id, property_id, guest_id, room_id, status, source,
    arrival_date, departure_date, adults, children, currency, special_requests, created_by
  )
  values (
    p_organization_id, p_property_id, guest_id, null, 'inquiry', 'owner_desk',
    arrival, departure, adults_count, children_count,
    coalesce(target_property.currency_override, target_profile.currency, 'GHS'),
    requests, actor_id
  )
  returning * into created_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'reservation.enquiry_created', 'reservation', created_reservation.id,
    'Reservation enquiry created without allocating inventory',
    pg_catalog.jsonb_build_object('inventory_allocated',false)
  );

  response := pg_catalog.jsonb_build_object('reservation', pg_catalog.jsonb_build_object('id',created_reservation.id,'property_id',created_reservation.property_id,'status',created_reservation.status,'arrival_date',created_reservation.arrival_date,'departure_date',created_reservation.departure_date,'updated_at',created_reservation.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'reservation.enquiry:' || p_property_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_create_reservation_enquiry(uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_create_reservation_enquiry(uuid, uuid, text, jsonb) to authenticated;

-- Reservation status transitions deliberately cannot mark a pending reservation confirmed.
-- Confirmation requires the future authoritative hold + payment-verification workflow.
create or replace function public.owner_desk_transition_reservation(
  p_organization_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_new_status text,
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
  updated_reservation public.reservations;
  current_room public.rooms;
  updated_room public.rooms;
  cached_response jsonb;
  request_payload jsonb;
  allowed boolean := false;
  response jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select * into current_reservation
  from public.reservations
  where id = p_reservation_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Reservation was not found' using errcode = 'P0002';
  end if;
  if not private.has_property_role(
    p_organization_id, current_reservation.property_id, array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot update this reservation' using errcode = '42501';
  end if;

  request_payload := pg_catalog.jsonb_build_object(
    'reservation_id',p_reservation_id,'new_status',p_new_status,'expected_updated_at',p_expected_updated_at
  );
  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'reservation.status:' || p_reservation_id::text, p_idempotency_key, request_payload
  );
  if cached_response is not null then return cached_response; end if;

  if p_expected_updated_at is null or current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;

  allowed := case current_reservation.status
    when 'inquiry' then p_new_status in ('pending','canceled')
    when 'pending' then p_new_status = 'canceled'
    when 'confirmed' then p_new_status in ('checked_in','no_show')
    when 'checked_in' then p_new_status = 'checked_out'
    else false
  end;
  if allowed is distinct from true then
    raise exception 'Reservation status transition is not allowed or requires payment verification' using errcode = '22023';
  end if;

  if p_new_status in ('checked_in','checked_out') then
    if current_reservation.room_id is null then
      raise exception 'A physical room must be assigned before check-in or check-out' using errcode = '23514';
    end if;

    select * into current_room
    from public.rooms
    where id = current_reservation.room_id
      and organization_id = p_organization_id
      and property_id = current_reservation.property_id
    for update;

    if not found then
      raise exception 'The reservation room was not found' using errcode = 'P0002';
    end if;

    if p_new_status = 'checked_in' and current_room.status <> 'available' then
      raise exception 'The assigned room is not available for check-in' using errcode = '23514';
    end if;
    if p_new_status = 'checked_out' and current_room.status <> 'occupied' then
      raise exception 'The assigned room is not marked occupied' using errcode = '23514';
    end if;
  end if;

  if p_new_status = 'checked_in' then
    update public.rooms
    set status = 'occupied'
    where id = current_reservation.room_id
      and organization_id = p_organization_id
    returning * into updated_room;

    perform private.append_owner_desk_activity_event(
      p_organization_id, current_reservation.property_id, 'room.status_changed',
      'room', current_reservation.room_id, 'Room marked occupied at guest check-in',
      pg_catalog.jsonb_build_object('from',current_room.status,'to',updated_room.status,'reservation_id',p_reservation_id)
    );
  end if;

  update public.reservations
  set status = p_new_status
  where id = p_reservation_id and organization_id = p_organization_id
  returning * into updated_reservation;

  if p_new_status = 'checked_out' and not exists (
    select 1 from public.reservations other_reservation
    where other_reservation.organization_id = p_organization_id
      and other_reservation.property_id = current_reservation.property_id
      and other_reservation.room_id = current_reservation.room_id
      and other_reservation.status = 'checked_in'
      and other_reservation.id <> p_reservation_id
  ) then
    update public.rooms
    set status = 'available'
    where id = current_reservation.room_id
      and organization_id = p_organization_id
    returning * into updated_room;

    perform private.append_owner_desk_activity_event(
      p_organization_id, current_reservation.property_id, 'room.status_changed',
      'room', current_reservation.room_id, 'Room marked available at guest check-out',
      pg_catalog.jsonb_build_object('from','occupied','to',updated_room.status,'reservation_id',p_reservation_id)
    );
  end if;

  perform private.append_owner_desk_activity_event(
    p_organization_id, current_reservation.property_id, 'reservation.status_changed',
    'reservation', p_reservation_id, 'Reservation status changed',
    pg_catalog.jsonb_build_object('from',current_reservation.status,'to',updated_reservation.status)
  );

  response := pg_catalog.jsonb_build_object('reservation', pg_catalog.jsonb_build_object('id',updated_reservation.id,'status',updated_reservation.status,'updated_at',updated_reservation.updated_at));
  return private.finish_owner_desk_command(
    p_organization_id, 'reservation.status:' || p_reservation_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_transition_reservation(uuid, uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_transition_reservation(uuid, uuid, text, text, timestamptz) to authenticated;
