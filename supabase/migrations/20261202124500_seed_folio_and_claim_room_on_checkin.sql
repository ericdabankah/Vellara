-- Harden atomic check-in: claim the assigned room and seed the folio from the saved reservation total.
create or replace function public.checkin_issue_guest_pass(
  p_reservation_id uuid,
  p_issued_by uuid,
  p_token_hash text,
  p_manual_code_hash text,
  p_nonce text,
  p_expires_at timestamptz
)
returns table (
  pass_id uuid,
  expires_at timestamptz,
  issued_at timestamptz,
  confirmation_code text
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_res public.reservations%rowtype;
  v_room_status text;
  v_folio_status text;
  v_folio_rows integer := 0;
  v_pass_id uuid;
  v_issued_at timestamptz;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_manual_code_hash is null or p_manual_code_hash !~ '^[0-9a-f]{64}$'
     or p_nonce is null or p_nonce !~ '^[0-9a-f]{32}$'
     or p_expires_at is null or p_expires_at <= now()
     or p_issued_by is null then
    raise exception 'Invalid guest pass issuance input' using errcode = '22023';
  end if;

  select * into v_res
  from public.reservations
  where id = p_reservation_id
  for update;

  if not found then
    raise exception 'Reservation not found' using errcode = 'P0002';
  end if;

  if v_res.status not in ('confirmed', 'checked_in') then
    raise exception 'Only confirmed reservations can be checked in' using errcode = '55000';
  end if;

  if v_res.room_id is null or v_res.guest_id is null then
    raise exception 'A guest and room assignment are required before check-in' using errcode = '23514';
  end if;

  select status into v_room_status
  from public.rooms
  where id = v_res.room_id
    and organization_id = v_res.organization_id
    and property_id = v_res.property_id
  for update;

  if not found then
    raise exception 'The assigned room is no longer available in this property' using errcode = '23503';
  end if;

  if v_res.status = 'confirmed' and v_room_status <> 'available' then
    raise exception 'The assigned room is not ready for check-in' using errcode = '55000';
  end if;

  if v_res.status = 'checked_in' and v_room_status in ('maintenance', 'out_of_service', 'cleaning') then
    raise exception 'The assigned room is not in a valid occupied state' using errcode = '55000';
  end if;

  if v_res.status = 'confirmed' then
    update public.reservations
    set status = 'checked_in', updated_at = now()
    where id = v_res.id;
  end if;

  update public.rooms
  set status = 'occupied', updated_at = now()
  where id = v_res.room_id;

  insert into public.folios (
    organization_id, property_id, stay_id, currency, status
  ) values (
    v_res.organization_id, v_res.property_id, v_res.id, v_res.currency::text, 'open'
  )
  on conflict (stay_id) do nothing;

  get diagnostics v_folio_rows = row_count;

  if v_folio_rows = 1 and coalesce(v_res.total_amount_minor, 0) > 0 then
    insert into public.folio_items (
      organization_id, property_id, folio_id, label, amount, item_type, metadata
    )
    select
      v_res.organization_id,
      v_res.property_id,
      f.id,
      case
        when v_res.confirmation_code is not null then 'Accommodation · ' || v_res.confirmation_code
        else 'Accommodation'
      end,
      v_res.total_amount_minor::numeric / 100,
      'charge',
      jsonb_build_object('source', 'reservation_total', 'reservation_id', v_res.id);
    from public.folios f
    where f.stay_id = v_res.id;
  end if;

  select status into v_folio_status
  from public.folios
  where stay_id = v_res.id;

  if v_folio_status is distinct from 'open' then
    raise exception 'The existing folio is not open; manager review is required' using errcode = '55000';
  end if;

  update public.pass_tokens
  set revoked_at = now()
  where stay_id = v_res.id
    and used_at is null
    and revoked_at is null;

  insert into public.pass_tokens (
    organization_id, property_id, stay_id, token_hash, manual_code_hash,
    nonce, expires_at, issued_by
  ) values (
    v_res.organization_id, v_res.property_id, v_res.id, p_token_hash,
    p_manual_code_hash, p_nonce, p_expires_at, p_issued_by
  )
  returning id, created_at into v_pass_id, v_issued_at;

  return query
  select v_pass_id, p_expires_at, v_issued_at, v_res.confirmation_code;
end;
$function$;

revoke all on function public.checkin_issue_guest_pass(uuid, uuid, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.checkin_issue_guest_pass(uuid, uuid, text, text, text, timestamptz)
  to service_role;
