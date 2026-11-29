-- Authenticated property metadata command.
-- Keeps property writes behind the Worker and records an immutable activity event.
create or replace function public.owner_desk_update_property(
  p_organization_id uuid,
  p_property_id uuid,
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
  current_property public.properties;
  updated_property public.properties;
  cached_response jsonb;
  response jsonb;
  field_name text;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id, p_property_id, array['owner','manager']::text[]
  ) then
    raise exception 'You cannot update this property' using errcode = '42501';
  end if;

  if p_fields is null or pg_catalog.jsonb_typeof(p_fields) <> 'object'
     or p_fields = '{}'::jsonb
     or exists (
       select 1 from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)
       where key_name <> all(array[
         'name','slug','description','address_line_1','city','region',
         'status','timezone_override','currency_override'
       ]::text[])
     ) then
    raise exception 'Property fields are invalid' using errcode = '22023';
  end if;

  for field_name in select pg_catalog.jsonb_object_keys(p_fields)
  loop
    if pg_catalog.jsonb_typeof(p_fields -> field_name) not in ('string','null') then
      raise exception 'Property fields must be strings or null' using errcode = '22023';
    end if;
  end loop;

  cached_response := private.begin_owner_desk_command(
    p_organization_id, 'property.update:' || p_property_id::text, p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'fields',p_fields,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_property
  from public.properties
  where id = p_property_id and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Property was not found' using errcode = 'P0002';
  end if;

  if p_expected_updated_at is null
     or current_property.updated_at is distinct from p_expected_updated_at then
    raise exception 'Property changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;

  if (p_fields ? 'name' and p_fields ->> 'name' is null)
     or (p_fields ? 'slug' and p_fields ->> 'slug' is null)
     or (p_fields ? 'status' and p_fields ->> 'status' is null) then
    raise exception 'Property name, slug and status cannot be null' using errcode = '22023';
  end if;
  if p_fields ? 'name' and char_length(pg_catalog.btrim(p_fields ->> 'name')) not between 2 and 120 then
    raise exception 'Property name must contain between 2 and 120 characters' using errcode = '22023';
  end if;
  if p_fields ? 'slug' and (p_fields ->> 'slug') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Property slug is invalid' using errcode = '22023';
  end if;
  if p_fields ? 'description' and char_length(p_fields ->> 'description') > 10000 then
    raise exception 'Property description is too long' using errcode = '22023';
  end if;
  if p_fields ? 'timezone_override' and nullif(pg_catalog.btrim(p_fields ->> 'timezone_override'),'') is not null
     and not exists (
       select 1 from pg_catalog.pg_timezone_names timezone_name
       where timezone_name.name = pg_catalog.btrim(p_fields ->> 'timezone_override')
     ) then
    raise exception 'Timezone override must be a supported IANA timezone' using errcode = '22023';
  end if;
  if p_fields ? 'currency_override' and nullif(pg_catalog.btrim(p_fields ->> 'currency_override'),'') is not null
     and upper(pg_catalog.btrim(p_fields ->> 'currency_override')) !~ '^[A-Z]{3}$' then
    raise exception 'Currency override must be a three-letter code' using errcode = '22023';
  end if;
  if p_fields ? 'status' and coalesce(p_fields ->> 'status','') not in ('active','inactive','archived') then
    raise exception 'Property status is invalid' using errcode = '22023';
  end if;

  update public.properties
  set name = case when p_fields ? 'name' then pg_catalog.btrim(p_fields ->> 'name') else name end,
      slug = case when p_fields ? 'slug' then pg_catalog.lower(pg_catalog.btrim(p_fields ->> 'slug')) else slug end,
      description = case when p_fields ? 'description' then coalesce(p_fields ->> 'description','') else description end,
      address_line_1 = case when p_fields ? 'address_line_1' then nullif(pg_catalog.btrim(p_fields ->> 'address_line_1'),'') else address_line_1 end,
      city = case when p_fields ? 'city' then nullif(pg_catalog.btrim(p_fields ->> 'city'),'') else city end,
      region = case when p_fields ? 'region' then nullif(pg_catalog.btrim(p_fields ->> 'region'),'') else region end,
      status = case when p_fields ? 'status' then p_fields ->> 'status' else status end,
      timezone_override = case when p_fields ? 'timezone_override' then nullif(pg_catalog.btrim(p_fields ->> 'timezone_override'),'') else timezone_override end,
      currency_override = case when p_fields ? 'currency_override' then nullif(pg_catalog.upper(pg_catalog.btrim(p_fields ->> 'currency_override')),'') else currency_override end
  where id = p_property_id and organization_id = p_organization_id
  returning * into updated_property;

  perform private.append_owner_desk_activity_event(
    p_organization_id, p_property_id, 'property.updated', 'property', p_property_id,
    'Property details updated',
    pg_catalog.jsonb_build_object('changed_fields',
      pg_catalog.to_jsonb(array(select key_name from pg_catalog.jsonb_object_keys(p_fields) as keys(key_name)))
    )
  );

  response := pg_catalog.jsonb_build_object('property', pg_catalog.jsonb_build_object(
    'id',updated_property.id,'name',updated_property.name,'slug',updated_property.slug,
    'status',updated_property.status,'updated_at',updated_property.updated_at
  ));
  return private.finish_owner_desk_command(
    p_organization_id, 'property.update:' || p_property_id::text, p_idempotency_key, response
  );
end;
$function$;

revoke all on function public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamptz)
  to authenticated;
