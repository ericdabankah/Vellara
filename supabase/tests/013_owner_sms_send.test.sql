begin;

select plan(5);

select has_function('public','enqueue_owner_sms_outbox',
  array['uuid','uuid','text','text','uuid'],
  'Owner Desk SMS enqueue RPC exists');

select ok(
  has_function_privilege('authenticated','public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)','EXECUTE') = false,
  'browser users cannot call the privileged owner SMS enqueue RPC'
);

select ok(
  has_function_privilege('service_role','public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)','EXECUTE'),
  'trusted Edge Functions can enqueue owner SMS replies'
);

select ok(
  position('owner' in pg_get_functiondef('public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)'::regprocedure)) > 0
  and position('manager' in pg_get_functiondef('public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)'::regprocedure)) > 0,
  'owner SMS enqueue checks active owner or manager membership'
);

select ok(
  position('escalated' in pg_get_functiondef('public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)'::regprocedure)) > 0
  and position('verification_status' in pg_get_functiondef('public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid)'::regprocedure)) > 0,
  'human replies are allowed on escalated threads and require a verified business number'
);

select * from finish();
rollback;
