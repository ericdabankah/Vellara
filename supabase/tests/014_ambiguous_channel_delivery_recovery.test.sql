begin;

create extension if not exists pgtap with schema extensions;
select plan(26);

select ok(
  to_regclass('public.whatsapp_outbox_resolution_events') is not null,
  'WhatsApp manual resolution audit table exists'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.whatsapp_outbox_resolution_events'::regclass),
  'WhatsApp resolution audit table has RLS enabled'
);
select ok(
  has_function_privilege('service_role', 'public.resolve_unknown_whatsapp_reply(uuid,uuid,text,text,text)', 'EXECUTE'),
  'service role can resolve ambiguous WhatsApp replies'
);
select ok(
  not has_function_privilege('authenticated', 'public.resolve_unknown_whatsapp_reply(uuid,uuid,text,text,text)', 'EXECUTE'),
  'authenticated users cannot resolve ambiguous WhatsApp replies'
);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('19000000-0000-4000-8000-000000000001','authenticated','authenticated','whatsapp-operator@example.invalid','',now(),'{}','{}',now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,name,status)
values ('39000000-0000-4000-8000-000000000001','WhatsApp Retry Test','active')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role,status)
values ('39000000-0000-4000-8000-000000000001','19000000-0000-4000-8000-000000000001','owner','active')
on conflict (organization_id,user_id) do nothing;

insert into public.receptionist_conversations (id,organization_id,channel,actor_type,status,title,metadata)
values
 ('79000000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000001','whatsapp','guest','open','WhatsApp retry test','{}'),
 ('79000000-0000-4000-8000-000000000002','39000000-0000-4000-8000-000000000001','whatsapp','guest','open','WhatsApp recovery test','{}')
on conflict (id) do nothing;

insert into public.receptionist_channel_events (
 id,organization_id,channel,provider,provider_event_id,event_type,retry_payload,
 processing_status,attempt_count,next_retry_at
) values
 ('89000000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000001','whatsapp','meta_whatsapp','wamid.in.retry-test','messages', '{"entry":[]}','failed',5,now()),
 ('89000000-0000-4000-8000-000000000002','39000000-0000-4000-8000-000000000001','whatsapp','meta_whatsapp','wamid.in.recovery-test','messages', '{"entry":[]}','failed',5,now())
on conflict (id) do nothing;

insert into public.receptionist_conversation_messages (
 id,organization_id,conversation_id,role,content,delivery_status,metadata
) values
 ('99000000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000001','79000000-0000-4000-8000-000000000001','assistant','Original reply','unknown',
  '{"source_provider_message_id":"wamid.in.retry-test","outbound_state":"outcome_unknown"}'),
 ('99000000-0000-4000-8000-000000000002','39000000-0000-4000-8000-000000000001','79000000-0000-4000-8000-000000000002','assistant','Recovered reply','unknown',
  '{"source_provider_message_id":"wamid.in.recovery-test","outbound_state":"outcome_unknown"}')
on conflict (id) do nothing;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select lives_ok(
  $$select public.resolve_unknown_whatsapp_reply(
    '99000000-0000-4000-8000-000000000001',
    '19000000-0000-4000-8000-000000000001',
    'retry_authorized',
    'Provider account confirms no accepted send.',
    null
  )$$,
  'operator-authorized retry is accepted'
);
select lives_ok(
  $$select public.resolve_unknown_whatsapp_reply(
    '99000000-0000-4000-8000-000000000002',
    '19000000-0000-4000-8000-000000000001',
    'provider_reference_recovered',
    'Provider account confirms original message reference.',
    'wamid.out.recovered-test'
  )$$,
  'provider reference recovery is accepted'
);

select ok(
  public.claim_whatsapp_channel_event(
    '39000000-0000-4000-8000-000000000001',
    'wamid.claim-test',
    'messages',
    '{"entry":[]}'::jsonb,
    null
  ) is not null,
  'first webhook delivery obtains the event lease'
);
select is(
  public.claim_whatsapp_channel_event(
    '39000000-0000-4000-8000-000000000001',
    'wamid.claim-test',
    'messages',
    '{"entry":[]}'::jsonb,
    null
  ),
  null::uuid,
  'duplicate webhook delivery cannot reclaim a fresh processing lease'
);

select lives_ok(
  $$select public.apply_whatsapp_delivery_status(
    '39000000-0000-4000-8000-000000000001',
    'wamid.out.recovered-test',
    'delivered',
    '99000000-0000-4000-8000-000000000002'
  )$$,
  'delivered callback is applied to the exact assistant message'
);
select lives_ok(
  $$select public.apply_whatsapp_delivery_status(
    '39000000-0000-4000-8000-000000000001',
    'wamid.out.recovered-test',
    'sent',
    '99000000-0000-4000-8000-000000000002'
  )$$,
  'late sent callback is safely accepted as an idempotent event'
);
reset role;

select is(
 (select delivery_status from public.receptionist_conversation_messages where id='99000000-0000-4000-8000-000000000001'),
 'queued',
 'authorized retry queues the existing reply rather than creating a new one'
);
select is(
 (select metadata ->> 'outbound_state' from public.receptionist_conversation_messages where id='99000000-0000-4000-8000-000000000001'),
 'retry_authorized',
 'authorized retry is explicitly marked for one-time consumption'
);
select is(
 (select attempt_count from public.receptionist_channel_events where id='89000000-0000-4000-8000-000000000001'),
 0,
 'manual authorization resets the bounded event retry counter'
);
select is(
 (select next_retry_at is not null from public.receptionist_channel_events where id='89000000-0000-4000-8000-000000000001'),
 true,
 'authorized retry is returned to the durable retry queue'
);
select is(
 (select delivery_status from public.receptionist_conversation_messages where id='99000000-0000-4000-8000-000000000002'),
 'delivered',
 'delivery state cannot be downgraded by a late sent callback'
);
select is(
 (select provider_message_id from public.receptionist_conversation_messages where id='99000000-0000-4000-8000-000000000002'),
 'wamid.out.recovered-test',
 'recovered provider reference is persisted'
);
select is(
 (select processing_status from public.receptionist_channel_events where id='89000000-0000-4000-8000-000000000002'),
 'processed',
 'recovered provider reference closes the inbound event without resending'
);
select is(
 (select count(*)::integer from public.whatsapp_outbox_resolution_events),
 2,
 'both manual resolutions are recorded in the audit trail'
);
select is(
 (select actor_user_id from public.whatsapp_outbox_resolution_events where message_id='99000000-0000-4000-8000-000000000001'),
 '19000000-0000-4000-8000-000000000001'::uuid,
 'audit trail records the tenant operator who authorized the action'
);
select is(
 (select previous_status from public.whatsapp_outbox_resolution_events where message_id='99000000-0000-4000-8000-000000000001'),
 'unknown',
 'retry audit records the original ambiguous state'
);
select is(
 (select new_status from public.whatsapp_outbox_resolution_events where message_id='99000000-0000-4000-8000-000000000001'),
 'queued',
 'retry audit records the authorized queued state'
);
select is(
 (select previous_status from public.whatsapp_outbox_resolution_events where message_id='99000000-0000-4000-8000-000000000002'),
 'unknown',
 'provider recovery audit records the original ambiguous state'
);
select is(
 (select new_status from public.whatsapp_outbox_resolution_events where message_id='99000000-0000-4000-8000-000000000002'),
 'sent',
 'provider recovery audit records the accepted state'
);
select is(
 (select count(*)::integer from public.whatsapp_outbox_resolution_events where action='retry_authorized'),
 1,
 'retry authorization is distinguishable in the audit trail'
);
select is(
 (select count(*)::integer from public.whatsapp_outbox_resolution_events where action='provider_reference_recovered'),
 1,
 'provider reference recovery is distinguishable in the audit trail'
);

select throws_ok(
 $$select public.resolve_unknown_whatsapp_reply(
   '99000000-0000-4000-8000-000000000001',
   '19000000-0000-4000-8000-000000000001',
   'retry_authorized',
   'Second retry must not be authorized.',
   null
 )$$,
 'P0002',
 null,
 'a resolved reply cannot be resolved a second time'
);

select * from finish();
rollback;
