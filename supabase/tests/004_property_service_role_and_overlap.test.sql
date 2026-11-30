begin;

create extension if not exists pgtap with schema extensions;
select plan(5);

select ok(
  has_table_privilege('service_role','public.properties','SELECT'),
  'service_role can read properties'
);

select ok(
  has_table_privilege('service_role','public.properties','INSERT'),
  'service_role can insert properties'
);

select ok(
  has_table_privilege('service_role','public.rooms','UPDATE'),
  'service_role retains room update access'
);

update public.reservations
set status='confirmed'
where id='84000000-0000-4000-8000-000000000001';

select is(
  (select status from public.reservations
   where id='84000000-0000-4000-8000-000000000001'),
  'confirmed',
  'legacy reservation can transition to confirmed when room is available'
);

select throws_ok(
  $$
    insert into public.reservations (
      id,organization_id,property_id,room_id,status,source,
      arrival_date,departure_date,adults,children,currency
    )
    select
      '85000000-0000-4000-8000-000000000001',
      reservation.organization_id,
      reservation.property_id,
      reservation.room_id,
      'confirmed',
      'owner_desk',
      current_date + 30,
      current_date + 31,
      1,
      0,
      'GHS'
    from public.reservations reservation
    where reservation.id='84000000-0000-4000-8000-000000000001'
  $$,
  '23P01',
  'Room already has an overlapping reservation',
  'overlapping confirmed reservation is rejected by the existing availability guard'
);

select * from finish();
rollback;
