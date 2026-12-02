-- Paystack settlement and atomic hotel checkout completion.
create or replace function public.apply_paystack_payment(
  p_reference text,p_amount_minor bigint,p_currency text,p_transaction_id text,p_channel text,p_paid_at timestamptz
)
returns boolean language plpgsql security invoker set search_path = ''
as $function$
declare v_payment public.payments%rowtype; v_currency text;
begin
  if p_reference is null or p_reference !~ '^[A-Za-z0-9.=\-]{8,100}$'
     or p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'GHS'
     or p_transaction_id is null or length(p_transaction_id) > 40 then
    raise exception 'Invalid verified Paystack payment details' using errcode = '22023';
  end if;
  select p.* into v_payment
  from public.payments p
  where p.provider_ref = p_reference and p.provider = 'paystack'
  for update;
  if not found then raise exception 'Paystack payment reference not found' using errcode = 'P0002'; end if;
  select f.currency into v_currency from public.folios f where f.id = v_payment.folio_id;
  if v_currency <> p_currency or round(v_payment.amount * 100)::bigint <> p_amount_minor then
    raise exception 'Verified Paystack amount or currency does not match the folio payment' using errcode = '22023';
  end if;
  if v_payment.status = 'refunded' then raise exception 'A refunded payment cannot be settled again' using errcode = '55000'; end if;
  if v_payment.status <> 'paid' then
    update public.payments set status='paid',
      metadata=metadata || jsonb_build_object('paystack_transaction_id',p_transaction_id,'paystack_channel',coalesce(p_channel,'unknown'),'paid_at',coalesce(p_paid_at,now())::text,'verified_by','paystack_server_verification'),
      updated_at=now()
    where id=v_payment.id;
  end if;
  return true;
end;
$function$;
revoke all on function public.apply_paystack_payment(text,bigint,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.apply_paystack_payment(text,bigint,text,text,text,timestamptz) to service_role;

create or replace function public.checkout_finalize_stay(
  p_stay_id uuid,p_idempotency_key text,p_key_returned boolean,p_room_checked boolean,p_link_token_hash text,p_link_expires_at timestamptz
)
returns table(receipt_id uuid,receipt_no text,seal_hash text,issued_at timestamptz,snapshot jsonb)
language plpgsql security invoker set search_path = ''
as $function$
declare
  v_res public.reservations%rowtype; v_folio public.folios%rowtype; v_room public.rooms%rowtype;
  v_receipt public.receipts%rowtype; v_total numeric(12,2); v_paid numeric(12,2);
  v_due numeric(12,2); v_snapshot jsonb; v_receipt_no text; v_seal text;
begin
  if p_stay_id is null or p_idempotency_key is null or length(p_idempotency_key)<8 or length(p_idempotency_key)>160
     or p_key_returned is distinct from true or p_room_checked is distinct from true
     or p_link_token_hash is null or p_link_token_hash !~ '^[0-9a-f]{64}$'
     or p_link_expires_at is null or p_link_expires_at<=now() then
    raise exception 'Checkout handback details are incomplete or invalid' using errcode='22023';
  end if;
  select * into v_res from public.reservations where id=p_stay_id for update;
  if not found then raise exception 'Stay not found' using errcode='P0002'; end if;
  if v_res.status='checked_out' then
    select * into v_receipt from public.receipts where stay_id=v_res.id;
    if not found then raise exception 'Stay is checked out but its immutable receipt is missing; contact support' using errcode='55000'; end if;
    insert into public.receipt_links(organization_id,property_id,receipt_id,channel,token_hash,expires_at)
      values(v_receipt.organization_id,v_receipt.property_id,v_receipt.id,'qr',p_link_token_hash,p_link_expires_at);
    return query select v_receipt.id,v_receipt.receipt_no,v_receipt.seal_hash,v_receipt.issued_at,v_receipt.snapshot;
    return;
  end if;
  if v_res.status<>'checked_in' then raise exception 'Only a checked-in stay can be checked out' using errcode='55000'; end if;
  if exists(select 1 from public.checkout_manager_reviews r where r.stay_id=v_res.id and r.status='pending') then
    raise exception 'A damage or missing-item review is still pending' using errcode='55000';
  end if;
  select * into v_folio from public.folios where stay_id=v_res.id for update;
  if not found or v_folio.status<>'open' then raise exception 'The stay does not have an open folio' using errcode='55000'; end if;
  select * into v_room from public.rooms where id=v_res.room_id and organization_id=v_res.organization_id and property_id=v_res.property_id for update;
  if not found or v_room.status<>'occupied' then raise exception 'The assigned room is not in the expected occupied state' using errcode='55000'; end if;
  select coalesce(sum(case when item_type='discount' then -abs(amount) else amount end),0)::numeric(12,2)
    into v_total from public.folio_items where folio_id=v_folio.id;
  select (v_folio.deposit_held+coalesce(sum(amount),0))::numeric(12,2)
    into v_paid from public.payments where folio_id=v_folio.id and status='paid';
  v_due:=v_total-v_paid;
  if v_due>0.005 then raise exception 'The folio still has an unpaid balance of % GHS',v_due using errcode='55000'; end if;
  if v_due < -0.005 then raise exception 'The folio is overpaid; resolve the credit before checkout' using errcode='55000'; end if;

  select jsonb_build_object(
    'guest',jsonb_build_object('name',g.full_name),
    'property',jsonb_build_object('name',pr.name),
    'room',jsonb_build_object('name','Room '||rm.room_number,'type',rm.room_type),
    'check_in',v_res.arrival_date::text,'check_out',v_res.departure_date::text,'currency',v_folio.currency,
    'items',coalesce((select jsonb_agg(jsonb_build_object('label',fi.label,'amount',case when fi.item_type='discount' then -abs(fi.amount) else fi.amount end,'item_type',fi.item_type) order by fi.created_at,fi.id) from public.folio_items fi where fi.folio_id=v_folio.id),'[]'::jsonb),
    'deposit_held',v_folio.deposit_held,
    'payments',coalesce((select jsonb_agg(jsonb_build_object('amount',p.amount,'method',p.method,'provider',p.provider,'provider_ref',p.provider_ref,'paid_at',p.metadata->>'paid_at') order by p.created_at,p.id) from public.payments p where p.folio_id=v_folio.id and p.status='paid'),'[]'::jsonb),
    'payment_method',coalesce((select string_agg(distinct case p.method when 'momo' then 'Mobile Money' when 'card' then 'Card' else 'Desk' end,', ') from public.payments p where p.folio_id=v_folio.id and p.status='paid'),case when v_folio.deposit_held>0 then 'Deposit / prepayment' else 'No payment required' end),
    'total_paid',v_total,'status','paid','completed',true
  ) into v_snapshot
  from public.guests g
  join public.properties pr on pr.id=v_res.property_id and pr.organization_id=v_res.organization_id
  join public.rooms rm on rm.id=v_res.room_id and rm.property_id=v_res.property_id
  where g.id=v_res.guest_id and g.organization_id=v_res.organization_id;
  if v_snapshot is null then raise exception 'Guest, room or property details are incomplete; resolve the stay record before checkout' using errcode='55000'; end if;
  v_receipt_no:='VLR-'||upper(substr(encode(extensions.gen_random_bytes(6),'hex'),1,12));
  v_seal:=encode(extensions.digest(convert_to(v_snapshot::text||':'||v_receipt_no||':'||clock_timestamp()::text,'UTF8'),'sha256'),'hex');
  insert into public.receipts(organization_id,property_id,stay_id,receipt_no,snapshot,seal_hash,idempotency_key)
    values(v_res.organization_id,v_res.property_id,v_res.id,v_receipt_no,v_snapshot,v_seal,p_idempotency_key)
    returning * into v_receipt;
  insert into public.receipt_links(organization_id,property_id,receipt_id,channel,token_hash,expires_at)
    values(v_res.organization_id,v_res.property_id,v_receipt.id,'qr',p_link_token_hash,p_link_expires_at);
  update public.folios set status='closed',updated_at=now() where id=v_folio.id;
  update public.rooms set status='cleaning',updated_at=now() where id=v_room.id;
  update public.reservations set status='checked_out',updated_at=now() where id=v_res.id;
  return query select v_receipt.id,v_receipt.receipt_no,v_receipt.seal_hash,v_receipt.issued_at,v_receipt.snapshot;
end;
$function$;
revoke all on function public.checkout_finalize_stay(uuid,text,boolean,boolean,text,timestamptz) from public,anon,authenticated;
grant execute on function public.checkout_finalize_stay(uuid,text,boolean,boolean,text,timestamptz) to service_role;
