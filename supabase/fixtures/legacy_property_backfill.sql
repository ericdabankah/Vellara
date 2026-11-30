do $fixture$
begin
-- Seed legacy hospitality records after the baseline migrations but before
-- the property foundation migration. This exercises the real backfill path.

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
 ('81000000-0000-4000-8000-000000000001','authenticated','authenticated','legacy-backfill-a@example.invalid','',now(),'{}','{}',now(),now()),
 ('81000000-0000-4000-8000-000000000002','authenticated','authenticated','legacy-backfill-b@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status,created_by)
values
 ('82000000-0000-4000-8000-000000000001','Legacy Inventory Fixture','active','81000000-0000-4000-8000-000000000001'),
 ('82000000-0000-4000-8000-000000000002','Reservation Only Fixture','active','81000000-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.business_profiles (organization_id,business_type,display_name)
values
 ('82000000-0000-4000-8000-000000000001','hotel','Legacy Inventory Fixture'),
 ('82000000-0000-4000-8000-000000000002','hotel','Reservation Only Fixture')
on conflict (organization_id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('82000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','owner','active'),
 ('82000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000002','owner','active')
on conflict (organization_id,user_id) do nothing;

-- Two legacy rooms with case/whitespace variants of one room type.
insert into public.rooms (
  id,organization_id,room_number,room_type,capacity,status,nightly_rate_minor,currency
) values
 ('83000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','101','Deluxe',2,'available',45000,'GHS'),
 ('83000000-0000-4000-8000-000000000002','82000000-0000-4000-8000-000000000001','102',' deluxe ',4,'maintenance',45000,'GHS')
on conflict (id) do nothing;

-- One reservation linked to a room, one reservation with no room, and
-- one reservation-only organization with no legacy room inventory.
insert into public.reservations (
  id,organization_id,room_id,status,source,arrival_date,departure_date,adults,children,currency
) values
 ('84000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','83000000-0000-4000-8000-000000000001','inquiry','owner_desk',current_date + 30,current_date + 31,2,0,'GHS'),
 ('84000000-0000-4000-8000-000000000002','82000000-0000-4000-8000-000000000001',null,'inquiry','owner_desk',current_date + 32,current_date + 33,1,0,'GHS'),
 ('84000000-0000-4000-8000-000000000003','82000000-0000-4000-8000-000000000002',null,'inquiry','owner_desk',current_date + 34,current_date + 35,1,0,'GHS')
on conflict (id) do nothing;
end;
$fixture$;
