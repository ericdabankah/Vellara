alter table public.properties
  add column if not exists listing_type text not null default 'Room',
  add column if not exists nightly_price_minor bigint not null default 0,
  add column if not exists guest_capacity smallint not null default 2,
  add column if not exists bedrooms smallint not null default 1,
  add column if not exists bathrooms smallint not null default 1,
  add column if not exists size_sqm numeric(10,2),
  add column if not exists amenities text[] not null default '{}'::text[],
  add column if not exists is_available boolean not null default true;

alter table public.properties
  add constraint properties_listing_type_check
    check (listing_type in ('Room','Studio','Suite','Apartment','Villa')),
  add constraint properties_nightly_price_minor_check
    check (nightly_price_minor >= 0),
  add constraint properties_guest_capacity_check
    check (guest_capacity between 1 and 30),
  add constraint properties_bedrooms_check
    check (bedrooms between 0 and 30),
  add constraint properties_bathrooms_check
    check (bathrooms between 0 and 30),
  add constraint properties_size_sqm_check
    check (size_sqm is null or size_sqm >= 0);
