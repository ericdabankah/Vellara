-- Add a first-class company workspace type for Dark Dev.
-- Existing hospitality and real-estate workspace types remain unchanged.

alter table public.business_profiles
  drop constraint if exists business_profiles_type_check;

alter table public.business_profiles
  add constraint business_profiles_type_check
  check (business_type = any (array[
    'hotel','real_estate','restaurant','retail','beauty','appointments','other','company'
  ]::text[]));

create or replace function private.create_organization(
  p_name text,
  p_business_type text,
  p_timezone text default 'Africa/Accra',
  p_currency text default 'GHS'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_organization_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_business_type text := lower(btrim(coalesce(p_business_type, '')));
  v_timezone text := coalesce(nullif(btrim(p_timezone, ''), ''), 'Africa/Accra');
  v_currency text := upper(coalesce(nullif(btrim(p_currency, ''), ''), 'GHS'));
  v_module_key text;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception using errcode = '22023', message = 'Business name must be between 2 and 120 characters';
  end if;
  if v_business_type not in ('hotel','real_estate','restaurant','retail','beauty','appointments','other','company') then
    raise exception using errcode = '22023', message = 'Unsupported business type';
  end if;
  if v_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode = '22023', message = 'Currency must be a 3-letter ISO code';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_timezone) then
    raise exception using errcode = '22023', message = 'Unknown timezone';
  end if;

  v_module_key := case v_business_type
    when 'hotel' then 'hospitality'
    when 'real_estate' then 'real_estate'
    when 'restaurant' then 'restaurant'
    when 'retail' then 'retail'
    when 'beauty' then 'beauty'
    when 'appointments' then 'appointments'
    else null
  end;

  insert into public.organizations (name, created_by)
  values (v_name, v_user_id)
  returning id into v_organization_id;

  insert into public.business_profiles (
    organization_id, business_type, display_name, timezone, currency
  ) values (
    v_organization_id, v_business_type, v_name, v_timezone, v_currency
  );

  insert into public.organization_memberships (
    organization_id, user_id, role, status
  ) values (
    v_organization_id, v_user_id, 'owner', 'active'
  );

  if v_module_key is not null then
    insert into public.organization_modules (organization_id, module_key, is_enabled)
    values (v_organization_id, v_module_key, true);
  end if;

  insert into public.receptionist_instances (
    organization_id, display_name, description, status, greeting,
    language_code, timezone, configuration, created_by
  ) values (
    v_organization_id,
    'AI Receptionist',
    'AI receptionist for ' || v_name,
    'draft',
    'Hello, thank you for contacting ' || v_name || '. How can I help you today?',
    'en-GH',
    v_timezone,
    jsonb_build_object(
      'business_type', v_business_type,
      'business_name', v_name,
      'knowledge_ready', false,
      'provisioning_version', 1
    ),
    v_user_id
  );

  return v_organization_id;
end;
$$;

revoke all on function private.create_organization(text, text, text, text) from public, anon;
grant execute on function private.create_organization(text, text, text, text) to authenticated;

-- Preserve the existing public authenticated RPC wrapper.
create or replace function public.create_organization(
  p_name text,
  p_business_type text,
  p_timezone text default 'Africa/Accra',
  p_currency text default 'GHS'
)
returns uuid
language sql
set search_path = ''
as $$
  select private.create_organization(p_name, p_business_type, p_timezone, p_currency);
$$;

revoke all on function public.create_organization(text, text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text, text) to authenticated;
