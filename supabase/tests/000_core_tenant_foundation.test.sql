begin;

create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (
  id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at
)
values
 ('91000000-0000-4000-8000-000000000001','authenticated','authenticated','core-owner@example.invalid','',now(),'{}','{"full_name":"Core Owner"}',now(),now()),
 ('91000000-0000-4000-8000-000000000002','authenticated','authenticated','core-operations@example.invalid','',now(),'{}','{"full_name":"Core Operations"}',now(),now()),
 ('91000000-0000-4000-8000-000000000003','authenticated','authenticated','core-unassigned@example.invalid','',now(),'{}','{"full_name":"Core Unassigned"}',now(),now())
on conflict (id) do nothing;

select ok(
  (select relrowsecurity from pg_class where oid='public.profiles'::regclass),
  'profiles has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.organizations'::regclass),
  'organizations has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.organization_memberships'::regclass),
  'organization_memberships has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.business_profiles'::regclass),
  'business_profiles has RLS enabled'
);

select ok(
  exists(
    select 1 from pg_event_trigger
    where evtname='ensure_rls'
      and evtevent='ddl_command_end'
      and evtenabled='O'
      and evtfoid='public.rls_auto_enable()'::regprocedure
      and evttags @> array['CREATE TABLE']
  ),
  'ensure_rls event trigger is enabled for public table creation'
);
select ok(
  not has_function_privilege('anon','public.rls_auto_enable()','EXECUTE'),
  'anon cannot execute the RLS auto-enable helper'
);
select ok(
  not has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE'),
  'authenticated cannot execute the RLS auto-enable helper'
);
select ok(
  has_function_privilege('service_role','public.rls_auto_enable()','EXECUTE'),
  'service_role can execute the RLS auto-enable helper'
);
create table public.rls_auto_enable_probe (id integer);
select ok(
  (select relrowsecurity from pg_class where oid='public.rls_auto_enable_probe'::regclass),
  'new public tables automatically receive RLS'
);
drop table public.rls_auto_enable_probe;

select is(
  (select display_name from public.profiles where id='91000000-0000-4000-8000-000000000001'),
  'Core Owner',
  'auth user trigger creates the profile and copies full_name'
);

select ok(
  not has_function_privilege('anon','public.create_organization(text,text,text,text)','EXECUTE'),
  'anon cannot execute organization bootstrap RPC'
);
select ok(
  not has_table_privilege('authenticated','public.organization_memberships','INSERT'),
  'authenticated cannot insert memberships directly'
);
select ok(
  not has_table_privilege('authenticated','public.organization_memberships','UPDATE'),
  'authenticated cannot update membership roles directly'
);

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select ok(
  public.create_organization('Core Test Hotel','hotel','Africa/Accra','GHS') is not null,
  'authenticated owner can bootstrap an organization through the RPC'
);
reset role;

insert into public.organization_memberships (organization_id,user_id,role,status)
select id,'91000000-0000-4000-8000-000000000002','operations','active'
from public.organizations
where name='Core Test Hotel';

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select is(
  (select count(*) from public.organizations where name='Core Test Hotel'),
  1::bigint,
  'organization owner can read the new organization'
);
select is(
  (select count(*) from public.organization_memberships m join public.organizations o on o.id=m.organization_id where o.name='Core Test Hotel'),
  2::bigint,
  'owner can read all organization memberships'
);
select is(
  (select count(*) from public.business_profiles b join public.organizations o on o.id=b.organization_id where o.name='Core Test Hotel' and b.business_type='hotel' and b.timezone='Africa/Accra' and b.currency='GHS'),
  1::bigint,
  'organization RPC creates the matching business profile and settings'
);
update public.business_profiles
set display_name='Core Test Hotel Updated'
where organization_id=(select id from public.organizations where name='Core Test Hotel');
select is(
  (select display_name from public.business_profiles where organization_id=(select id from public.organizations where name='Core Test Hotel')),
  'Core Test Hotel Updated',
  'owner can update business profile'
);
update public.profiles
set display_name='Core Owner Updated'
where id='91000000-0000-4000-8000-000000000001';
select is(
  (select display_name from public.profiles where id='91000000-0000-4000-8000-000000000001'),
  'Core Owner Updated',
  'user can update own profile'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select is(
  (select count(*) from public.organizations where name='Core Test Hotel'),
  1::bigint,
  'active operations member can read organization'
);
select is(
  (select count(*) from public.organization_memberships m join public.organizations o on o.id=m.organization_id where o.name='Core Test Hotel'),
  1::bigint,
  'operations member can read only their own membership'
);
select is(
  (select count(*) from public.profiles where id='91000000-0000-4000-8000-000000000001'),
  0::bigint,
  'operations member cannot read another user profile'
);
update public.business_profiles
set display_name='Unauthorized Change'
where organization_id=(select id from public.organizations where name='Core Test Hotel');
select throws_ok(
  $$
    insert into public.organization_memberships (organization_id,user_id,role,status)
    select id,'91000000-0000-4000-8000-000000000003','owner','active'
    from public.organizations where name='Core Test Hotel'
  $$,
  '42501',
  null,
  'operations member cannot insert or escalate a membership'
);
select throws_ok(
  $$
    update public.organization_memberships
    set role='owner'
    where user_id='91000000-0000-4000-8000-000000000002'
  $$,
  '42501',
  null,
  'operations member cannot promote their own role'
);
reset role;

select is(
  (select display_name from public.business_profiles where organization_id=(select id from public.organizations where name='Core Test Hotel')),
  'Core Test Hotel Updated',
  'operations member cannot update business profile'
);

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
select is(
  (select count(*) from public.organizations where name='Core Test Hotel'),
  0::bigint,
  'unassigned user cannot read another organization'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select throws_ok(
  $$ select public.create_organization('Invalid Type','spaceship','Africa/Accra','GHS') $$,
  '22023',
  'Unsupported business type',
  'organization RPC rejects unsupported business type'
);
select throws_ok(
  $$ select public.create_organization('Invalid Timezone','hotel','Not/AZone','GHS') $$,
  '22023',
  'Unknown timezone',
  'organization RPC rejects invalid timezone'
);
reset role;

select * from finish();
rollback;
