-- Atomically check a confirmed reservation in, open its folio, and issue the guest pass.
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
  v_folio_status text;
  v_pass_id uuid;
  v_issued_at timestamptz;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$'
     or p_manual_code_hash !~ '^[0-9a-f]{64}$'
     or p_nonce !~ '^[0-9a-f]{32}$'
     or p_expires_at <= now()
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

  if v_res.status = 'confirmed' then
    update public.reservations
    set status = 'checked_in', updated_at = now()
    where id = v_res.id;
  end if;

  insert into public.folios (
    organization_id, property_id, stay_id, currency, status
  ) values (
    v_res.organization_id, v_res.property_id, v_res.id, v_res.currency::text, 'open'
  )
  on conflict (stay_id) do nothing;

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
