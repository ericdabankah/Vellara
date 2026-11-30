begin;

create extension if not exists pgtap with schema extensions;
select plan(8);

-- Deterministic isolated fixtures: two organizations and five users.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','vellara-test-owner@example.invalid','',now(),'{}','{}',now(),now()),
 ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','vellara-test-manager@example.invalid','',now(),'{}','{}',now(),now()),
 ('10000000-0000-4000-8000-000000000003','authenticated','authenticated','vellara-test-operations@example.invalid','',now(),'{}','{}',now(),now()),
 ('10000000-0000-4000-8000-000000000004','authenticated','authenticated','vellara-test-verification@example.invalid','',now(),'{}','{}',now(),now()),
 ('10000000-0000-4000-8000-000000000005','authenticated','authenticated','vellara-test-unassigned@example.invalid','',now(),'{}','{}',now(),now()),
 ('20000000-0000-4000-8000-000000000001','authenticated','authenticated','vellara-test-other-org@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values
 ('30000000-0000-4000-8000-000000000001','VELLARA Test Hotel','active'),
 ('30000000-0000-4000-8000-000000000002','VELLARA Other Tenant','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner','active'),
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','manager','active'),
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','operations','active'),
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','verification','active'),
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000005','operations','active'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','owner','active')
on conflict (organization_id,user_id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values
 ('30000000-0000-4000-8000-000000000001','hotel','VELLARA Test Hotel'),
 ('30000000-0000-4000-8000-000000000002','hotel','VELLARA Other Tenant')
on conflict (organization_id) do nothing;

insert into public.organization_modules (organization_id,module_key,is_enabled)
values
 ('30000000-0000-4000-8000-000000000001','hospitality',true),
 ('30000000-0000-4000-8000-000000000002','hospitality',true)
on conflict (organization_id,module_key) do nothing;

insert into public.properties (id,organization_id,vertical,name,slug,created_by)
values
 ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','hospitality','Assigned Property','assigned-property',null),
 ('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','hospitality','Unassigned Property','unassigned-property',null),
 ('40000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','hospitality','Other Tenant Property','other-tenant-property',null)
on conflict (id) do nothing;

insert into public.property_staff_assignments (organization_id,property_id,user_id,granted_by)
values
 ('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.room_types (id,organization_id,property_id,name)
values ('50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','Standard')
on conflict (id) do nothing;

insert into public.rooms (id,organization_id,property_id,room_type_id,room_number,room_type)
values ('60000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','101','Standard')
on conflict (id) do nothing;

insert into public.reservations (id,organization_id,property_id,arrival_date,departure_date,status)
values ('70000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',current_date + 2,current_date + 3,'inquiry')
on conflict (id) do nothing;

-- Owner can see all properties within their own organization.
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select is((select count(*) from public.properties),2::bigint,'owner sees all properties in own organization');
reset role;

-- Manager is restricted to assigned properties, despite organization membership.
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select is((select count(*) from public.properties),1::bigint,'manager sees only assigned property');
select is((select count(*) from public.rooms),1::bigint,'manager sees assigned property inventory');
reset role;

-- Operations can see assigned property inventory but not another property's inventory.
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
select is((select count(*) from public.room_types),1::bigint,'operations sees assigned room types');
reset role;

-- Verification is deliberately read-only and does not see room inventory.
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',true);
select is((select count(*) from public.reservations),1::bigint,'verification sees assigned reservations');
select is((select count(*) from public.rooms),0::bigint,'verification cannot see room inventory');
reset role;

-- An organization member without a property assignment receives no property data.
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000005',true);
select is((select count(*) from public.properties),0::bigint,'unassigned member sees no properties');
reset role;

-- A user from a different tenant cannot see the first tenant's properties.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
select is((select count(*) from public.properties where organization_id='30000000-0000-4000-8000-000000000001'),0::bigint,'other tenant cannot see foreign properties');
reset role;

select * from finish();
rollback;
