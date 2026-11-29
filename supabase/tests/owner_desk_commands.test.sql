begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select ok(
  to_regclass('private.owner_desk_command_idempotency') is not null,
  'private idempotency table exists'
);
select ok(
  exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'private.owner_desk_command_idempotency'::regclass
      and contype = 'p'
  ),
  'idempotency table has a composite primary key'
);
select ok(
  not has_table_privilege('anon', 'private.owner_desk_command_idempotency', 'SELECT')
  and not has_table_privilege('authenticated', 'private.owner_desk_command_idempotency', 'SELECT')
  and not has_table_privilege('service_role', 'private.owner_desk_command_idempotency', 'SELECT'),
  'browser and service roles cannot directly read idempotency records'
);
select ok(
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.activity_events'::regclass),
  'activity events remain protected by RLS'
);

select ok(
  (select prosecdef from pg_catalog.pg_proc where oid = 'private.begin_owner_desk_command(uuid,text,text,jsonb)'::regprocedure)
  and (select prosecdef from pg_catalog.pg_proc where oid = 'private.finish_owner_desk_command(uuid,text,text,jsonb)'::regprocedure)
  and (select prosecdef from pg_catalog.pg_proc where oid = 'private.append_owner_desk_activity_event(uuid,uuid,text,text,uuid,text,jsonb)'::regprocedure)
  and (select coalesce(proconfig, '{}'::text[]) @> array['search_path=""']::text[] from pg_catalog.pg_proc where oid = 'private.begin_owner_desk_command(uuid,text,text,jsonb)'::regprocedure)
  and (select coalesce(proconfig, '{}'::text[]) @> array['search_path=""']::text[] from pg_catalog.pg_proc where oid = 'private.finish_owner_desk_command(uuid,text,text,jsonb)'::regprocedure)
  and (select coalesce(proconfig, '{}'::text[]) @> array['search_path=""']::text[] from pg_catalog.pg_proc where oid = 'private.append_owner_desk_activity_event(uuid,uuid,text,text,uuid,text,jsonb)'::regprocedure),
  'private helpers are SECURITY DEFINER with fixed empty search_path'
);

select ok(
  has_function_privilege('authenticated', 'private.begin_owner_desk_command(uuid,text,text,jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.finish_owner_desk_command(uuid,text,text,jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.append_owner_desk_activity_event(uuid,uuid,text,text,uuid,text,jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.begin_owner_desk_command(uuid,text,text,jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.finish_owner_desk_command(uuid,text,text,jsonb)', 'EXECUTE'),
  'only authenticated callers can execute private helpers used by public command RPCs'
);

with command_functions(signature) as (
  values
    ('public.owner_desk_create_guest(uuid,text,jsonb)'),
    ('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_update_business_profile(uuid,text,jsonb)'),
    ('public.owner_desk_create_room(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_room_status(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_reservation(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamp with time zone)'),
    ('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'),
    ('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'),
    ('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)')
)
select ok(
  to_regprocedure(signature) is not null,
  'command RPC exists: ' || signature
) from command_functions;

with command_functions(signature) as (
  values
    ('public.owner_desk_create_guest(uuid,text,jsonb)'),
    ('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_update_business_profile(uuid,text,jsonb)'),
    ('public.owner_desk_create_room(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_room_status(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_reservation(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamp with time zone)'),
    ('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'),
    ('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'),
    ('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)')
)
select ok(
  not (select prosecdef from pg_catalog.pg_proc where oid = to_regprocedure(signature))
  and (select coalesce(proconfig, '{}'::text[]) @> array['search_path=""']::text[] from pg_catalog.pg_proc where oid = to_regprocedure(signature)),
  'public command RPC is SECURITY INVOKER with an empty search_path: ' || signature
) from command_functions;

with command_functions(signature) as (
  values
    ('public.owner_desk_create_guest(uuid,text,jsonb)'),
    ('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_update_business_profile(uuid,text,jsonb)'),
    ('public.owner_desk_create_room(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_room_status(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_reservation(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamp with time zone)'),
    ('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'),
    ('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'),
    ('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)')
)
select ok(
  has_function_privilege('authenticated', signature, 'EXECUTE'),
  'authenticated can execute command RPC: ' || signature
) from command_functions;

with command_functions(signature) as (
  values
    ('public.owner_desk_create_guest(uuid,text,jsonb)'),
    ('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_update_business_profile(uuid,text,jsonb)'),
    ('public.owner_desk_create_room(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_room_status(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'),
    ('public.owner_desk_transition_reservation(uuid,uuid,text,text,timestamp with time zone)'),
    ('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'),
    ('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_hold_reservation_room(uuid,uuid,uuid,uuid,integer,text,timestamp with time zone)'),
    ('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'),
    ('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'),
    ('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'),
    ('public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)')
)
select ok(
  not has_function_privilege('anon', signature, 'EXECUTE')
  and not has_function_privilege('service_role', signature, 'EXECUTE'),
  'command RPC is not executable by anon or service_role: ' || signature
) from command_functions;


select ok(
  to_regprocedure('public.rls_auto_enable()') is not null
  and exists (
    select 1 from pg_catalog.pg_event_trigger
    where evtname = 'ensure_rls' and evtenabled = 'O'
  ),
  'the reconstructed public-schema RLS DDL event trigger is installed and enabled'
);
select ok(
  has_function_privilege('service_role', 'public.rls_auto_enable()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE'),
  'RLS DDL event trigger function is service_role-only'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_guest(uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'from public.guests'
  ),
  'guest update replays a completed idempotent command before re-reading mutable guest state'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_business_profile(uuid,text,jsonb)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_business_profile(uuid,text,jsonb)'::regprocedure),
    'from public.business_profiles'
  ),
  'business profile update replays before re-reading mutable profile state'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_create_room(uuid,uuid,text,jsonb)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_create_room(uuid,uuid,text,jsonb)'::regprocedure),
    'from public.properties'
  ),
  'room creation replays before mutable property and room-type availability checks'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_create_reservation_enquiry(uuid,uuid,text,jsonb)'::regprocedure),
    'from public.properties'
  ),
  'reservation enquiry replays before mutable property availability checks'
);


select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_update_property(uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'from public.properties'
  ),
  'property update replays before reading mutable property state'
);


select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_save_room_type(uuid,uuid,uuid,text,jsonb,timestamp with time zone)'::regprocedure),
    'from public.room_types'
  ),
  'room type updates replay completed commands before reading mutable room type state'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure),
    'from public.room_types'
  ),
  'room type archive replays completed commands before reading mutable room type state'
);

select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%for update%'
  and pg_catalog.pg_get_functiondef('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%from public.rooms%'
  and pg_catalog.pg_get_functiondef('public.owner_desk_archive_room_type(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%from public.reservations%',
  'room type archive locks the type and checks active inventory plus current/future reservations'
);


select ok(
  pg_catalog.pg_get_functiondef('private.enforce_active_room_type()'::regprocedure) like '%for share%'
  and exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.rooms'::regclass
      and tgname = 'rooms_require_active_room_type'
      and not tgisinternal
  ),
  'room assignment trigger locks active room types to serialize against archiving'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure),
    'private.begin_owner_desk_command'
  ) < pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure),
    'from public.rooms'
  ),
  'room type assignment replays completed commands before reading mutable room state'
);

select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%for update%'
  and pg_catalog.pg_get_functiondef('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%out_of_service%'
  and pg_catalog.pg_get_functiondef('public.owner_desk_assign_room_type(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%from public.reservations%',
  'room type transfer locks the room and blocks out-of-service violations and current/future reservations'
);

select ok(
  pg_catalog.pg_get_functiondef('private.guard_reservation_room_assignment()'::regprocedure) like '%for share%'
  and pg_catalog.pg_get_functiondef('private.guard_reservation_room_assignment()'::regprocedure) like '%out_of_service%'
  and exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.reservations'::regclass
      and tgname = 'reservations_guard_room_assignment'
      and not tgisinternal
  ),
  'reservation room assignment takes a shared room lock and rejects out-of-service rooms'
);

select ok(
  to_regclass('public.reservation_inventory_holds') is not null
  and (select relrowsecurity from pg_catalog.pg_class where oid = 'public.reservation_inventory_holds'::regclass),
  'reservation inventory holds table exists with RLS enabled'
);

select ok(
  has_table_privilege('authenticated','public.reservation_inventory_holds','SELECT')
  and not has_table_privilege('authenticated','public.reservation_inventory_holds','INSERT')
  and not has_table_privilege('authenticated','public.reservation_inventory_holds','UPDATE'),
  'authenticated users can read authorized holds but cannot write them directly'
);

select ok(
  (select prosecdef and coalesce(proconfig, '{}'::text[]) @> array['search_path=""']::text[]
   from pg_catalog.pg_proc
   where oid = 'private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)'::regprocedure),
  'private inventory hold writer is SECURITY DEFINER with an empty search_path'
);
select ok(
  has_function_privilege('authenticated','private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)','EXECUTE')
  and not has_function_privilege('anon','private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)','EXECUTE')
  and not has_function_privilege('service_role','private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)','EXECUTE'),
  'private inventory hold writer has authenticated-only execute grants'
);
select ok(
  pg_catalog.pg_get_functiondef('private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)'::regprocedure)
    like '%pg_advisory_xact_lock%',
  'private inventory hold writer serializes on the existing room advisory lock'
);
select ok(
  pg_catalog.pg_get_functiondef('private.create_reservation_inventory_hold(uuid,uuid,uuid,uuid,integer)'::regprocedure)
    like '%expires_at%',
  'private inventory hold writer stores an explicit expiry timestamp'
);

select ok(
  pg_catalog.pg_get_functiondef('private.guard_reservation_room_availability()'::regprocedure)
    like '%reservation_inventory_holds%'
  and pg_catalog.pg_get_functiondef('private.guard_room_against_active_inventory_holds()'::regprocedure)
    like '%reservation_inventory_holds%',
  'active holds block overlapping reservation allocation and unsafe room status/type changes'
);


select ok(
  to_regprocedure('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)') is not null
  and to_regprocedure('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)') is not null,
  'reservation hold allocation and release commands exist'
);
select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%for update%' and pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%pg_advisory_xact_lock%' and pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%expires_at%' and pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%status = ''pending''%',
  'hold allocation locks reservation, hold and room, verifies expiry, and leaves the reservation pending'
);
select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%payment_verified%' and pg_catalog.pg_get_functiondef('public.owner_desk_allocate_held_room(uuid,uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%status'',''consumed''%',
  'hold allocation records consumption without asserting payment or confirmation'
);
select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'::regprocedure)
    like '%next_status%' and pg_catalog.pg_get_functiondef('public.owner_desk_release_reservation_hold(uuid,uuid,uuid,uuid,text)'::regprocedure)
    like '%reservation.inventory_hold_released%',
  'manual hold release is audited'
);
select ok(
  exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.reservations'::regclass
      and tgname = 'reservations_release_canceled_inventory_holds'
      and not tgisinternal
  ) and pg_catalog.pg_get_functiondef('private.release_canceled_reservation_inventory_holds()'::regprocedure)
      like '%status = ''canceled''%',
  'canceling a reservation releases its active temporary hold'
);


select ok(
  to_regclass('public.reservation_payments') is not null
  and to_regclass('public.reservation_payment_provider_events') is not null
  and (select relrowsecurity from pg_catalog.pg_class where oid='public.reservation_payments'::regclass)
  and (select relrowsecurity from pg_catalog.pg_class where oid='public.reservation_payment_provider_events'::regclass),
  'reservation payment ledger and provider event tables exist with RLS enabled'
);
select ok(
  has_table_privilege('authenticated','public.reservation_payments','SELECT')
  and not has_table_privilege('authenticated','public.reservation_payments','INSERT')
  and not has_table_privilege('authenticated','public.reservation_payments','UPDATE')
  and not has_table_privilege('authenticated','public.reservation_payment_provider_events','SELECT')
  and not has_table_privilege('service_role','public.reservation_payments','SELECT')
  and not has_table_privilege('service_role','public.reservation_payment_provider_events','SELECT'),
  'payment ledger is read-only to authorized browser users and provider events are not directly accessible'
);
select ok(
  has_function_privilege('authenticated','public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)','EXECUTE')
  and has_function_privilege('authenticated','public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)','EXECUTE')
  and has_function_privilege('authenticated','public.owner_desk_finalize_reservation_payment_initialization(uuid,uuid,uuid,text,text,text)','EXECUTE'),
  'authenticated Owner Desk commands can set quotes and initialize payment attempts'
);
select ok(
  has_function_privilege('service_role','public.owner_desk_paystack_payment_context(text)','EXECUTE')
  and has_function_privilege('service_role','public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)','EXECUTE')
  and has_function_privilege('service_role','public.owner_desk_resolve_paystack_reservation_payment(text,text,text,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.owner_desk_resolve_paystack_reservation_payment(text,text,text,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','public.owner_desk_resolve_paystack_reservation_payment(text,text,text,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.owner_desk_paystack_payment_context(text)','EXECUTE')
  and not has_function_privilege('authenticated','public.owner_desk_paystack_payment_context(text)','EXECUTE')
  and not has_function_privilege('anon','public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','public.owner_desk_apply_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)','EXECUTE'),
  'only the server service role can invoke Paystack webhook database commands'
);
select ok(
  (select prosecdef and coalesce(proconfig,'{}'::text[]) @> array['search_path=""']::text[]
   from pg_catalog.pg_proc
   where oid='private.get_paystack_reservation_payment_context(text)'::regprocedure)
  and (select prosecdef and coalesce(proconfig,'{}'::text[]) @> array['search_path=""']::text[]
   from pg_catalog.pg_proc
   where oid='private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
  and (select prosecdef and coalesce(proconfig,'{}'::text[]) @> array['search_path=""']::text[]
   from pg_catalog.pg_proc
   where oid='private.resolve_verified_paystack_reservation_payment(text,text,text,jsonb)'::regprocedure)
  and has_function_privilege('service_role','private.resolve_verified_paystack_reservation_payment(text,text,text,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','private.resolve_verified_paystack_reservation_payment(text,text,text,jsonb)','EXECUTE')
  and has_function_privilege('service_role','private.get_paystack_reservation_payment_context(text)','EXECUTE')
  and has_function_privilege('service_role','private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)','EXECUTE'),
  'private payment webhook helpers are SECURITY DEFINER with empty search_path and service-role-only grants'
);

select ok(
  pg_catalog.pg_get_functiondef('private.resolve_verified_paystack_reservation_payment(text,text,text,jsonb)'::regprocedure)
    like '%p_provider_status not in (''failed'',''abandoned'')%'
    and pg_catalog.pg_get_functiondef('private.resolve_verified_paystack_reservation_payment(text,text,text,jsonb)'::regprocedure)
    like '%current_payment.status in (''success'',''review_required'',''refunded'',''reversed'')%'
    and pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%fulfillment_status%',
  'only provider-verified failed or abandoned attempts can be resolved, and successful/reviewed payments cannot be downgraded'
);

select ok(
  pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%reservation.status%'
    or pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%status=''confirmed''%',
  'verified payment processor contains the controlled reservation confirmation transition'
);
select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%total_amount_minor%' and pg_catalog.pg_get_functiondef('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%guest.email%' and pg_catalog.pg_get_functiondef('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%pg_advisory_xact_lock%' and pg_catalog.pg_get_functiondef('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%property_timezone%' and pg_catalog.pg_get_functiondef('public.owner_desk_prepare_reservation_payment(uuid,uuid,uuid,text,timestamp with time zone)'::regprocedure)
    like '%arrival_date%',
  'payment initialization derives amount and email from trusted records and serializes attempts'
);

select ok(
  pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%p_transaction_id ~ ''[^0-9]''%'
    and pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%length(p_transaction_id) not between 1 and 80%',
  'verified Paystack transaction IDs are validated as exact decimal strings without unsafe numeric conversion'
);
select ok(
  pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%on conflict(provider,event_key) do nothing%'
    and pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%current_payment.amount_minor <> p_amount_minor%'
    and pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%current_payment.currency <> p_currency%',
  'verified Paystack events are idempotent and require exact amount and currency matches'
);

select ok(
  (select prosecdef and coalesce(proconfig,'{}'::text[]) @> array['search_path=""']::text[]
   from pg_catalog.pg_proc
   where oid='private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)'::regprocedure)
  and not has_function_privilege('anon','private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('service_role','private.append_verified_payment_activity_event(uuid,uuid,text,uuid,text,jsonb)','EXECUTE')
  and pg_catalog.pg_get_functiondef('private.apply_verified_paystack_reservation_payment(text,text,text,bigint,text,timestamp with time zone,jsonb)'::regprocedure)
    like '%append_verified_payment_activity_event%',
  'provider payment audit writer is private to the owning webhook processor and records no impersonated actor'
);

select ok(
  exists (
    select 1 from pg_catalog.pg_policy
    where polrelid='public.reservation_payments'::regclass
      and polname='reservation_payments_property_read'
      and pg_catalog.pg_get_expr(polqual,polrelid) like '%has_property_role%'
  ),
  'reservation payment reads are scoped by the property role policy'
);
select ok(
  pg_catalog.pg_get_functiondef('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'::regprocedure)
    like '%initializing%' and pg_catalog.pg_get_functiondef('public.owner_desk_set_reservation_quote(uuid,uuid,uuid,bigint,text,timestamp with time zone)'::regprocedure)
    like '%review_required%',
  'reservation quotes cannot be changed while checkout is initializing or payment needs review'
);

select * from finish();
rollback;
