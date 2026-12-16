begin;

select plan(8);

select ok(
  to_regclass('public.receptionist_channel_events') is not null,
  'server-side channel event ledger exists'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.receptionist_channel_events'::regclass),
  'channel event ledger has row-level security enabled'
);

select ok(
  not has_table_privilege('authenticated', 'public.receptionist_channel_events', 'SELECT'),
  'authenticated users cannot read raw channel event ledger'
);

select ok(
  has_table_privilege('service_role', 'public.receptionist_channel_events', 'SELECT'),
  'service role can read channel event ledger'
);

select ok(
  not has_column_privilege('authenticated', 'public.phone_number_channels', 'credentials_ciphertext', 'SELECT'),
  'authenticated users cannot read encrypted provider credentials'
);

select ok(
  not has_column_privilege('authenticated', 'public.phone_number_channels', 'provider_phone_number_ref', 'SELECT'),
  'authenticated users cannot read provider phone-number references'
);

select ok(
  has_column_privilege('authenticated', 'public.phone_number_channels', 'channel', 'SELECT'),
  'authenticated users retain safe channel status visibility'
);

select ok(
  has_column_privilege('service_role', 'public.phone_number_channels', 'credentials_ciphertext', 'SELECT'),
  'service role can read encrypted provider credentials'
);

select * from finish();

rollback;
