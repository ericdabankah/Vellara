begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('11000000-0000-4000-8000-000000000001','authenticated','authenticated','vellara-lifecycle-owner@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values ('31000000-0000-4000-8000-000000000001','VELLARA Lifecycle Test','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values ('31000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001','owner','active')
on conflict (organization_id,user_id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values ('31000000-0000-4000-8000-000000000001','hotel','VELLARA Lifecycle Test')
on conflict (organization_id) do nothing;

insert into public.organization_modules (organization_id,module_key,is_enabled)
values ('31000000-0000-4000-8000-000000000001','hospitality',true)
on conflict (organization_id,module_key) do update set is_enabled=true;

insert into public.properties (id,organization_id,vertical,name,slug,nightly_price_minor,status)
values ('41000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','hospitality','Lifecycle Test Hotel','lifecycle-test-hotel',25000,'active')
on conflict (id) do nothing;

insert into public.room_types (id,organization_id,property_id,name,default_capacity,default_nightly_rate_minor)
values ('51000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001','Standard',3,25000)
on conflict (id) do nothing;

insert into public.rooms (id,organization_id,property_id,room_type_id,room_number,room_type,capacity,status,nightly_rate_minor,currency)
values ('61000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001','L-101','Standard',3,'available',25000,'GHS')
on conflict (id) do nothing;

insert into public.reservations (id,organization_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,currency)
values ('71000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001','VL-LIFECYCLE-01','pending','owner_desk',current_date+10,current_date+12,2,0,'GHS')
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-4000-8000-000000000001',true);

select lives_ok(
  $$$select public.manage_reservation_lifecycle(
    'assign_room','71000000-0000-4000-8000-000000000001',null,null,null,null,null,
    '61000000-0000-4000-8000-000000000001'
  )$$,
  'staff can assign an available room to a pending reservation'
);

select is(
  (select room_id from public.reservations where id='71000000-0000-4000-8000-000000000001'),
  '61000000-0000-4000-8000-000000000001'::uuid,
  'room assignment is persisted'
);

select is(
  (select total_amount_minor from public.reservations where id='71000000-0000-4000-8000-000000000001'),
  50000::bigint,
  'room assignment derives the two-night accommodation total'
);

select lives_ok(
  $$$select public.manage_reservation_lifecycle('approve','71000000-0000-4000-8000-000000000001')$$,
  'staff can approve a pending reservation'
);

select is(
  (select status from public.reservations where id='71000000-0000-4000-8000-000000000001'),
  'confirmed',
  'approval moves the reservation to confirmed'
);

select ok(
  exists(select 1 from public.folios where stay_id='71000000-0000-4000-8000-000000000001' and status='open'),
  'approval opens a folio for the stay'
);

select is(
  (select amount from public.folio_items where folio_id=(select id from public.folios where stay_id='71000000-0000-4000-8000-000000000001') and item_type='charge'),
  500::numeric,
  'approval records the accommodation charge in the folio'
);

select lives_ok(
  $$select public.manage_reservation_lifecycle(
    'modify','71000000-0000-4000-8000-000000000001',null,null,current_date+13,2::smallint,1::smallint,null
  )$$,
  'staff can modify dates and guest counts on a confirmed reservation'
);

select is(
  (select total_amount_minor from public.reservations where id='71000000-0000-4000-8000-000000000001'),
  75000::bigint,
  'modified stay total is recalculated from the assigned room rate'
);

select is(
  (select amount from public.folio_items where folio_id=(select id from public.folios where stay_id='71000000-0000-4000-8000-000000000001') and item_type='adjustment'),
  250::numeric,
  'confirmed stay modification records a folio adjustment'
);

select lives_ok(
  $$$select public.manage_reservation_lifecycle('cancel','71000000-0000-4000-8000-000000000001','Guest requested cancellation')$$,
  'staff can cancel a confirmed reservation with a reason'
);

select is(
  (select status from public.reservations where id='71000000-0000-4000-8000-000000000001'),
  'canceled',
  'cancellation releases the reservation from active inventory'
);

reset role;

select is(
  (select count(*) from public.audit_log where detail->>'reservation_id'='71000000-0000-4000-8000-000000000001'),
  4::bigint,
  'assignment, approval, modification and cancellation are all audited'
);
select * from finish();
rollback;
