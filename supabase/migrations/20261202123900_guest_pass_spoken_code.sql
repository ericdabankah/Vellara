-- Secure spoken-code fallback for guest QR passes.
alter table public.pass_tokens
  add column if not exists manual_code_hash text;

alter table public.pass_tokens
  drop constraint if exists pass_tokens_manual_code_hash_check;

alter table public.pass_tokens
  add constraint pass_tokens_manual_code_hash_check
  check (manual_code_hash is null or manual_code_hash ~ '^[0-9a-f]{64}$');

create unique index if not exists pass_tokens_manual_code_hash_key
  on public.pass_tokens (manual_code_hash)
  where manual_code_hash is not null;

create or replace function public.register_pass_failure(p_pass_token_id uuid)
returns smallint
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_failed smallint;
begin
  update public.pass_tokens
  set
    failed_attempts = least(failed_attempts + 1, 3),
    locked_at = case
      when failed_attempts + 1 >= 3 then coalesce(locked_at, now())
      else locked_at
    end
  where id = p_pass_token_id
    and used_at is null
    and revoked_at is null
  returning failed_attempts into v_failed;

  return coalesce(v_failed, 3);
end;
$function$;

revoke all on function public.register_pass_failure(uuid) from public, anon, authenticated;
grant execute on function public.register_pass_failure(uuid) to service_role;
