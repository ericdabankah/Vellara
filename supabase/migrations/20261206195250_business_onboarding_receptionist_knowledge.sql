-- Complete tenant bootstrap and establish persistent, tenant-scoped AI knowledge.
-- This migration is additive: existing workspaces and operational records are preserved.

create table if not exists public.receptionist_knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid,
  category text not null
    check (category in ('business_profile','services_products','pricing','policies','hours','faq','location','other')),
  title text not null
    check (char_length(btrim(title)) between 2 and 160),
  body text not null
    check (char_length(btrim(body)) between 1 and 20000),
  source_type text not null default 'manual'
    check (source_type in ('manual','upload','import','integration')),
  source_reference text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  tags text[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_document tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(body, '')), 'B')
  ) stored,
  constraint receptionist_knowledge_property_scope_fk
    foreign key (organization_id, property_id)
    references public.properties(organization_id, id)
    on delete cascade
);

create index if not exists receptionist_knowledge_org_active_idx
  on public.receptionist_knowledge_entries(organization_id, is_active, category);
create index if not exists receptionist_knowledge_property_idx
  on public.receptionist_knowledge_entries(organization_id, property_id)
  where property_id is not null;
create index if not exists receptionist_knowledge_search_idx
  on public.receptionist_knowledge_entries using gin(search_document);

create trigger receptionist_knowledge_touch_updated_at
before update on public.receptionist_knowledge_entries
for each row execute function private.touch_updated_at();

alter table public.receptionist_knowledge_entries enable row level security;

create policy receptionist_knowledge_member_read
on public.receptionist_knowledge_entries
for select to authenticated
using (
  (select private.is_organization_member(organization_id))
  and (
    property_id is null
    or (select private.has_property_role(
      organization_id, property_id,
      array['owner','manager','operations','verification']
    ))
  )
);

create policy receptionist_knowledge_owner_manager_insert
on public.receptionist_knowledge_entries
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (
    (property_id is null and
      (select private.has_organization_role(organization_id, array['owner','manager'])))
    or
    (property_id is not null and
      (select private.has_property_role(organization_id, property_id, array['owner','manager'])))
  )
);

create policy receptionist_knowledge_owner_manager_update
on public.receptionist_knowledge_entries
for update to authenticated
using (
  (property_id is null and
    (select private.has_organization_role(organization_id, array['owner','manager'])))
  or
  (property_id is not null and
    (select private.has_property_role(organization_id, property_id, array['owner','manager'])))
)
with check (
  updated_by = (select auth.uid())
  and (
    (property_id is null and
      (select private.has_organization_role(organization_id, array['owner','manager'])))
    or
    (property_id is not null and
      (select private.has_property_role(organization_id, property_id, array['owner','manager'])))
  )
);

create policy receptionist_knowledge_owner_manager_delete
on public.receptionist_knowledge_entries
for delete to authenticated
using (
  (property_id is null and
    (select private.has_organization_role(organization_id, array['owner','manager'])))
  or
  (property_id is not null and
    (select private.has_property_role(organization_id, property_id, array['owner','manager'])))
);

revoke all on public.receptionist_knowledge_entries from anon, authenticated;
grant select, insert, update, delete on public.receptionist_knowledge_entries to authenticated;

-- Workspace creation is the single atomic entry point for tenant provisioning.
-- Every new tenant receives its business profile, owner membership, module and
-- one draft receptionist. The receptionist is deliberately not activated until
-- the owner has configured its knowledge and connected a channel.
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
  v_timezone text := coalesce(nullif(btrim(p_timezone), ''), 'Africa/Accra');
  v_currency text := upper(coalesce(nullif(btrim(p_currency), ''), 'GHS'));
  v_module_key text;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception using errcode = '22023', message = 'Business name must be between 2 and 120 characters';
  end if;

  if v_business_type not in ('hotel', 'real_estate', 'restaurant', 'retail', 'beauty', 'appointments', 'other') then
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

-- Keep the public RPC as a thin authenticated wrapper around the private
-- SECURITY DEFINER implementation.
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
