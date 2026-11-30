begin;

create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (
  id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at
)
values (
 '92000000-0000-4000-8000-000000000001',
 'authenticated','authenticated','e164-test@example.invalid','',now(),'{}','{"full_name":"E164 Test"}',now(),now()
)
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','92000000-0000-4000-8000-000000000001',true);
select lives_ok(
  $lives$ select public.create_organization('E164 Test Organization','hotel','Africa/Accra','GHS') $lives$,
  'test organization and business profile are created through the authenticated RPC'
);
reset role;

select ok(
  exists(select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_phone_e164_format' and contype='c'),
  'profiles has its E.164 check constraint'
);
select ok(
  exists(select 1 from pg_constraint where conrelid='public.business_profiles'::regclass and conname='business_profiles_contact_phone_format' and contype='c'),
  'business_profiles has its E.164 check constraint'
);
select ok('+233501234567' ~ '^[+][1-9][0-9]{7,14}$','valid Ghana E.164 value matches');
select ok(not ('233501234567' ~ '^[+][1-9][0-9]{7,14}$'),'missing leading plus is rejected');
select ok(not ((chr(92)||'233501234567') ~ '^[+][1-9][0-9]{7,14}$'),'leading backslash is rejected');
select ok(not ('+0233501234567' ~ '^[+][1-9][0-9]{7,14}$'),'zero country-code prefix is rejected');
select ok('+12345678' ~ '^[+][1-9][0-9]{7,14}$','minimum-length E.164 value is accepted');
select ok(not ('+1234567' ~ '^[+][1-9][0-9]{7,14}$'),'too-short E.164 value is rejected');
select ok('+123456789012345' ~ '^[+][1-9][0-9]{7,14}$','maximum-length E.164 value is accepted');
select ok(not ('+1234567890123456' ~ '^[+][1-9][0-9]{7,14}$'),'too-long E.164 value is rejected');

update public.profiles
set phone_e164='+233501234567'
where id='92000000-0000-4000-8000-000000000001';
select is(
  (select phone_e164 from public.profiles where id='92000000-0000-4000-8000-000000000001'),
  '+233501234567',
  'profiles accepts valid E.164 value'
);
select throws_ok(
  $$ update public.profiles set phone_e164='233501234567' where id='92000000-0000-4000-8000-000000000001' $$,
  '23514',
  null,
  'profiles rejects a value without leading plus'
);

update public.business_profiles
set contact_phone_e164='+233501234567'
where organization_id=(select id from public.organizations where name='E164 Test Organization');
select is(
  (select contact_phone_e164 from public.business_profiles where organization_id=(select id from public.organizations where name='E164 Test Organization')),
  '+233501234567',
  'business_profiles accepts valid E.164 value'
);
select throws_ok(
  $$ update public.business_profiles set contact_phone_e164=chr(92)||'233501234567' where organization_id=(select id from public.organizations where name='E164 Test Organization') $$,
  '23514',
  null,
  'business_profiles rejects a leading backslash'
);

select * from finish();
rollback;
