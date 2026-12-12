begin;

select plan(19);

select ok(
  to_regprocedure('public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid)') is not null,
  'WhatsApp event claim RPC exists'
);
select ok(
  has_function_privilege('service_role', 'public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid)', 'EXECUTE'),
  'service role can atomically claim WhatsApp events'
);
select ok(
  not has_function_privilege('authenticated', 'public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid)', 'EXECUTE'),
  'authenticated users cannot claim WhatsApp events'
);
select ok(
  position('FOR UPDATE' in upper(pg_get_functiondef('public.claim_whatsapp_channel_event(uuid,text,text,jsonb,uuid)'::regprocedure))) > 0,
  'WhatsApp claim RPC serializes access with a row lock'
);
select ok(
  has_function_privilege('service_role', 'public.apply_whatsapp_delivery_status(uuid,text,text,uuid)', 'EXECUTE'),
  'service role can apply WhatsApp delivery callbacks'
);
select ok(
  not has_function_privilege('authenticated', 'public.apply_whatsapp_delivery_status(uuid,text,text,uuid)', 'EXECUTE'),
  'authenticated users cannot apply WhatsApp delivery callbacks'
);
select ok(
  position('p_message_id is not null and m.id = p_message_id' in pg_get_functiondef('public.apply_whatsapp_delivery_status(uuid,text,text,uuid)'::regprocedure)) > 0,
  'WhatsApp callbacks with opaque IDs target one exact assistant message'
);
select ok(
  position('(p_message_id IS NULL) AND (m.provider_message_id = p_provider_message_id)' in upper(pg_get_functiondef('public.apply_whatsapp_delivery_status(uuid,text,text,uuid)'::regprocedure))) > 0,
  'provider-reference fallback is used only when no exact callback message ID is supplied'
);
select ok(
  to_regclass('public.sms_outbox_resolution_events') is not null,
  'SMS manual resolution audit table exists'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.sms_outbox_resolution_events'::regclass),
  'SMS resolution audit table has RLS enabled'
);
select ok(
  not has_table_privilege('authenticated', 'public.sms_outbox_resolution_events', 'SELECT'),
  'authenticated users cannot inspect SMS resolution audit records'
);
select ok(
  has_table_privilege('service_role', 'public.sms_outbox_resolution_events', 'SELECT'),
  'service role can inspect SMS resolution audit records'
);
select ok(
  has_function_privilege('service_role', 'public.resolve_unknown_sms_outbox(uuid,uuid,text,text,text)', 'EXECUTE'),
  'service role can resolve ambiguous SMS outcomes'
);
select ok(
  exists (select 1 from information_schema.columns where table_schema='public' and table_name='sms_outbox_resolution_events' and column_name='actor_user_id'),
  'SMS resolution audit records retain the operator identity'
);
select ok(
  exists (select 1 from information_schema.columns where table_schema='public' and table_name='sms_outbox_resolution_events' and column_name='previous_status'),
  'SMS resolution audit records retain the previous state'
);
select ok(
  exists (select 1 from information_schema.columns where table_schema='public' and table_name='sms_outbox_resolution_events' and column_name='new_status'),
  'SMS resolution audit records retain the resulting state'
);
select ok(
  not has_function_privilege('authenticated', 'public.resolve_unknown_sms_outbox(uuid,uuid,text,text,text)', 'EXECUTE'),
  'authenticated users cannot resolve ambiguous SMS outcomes'
);
select ok(
  position('FOR UPDATE' in upper(pg_get_functiondef('public.resolve_unknown_sms_outbox(uuid,uuid,text,text,text)'::regprocedure))) > 0,
  'SMS resolution locks the unknown outbox row before changing its state'
);
select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'sms_outbox_mnotify_reconcile_idx'
  ),
  'MNotify reconciliation index remains available'
);

select * from finish();
rollback;
