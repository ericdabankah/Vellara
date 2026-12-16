begin;

create extension if not exists pgtap with schema extensions;
select plan(20);

-- Two independent tenants with their own owner, receptionist, property,
-- knowledge, conversation and conversation message.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('11000000-0000-4000-8000-000000000001','authenticated','authenticated','tenant-a-owner@example.invalid','',now(),'{}','{}',now(),now()),
 ('11000000-0000-4000-8000-000000000002','authenticated','authenticated','tenant-b-owner@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values
 ('31000000-0000-4000-8000-000000000001','Tenant A Context Test','active'),
 ('31000000-0000-4000-8000-000000000002','Tenant B Context Test','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('31000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001','owner','active'),
 ('31000000-0000-4000-8000-000000000002','11000000-0000-4000-8000-000000000002','owner','active')
on conflict (organization_id,user_id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values
 ('31000000-0000-4000-8000-000000000001','hotel','Tenant A'),
 ('31000000-0000-4000-8000-000000000002','hotel','Tenant B')
on conflict (organization_id) do nothing;

insert into public.organization_modules (organization_id,module_key,is_enabled)
values
 ('31000000-0000-4000-8000-000000000001','hospitality',true),
 ('31000000-0000-4000-8000-000000000002','hospitality',true)
on conflict (organization_id,module_key) do nothing;

insert into public.properties (id,organization_id,vertical,name,slug,created_by)
values
 ('41000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','hospitality','Tenant A Property','tenant-a-property',null),
 ('41000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000002','hospitality','Tenant B Property','tenant-b-property',null)
on conflict (id) do nothing;

insert into public.receptionist_instances (id,organization_id,display_name,status,language_code,timezone,configuration)
values
 ('51000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','Tenant A Receptionist','active','en','Africa/Accra','{}'),
 ('51000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000002','Tenant B Receptionist','active','en','Africa/Accra','{}')
on conflict (id) do nothing;

insert into public.receptionist_knowledge_entries (id,organization_id,property_id,category,title,body,is_active)
values
 ('61000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',null,'faq','Tenant A policy','Tenant A private policy.',true),
 ('61000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000002',null,'faq','Tenant B policy','Tenant B private policy.',true)
on conflict (id) do nothing;

insert into public.receptionist_conversations (id,organization_id,property_id,channel,actor_type,status,title,metadata)
values
 ('71000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001','whatsapp','guest','open','Tenant A guest','{}'),
 ('71000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000002','41000000-0000-4000-8000-000000000002','whatsapp','guest','open','Tenant B guest','{}')
on conflict (id) do nothing;

insert into public.receptionist_conversation_messages (id,conversation_id,organization_id,role,content)
values
 ('81000000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','user','Message belonging to tenant A.'),
 ('81000000-0000-4000-8000-000000000002','71000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000002','user','Message belonging to tenant B.')
on conflict (id) do nothing;

-- Tenant A must see only its own business context and message history.
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-4000-8000-000000000001',true);
select is((select count(*) from public.business_profiles),1::bigint,'tenant A sees only its business profile');
select is((select count(*) from public.receptionist_instances),1::bigint,'tenant A sees only its receptionist');
select is((select count(*) from public.receptionist_knowledge_entries),1::bigint,'tenant A sees only its knowledge entries');
select is((select count(*) from public.receptionist_conversations),1::bigint,'tenant A sees only its conversations');
select is((select count(*) from public.receptionist_conversation_messages),1::bigint,'tenant A sees only its conversation messages');
select is((select count(*) from public.receptionist_conversation_messages where organization_id='31000000-0000-4000-8000-000000000002'),0::bigint,'tenant A cannot read tenant B messages');
select is((select count(*) from public.receptionist_knowledge_entries where organization_id='31000000-0000-4000-8000-000000000002'),0::bigint,'tenant A cannot read tenant B knowledge');
select is((select count(*) from public.receptionist_conversations where organization_id='31000000-0000-4000-8000-000000000002'),0::bigint,'tenant A cannot read tenant B conversations');
select is((select count(*) from public.receptionist_instances where organization_id='31000000-0000-4000-8000-000000000002'),0::bigint,'tenant A cannot read tenant B receptionist');
select is((select count(*) from public.business_profiles where organization_id='31000000-0000-4000-8000-000000000002'),0::bigint,'tenant A cannot read tenant B profile');
reset role;

-- Tenant B must not be able to read tenant A context either.
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-4000-8000-000000000002',true);
select is((select count(*) from public.business_profiles),1::bigint,'tenant B sees only its business profile');
select is((select count(*) from public.receptionist_instances),1::bigint,'tenant B sees only its receptionist');
select is((select count(*) from public.receptionist_knowledge_entries),1::bigint,'tenant B sees only its knowledge entries');
select is((select count(*) from public.receptionist_conversations),1::bigint,'tenant B sees only its conversations');
select is((select count(*) from public.receptionist_conversation_messages),1::bigint,'tenant B sees only its conversation messages');
select is((select count(*) from public.receptionist_conversation_messages where organization_id='31000000-0000-4000-8000-000000000001'),0::bigint,'tenant B cannot read tenant A messages');
select is((select count(*) from public.receptionist_knowledge_entries where organization_id='31000000-0000-4000-8000-000000000001'),0::bigint,'tenant B cannot read tenant A knowledge');
select is((select count(*) from public.receptionist_conversations where organization_id='31000000-0000-4000-8000-000000000001'),0::bigint,'tenant B cannot read tenant A conversations');
select is((select count(*) from public.receptionist_instances where organization_id='31000000-0000-4000-8000-000000000001'),0::bigint,'tenant B cannot read tenant A receptionist');
select is((select count(*) from public.business_profiles where organization_id='31000000-0000-4000-8000-000000000001'),0::bigint,'tenant B cannot read tenant A profile');
reset role;

select * from finish();
rollback;
