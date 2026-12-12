begin;

select plan(9);

select has_column('public','sms_outbox','delivery_checked_at','SMS outbox records provider reconciliation time');

select ok(
  pg_get_constraintdef((select oid from pg_constraint where conrelid='public.guests'::regclass and conname='guests_source_check')) ilike '%sms%',
  'SMS is an allowed guest source'
);

select ok(
  has_function_privilege('authenticated','public.claim_sms_inbound_events(integer)','EXECUTE') = false,
  'browser users cannot claim inbound SMS events'
);

select ok(
  has_function_privilege('service_role','public.claim_sms_inbound_events(integer)','EXECUTE'),
  'trusted SMS worker can claim inbound SMS events'
);

select ok(
  has_function_privilege('authenticated','public.fail_sms_inbound_event(uuid,text)','EXECUTE') = false,
  'browser users cannot change inbound SMS retry state'
);

select ok(
  has_function_privilege('service_role','public.fail_sms_inbound_event(uuid,text)','EXECUTE'),
  'trusted SMS worker can record inbound processing failures'
);

select ok(
  has_function_privilege('authenticated','public.apply_sms_delivery_status(uuid,text,text,text,text)','EXECUTE') = false,
  'browser users cannot forge provider delivery receipts'
);

select ok(
  has_function_privilege('service_role','public.apply_sms_delivery_status(uuid,text,text,text,text)','EXECUTE'),
  'verified provider webhook and reconciliation workers can update delivery state'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname='public' and indexname='receptionist_channel_events_sms_inbound_due_idx'
  ),
  'inbound SMS event queue has a due-work index'
);

select * from finish();
rollback;
