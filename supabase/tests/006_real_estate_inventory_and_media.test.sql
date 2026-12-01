begin;

create extension if not exists pgtap with schema extensions;
select plan(17);

select ok(to_regclass('public.real_estate_units') is not null, 'real_estate_units exists');
select ok(to_regclass('public.property_media') is not null, 'property_media exists');

select ok((select relrowsecurity from pg_class where oid = 'public.real_estate_units'::regclass), 'real_estate_units has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.property_media'::regclass), 'property_media has RLS enabled');

select ok(not has_table_privilege('anon', 'public.real_estate_units', 'SELECT'), 'anon cannot read real-estate inventory');
select ok(not has_table_privilege('anon', 'public.property_media', 'SELECT'), 'anon cannot read media metadata');
select ok(not has_table_privilege('authenticated', 'public.real_estate_units', 'DELETE'), 'browser users cannot delete real-estate units directly');
select ok(not has_table_privilege('authenticated', 'public.property_media', 'DELETE'), 'browser users cannot delete media metadata directly');

select ok(pg_get_indexdef('public.real_estate_units_unit_code_unique'::regclass) ilike '%lower(btrim(unit_code))%', 'real-estate unit codes are unique after case and whitespace normalization');

select ok(has_column_privilege('authenticated', 'public.real_estate_units', 'status', 'UPDATE'), 'authenticated can update listing status');
select ok(not has_column_privilege('authenticated', 'public.real_estate_units', 'organization_id', 'UPDATE'), 'authenticated cannot move a unit between organizations');
select ok(not has_column_privilege('authenticated', 'public.property_media', 'storage_path', 'UPDATE'), 'authenticated cannot rewrite a media object path');

select ok(exists (
  select 1 from storage.buckets
  where id = 'property-assets' and public = false
    and file_size_limit = 20971520
), 'property-assets bucket is private and limited to 20 MB');

select ok(exists (
  select 1 from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'property_assets_member_insert'
), 'property asset uploads have a property-scoped insert policy');

select is(
  (select count(*)::integer from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname in (
       'property_assets_member_read',
       'property_assets_member_insert',
       'property_assets_member_update'
     )
     and (coalesce(qual, '') || coalesce(with_check, '')) like '%name ~%'),
  3,
  'all three property asset Storage policies enforce the canonical three-segment UUID object path'
);

select ok(exists (
  select 1 from pg_trigger
  where tgrelid = 'public.real_estate_units'::regclass
    and tgname = 'real_estate_units_require_active_property'
    and not tgisinternal
), 'real-estate units require an active real-estate property');

select ok(exists (
  select 1 from pg_trigger
  where tgrelid = 'public.property_media'::regclass
    and tgname = 'property_media_require_active_property'
    and not tgisinternal
), 'property media requires an active property and matching vertical scope');

select * from finish();
rollback;
