begin;

create extension if not exists pgtap with schema extensions;
select plan(16);

select ok(
  exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relname = 'receptionist_provider_connections'
      and c.relkind = 'r'
  ),
  'provider connection registry exists in the private schema'
);

select ok(
  exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relname = 'receptionist_provider_events'
      and c.relkind = 'r'
  ),
  'receptionist event inbox exists in the private schema'
);

select ok(
  (select relrowsecurity and relforcerowsecurity
   from pg_class where oid = 'private.receptionist_provider_connections'::regclass),
  'provider connection registry has forced RLS'
);

select ok(
  (select relrowsecurity and relforcerowsecurity
   from pg_class where oid = 'private.receptionist_provider_events'::regclass),
  'event inbox has forced RLS'
);

select ok(
  has_schema_privilege('service_role', 'private', 'USAGE'),
  'service_role can use the private schema'
);

select ok(
  not has_table_privilege('anon', 'private.receptionist_provider_connections', 'SELECT')
  and not has_table_privilege('authenticated', 'private.receptionist_provider_connections', 'SELECT'),
  'browser roles cannot read provider connections'
);

select ok(
  not has_table_privilege('anon', 'private.receptionist_provider_events', 'INSERT')
  and not has_table_privilege('authenticated', 'private.receptionist_provider_events', 'INSERT'),
  'browser roles cannot insert provider events'
);

select ok(
  has_table_privilege('service_role', 'private.receptionist_provider_connections', 'SELECT')
  and has_table_privilege('service_role', 'private.receptionist_provider_connections', 'INSERT')
  and has_table_privilege('service_role', 'private.receptionist_provider_connections', 'UPDATE')
  and has_table_privilege('service_role', 'private.receptionist_provider_connections', 'DELETE'),
  'service_role has the required provider connection privileges'
);

select ok(
  has_table_privilege('service_role', 'private.receptionist_provider_events', 'SELECT')
  and has_table_privilege('service_role', 'private.receptionist_provider_events', 'INSERT')
  and has_table_privilege('service_role', 'private.receptionist_provider_events', 'UPDATE')
  and has_table_privilege('service_role', 'private.receptionist_provider_events', 'DELETE'),
  'service_role has the required event inbox privileges'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'private.receptionist_provider_connections'::regclass
      and conname = 'receptionist_provider_connections_provider_external_id_key'
      and contype = 'u'
  ),
  'provider connection identifiers are unique per provider'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'private.receptionist_provider_events'::regclass
      and conname = 'receptionist_provider_events_provider_event_key'
      and contype = 'u'
  ),
  'provider events are idempotent per provider event ID'
);

select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'private.receptionist_provider_events'::regclass
      and conname = 'receptionist_provider_events_connection_fkey'
      and contype = 'f'
  ),
  'each event is tied to the exact tenant channel and provider connection'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'private'
      and indexname = 'receptionist_provider_events_ready_idx'
  ),
  'ready and retryable events have a worker lookup index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'private'
      and indexname = 'receptionist_provider_events_expired_lease_idx'
  ),
  'expired processing leases have a recovery lookup index'
);


select ok(
  to_regprocedure('public.ingest_receptionist_provider_event(text,text,text,text,jsonb,text)') is not null,
  'trusted provider event ingestion RPC exists'
);

select ok(
  has_function_privilege('service_role', 'public.ingest_receptionist_provider_event(text,text,text,text,jsonb,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ingest_receptionist_provider_event(text,text,text,text,jsonb,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.ingest_receptionist_provider_event(text,text,text,text,jsonb,text)', 'EXECUTE'),
  'only service_role can execute the provider event ingestion RPC'
);

select * from finish();
rollback;
