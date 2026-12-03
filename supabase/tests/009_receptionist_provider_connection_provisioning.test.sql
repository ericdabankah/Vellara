begin;

create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(
  to_regprocedure('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)') is not null,
  'pending provider connection provisioning RPC exists'
);

select ok(
  has_function_privilege('service_role', 'public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)', 'EXECUTE'),
  'service_role can execute pending provider provisioning'
);

select ok(
  not has_function_privilege('anon', 'public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)', 'EXECUTE'),
  'browser roles cannot provision provider connections directly'
);

select ok(
  (select prosecdef from pg_proc
   where oid = 'public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure),
  'pending provider provisioning is a security definer function'
);

select ok(
  (select proconfig @> array['search_path=pg_catalog'] from pg_proc
   where oid = 'public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure),
  'pending provider provisioning locks its search path'
);

select ok(
  pg_get_functiondef('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure)
    ilike '%opn.status = ''active''%'
  and pg_get_functiondef('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure)
    ilike '%opn.verification_status = ''verified''%',
  'pending provisioning requires a verified active VELLARA phone number'
);

select ok(
  pg_get_functiondef('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure)
    ilike '%''pending''%'
  and pg_get_functiondef('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure)
    ilike '%verified_at%'
  and pg_get_functiondef('public.create_pending_receptionist_provider_connection(uuid,uuid,text,text,text)'::regprocedure)
    ilike '%null%',
  'new provider connections are created pending and unverified'
);

select * from finish();
rollback;
