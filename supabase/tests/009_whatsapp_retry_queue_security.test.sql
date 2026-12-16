begin;

select plan(8);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'receptionist_channel_events'
      and column_name = 'retry_payload'
      and data_type = 'jsonb'
  ),
  'WhatsApp retry payload is stored as JSONB'
);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'receptionist_channel_events'
      and column_name = 'next_retry_at'
      and data_type = 'timestamp with time zone'
  ),
  'WhatsApp retry schedule timestamp exists'
);

select ok(
  has_function_privilege('service_role', 'public.claim_whatsapp_retry_events(integer)', 'EXECUTE'),
  'service role can atomically claim due WhatsApp retry events'
);

select ok(
  not has_function_privilege('authenticated', 'public.claim_whatsapp_retry_events(integer)', 'EXECUTE'),
  'authenticated users cannot claim WhatsApp retry events'
);

select ok(
  has_function_privilege('service_role', 'public.fail_whatsapp_channel_event(uuid,text)', 'EXECUTE'),
  'service role can schedule failed WhatsApp event retries'
);

select ok(
  not has_function_privilege('anon', 'public.fail_whatsapp_channel_event(uuid,text)', 'EXECUTE'),
  'anonymous users cannot schedule WhatsApp retries'
);

select ok(
  not has_table_privilege('authenticated', 'public.receptionist_channel_events', 'SELECT'),
  'authenticated users cannot inspect retry payloads'
);

select ok(
  has_table_privilege('service_role', 'public.receptionist_channel_events', 'SELECT'),
  'service role can inspect retry payloads'
);

select * from finish();

rollback;
