begin;

create extension if not exists pgtap with schema extensions;
select plan(3);

insert into public.organizations (id,name,status)
values ('32000000-0000-4000-8000-000000000001','VELLARA Walk-in Availability Test','active')
on conflict (id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values ('32000000-0000-4000-8000-000000000001','hotel','VELLARA Walk-in Availability Test')
on conflict (organization_id) do nothing;

insert into public.organization_modules (organization_id,module_key,is_enabled)
values ('32000000-0000-4000-8000-000000000001','hospitality',true)
on conflict (organization_id,module_key) do update set is_enabled=true;

insert into public.properties (id,organization_id,vertical,name,slug,nightly_price_minor,status,is_available)
values
  ('42000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','hospitality','Unavailable Test Hotel','walkin-unavailable-test',25000,'active',false),
  ('42000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','hospitality','Bookable Test Hotel','walkin-available-test',25000,'active',true)
on conflict (id) do nothing;

select throws_ok(
  $$insert into public.reservations
    (id,organization_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,currency)
    values ('72000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','VL-WALKIN-BLOCKED','confirmed','walk_in',current_date+20,current_date+22,1,0,'GHS')$$,
  '23514',
  'Walk-in bookings require an active, guest-bookable hotel property.',
  'walk-in reservation is rejected when property availability is disabled'
);

select lives_ok(
  $$insert into public.reservations
    (id,organization_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,currency)
    values ('72000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','VL-WALKIN-ALLOWED','confirmed','walk_in',current_date+24,current_date+26,1,0,'GHS')$$,
  'walk-in reservation succeeds for an active, guest-bookable hotel property'
);

select lives_ok(
  $$insert into public.reservations
    (id,organization_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,currency)
    values ('72000000-0000-4000-8000-000000000003','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','VL-NONWALKIN-PENDING','pending','owner_desk',current_date+28,current_date+30,1,0,'GHS')$$,
  'non-walk-in reservation path is not changed by the walk-in-only guard'
);

select * from finish();
rollback;
