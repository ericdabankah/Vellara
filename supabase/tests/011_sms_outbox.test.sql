begin;

select plan(12);

select has_table('public','sms_outbox','SMS outbox table exists');

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.sms_outbox'::regclass
    and conname = 'sms_outbox_status_check'),
  'outbox status distinguishes queued, processing, sent, delivered, failed and unknown'
);

select ok(
  has_column_privilege('authenticated','public.sms_outbox','message_text','SELECT') = false,
  'authenticated users cannot read SMS bodies from the outbox'
);

select ok(
  has_table_privilege('authenticated','public.sms_outbox','SELECT') = false,
  'authenticated users cannot read SMS outbox rows'
);

select ok(
  has_function_privilege('authenticated','public.enqueue_sms_outbox(uuid,uuid,uuid,text,text,text)','EXECUTE') = false,
  'browser users cannot enqueue arbitrary SMS'
);

select ok(
  has_function_privilege('service_role','public.enqueue_sms_outbox(uuid,uuid,uuid,text,text,text)','EXECUTE'),
  'trusted server functions can enqueue SMS'
);

select ok(
  has_function_privilege('authenticated','public.claim_sms_outbox(integer)','EXECUTE') = false,
  'browser users cannot claim SMS work'
);

select ok(
  has_function_privilege('service_role','public.claim_sms_outbox(integer)','EXECUTE'),
  'dispatch worker can claim SMS work'
);

select ok(
  has_function_privilege('authenticated','public.complete_sms_outbox(uuid,text,text)','EXECUTE') = false,
  'browser users cannot mark SMS as accepted'
);

select ok(
  has_function_privilege('service_role','public.complete_sms_outbox(uuid,text,text)','EXECUTE'),
  'dispatch worker can record provider acceptance'
);

select ok(
  has_function_privilege('authenticated','public.fail_sms_outbox(uuid,text,boolean,boolean)','EXECUTE') = false,
  'browser users cannot alter retry state'
);

select ok(
  has_function_privilege('service_role','public.fail_sms_outbox(uuid,text,boolean,boolean)','EXECUTE'),
  'dispatch worker can classify failures and ambiguous outcomes'
);

select * from finish();
rollback;
