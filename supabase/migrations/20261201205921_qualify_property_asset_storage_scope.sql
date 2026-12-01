-- Fix the private property-assets Storage policies to correlate against
-- the outer storage.objects row, not public.properties.name.
-- The object path remains {organization_id}/{property_id}/{media_id}.{ext}.

drop policy if exists property_assets_member_read on storage.objects;
drop policy if exists property_assets_member_insert on storage.objects;
drop policy if exists property_assets_member_update on storage.objects;

create policy property_assets_member_read
on storage.objects for select to authenticated
using (
  bucket_id = 'property-assets'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|jpeg|png|webp|avif)$'
  and exists (
    select 1 from public.properties property
    where property.organization_id::text = split_part(storage.objects.name, '/', 1)
      and property.id::text = split_part(storage.objects.name, '/', 2)
      and (select private.has_property_role(property.organization_id, property.id, array['owner','manager','operations','verification']::text[]))
  )
);

create policy property_assets_member_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'property-assets'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|jpeg|png|webp|avif)$'
  and exists (
    select 1 from public.properties property
    where property.organization_id::text = split_part(storage.objects.name, '/', 1)
      and property.id::text = split_part(storage.objects.name, '/', 2)
      and property.status = 'active'
      and (select private.has_property_role(property.organization_id, property.id, array['owner','manager','operations']::text[]))
  )
);

create policy property_assets_member_update
on storage.objects for update to authenticated
using (
  bucket_id = 'property-assets'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f4}-{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|jpeg|png|webp|avif)$'
  and exists (
    select 1 from public.properties property
    where property.organization_id::text = split_part(storage.objects.name, '/', 1)
      and property.id::text = split_part(storage.objects.name, '/', 2)
      and (select private.has_property_role(property.organization_id, property.id, array['owner','manager','operations']::text[]))
  )
)
with check (
  bucket_id = 'property-assets'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f4}-{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f4}-{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|jpeg|png|webp|avif)$'
  and exists (
    select 1 from public.properties property
    where property.organization_id::text = split_part(storage.objects.name, '/', 1)
      and property.id::text = split_part(storage.objects.name, '/', 2)
      and (select private.has_property_role(property.organization_id, property.id, array['owner','manager','operations']::text[]))
  )
);
