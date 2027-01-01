begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
 ('81000000-0000-4000-8000-000000000001','authenticated','authenticated','storage-owner@example.invalid','',now(),'{}','{}',now(),now()),
 ('81000000-0000-4000-8000-000000000002','authenticated','authenticated','storage-manager@example.invalid','',now(),'{}','{}',now(),now()),
 ('81000000-0000-4000-8000-000000000003','authenticated','authenticated','storage-verification@example.invalid','',now(),'{}','{}',now(),now()),
 ('82000000-0000-4000-8000-000000000001','authenticated','authenticated','storage-foreign-owner@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values
 ('83000000-0000-4000-8000-000000000001','Storage Test Tenant','active'),
 ('83000000-0000-4000-8000-000000000002','Storage Foreign Tenant','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('83000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','owner','active'),
 ('83000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002','manager','active'),
 ('83000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000003','verification','active'),
 ('83000000-0000-4000-8000-000000000002','82000000-0000-4000-8000-000000000001','owner','active')
on conflict (organization_id,user_id) do nothing;

insert into public.properties (id,organization_id,vertical,name,slug,created_by)
values
 ('84000000-0000-4000-8000-000000000001','83000000-0000-4000-8000-000000000001','hospitality','Assigned Storage Property','assigned-storage-property',null),
 ('84000000-0000-4000-8000-000000000002','83000000-0000-4000-8000-000000000001','hospitality','Unassigned Storage Property','unassigned-storage-property',null),
 ('84000000-0000-4000-8000-000000000003','83000000-0000-4000-8000-000000000002','hospitality','Foreign Storage Property','foreign-storage-property',null)
on conflict (id) do nothing;

insert into public.property_staff_assignments (organization_id,property_id,user_id,granted_by)
values
 ('83000000-0000-4000-8000-000000000001','84000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000001'),
 ('83000000-0000-4000-8000-000000000001','84000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000003','81000000-0000-4000-8000-000000000001')
on conflict do nothing;

-- Seed one object per property as the database owner. Tests below exercise RLS.
insert into storage.objects (id,bucket_id,name,owner,owner_id,metadata)
values
 ('85000000-0000-4000-8000-000000000001','property-assets','83000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000001/86000000-0000-4000-8000-000000000001.jpg','81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg"}'),
 ('85000000-0000-4000-8000-000000000002','property-assets','83000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000002/86000000-0000-4000-8000-000000000002.jpg','81000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg"}'),
 ('85000000-0000-4000-8000-000000000003','property-assets','83000000-0000-4000-8000-000000000002/84000000-0000-4000-8000-000000000003/86000000-0000-4000-8000-000000000003.jpg','82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg"}')
on conflict (id) do nothing;

select is((select public from storage.buckets where id='property-assets'),false,'property-assets bucket is private');

set local role authenticated;
select set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000001',true);
select is((select count(*) from storage.objects where bucket_id='property-assets'),2::bigint,'owner reads both properties in own tenant');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000002',true);
select is((select count(*) from storage.objects where bucket_id='property-assets'),1::bigint,'manager reads only assigned property asset');
select lives_ok($$insert into storage.objects (bucket_id,name,owner,owner_id,metadata) values ('property-assets','83000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000001/86000000-0000-4000-8000-000000000004.webp','81000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000002','{"mimetype":"image/webp"}')$$,'manager can upload to assigned property');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000003',true);
select is((select count(*) from storage.objects where bucket_id='property-assets'),1::bigint,'verification reads assigned property asset');
select throws_ok($$insert into storage.objects (bucket_id,name,owner,owner_id,metadata) values ('property-assets','83000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000001/86000000-0000-4000-8000-000000000005.jpg','81000000-0000-4000-8000-000000000003','81000000-0000-4000-8000-000000000003','{"mimetype":"image/jpeg"}')$$,'42501',null,'verification role cannot upload');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','82000000-0000-4000-8000-000000000001',true);
select is((select count(*) from storage.objects where bucket_id='property-assets'),1::bigint,'foreign tenant reads only its own property asset');
select throws_ok($$insert into storage.objects (bucket_id,name,owner,owner_id,metadata) values ('property-assets','83000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000001/86000000-0000-4000-8000-000000000006.jpg','82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','{"mimetype":"image/jpeg"}')$$,'42501',null,'foreign tenant cannot upload into another tenant path');
select throws_ok($$insert into storage.objects (bucket_id,name,owner,owner_id,metadata) values ('property-assets','83000000-0000-4000-8000-000000000002/84000000-0000-4000-8000-000000000003/86000000-0000-4000-8000-000000000007.svg','82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','{"mimetype":"image/svg+xml"}')$$,'42501',null,'unsupported file extension is rejected');
reset role;

select * from finish();
rollback;
