-- Issued receipts and audit records are append-only, including for service-role writes.
create or replace function private.prevent_immutable_record_mutation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  raise exception '% records are append-only; create a correcting credit note or new audit event instead', TG_TABLE_NAME
    using errcode = '55000';
end;
$$;

revoke all on function private.prevent_immutable_record_mutation() from public, anon, authenticated;
grant execute on function private.prevent_immutable_record_mutation() to service_role;

drop trigger if exists receipts_prevent_mutation on public.receipts;
create trigger receipts_prevent_mutation
before update or delete on public.receipts
for each row execute function private.prevent_immutable_record_mutation();

drop trigger if exists audit_log_prevent_mutation on public.audit_log;
create trigger audit_log_prevent_mutation
before update or delete on public.audit_log
for each row execute function private.prevent_immutable_record_mutation();
