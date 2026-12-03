-- Trusted, service-role-only creation of pending Retell / Meta connections.
-- Provider identity is not considered verified until a separate trusted provider
-- verification step activates the row.

begin;

create or replace function public.create_pending_receptionist_provider_connection(
  p_organization_id uuid,
  p_phone_number_id uuid,
  p_provider text,
  p_provider_connection_id text,
  p_provider_account_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_channel text;
  v_connection_id uuid;
begin
  if p_organization_id is null
     or p_phone_number_id is null
     or p_provider is null
     or p_provider not in ('retell', 'meta')
     or p_provider_connection_id is null
     or char_length(btrim(p_provider_connection_id)) not between 1 and 255
     or (p_provider_account_id is not null
         and char_length(btrim(p_provider_account_id)) not between 1 and 255)
  then
    raise exception using errcode = '22023', message = 'Invalid provider connection input';
  end if;

  v_channel := case p_provider
    when 'retell' then 'voice'
    when 'meta' then 'whatsapp'
  end;

  -- A provider connection may only be attached to an already verified,
  -- active VELLARA phone number and a channel provisioned for that number.
  if not exists (
    select 1
    from public.organization_phone_numbers opn
    join public.phone_number_channels pnc
      on pnc.organization_id = opn.organization_id
     and pnc.phone_number_id = opn.id
     and pnc.channel = v_channel
    where opn.organization_id = p_organization_id
      and opn.id = p_phone_number_id
      and opn.status = 'active'
      and opn.verification_status = 'verified'
      and pnc.status in ('pending', 'active')
  ) then
    raise exception using errcode = '23503', message = 'Verified active phone channel not found';
  end if;

  insert into private.receptionist_provider_connections (
    organization_id,
    phone_number_id,
    channel,
    provider,
    provider_connection_id,
    provider_account_id,
    status,
    verified_at
  )
  values (
    p_organization_id,
    p_phone_number_id,
    v_channel,
    p_provider,
    btrim(p_provider_connection_id),
    nullif(btrim(p_provider_account_id), ''),
    'pending',
    null
  )
  returning id into v_connection_id;

  return v_connection_id;
end;
$function$;

revoke all on function public.create_pending_receptionist_provider_connection(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_pending_receptionist_provider_connection(uuid, uuid, text, text, text)
  to service_role;

comment on function public.create_pending_receptionist_provider_connection(uuid, uuid, text, text, text) is
  'Creates an unverified pending provider connection after trusted backend authorization. Never activates a connection; only a separate provider verification process may do that.';

commit;
