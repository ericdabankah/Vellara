begin;

select plan(15);

select ok(
  to_regclass('private.whatsapp_booking_sessions') is not null,
  'per-conversation WhatsApp booking session store exists'
);

select ok(
  to_regclass('private.whatsapp_booking_session_events') is not null,
  'per-conversation WhatsApp booking event ledger exists'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'private.whatsapp_booking_sessions'::regclass),
  'booking session store has RLS enabled'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'private.whatsapp_booking_session_events'::regclass),
  'booking event ledger has RLS enabled'
);

select ok(
  not has_table_privilege('anon', 'private.whatsapp_booking_sessions', 'SELECT'),
  'anonymous users cannot read booking sessions'
);

select ok(
  not has_table_privilege('authenticated', 'private.whatsapp_booking_sessions', 'SELECT'),
  'authenticated users cannot read booking sessions'
);

select ok(
  not has_table_privilege('anon', 'private.whatsapp_booking_session_events', 'SELECT'),
  'anonymous users cannot read booking event ledger'
);

select ok(
  not has_table_privilege('authenticated', 'private.whatsapp_booking_session_events', 'SELECT'),
  'authenticated users cannot read booking event ledger'
);

select ok(
  has_function_privilege('service_role', 'public.get_whatsapp_booking_session(uuid,uuid)', 'EXECUTE'),
  'service role can load a WhatsApp booking session'
);

select ok(
  not has_function_privilege('anon', 'public.get_whatsapp_booking_session(uuid,uuid)', 'EXECUTE'),
  'anonymous users cannot load a WhatsApp booking session'
);

select ok(
  (select prosecdef from pg_proc
   where oid = 'public.get_whatsapp_booking_session(uuid,uuid)'::regprocedure),
  'booking session read RPC runs as security definer'
);

select ok(
  has_function_privilege('service_role', 'public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)', 'EXECUTE'),
  'service role can commit an atomic booking turn'
);

select ok(
  not has_function_privilege('anon', 'public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)', 'EXECUTE'),
  'anonymous users cannot commit a booking turn'
);

select ok(
  not has_function_privilege('authenticated', 'public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)', 'EXECUTE'),
  'authenticated users cannot commit a booking turn directly'
);

select ok(
  (select prosecdef from pg_proc
   where oid = 'public.commit_whatsapp_booking_turn(uuid,uuid,text,bigint,jsonb)'::regprocedure),
  'atomic booking turn RPC runs as security definer'
);

select * from finish();

rollback;
