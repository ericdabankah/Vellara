begin;

select plan(8);

select ok(
  to_regprocedure('private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)') is not null,
  'private WhatsApp reservation expiry helper exists'
);

select ok(
  not has_function_privilege('anon', 'private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  'anonymous users cannot invoke the expiry helper'
);

select ok(
  not has_function_privilege('authenticated', 'private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  'authenticated users cannot invoke the expiry helper'
);

select ok(
  (select prosecdef from pg_proc where oid = 'private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)'::regprocedure),
  'expiry helper runs with controlled definer privileges'
);

select ok(
  (select prosecdef from pg_proc where oid = 'private.guard_reservation_room_availability()'::regprocedure),
  'reservation guard uses definer privileges for the private expiry helper'
);

select ok(
  pg_get_functiondef('private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)'::regprocedure)
    ilike '%15 minutes%' and
  pg_get_functiondef('private.expire_whatsapp_pending_reservations(uuid,uuid,uuid,uuid)'::regprocedure)
    ilike '%source = ''whatsapp''%',
  'only WhatsApp pending requests expire after 15 minutes'
);

select ok(
  pg_get_functiondef('public.list_whatsapp_room_availability(uuid,uuid,date,date,integer,integer)'::regprocedure)
    ilike '%expire_whatsapp_pending_reservations%',
  'availability checks release expired WhatsApp room holds'
);

select ok(
  pg_get_functiondef('public.create_whatsapp_reservation(uuid,uuid,uuid,text,text,date,date,integer,integer,text)'::regprocedure)
    ilike '%expire_whatsapp_pending_reservations%',
  'new WhatsApp reservation submissions release expired holds before conflict checks'
);

select * from finish();

rollback;
