create or replace function public.create_walkin_booking(
  p_property_id uuid,p_room_id uuid,p_guest_name text,p_guest_phone text,
  p_arrival_date date,p_departure_date date,p_adults smallint,p_children smallint,
  p_discount_amount_minor bigint,p_discount_reason text,p_payment_method text,p_checkin_now boolean
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.create_walkin_booking(
    p_property_id,p_room_id,p_guest_name,p_guest_phone,p_arrival_date,p_departure_date,
    p_adults,p_children,p_discount_amount_minor,p_discount_reason,p_payment_method,p_checkin_now
  );
$$;
revoke all on function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean) from public, anon;
grant execute on function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean) to authenticated;
