begin;

create extension if not exists pgtap with schema extensions;
select plan(8);

-- One hotel tenant, two properties, one assigned manager and one unassigned
-- operations user. The owner context must respect the same property boundary
-- as the underlying RLS-protected tables.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('12000000-0000-4000-8000-000000000001','authenticated','authenticated','phase-one-manager@example.invalid','',now(),'{}','{}',now(),now()),
 ('12000000-0000-4000-8000-000000000002','authenticated','authenticated','phase-one-unassigned@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values ('32000000-0000-4000-8000-000000000001','Phase One Knowledge Scope Test','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('32000000-0000-4000-8000-000000000001','12000000-0000-4000-8000-000000000001','manager','active'),
 ('32000000-0000-4000-8000-000000000001','12000000-0000-4000-8000-000000000002','operations','active')
on conflict (organization_id,user_id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values ('32000000-0000-4000-8000-000000000001','hotel','Phase One Scope Hotel')
on conflict (organization_id) do nothing;

insert into public.organization_modules (organization_id,module_key,is_enabled)
values ('32000000-0000-4000-8000-000000000001','hospitality',true)
on conflict (organization_id,module_key) do nothing;

insert into public.properties (id,organization_id,vertical,name,slug,created_by)
values
 ('42000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','hospitality','Assigned Property','phase-one-assigned-property',null),
 ('42000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','hospitality','Unassigned Property','phase-one-unassigned-property',null)
on conflict (id) do nothing;

insert into public.property_staff_assignments (organization_id,property_id,user_id,granted_by)
values ('32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','12000000-0000-4000-8000-000000000001','12000000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.room_types (id,organization_id,property_id,name)
values
 ('52000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','Assigned Standard'),
 ('52000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','Unassigned Standard')
on conflict (id) do nothing;

insert into public.receptionist_knowledge_entries (id,organization_id,property_id,category,title,body,is_active)
values
 ('62000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001',null,'faq','Workspace policy','Shared workspace policy.',true),
 ('62000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','faq','Assigned property policy','Assigned property policy.',true),
 ('62000000-0000-4000-8000-000000000003','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','faq','Unassigned property policy','Must remain private to assigned staff.',true)
on conflict (id) do nothing;

-- The assigned manager sees organization-wide and assigned-property knowledge,
-- but cannot see the other property's inventory or knowledge.
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-4000-8000-000000000001',true);
select is((select count(*) from public.properties),1::bigint,'manager sees only the assigned property');
select is((select count(*) from public.room_types),1::bigint,'manager sees only assigned room types');
select is((select count(*) from public.receptionist_knowledge_entries),2::bigint,'manager sees workspace and assigned-property knowledge');
select is((select count(*) from public.receptionist_knowledge_entries where property_id='42000000-0000-4000-8000-000000000002'),0::bigint,'manager cannot read unassigned-property knowledge');
select is((select count(*) from public.receptionist_knowledge_entries where property_id is null),1::bigint,'manager retains organization-wide knowledge');
reset role;

-- An unassigned organization member may read only organization-wide knowledge.
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-4000-8000-000000000002',true);
select is((select count(*) from public.properties),0::bigint,'unassigned member sees no properties');
select is((select count(*) from public.room_types),0::bigint,'unassigned member sees no room types');
select is((select count(*) from public.receptionist_knowledge_entries),1::bigint,'unassigned member sees organization-wide knowledge only');
reset role;

select * from finish();
rollback;
