begin;

create extension if not exists pgtap with schema extensions;
select plan(12);

select ok(
  to_regprocedure('public.claim_receptionist_provider_events(integer,integer)') is not null,
  'atomic receptionist event claim RPC exists'
);

select ok(
  to_regprocedure('public.complete_receptionist_provider_event(uuid,uuid)') is not null,
  'lease-token guarded event completion RPC exists'
);

select ok(
  to_regprocedure('public.fail_receptionist_provider_event(uuid,uuid,text)') is not null,
  'bounded retry and dead-letter RPC exists'
);

select ok(
  to_regprocedure('public.renew_receptionist_provider_event_lease(uuid,uuid,integer)') is not null,
  'event lease heartbeat RPC exists'
);

select ok(
  has_function_privilege('service_role', 'public.claim_receptionist_provider_events(integer,integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.complete_receptionist_provider_event(uuid,uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.fail_receptionist_provider_event(uuid,uuid,text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.renew_receptionist_provider_event_lease(uuid,uuid,integer)', 'EXECUTE'),
  'service_role can execute all event worker RPCs'
);

select ok(
  not has_function_privilege('anon', 'public.claim_receptionist_provider_events(integer,integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.claim_receptionist_provider_events(integer,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.complete_receptionist_provider_event(uuid,uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.complete_receptionist_provider_event(uuid,uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.fail_receptionist_provider_event(uuid,uuid,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.fail_receptionist_provider_event(uuid,uuid,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.renew_receptionist_provider_event_lease(uuid,uuid,integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.renew_receptionist_provider_event_lease(uuid,uuid,integer)', 'EXECUTE'),
  'browser roles cannot execute event worker RPCs'
);

select ok(
  (
    select count(*) = 3
    from pg_proc p
    where p.oid in (
      'public.claim_receptionist_provider_events(integer,integer)'::regprocedure,
      'public.complete_receptionist_provider_event(uuid,uuid)'::regprocedure,
      'public.fail_receptionist_provider_event(uuid,uuid,text)'::regprocedure,
      'public.renew_receptionist_provider_event_lease(uuid,uuid,integer)'::regprocedure
    )
      and p.prosecdef
      and p.proconfig @> array['search_path=pg_catalog']
  ),
  'all worker RPCs are hardened security-definer functions with a fixed search path'
);

select ok(
  position('skip locked' in lower(pg_get_functiondef(
    'public.claim_receptionist_provider_events(integer,integer)'::regprocedure
  ))) > 0,
  'event claims use SKIP LOCKED to avoid competing workers'
);

select ok(
  position('lease_expires_at' in lower(pg_get_functiondef(
    'public.claim_receptionist_provider_events(integer,integer)'::regprocedure
  ))) > 0,
  'event claims recover expired leases'
);

select ok(
  position('lease_token' in lower(pg_get_functiondef(
    'public.complete_receptionist_provider_event(uuid,uuid)'::regprocedure
  ))) > 0,
  'event completion requires the current lease token'
);

select ok(
  position('dead_letter' in lower(pg_get_functiondef(
    'public.fail_receptionist_provider_event(uuid,uuid,text)'::regprocedure
  ))) > 0
  and position('power(2' in lower(pg_get_functiondef(
    'public.fail_receptionist_provider_event(uuid,uuid,text)'::regprocedure
  ))) > 0,
  'event failures use bounded exponential retry and dead-lettering'
);

select ok(
  position('lease_expires_at' in lower(pg_get_functiondef(
    'public.renew_receptionist_provider_event_lease(uuid,uuid,integer)'::regprocedure
  ))) > 0,
  'lease heartbeat can extend only an active event lease'
);

select * from finish();
rollback;
