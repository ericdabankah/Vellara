-- Remove inherited table-wide privileges from real-estate inventory and
-- property media. RLS protects rows, but only column grants protect immutable
-- tenant scope and storage object identity.
revoke update, delete, truncate, maintain, references, trigger
  on table public.real_estate_units, public.property_media
from public, anon, authenticated;

-- Re-apply the approved browser update surface explicitly.
grant update (
  unit_code, unit_type, listing_type, status, title, description, bedrooms,
  bathrooms, floor_area_sqm, land_area_sqm, price_minor, currency, rent_period,
  amenities, features
) on table public.real_estate_units to authenticated;

grant update (alt_text, display_order, is_cover)
  on table public.property_media to authenticated;

-- Trusted backend workflows retain full access through service_role.
grant all on table public.real_estate_units, public.property_media to service_role;
