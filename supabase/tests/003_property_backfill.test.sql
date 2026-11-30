begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

select is(
  (select count(*)::integer from public.properties
   where organization_id='82000000-0000-4000-8000-000000000001' and vertical='hospitality'),
  1,
  'legacy inventory organization receives exactly one hospitality property'
);

select ok(
  (select module.is_enabled from public.organization_modules module
   where module.organization_id='82000000-0000-4000-8000-000000000001'
     and module.module_key='hospitality'),
  'hospitality module is enabled for legacy inventory organization'
);

select is(
  (select count(*)::integer from public.room_types
   where organization_id='82000000-0000-4000-8000-000000000001'),
  1,
  'case and whitespace variants of legacy room type are consolidated'
);

select is(
  (select default_capacity::integer from public.room_types
   where organization_id='82000000-0000-4000-8000-000000000001'),
  4,
  'consolidated room type preserves the maximum legacy capacity'
);

select is(
  (select count(distinct property_id)::integer from public.rooms
   where organization_id='82000000-0000-4000-8000-000000000001'),
  1,
  'all legacy rooms receive the same property mapping'
);

select is(
  (select count(distinct room_type_id)::integer from public.rooms
   where organization_id='82000000-0000-4000-8000-000000000001'),
  1,
  'all matching legacy rooms receive the same normalized room type'
);

select is(
  (select property_id from public.reservations
   where id='84000000-0000-4000-8000-000000000001'),
  (select property_id from public.rooms
   where id='83000000-0000-4000-8000-000000000001'),
  'reservation linked to a room inherits that room property'
);

select is(
  (select property_id from public.reservations
   where id='84000000-0000-4000-8000-000000000002'),
  (select id from public.properties
   where organization_id='82000000-0000-4000-8000-000000000001' and vertical='hospitality'),
  'reservation without a room receives its organization property mapping'
);

select is(
  (select count(*)::integer from public.properties
   where organization_id='82000000-0000-4000-8000-000000000002' and vertical='hospitality'),
  1,
  'reservation-only organization receives a hospitality property'
);

select is(
  (select property_id from public.reservations
   where id='84000000-0000-4000-8000-000000000003'),
  (select id from public.properties
   where organization_id='82000000-0000-4000-8000-000000000002' and vertical='hospitality'),
  'reservation-only organization legacy reservation receives its property mapping'
);

select * from finish();
rollback;
