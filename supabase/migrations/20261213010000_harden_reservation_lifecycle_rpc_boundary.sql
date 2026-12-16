-- Keep the exposed RPC as an invoker wrapper.
-- The privileged implementation remains in the non-exposed private schema.
grant usage on schema private to authenticated;

revoke all on function private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)
  from public, anon, authenticated;
grant execute on function private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)
  to authenticated;

create or replace function public.manage_reservation_lifecycle(
  p_action text,
  p_reservation_id uuid,
  p_reason text default null,
  p_arrival_date date default null,
  p_departure_date date default null,
  p_adults smallint default null,
  p_children smallint default null,
  p_room_id uuid default null
)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
  select private.manage_reservation_lifecycle(
    p_action, p_reservation_id, p_reason, p_arrival_date, p_departure_date,
    p_adults, p_children, p_room_id
  );
$function$;

revoke all on function public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)
  from public, anon;
grant execute on function public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)
  to authenticated;
