-- Reservation payment ledger and verified Paystack fulfilment.
-- Repository feature migration only. Never apply to production without release approval.

-- The signed webhook uses service_role only to call the two public RPC wrappers below.
-- Schema USAGE does not grant direct table access or access to other private functions.
grant usage on schema private to service_role;


create table public.reservation_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  property_id uuid not null,
  reservation_id uuid not null,
  provider text not null default 'paystack' check (provider = 'paystack'),
  provider_reference text not null unique check (
    char_length(provider_reference) between 8 and 100
    and provider_reference !~ '[^A-Za-z0-9.=-]'
  ),
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  property_timezone text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  select coalesce(property.timezone_override,profile.timezone,'Africa/Accra')
  into property_timezone
  from public.properties property
  left join public.business_profiles profile on profile.organization_id=property.organization_id
  where property.id=p_property_id and property.organization_id=p_organization_id;
  if property_timezone is null then
    raise exception 'Property timezone could not be resolved' using errcode = '23503';
  end if;
  if current_reservation.arrival_date <= (pg_catalog.now() at time zone property_timezone)::date then
    raise exception 'Payment cannot be requested after the reservation stay has started' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or pg_catalog.length(p_transaction_id) not between 1 and 80
     or p_transaction_id !~ '^[0-9]+
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,
        provider_channel=nullif(p_event_payload ->> 'channel',''),
        paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      provider_channel=nullif(p_event_payload ->> 'channel',''),
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


  ),
  provider_transaction_id text,
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


  ),
  provider_transaction_id text,
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


  ),
  provider_transaction_id text,
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  property_timezone text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  select coalesce(property.timezone_override,profile.timezone,'Africa/Accra')
  into property_timezone
  from public.properties property
  left join public.business_profiles profile on profile.organization_id=property.organization_id
  where property.id=p_property_id and property.organization_id=p_organization_id;
  if property_timezone is null then
    raise exception 'Property timezone could not be resolved' using errcode = '23503';
  end if;
  if current_reservation.arrival_date <= (pg_catalog.now() at time zone property_timezone)::date then
    raise exception 'Payment cannot be requested after the reservation stay has started' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or pg_catalog.length(p_transaction_id) not between 1 and 80
     or p_transaction_id !~ '^[0-9]+
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,
        provider_channel=nullif(p_event_payload ->> 'channel',''),
        paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      provider_channel=nullif(p_event_payload ->> 'channel',''),
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


  ),
  provider_transaction_id text,
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;


  ),
  provider_transaction_id text,
  status text not null default 'initializing'
    check (status in ('initializing','pending','success','failed','abandoned','initialization_failed','review_required','refunded','reversed')),
  fulfillment_status text not null default 'awaiting_payment'
    check (fulfillment_status in ('awaiting_payment','applied','review_required','not_applicable')),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  authorization_url text,
  access_code text,
  provider_status text,
  provider_channel text,
  paid_at timestamptz,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_payments_org_reservation_fk
    foreign key (organization_id,reservation_id)
    references public.reservations(organization_id,id) on delete cascade,
  constraint reservation_payments_org_property_fk
    foreign key (organization_id,property_id)
    references public.properties(organization_id,id) on delete cascade
);

create unique index reservation_payments_provider_transaction_uidx
  on public.reservation_payments(provider,provider_transaction_id)
  where provider_transaction_id is not null;
create index reservation_payments_reservation_created_idx
  on public.reservation_payments(organization_id,reservation_id,created_at desc);
create index reservation_payments_property_created_idx
  on public.reservation_payments(organization_id,property_id,created_at desc);

alter table public.reservation_payments enable row level security;
revoke all on table public.reservation_payments from public,anon,authenticated,service_role;
grant select on table public.reservation_payments to authenticated;

create policy reservation_payments_property_read
on public.reservation_payments
for select to authenticated
using (
  private.has_property_role(
    organization_id,property_id,array['owner','manager','operations','verification']::text[]
  )
);

create table public.reservation_payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'paystack'),
  event_key text not null check (char_length(event_key) between 1 and 180),
  event_type text not null check (char_length(event_type) between 2 and 100),
  provider_reference text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  unique(provider,event_key)
);

alter table public.reservation_payment_provider_events enable row level security;
revoke all on table public.reservation_payment_provider_events from public,anon,authenticated,service_role;

create unique index reservations_confirmation_code_org_uidx
  on public.reservations(organization_id,confirmation_code)
  where confirmation_code is not null;

-- Owners, managers and operations staff set the trusted amount before payment.
create or replace function public.owner_desk_set_reservation_quote(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_amount_minor bigint,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  updated_reservation public.reservations;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot set a reservation quote for this property' using errcode = '42501';
  end if;
  if p_amount_minor is null or p_amount_minor < 1 or p_amount_minor > 999999999999 then
    raise exception 'Quote amount must be a positive amount in minor currency units' using errcode = '22023';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'amount_minor',p_amount_minor,'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'Assign a room and move the reservation to pending before setting a payment quote' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id
      and payment.reservation_id=p_reservation_id
      and payment.status in ('initializing','pending','success','review_required')
  ) then
    raise exception 'A payment attempt already exists; the quote cannot be changed' using errcode = '23514';
  end if;

  update public.reservations
  set total_amount_minor=p_amount_minor
  where id=p_reservation_id and organization_id=p_organization_id
  returning * into updated_reservation;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.quote_set','reservation',p_reservation_id,
    'Reservation payment quote set',
    pg_catalog.jsonb_build_object('amount_minor',p_amount_minor,'currency',updated_reservation.currency)
  );
  response := pg_catalog.jsonb_build_object(
    'reservation',pg_catalog.jsonb_build_object(
      'id',updated_reservation.id,'total_amount_minor',updated_reservation.total_amount_minor,
      'currency',updated_reservation.currency,'updated_at',updated_reservation.updated_at
    )
  );
  return private.finish_owner_desk_command(
    p_organization_id,'reservation.quote:' || p_reservation_id::text,p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamptz)
  to authenticated;

-- Prepare an attempt from trusted reservation and guest records, never browser-supplied amounts.
create or replace function public.owner_desk_prepare_reservation_payment(
  p_organization_id uuid,
  p_property_id uuid,
  p_reservation_id uuid,
  p_idempotency_key text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  current_reservation public.reservations;
  guest_email text;
  existing_payment public.reservation_payments;
  created_payment public.reservation_payments;
  cached_response jsonb;
  response jsonb;
begin
  if actor_id is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot initiate a reservation payment for this property' using errcode = '42501';
  end if;

  cached_response := private.begin_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,p_idempotency_key,
    pg_catalog.jsonb_build_object(
      'property_id',p_property_id,'reservation_id',p_reservation_id,
      'expected_updated_at',p_expected_updated_at
    )
  );
  if cached_response is not null then return cached_response; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_reservation_id::text,17));
  select * into current_reservation
  from public.reservations
  where id=p_reservation_id and organization_id=p_organization_id and property_id=p_property_id
  for update;
  if not found then raise exception 'Reservation was not found' using errcode = 'P0002'; end if;
  if current_reservation.updated_at is distinct from p_expected_updated_at then
    raise exception 'Reservation changed since it was loaded; refresh and retry' using errcode = '40001';
  end if;
  if current_reservation.status <> 'pending' or current_reservation.room_id is null then
    raise exception 'A pending reservation with an assigned room is required' using errcode = '23514';
  end if;
  if current_reservation.total_amount_minor is null or current_reservation.total_amount_minor < 1 then
    raise exception 'Set a valid reservation quote before requesting payment' using errcode = '23514';
  end if;
  select guest.email into guest_email
  from public.guests guest
  where guest.organization_id=p_organization_id and guest.id=current_reservation.guest_id;
  if guest_email is null or pg_catalog.length(pg_catalog.btrim(guest_email)) < 3 then
    raise exception 'A valid guest email address is required for Paystack checkout' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reservation_payments payment
    where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
      and payment.status in ('success','review_required')
  ) then
    raise exception 'This reservation already has a successful payment' using errcode = '23514';
  end if;

  select * into existing_payment
  from public.reservation_payments payment
  where payment.organization_id=p_organization_id and payment.reservation_id=p_reservation_id
    and payment.status in ('initializing','pending')
  order by payment.created_at desc
  limit 1
  for update;
  if found then
    -- Never create a second live checkout merely because time passed. Paystack links
    -- may remain payable; a new attempt requires a separately verified resolution.
    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',existing_payment.id,'reference',existing_payment.provider_reference,
        'amount_minor',existing_payment.amount_minor,'currency',existing_payment.currency,
        'email',existing_payment.customer_email,'status',existing_payment.status,
        'authorization_url',existing_payment.authorization_url,'access_code',existing_payment.access_code
      )
    );
  else
    insert into public.reservation_payments(
      organization_id,property_id,reservation_id,provider,provider_reference,
      status,amount_minor,currency,customer_email,created_by
    )
    values(
      p_organization_id,p_property_id,p_reservation_id,'paystack',
      'vrl-' || pg_catalog.replace(gen_random_uuid()::text,'-',''),
      'initializing',current_reservation.total_amount_minor,current_reservation.currency,
      pg_catalog.lower(pg_catalog.btrim(guest_email)),actor_id
    )
    returning * into created_payment;

    response := pg_catalog.jsonb_build_object(
      'payment',pg_catalog.jsonb_build_object(
        'id',created_payment.id,'reference',created_payment.provider_reference,
        'amount_minor',created_payment.amount_minor,'currency',created_payment.currency,
        'email',created_payment.customer_email,'status',created_payment.status,
        'authorization_url',null,'access_code',null
      )
    );
  end if;

  return private.finish_owner_desk_command(
    p_organization_id,'reservation.payment.initialize:' || p_reservation_id::text,
    p_idempotency_key,response
  );
end;
$function$;

revoke all on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamptz)
  to authenticated;

create or replace function public.owner_desk_finalize_reservation_payment_initialization(
  p_organization_id uuid,
  p_property_id uuid,
  p_payment_id uuid,
  p_provider_reference text,
  p_authorization_url text,
  p_access_code text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  updated_payment public.reservation_payments;
begin
  if auth.uid() is null or not private.has_property_role(
    p_organization_id,p_property_id,array['owner','manager','operations']::text[]
  ) then
    raise exception 'You cannot finalize this reservation payment' using errcode = '42501';
  end if;
  if p_authorization_url is null or p_authorization_url !~ '^https://checkout\.paystack\.com/'
     or p_access_code is null or pg_catalog.length(p_access_code) not between 4 and 160 then
    raise exception 'Paystack initialization response is invalid' using errcode = '22023';
  end if;
  select * into current_payment
  from public.reservation_payments
  where id=p_payment_id and organization_id=p_organization_id
    and property_id=p_property_id and provider_reference=p_provider_reference
  for update;
  if not found then raise exception 'Payment attempt was not found' using errcode = 'P0002'; end if;
  if current_payment.status='pending'
     and current_payment.authorization_url=p_authorization_url
     and current_payment.access_code=p_access_code then
    return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
      'id',current_payment.id,'status',current_payment.status,
      'authorization_url',current_payment.authorization_url,'access_code',current_payment.access_code
    ));
  end if;
  if current_payment.status <> 'initializing' then
    raise exception 'Payment attempt is no longer initializing' using errcode = '23514';
  end if;

  update public.reservation_payments
  set status='pending',authorization_url=p_authorization_url,access_code=p_access_code,updated_at=pg_catalog.now()
  where id=p_payment_id and organization_id=p_organization_id
  returning * into updated_payment;

  perform private.append_owner_desk_activity_event(
    p_organization_id,p_property_id,'reservation.payment_checkout_created','reservation',
    updated_payment.reservation_id,'Paystack checkout link created',
    pg_catalog.jsonb_build_object('payment_id',updated_payment.id,'reference',updated_payment.provider_reference,
      'amount_minor',updated_payment.amount_minor,'currency',updated_payment.currency)
  );
  return pg_catalog.jsonb_build_object('payment',pg_catalog.jsonb_build_object(
    'id',updated_payment.id,'status',updated_payment.status,
    'authorization_url',updated_payment.authorization_url,'access_code',updated_payment.access_code
  ));
end;
$function$;

revoke all on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)
  to authenticated;

-- Private server-to-server lookup for a signed Paystack webhook.
create or replace function private.get_paystack_reservation_payment_context(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'id',payment.id,'organization_id',payment.organization_id,'property_id',payment.property_id,
    'reservation_id',payment.reservation_id,'reference',payment.provider_reference,
    'amount_minor',payment.amount_minor,'currency',payment.currency,'status',payment.status
  ) into result
  from public.reservation_payments payment
  where payment.provider='paystack' and payment.provider_reference=p_reference;
  return result;
end;
$function$;
revoke all on function private.get_paystack_reservation_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function private.get_paystack_reservation_payment_context(text) to service_role;

create or replace function public.owner_desk_paystack_payment_context(p_reference text)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.get_paystack_reservation_payment_context(p_reference);
$function$;
revoke all on function public.owner_desk_paystack_payment_context(text) from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_paystack_payment_context(text) to service_role;

-- Provider webhooks have no auth.uid(). This separate audit writer is not callable by
-- browser roles and records a null human actor rather than impersonating an owner.
create or replace function private.append_verified_payment_activity_event(
  p_organization_id uuid,
  p_property_id uuid,
  p_event_type text,
  p_reservation_id uuid,
  p_summary text,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare event_id uuid;
begin
  if p_organization_id is null or p_property_id is null or p_reservation_id is null
     or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 100
     or p_summary is null or pg_catalog.length(p_summary) not between 1 and 500
     or p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'Verified payment activity event is invalid' using errcode = '22023';
  end if;
  insert into public.activity_events(
    organization_id,actor_user_id,event_type,entity_type,entity_id,summary,metadata
  )
  values(
    p_organization_id,null,p_event_type,'reservation',p_reservation_id,p_summary,p_metadata
  )
  returning id into event_id;
  return event_id;
end;
$function$;
revoke all on function private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)
  from public,anon,authenticated,service_role;

-- Persist only provider-verified transaction facts. This function is callable only by the
-- server's service-role webhook path after raw-body signature and Verify Transaction checks.
create or replace function private.apply_verified_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_payment public.reservation_payments;
  current_reservation public.reservations;
  event_id uuid;
  applied boolean := false;
  mismatch boolean := false;
  response jsonb;
  generated_code text;
begin
  if p_event_key is null or pg_catalog.length(p_event_key) not between 1 and 180
     or p_reference is null or p_transaction_id is null
     or p_amount_minor is null or p_amount_minor < 1
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_event_payload is null or pg_catalog.jsonb_typeof(p_event_payload) <> 'object' then
    raise exception 'Verified Paystack event fields are invalid' using errcode = '22023';
  end if;

  insert into public.reservation_payment_provider_events(
    provider,event_key,event_type,provider_reference,payload
  )
  values('paystack',p_event_key,'charge.success',p_reference,p_event_payload)
  on conflict(provider,event_key) do nothing
  returning id into event_id;
  if event_id is null then
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  select * into current_payment
  from public.reservation_payments
  where provider='paystack' and provider_reference=p_reference
  for update;
  if not found then
    update public.reservation_payment_provider_events
    set processing_status='ignored',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('ignored',true,'reason','unknown_reference');
  end if;

  mismatch := current_payment.amount_minor <> p_amount_minor
    or current_payment.currency <> p_currency;
  if mismatch then
    update public.reservation_payments
    set status='review_required',provider_status='success',
        provider_transaction_id=p_transaction_id,paid_at=coalesce(p_paid_at,pg_catalog.now()),
        verified_at=pg_catalog.now(),fulfillment_status='review_required',
        metadata=metadata || pg_catalog.jsonb_build_object('verification_mismatch',true),
        updated_at=pg_catalog.now()
    where id=current_payment.id and organization_id=current_payment.organization_id;
    perform private.append_verified_payment_activity_event(
      current_payment.organization_id,current_payment.property_id,'reservation.payment_review_required',
      current_payment.reservation_id,'Verified Paystack payment does not match the stored quote',
      pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
        'expected_amount_minor',current_payment.amount_minor,'received_amount_minor',p_amount_minor,
        'expected_currency',current_payment.currency,'received_currency',p_currency)
    );
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('processed',true,'review_required',true);
  end if;

  if current_payment.status='success' then
    update public.reservation_payment_provider_events
    set processing_status='processed',processed_at=pg_catalog.now()
    where id=event_id;
    return pg_catalog.jsonb_build_object('duplicate',true,'processed',true);
  end if;

  update public.reservation_payments
  set status='success',provider_status='success',provider_transaction_id=p_transaction_id,
      paid_at=coalesce(p_paid_at,pg_catalog.now()),verified_at=pg_catalog.now(),
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  select * into current_reservation
  from public.reservations
  where id=current_payment.reservation_id and organization_id=current_payment.organization_id
  for update;

  if found and current_reservation.status='pending'
     and current_reservation.room_id is not null
     and current_reservation.total_amount_minor=current_payment.amount_minor
     and current_reservation.currency=current_payment.currency then
    generated_code := coalesce(
      current_reservation.confirmation_code,
      pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text,'-',''),1,12))
    );
    begin
      update public.reservations
      set status='confirmed',confirmation_code=generated_code
      where id=current_reservation.id and organization_id=current_reservation.organization_id
        and status='pending' and room_id is not null;
      applied := found;
    exception when sqlstate '23P01' or sqlstate '23514' then
      applied := false;
    end;
  end if;

  update public.reservation_payments
  set fulfillment_status=case when applied then 'applied' else 'review_required' end,
      updated_at=pg_catalog.now()
  where id=current_payment.id and organization_id=current_payment.organization_id;

  perform private.append_verified_payment_activity_event(
    current_payment.organization_id,current_payment.property_id,
    case when applied then 'reservation.payment_verified' else 'reservation.payment_review_required' end,
    current_payment.reservation_id,
    case when applied then 'Paystack payment verified and reservation confirmed'
      else 'Paystack payment verified; reservation requires owner review' end,
    pg_catalog.jsonb_build_object('payment_id',current_payment.id,'reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,'reservation_confirmed',applied)
  );

  update public.reservation_payment_provider_events
  set processing_status='processed',processed_at=pg_catalog.now()
  where id=event_id;

  response := pg_catalog.jsonb_build_object(
    'processed',true,'payment_id',current_payment.id,
    'reservation_confirmed',applied,'review_required',not applied
  );
  return response;
end;
$function$;
revoke all on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

create or replace function public.owner_desk_apply_paystack_reservation_payment(
  p_event_key text,
  p_reference text,
  p_transaction_id text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_event_payload jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.apply_verified_paystack_reservation_payment(
    p_event_key,p_reference,p_transaction_id,p_amount_minor,p_currency,p_paid_at,p_event_payload
  );
$function$;
revoke all on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamptz,jsonb)
  to service_role;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='reservation_payments'
     ) then
    alter publication supabase_realtime add table public.reservation_payments;
  end if;
end;
$publication$;

