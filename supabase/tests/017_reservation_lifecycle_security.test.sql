begin;

select plan(9);

select ok(
  to_regprocedure('private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)') is not null,
  'private reservation lifecycle function exists'
);

select ok(
  to_regprocedure('public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)') is not null,
  'authenticated reservation lifecycle RPC exists'
);

select ok(
  (select prosecdef from pg_proc where oid = 'private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)'::regprocedure),
  'private lifecycle implementation uses a controlled definer boundary'
);

select ok(
  not (select prosecdef from pg_proc where oid = 'public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)'::regprocedure),
  'public RPC wrapper runs with invoker privileges'
);

select ok(
  has_function_privilege('authenticated', 'public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)', 'EXECUTE'),
  'authenticated staff can call the lifecycle RPC'
);

select ok(
  not has_function_privilege('anon', 'public.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)', 'EXECUTE'),
  'anonymous users cannot call the lifecycle RPC'
);

select ok(
  has_schema_privilege('authenticated','private','USAGE')
  and has_function_privilege('authenticated', 'private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.manage_reservation_lifecycle(text,uuid,text,date,date,smallint,smallint,uuid)', 'EXECUTE'),
  'authenticated callers can reach the isolated implementation, while anonymous callers cannot'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.reservations'::regclass),
  'reservations remain protected by row-level security'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.audit_log'::regclass),
  'audit log remains protected by row-level security'
);

select * from finish();
rollback;
