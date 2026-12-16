-- WhatsApp booking requests hold inventory for 15 minutes pending property approval.
-- Expired requests are lazily transitioned to canceled during availability checks,
-- customer submissions, and reservation writes. Staff-originated pending reservations
-- are not affected.

create or replace function private.guard_reservation_room_availability()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_capacity smallint;
  v_room_status text;
begin
  if new.room_id is null or new.status not in ('pending','confirmed','checked_in') then
    return new;
  end if;

  if new.source = 'whatsapp'
    and new.status in ('confirmed','checked_in')
    and new.created_at <= now() - interval '15 minutes' then
    raise exception 'WhatsApp reservation request has expired' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.room_id::text, 0));

  -- Expire other stale WhatsApp requests for this room before enforcing overlap.
  perform private.expire_whatsapp_pending_reservations(
    new.organization_id, new.room_id, null, new.id
  );

  select r.capacity, r.status into v_capacity, v_room_status
  from public.rooms r
  where r.organization_id = new.organization_id and r.id = new.room_id;

  if v_capacity is null then
    raise exception 'Room does not belong to this workspace' using errcode = '23503';
  end if;

  if new.adults + new.children > v_capacity then
    raise exception 'Guest count exceeds this room capacity' using errcode = '23514';
  end if;

  if new.status in ('pending','confirmed') and v_room_status <> 'available' then
    raise exception 'Room is not currently available for a new reservation' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.reservations r
    where r.organization_id = new.organization_id
      and r.room_id = new.room_id
      and r.id <> new.id
      and (
        r.status in ('confirmed','checked_in')
        or (
          r.status = 'pending'
          and (r.source <> 'whatsapp' or r.created_at > now() - interval '15 minutes')
        )
      )
      and r.arrival_date < new.departure_date
      and r.departure_date > new.arrival_date
  ) then
    raise exception 'Room already has an overlapping reservation' using errcode = '23P01';
  end if;

  return new;
end;
$function$;
