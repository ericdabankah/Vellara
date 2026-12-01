-- VELLARA real-estate inventory and private property media.
-- Depends on 20261126120000_property_management_foundation.sql and the
-- property authorization/privilege hardening migrations.
-- Storage remains private: public mini-sites must use a trusted server-side
-- signed-URL flow, never direct public bucket access.

create table public.real_estate_units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  property_id uuid not null,
  unit_code text not null check (char_length(btrim(unit_code)) between 1 and 40),
  unit_type text not null check (unit_type in (
    'apartment','house','office','shop','land','warehouse','other'
  )),
  listing_type text not null check (listing_type in ('sale','rent','lease')),
  status text not null default 'draft' check (status in (
    'draft','available','reserved','under_offer','sold','rented','off_market'
  )),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  description text not null default '',
  bedrooms smallint check (bedrooms is null or bedrooms between 0 and 50),
  bathrooms numeric(4,1) check (bathrooms is null or bathrooms between 0 and 50),
  floor_area_sqm numeric(12,2) check (floor_area_sqm is null or floor_area_sqm > 0),
  land_area_sqm numeric(12,2) check (land_area_sqm is null or land_area_sqm > 0),
  price_minor bigint not null check (price_minor > 0),
  currency char(3) not null default 'GHS' check (currency ~ '^[A-Z]{3}$'),
  rent_period text check (rent_period is null or rent_period in ('weekly','monthly','yearly')),
  amenities text[] not null default '{}',
  features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, property_id)
    references public.properties(organization_id, id) on delete restrict,
  unique (organization_id, property_id, id),
  check (status <> 'sold' or listing_type = 'sale'),
  check (status <> 'rented' or listing_type in ('rent','lease')),
  check (
    (listing_type = 'sale' and rent_period is null)
    or (listing_type in ('rent','lease') and rent_period is not null)
  )
);

create unique index real_estate_units_unit_code_unique
  on public.real_estate_units (organization_id, property_id, lower(btrim(unit_code)));

create index real_estate_units_property_status_idx
  on public.real_estate_units (organization_id, property_id, status, created_at desc);
create index real_estate_units_search_idx
  on public.real_estate_units (organization_id, listing_type, unit_type, status);

create table public.property_media (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  property_id uuid not null,
  room_id uuid,
  real_estate_unit_id uuid,
  bucket_id text not null default 'property-assets'
    check (bucket_id = 'property-assets'),
  storage_path text not null unique
    check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$'),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','image/avif')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 20971520),
  alt_text text not null default '',
  display_order integer not null default 0 check (display_order >= 0),
  is_cover boolean not null default false,
  uploaded_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, property_id)
    references public.properties(organization_id, id) on delete restrict,
  foreign key (organization_id, property_id, room_id)
    references public.rooms(organization_id, property_id, id) on delete restrict,
  foreign key (organization_id, property_id, real_estate_unit_id)
    references public.real_estate_units(organization_id, property_id, id) on delete restrict,
  check (room_id is null or real_estate_unit_id is null)
);

create index property_media_property_order_idx
  on public.property_media (organization_id, property_id, room_id, real_estate_unit_id, display_order, created_at);

create unique index property_media_one_property_cover
  on public.property_media (organization_id, property_id)
  where room_id is null and real_estate_unit_id is null and is_cover;
create unique index property_media_one_room_cover
  on public.property_media (organization_id, property_id, room_id)
  where room_id is not null and is_cover;
create unique index property_media_one_real_estate_unit_cover
  on public.property_media (organization_id, property_id, real_estate_unit_id)
  where real_estate_unit_id is not null and is_cover;

-- A real-estate unit must belong to an active real-estate property.
create or replace function private.enforce_real_estate_property()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if not exists (
    select 1
    from public.properties property
    where property.organization_id = new.organization_id
      and property.id = new.property_id
      and property.vertical = 'real_estate'
      and property.status = 'active'
  ) then
    raise exception 'Real-estate inventory must belong to an active real-estate property'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.enforce_real_estate_property() from public, anon, authenticated;

-- Property-level media works for both hospitality and real estate. Optional
-- room/unit links are constrained to the matching vertical and property.
create or replace function private.enforce_property_media_scope()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  target_vertical text;
begin
  select property.vertical into target_vertical
  from public.properties property
  where property.organization_id = new.organization_id
    and property.id = new.property_id
    and property.status = 'active';

  if not found then
    raise exception 'Property media must belong to an active property'
      using errcode = '23514';
  end if;

  if new.room_id is not null and target_vertical <> 'hospitality' then
    raise exception 'Room media must belong to a hospitality property'
      using errcode = '23514';
  end if;

  if new.real_estate_unit_id is not null and target_vertical <> 'real_estate' then
    raise exception 'Real-estate unit media must belong to a real-estate property'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.enforce_property_media_scope() from public, anon, authenticated;

create trigger real_estate_units_require_active_property
before insert or update of organization_id, property_id on public.real_estate_units
for each row execute function private.enforce_real_estate_property();

create trigger property_media_require_active_property
before insert or update of organization_id, property_id, room_id, real_estate_unit_id on public.property_media
for each row execute function private.enforce_property_media_scope();

create trigger real_estate_units_touch_updated_at
before update on public.real_estate_units
for each row execute function private.touch_updated_at();

alter table public.real_estate_units enable row level security;
alter table public.property_media enable row level security;

revoke all on table public.real_estate_units, public.property_media from public, anon;
grant select, insert on table public.real_estate_units, public.property_media to authenticated;
grant update (
  unit_code, unit_type, listing_type, status, title, description, bedrooms,
  bathrooms, floor_area_sqm, land_area_sqm, price_minor, currency, rent_period,
  amenities, features
) on table public.real_estate_units to authenticated;
grant update (alt_text, display_order, is_cover) on table public.property_media to authenticated;
grant all on table public.real_estate_units, public.property_media to service_role;

create policy real_estate_units_property_read
  on public.real_estate_units for select to authenticated
  using ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations','verification']::text[]
  )));

create policy real_estate_units_property_insert
  on public.real_estate_units for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.has_property_role(
      organization_id, property_id, array['owner','manager','operations']::text[]
    ))
  );

create policy real_estate_units_property_update
  on public.real_estate_units for update to authenticated
  using ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations']::text[]
  )))
  with check ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations']::text[]
  )));

create policy property_media_property_read
  on public.property_media for select to authenticated
  using ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations','verification']::text[]
  )));

create policy property_media_property_insert
  on public.property_media for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and (select private.has_property_role(
      organization_id, property_id, array['owner','manager','operations']::text[]
    ))
  );

create policy property_media_property_update
  on public.property_media for update to authenticated
  using ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations']::text[]
  )))
  with check ((select private.has_property_role(
    organization_id, property_id, array['owner','manager','operations']::text[]
  )));

-- Private bucket. Object paths are {organization_id}/{property_id}/{media_id}.{ext}.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'property-assets',
  'property-assets',
  false,
  20971520,
  array['image/jpeg','image/png','image/webp','image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy property_assets_member_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'property-assets'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations','verification']::text[]
        ))
    )
  );

create policy property_assets_member_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and property.status = 'active'
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

create policy property_assets_member_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  )
  with check (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

-- Physical object deletion is deliberately withheld from browser roles.
-- A trusted cleanup action must remove the Storage object and metadata together.

    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations','verification']::text[]
        ))
    )
  );

create policy property_assets_member_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'property-assets'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and property.status = 'active'
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

create policy property_assets_member_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  )
  with check (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

-- Physical object deletion is deliberately withheld from browser roles.
-- A trusted cleanup action must remove the Storage object and metadata together.

    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and property.status = 'active'
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

create policy property_assets_member_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'property-assets'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  )
  with check (
    bucket_id = 'property-assets'
    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

-- Physical object deletion is deliberately withheld from browser roles.
-- A trusted cleanup action must remove the Storage object and metadata together.

    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  )
  with check (
    bucket_id = 'property-assets'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

-- Physical object deletion is deliberately withheld from browser roles.
-- A trusted cleanup action must remove the Storage object and metadata together.

    and exists (
      select 1
      from public.properties property
      where property.organization_id::text = split_part(name, '/', 1)
        and property.id::text = split_part(name, '/', 2)
        and (select private.has_property_role(
          property.organization_id, property.id,
          array['owner','manager','operations']::text[]
        ))
    )
  );

-- Physical object deletion is deliberately withheld from browser roles.
-- A trusted cleanup action must remove the Storage object and metadata together.
