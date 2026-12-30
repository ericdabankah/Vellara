-- Prevent staff walk-in reservations from using unpublished or inactive hotel properties.
-- This is enforced at the database boundary so RPC and direct authorized inserts share the same rule.
-- Validation is covered by supabase/tests/019_walkin_property_availability.test.sql.

create or replace function private.enforce_walkin_property_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bookable boolean;
begin
  if new.source is distinct from 'walk_in' then
    return new;
  end if;

  select (p.vertical = 'hospitality' and p.status = 'active' and p.is_available = true)
    into v_bookable
  from public.properties p
  where p.id = new.property_id
    and p.organization_id = new.organization_id;

  if coalesce(v_bookable, false) is not true then
    raise exception 'Walk-in bookings require an active, guest-bookable hotel property.'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function private.enforce_walkin_property_availability() from public, anon, authenticated;

drop trigger if exists reservations_require_bookable_property_for_walkin on public.reservations;
create trigger reservations_require_bookable_property_for_walkin
before insert or update of organization_id, property_id, source
on public.reservations
for each row
execute function private.enforce_walkin_property_availability();
