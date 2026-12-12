begin;

select plan(11);

select ok(
  to_regclass('private.whatsapp_reservation_requests') is not null,
  'WhatsApp reservation idempotency ledger exists'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'private.whatsapp_reservation_requests'::regclass),
  'WhatsApp reservation idempotency ledger has RLS enabled'
);

select ok(
  not has_table_privilege('anon', 'private.whatsapp_reservation_requests', 'SELECT'),
  'anonymous users cannot read WhatsApp reservation idempotency records'
);

select ok(
  not has_table_privilege('authenticated', 'private.whatsapp_reservation_requests', 'SELECT'),
  'authenticated users cannot read WhatsApp reservation idempotency records'
);

select ok(
  has_function_privilege('service_role', 'public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer)', 'EXECUTE'),
  'service role can execute WhatsApp room availability RPC'
);

select ok(
  not has_function_privilege('anon', 'public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer)', 'EXECUTE'),
  'anonymous users cannot execute WhatsApp room availability RPC'
);

select ok(
  not has_function_privilege('authenticated', 'public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer)', 'EXECUTE'),
  'authenticated users cannot execute WhatsApp room availability RPC directly'
);

select ok(
  has_function_privilege('service_role', 'public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text)', 'EXECUTE'),
  'service role can execute WhatsApp reservation creation RPC'
);

select ok(
  not has_function_privilege('anon', 'public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text)', 'EXECUTE'),
  'anonymous users cannot execute WhatsApp reservation creation RPC'
);

select ok(
  not has_function_privilege('authenticated', 'public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text)', 'EXECUTE'),
  'authenticated users cannot execute WhatsApp reservation creation RPC directly'
);

select ok(
  (select count(*) = 2 from pg_proc
   where oid in (
     'public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer)'::regprocedure,
     'public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text)'::regprocedure
   ) and prosecdef),
  'both WhatsApp reservation RPCs run as security definer'
);

select * from finish();

rollback;
