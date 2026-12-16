-- Extend walk-in creation to persist a customer email for Paystack Mobile Money.
-- The reservation remains unpaid until Paystack verification settles its payment.
revoke all on function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean) from public,anon,authenticated;
drop function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean);
revoke all on function private.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean) from public,anon,authenticated;
drop function private.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean);

create or replace function private.create_walkin_booking(
  p_property_id uuid,
  p_room_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_arrival_date date,
  p_departure_date date,
  p_adults smallint,
  p_children smallint,
  p_discount_amount_minor bigint,
  p_discount_reason text,
  p_payment_method text,
  p_checkin_now boolean,
  p_guest_email text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_org uuid;
  v_role text;
  v_room public.rooms%rowtype;
  v_guest_id uuid;
  v_res_id uuid;
  v_folio_id uuid;
  v_rate bigint;
  v_subtotal bigint;
  v_total bigint;
  v_currency text;
  v_confirmation text;
  v_detail jsonb;
  v_prev_hash text;
  v_audit_hash text;
  v_at timestamptz := clock_timestamp();
  v_pass record;
  v_token text;
  v_code text;
  v_nonce text;
  v_expires timestamptz;
begin
  if v_user is null then
    raise exception 'Sign in to create a walk-in booking.' using errcode = '28000';
  end if;
  if length(btrim(coalesce(p_guest_name,''))) < 2
     or length(regexp_replace(coalesce(p_guest_phone,''),'[^0-9]','','g')) < 9
     or p_arrival_date < current_date
     or p_departure_date <= p_arrival_date
     or p_adults < 1 or p_children < 0
     or p_discount_amount_minor < 0
     or p_payment_method not in ('cash','later','momo')
     or (p_payment_method = 'momo' and (p_guest_email is null or length(btrim(p_guest_email)) > 254 or position('@' in p_guest_email) <= 1 or position('.' in split_part(p_guest_email,'@',2)) <= 1)) then
    raise exception 'Check the guest, dates, discount and payment details.' using errcode = '22023';
  end if;
  if p_discount_amount_minor > 0 and length(btrim(coalesce(p_discount_reason,''))) < 3 then
    raise exception 'A reason is required for the discount.' using errcode = '22023';
  end if;
  if p_checkin_now and (p_arrival_date <> current_date or p_payment_method <> 'cash') then
    raise exception 'Immediate check-in is available only for today after cash payment is recorded.' using errcode = '22023';
  end if;

  select m.organization_id, m.role into v_org, v_role
  from public.organization_memberships m
  join public.properties p on p.organization_id = m.organization_id
  where p.id = p_property_id and m.user_id = v_user and m.status = 'active'
  limit 1;
  if v_org is null then
    raise exception 'You are not authorized for this property.' using errcode = '42501';
  end if;
  if v_role not in ('owner','manager','operations') then
    raise exception 'Your desk role cannot create walk-in bookings.' using errcode = '42501';
  end if;
  if v_role <> 'owner' and not exists (
    select 1 from public.property_staff_assignments a
    where a.organization_id = v_org and a.property_id = p_property_id
      and a.user_id = v_user and a.revoked_at is null
  ) then
    raise exception 'You are not assigned to this property.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_room_id::text,0));
  select * into v_room
  from public.rooms r
  where r.id = p_room_id and r.organization_id = v_org and r.property_id = p_property_id
  for update;
  if not found or v_room.status <> 'available' then
    raise exception 'That room is not currently available.' using errcode = '23P01';
  end if;
  if p_adults + p_children > v_room.capacity then
    raise exception 'Guest count exceeds this room capacity.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservations r
    where r.organization_id = v_org and r.property_id = p_property_id
      and r.room_id = p_room_id
      and r.status in ('pending','confirmed','checked_in')
      and r.arrival_date < p_departure_date
      and r.departure_date > p_arrival_date
  ) then
    raise exception 'That room has already been reserved for part of these dates.' using errcode = '23P01';
  end if;

  v_rate := coalesce(v_room.nightly_rate_minor,
    (select rt.default_nightly_rate_minor from public.room_types rt
     where rt.id = v_room.room_type_id and rt.organization_id = v_org));
  if v_rate is null or v_rate <= 0 then
    raise exception 'This room does not have a valid nightly rate configured.' using errcode = '23514';
  end if;
  v_subtotal := v_rate * (p_departure_date - p_arrival_date);
  if p_discount_amount_minor > v_subtotal then
    raise exception 'Discount cannot exceed the stay total.' using errcode = '22023';
  end if;
  v_total := v_subtotal - p_discount_amount_minor;
  select coalesce(p.currency_override, v_room.currency, 'GHS') into v_currency
  from public.properties p where p.id = p_property_id;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_org::text || ':' || regexp_replace(p_guest_phone,'[^0-9]','','g'),1)
  );
  select g.id into v_guest_id from public.guests g
  where g.organization_id = v_org
    and regexp_replace(coalesce(g.phone_e164,''),'[^0-9]','','g') = regexp_replace(p_guest_phone,'[^0-9]','','g')
  order by g.created_at asc limit 1 for update;
  if v_guest_id is null then
    insert into public.guests(organization_id,full_name,phone_e164,email,source,last_seen_at)
    values(v_org,btrim(p_guest_name),btrim(p_guest_phone),nullif(btrim(p_guest_email),''),'owner_desk',now())
    returning id into v_guest_id;
  else
    update public.guests set full_name=btrim(p_guest_name),email=coalesce(nullif(btrim(p_guest_email),''),email),last_seen_at=now(),updated_at=now()
    where id=v_guest_id and organization_id=v_org;
  end if;

  v_confirmation := 'VLR-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.reservations(
    organization_id,property_id,guest_id,room_id,confirmation_code,status,source,
    arrival_date,departure_date,adults,children,total_amount_minor,currency,
    created_by,discount_amount_minor,discount_reason
  ) values (
    v_org,p_property_id,v_guest_id,p_room_id,v_confirmation,'confirmed','walk_in',
    p_arrival_date,p_departure_date,p_adults,p_children,v_total,v_currency,
    v_user,p_discount_amount_minor,btrim(coalesce(p_discount_reason,''))
  ) returning id into v_res_id;

  insert into public.folios(organization_id,property_id,stay_id,status,currency)
  values(v_org,p_property_id,v_res_id,'open',v_currency)
  returning id into v_folio_id;

  insert into public.folio_items(organization_id,property_id,folio_id,label,amount,item_type,metadata)
  values(v_org,p_property_id,v_folio_id,'Accommodation · ' || v_confirmation,
    v_total::numeric/100,'charge',
    jsonb_build_object('source','walk_in_booking','reservation_id',v_res_id,
      'subtotal_minor',v_subtotal,'discount_minor',p_discount_amount_minor,
      'discount_reason',btrim(coalesce(p_discount_reason,''))));

  if p_payment_method = 'cash' then
    insert into public.payments(organization_id,property_id,folio_id,method,amount,status,provider,metadata)
    values(v_org,p_property_id,v_folio_id,'desk',v_total::numeric/100,'paid','cash',
      jsonb_build_object('source','walk_in','recorded_by',v_user,'recorded_at',now()));
  end if;

  if p_checkin_now then
    v_token := encode(gen_random_bytes(32),'hex');
    v_code := upper(substr(encode(gen_random_bytes(5),'hex'),1,10));
    v_nonce := encode(gen_random_bytes(16),'hex');
    v_expires := (p_departure_date + 1)::timestamp at time zone 'UTC';
    select * into v_pass from public.checkin_issue_guest_pass(
      v_res_id,v_user,encode(digest(v_token,'sha256'),'hex'),
      encode(digest(v_code,'sha256'),'hex'),v_nonce,v_expires
    );
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_property_id::text || ':audit',2));
  select a.hash into v_prev_hash from public.audit_log a
  where a.organization_id=v_org and a.property_id=p_property_id
  order by a.id desc limit 1;
  v_detail := jsonb_build_object(
    'reservation_id',v_res_id,'confirmation_code',v_confirmation,
    'guest_id',v_guest_id,'room_id',p_room_id,'source','walk_in',
    'payment_method',p_payment_method,'payment_status',case when p_payment_method='cash' then 'paid' else 'unpaid' end,
    'total_amount_minor',v_total,'discount_amount_minor',p_discount_amount_minor,
    'checkin_now',p_checkin_now
  );
  v_audit_hash := encode(digest(
    coalesce(v_prev_hash,'') || '|' || v_org::text || '|' || p_property_id::text || '|' ||
    v_user::text || '|walk_in_booking_created|' || v_detail::text || '|' || v_at::text,
    'sha256'
  ),'hex');
  insert into public.audit_log(organization_id,property_id,actor,action,detail,prev_hash,hash,at)
  values(v_org,p_property_id,v_user::text,'walk_in_booking_created',v_detail,v_prev_hash,v_audit_hash,v_at);

  return jsonb_build_object(
    'reservation_id',v_res_id,'guest_id',v_guest_id,'folio_id',v_folio_id,
    'confirmation_code',v_confirmation,'status',case when p_checkin_now then 'checked_in' else 'confirmed' end,
    'payment_status',case when p_payment_method='cash' then 'paid' else 'unpaid' end,
    'total_amount_minor',v_total,'currency',v_currency,
    'guest_pass',case when p_checkin_now then jsonb_build_object('manual_code',v_code,'expires_at',v_expires) else null end
  );
end;
$function$;


revoke all on function private.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean,text) from public,anon;
grant execute on function private.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean,text) to authenticated;

create or replace function public.create_walkin_booking(
 p_property_id uuid,p_room_id uuid,p_guest_name text,p_guest_phone text,
 p_arrival_date date,p_departure_date date,p_adults smallint,p_children smallint,
 p_discount_amount_minor bigint,p_discount_reason text,p_payment_method text,p_checkin_now boolean,
 p_guest_email text
) returns jsonb
language sql security invoker set search_path = ''
as $$
 select private.create_walkin_booking(
  p_property_id,p_room_id,p_guest_name,p_guest_phone,p_arrival_date,p_departure_date,
  p_adults,p_children,p_discount_amount_minor,p_discount_reason,p_payment_method,p_checkin_now,p_guest_email
 );
$$;
revoke all on function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean,text) from public,anon;
grant execute on function public.create_walkin_booking(uuid,uuid,text,text,date,date,smallint,smallint,bigint,text,text,boolean,text) to authenticated;
