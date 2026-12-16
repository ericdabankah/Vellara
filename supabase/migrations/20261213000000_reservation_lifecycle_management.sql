-- Complete the staff-controlled reservation lifecycle.
-- Provider payments and external notifications remain separate integrations.

create or replace function private.manage_reservation_lifecycle(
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
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_role text;
  v_res public.reservations%rowtype;
  v_room_id uuid;
  v_arrival date;
  v_departure date;
  v_adults smallint;
  v_children smallint;
  v_rate bigint;
  v_total bigint;
  v_currency text;
  v_folio_id uuid;
  v_folio_rows integer := 0;
  v_lock_room_id uuid;
  v_prev_hash text;
  v_hash text;
  v_at timestamptz := clock_timestamp();
  v_detail jsonb;
  v_next_status text;
begin
  if v_actor is null then
    raise exception 'Sign in to manage reservations.' using errcode = '28000';
  end if;

  if p_action is null or p_action not in ('approve','reject','cancel','modify','assign_room','no_show') then
    raise exception 'Unsupported reservation action.' using errcode = '22023';
  end if;

  select r.* into v_res
  from public.reservations r
  where r.id = p_reservation_id
  for update;

  if not found then
    raise exception 'Reservation was not found.' using errcode = 'P0002';
  end if;

  select m.role into v_role
  from public.organization_memberships m
  where m.organization_id = v_res.organization_id
    and m.user_id = v_actor
    and m.status = 'active'
  limit 1;

  if v_role is null or v_role not in ('owner','manager','operations') then
    raise exception 'Your workspace role cannot manage reservations.' using errcode = '42501';
  end if;

  if v_role <> 'owner' and not exists (
    select 1
    from public.property_staff_assignments a
    where a.organization_id = v_res.organization_id
      and a.property_id = v_res.property_id
      and a.user_id = v_actor
      and a.revoked_at is null
  ) then
    raise exception 'You are not assigned to this property.' using errcode = '42501';
  end if;

  if v_res.source = 'whatsapp'
    and v_res.status = 'pending'
    and v_res.created_at <= now() - interval '15 minutes'
    and p_action in ('approve','modify','assign_room') then
    raise exception 'This WhatsApp request has expired. It cannot be approved or changed.' using errcode = '23514';
  end if;

  v_room_id := coalesce(p_room_id, v_res.room_id);
  v_arrival := coalesce(p_arrival_date, v_res.arrival_date);
  v_departure := coalesce(p_departure_date, v_res.departure_date);
  v_adults := coalesce(p_adults, v_res.adults);
  v_children := coalesce(p_children, v_res.children);

  if p_action = 'approve' then
    if v_res.status <> 'pending' then
      raise exception 'Only pending reservations can be approved.' using errcode = '23514';
    end if;
    if v_room_id is null then
      raise exception 'Assign a room before approving this reservation.' using errcode = '23514';
    end if;

    update public.reservations
      set status = 'confirmed', room_id = v_room_id
      where id = v_res.id and organization_id = v_res.organization_id;

    if v_res.total_amount_minor is null then
      select coalesce(room.nightly_rate_minor, rt.default_nightly_rate_minor, property.nightly_price_minor)::bigint,
             coalesce(property.currency_override, room.currency, 'GHS')::text
        into v_rate, v_currency
      from public.rooms room
      join public.properties property
        on property.organization_id = room.organization_id and property.id = room.property_id
      left join public.room_types rt
        on rt.organization_id = room.organization_id
       and rt.property_id = room.property_id
       and rt.id = room.room_type_id
      where room.organization_id = v_res.organization_id
        and room.property_id = v_res.property_id
        and room.id = v_room_id;
      if v_rate is null or v_rate <= 0 then
        raise exception 'The assigned room has no valid nightly rate.' using errcode = '23514';
      end if;
      v_total := v_rate * (v_departure - v_arrival);
      update public.reservations
        set total_amount_minor = v_total, currency = v_currency
        where id = v_res.id and organization_id = v_res.organization_id;
    else
      v_total := v_res.total_amount_minor;
      v_currency := v_res.currency::text;
    end if;

    insert into public.folios(organization_id, property_id, stay_id, status, currency)
    values(v_res.organization_id, v_res.property_id, v_res.id, 'open', coalesce(v_currency,'GHS'))
    on conflict (stay_id) do nothing;
    get diagnostics v_folio_rows = row_count;

    select f.id into v_folio_id
    from public.folios f
    where f.organization_id = v_res.organization_id and f.stay_id = v_res.id;

    if v_folio_rows > 0 then
      insert into public.folio_items(organization_id, property_id, folio_id, label, amount, item_type, metadata)
      values(
        v_res.organization_id, v_res.property_id, v_folio_id,
        'Accommodation · ' || coalesce(v_res.confirmation_code, v_res.id::text),
        v_total::numeric / 100, 'charge',
        jsonb_build_object('source','reservation_approval','reservation_id',v_res.id,'total_amount_minor',v_total)
      );
    end if;
    v_next_status := 'confirmed';

  elsif p_action in ('reject','cancel') then
    if v_res.status not in ('pending','confirmed') then
      raise exception 'Only pending or confirmed reservations can be canceled.' using errcode = '23514';
    end if;
    if char_length(btrim(coalesce(p_reason,''))) < 3 or char_length(btrim(p_reason)) > 500 then
      raise exception 'Provide a reason between 3 and 500 characters.' using errcode = '22023';
    end if;
    update public.reservations
      set status = 'canceled'
      where id = v_res.id and organization_id = v_res.organization_id;
    v_next_status := 'canceled';

  elsif p_action = 'assign_room' then
    if v_res.status not in ('pending','confirmed') or p_room_id is null then
      raise exception 'A room can only be assigned to a pending or confirmed reservation.' using errcode = '23514';
    end if;
    select coalesce(room.nightly_rate_minor, rt.default_nightly_rate_minor, property.nightly_price_minor)::bigint,
           coalesce(property.currency_override, room.currency, 'GHS')::text
      into v_rate, v_currency
    from public.rooms room
    join public.properties property
      on property.organization_id = room.organization_id and property.id = room.property_id
    left join public.room_types rt
      on rt.organization_id = room.organization_id
     and rt.property_id = room.property_id
     and rt.id = room.room_type_id
    where room.organization_id = v_res.organization_id
      and room.property_id = v_res.property_id
      and room.id = p_room_id;
    if not found or v_rate is null or v_rate <= 0 then
      raise exception 'The selected room does not have a valid nightly rate.' using errcode = '23514';
    end if;
    v_total := v_rate * (v_departure - v_arrival);
    for v_lock_room_id in
      select distinct candidate.room_id
      from (values (v_res.room_id), (p_room_id)) as candidate(room_id)
      where candidate.room_id is not null
      order by candidate.room_id
    loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_lock_room_id::text, 0));
    end loop;
    update public.reservations
      set room_id = p_room_id,
          total_amount_minor = v_total,
          currency = v_currency
      where id = v_res.id and organization_id = v_res.organization_id;
    if v_res.status = 'confirmed' and v_total is distinct from v_res.total_amount_minor then
      select f.id into v_folio_id from public.folios f
      where f.organization_id = v_res.organization_id and f.stay_id = v_res.id;
      if v_folio_id is not null then
        insert into public.folio_items(organization_id, property_id, folio_id, label, amount, item_type, metadata)
        values(v_res.organization_id, v_res.property_id, v_folio_id,
          'Room reassignment · ' || coalesce(v_res.confirmation_code, v_res.id::text),
          (v_total - coalesce(v_res.total_amount_minor,0))::numeric / 100,
          'adjustment',
          jsonb_build_object('source','reservation_room_reassignment','reservation_id',v_res.id,
            'previous_total_minor',v_res.total_amount_minor,'new_total_minor',v_total));
      end if;
    end if;
    v_next_status := v_res.status;

  elsif p_action = 'modify' then
    if v_res.status not in ('pending','confirmed') then
      raise exception 'Only pending or confirmed reservations can be modified.' using errcode = '23514';
    end if;
    if v_arrival < current_date or v_departure <= v_arrival
      or v_adults not between 1 and 30 or v_children not between 0 and 30 then
      raise exception 'Check the new dates and guest counts.' using errcode = '22023';
    end if;
    if p_arrival_date is null and p_departure_date is null
      and p_adults is null and p_children is null and p_room_id is null then
      raise exception 'Provide at least one reservation change.' using errcode = '22023';
    end if;

    if v_room_id is not null then
      select coalesce(room.nightly_rate_minor, rt.default_nightly_rate_minor, property.nightly_price_minor)::bigint,
             coalesce(property.currency_override, room.currency, 'GHS')::text
        into v_rate, v_currency
      from public.rooms room
      join public.properties property
        on property.organization_id = room.organization_id and property.id = room.property_id
      left join public.room_types rt
        on rt.organization_id = room.organization_id
       and rt.property_id = room.property_id
       and rt.id = room.room_type_id
      where room.organization_id = v_res.organization_id
        and room.property_id = v_res.property_id
        and room.id = v_room_id;
      if not found then
        raise exception 'The selected room does not belong to this property.' using errcode = '23503';
      end if;
      if v_rate is null or v_rate <= 0 then
        raise exception 'The selected room does not have a valid nightly rate.' using errcode = '23514';
      end if;
      v_total := v_rate * (v_departure - v_arrival);
    else
      v_total := v_res.total_amount_minor;
      v_currency := v_res.currency::text;
    end if;

    for v_lock_room_id in
      select distinct candidate.room_id
      from (values (v_res.room_id), (v_room_id)) as candidate(room_id)
      where candidate.room_id is not null
      order by candidate.room_id
    loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_lock_room_id::text, 0));
    end loop;
    update public.reservations
      set room_id = v_room_id,
          arrival_date = v_arrival,
          departure_date = v_departure,
          adults = v_adults,
          children = v_children,
          total_amount_minor = v_total,
          currency = coalesce(v_currency, v_res.currency::text)
      where id = v_res.id and organization_id = v_res.organization_id;
    if v_res.status = 'confirmed' and v_total is distinct from v_res.total_amount_minor then
      select f.id into v_folio_id from public.folios f
      where f.organization_id = v_res.organization_id and f.stay_id = v_res.id;
      if v_folio_id is not null then
        insert into public.folio_items(organization_id, property_id, folio_id, label, amount, item_type, metadata)
        values(v_res.organization_id, v_res.property_id, v_folio_id,
          'Stay modification · ' || coalesce(v_res.confirmation_code, v_res.id::text),
          (v_total - coalesce(v_res.total_amount_minor,0))::numeric / 100,
          'adjustment',
          jsonb_build_object('source','reservation_modification','reservation_id',v_res.id,
            'previous_total_minor',v_res.total_amount_minor,'new_total_minor',v_total,
            'previous_arrival_date',v_res.arrival_date,'new_arrival_date',v_arrival,
            'previous_departure_date',v_res.departure_date,'new_departure_date',v_departure));
      end if;
    end if;
    v_next_status := v_res.status;

  elsif p_action = 'no_show' then
    if v_res.status <> 'confirmed' or v_res.arrival_date >= current_date then
      raise exception 'A confirmed reservation can be marked no-show only after its arrival date.' using errcode = '23514';
    end if;
    update public.reservations
      set status = 'no_show'
      where id = v_res.id and organization_id = v_res.organization_id;
    v_next_status := 'no_show';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_res.property_id::text || ':audit', 2)
  );
  select a.hash into v_prev_hash
  from public.audit_log a
  where a.organization_id = v_res.organization_id and a.property_id = v_res.property_id
  order by a.id desc
  limit 1;

  v_detail := jsonb_build_object(
    'reservation_id', v_res.id,
    'confirmation_code', v_res.confirmation_code,
    'action', p_action,
    'previous_status', v_res.status,
    'new_status', v_next_status,
    'reason', case when p_action in ('reject','cancel') then btrim(p_reason) else null end,
    'room_id', v_room_id,
    'arrival_date', v_arrival,
    'departure_date', v_departure,
    'adults', v_adults,
    'children', v_children
  );
  v_hash := encode(extensions.digest(
    coalesce(v_prev_hash,'') || '|' || v_res.organization_id::text || '|' ||
    v_res.property_id::text || '|' || v_actor::text || '|reservation_' ||
    p_action || '|' || v_detail::text || '|' || v_at::text,
    'sha256'
  ), 'hex');

  insert into public.audit_log(organization_id, property_id, actor, action, detail, prev_hash, hash, at)
  values(v_res.organization_id, v_res.property_id, v_actor::text, 'reservation_' || p_action, v_detail, v_prev_hash, v_hash, v_at);

  return jsonb_build_object(
    'reservation_id', v_res.id,
    'confirmation_code', v_res.confirmation_code,
    'status', v_next_status,
    'room_id', v_room_id,
    'arrival_date', v_arrival,
    'departure_date', v_departure,
    'total_amount_minor', coalesce(v_total, v_res.total_amount_minor),
    'currency', coalesce(v_currency, v_res.currency::text),
    'folio_id', v_folio_id
  );
end;
$function$;

revoke all on function private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)
  from public, anon, authenticated;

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
security definer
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
