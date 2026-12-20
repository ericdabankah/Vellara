begin;

select plan(10);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.phone_number_channels'::regclass
    and conname = 'phone_number_channels_channel_check'),
  'phone number channels include the SMS channel'
);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.receptionist_number_routes'::regclass
    and conname = 'receptionist_number_routes_channel_check'),
  'receptionist routes include SMS'
);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.receptionist_conversations'::regclass
    and conname = 'receptionist_conversations_channel_check'),
  'conversation sessions include SMS'
);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.receptionist_conversations'::regclass
    and conname = 'receptionist_conversations_channel_actor_check'),
  'SMS conversations remain guest actor sessions'
);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.receptionist_channel_events'::regclass
    and conname = 'receptionist_channel_events_channel_check'),
  'channel event ledger includes SMS'
);

select ok(
  exists (select 1 from information_schema.columns where table_schema='public'
    and table_name='phone_number_channels' and column_name='provider_code'),
  'tenant channel stores a provider adapter identifier'
);

select ok(
  exists (select 1 from information_schema.columns where table_schema='public'
    and table_name='phone_number_channels' and column_name='provider_config'
    and data_type='jsonb'),
  'tenant channel stores non-secret provider configuration as JSONB'
);

select ok(
  not has_column_privilege('authenticated', 'public.phone_number_channels', 'credentials_ciphertext', 'SELECT'),
  'authenticated users cannot read provider credentials'
);

select ok(
  has_column_privilege('authenticated', 'public.phone_number_channels', 'provider_code', 'SELECT'),
  'authenticated users can read the non-secret provider identifier'
);

select ok(
  not has_column_privilege('authenticated', 'public.phone_number_channels', 'provider_config', 'SELECT'),
  'provider configuration is not exposed until its safe field contract is defined'
);

select * from finish();
rollback;
