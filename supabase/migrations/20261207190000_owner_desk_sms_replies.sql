-- Authenticated Owner Desk SMS replies.
-- The browser supplies only the conversation and text. The database derives
-- the guest destination, active verified business number, provider and sender.

create or replace function public.enqueue_owner_sms_outbox(
  p_organization_id uuid,
  p_conversation_id uuid,
  p_message_text text,
  p_idempotency_key text,
  p_actor_user_id uuid
)
returns table(outbox_id uuid, message_id uuid, outbox_status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_outbox_id uuid;
  v_message_id uuid;
  v_status text;
  v_existing_conversation_id uuid;
  v_existing_message_text text;
  v_phone_number_id uuid;
  v_recipient_e164 text;
  v_sender_id text;
  v_provider_code text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_organization_id is null or p_conversation_id is null or p_actor_user_id is null
    or char_length(btrim(coalesce(p_message_text,''))) not between 1 and 1600
    or coalesce(p_idempotency_key,'') !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid owner SMS request' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.organizations o
    join public.organization_memberships m on m.organization_id = o.id
    where o.id = p_organization_id
      and o.status = 'active'
      and m.user_id = p_actor_user_id
      and m.status = 'active'
      and m.role::text in ('owner','manager')
  ) then
    raise exception 'owner or manager access required' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || p_idempotency_key, 0));

  select o.id, o.message_id, o.status, o.conversation_id, m.content
    into v_outbox_id, v_message_id, v_status, v_existing_conversation_id, v_existing_message_text
  from public.sms_outbox o
  join public.receptionist_conversation_messages m
    on m.id = o.message_id and m.organization_id = o.organization_id
  where o.organization_id = p_organization_id
    and o.idempotency_key = p_idempotency_key;
  if v_outbox_id is not null then
    if v_existing_conversation_id <> p_conversation_id or v_existing_message_text <> btrim(p_message_text) then
      raise exception 'SMS idempotency key was already used for a different request' using errcode = '23505';
    end if;
    outbox_id := v_outbox_id;
    message_id := v_message_id;
    outbox_status := v_status;
    return next;
    return;
  end if;

  select
    p.id,
    g.phone_e164,
    c.provider_config ->> 'sender_id',
    c.provider_code
  into
    v_phone_number_id,
    v_recipient_e164,
    v_sender_id,
    v_provider_code
  from public.receptionist_conversations conv
  join public.guests g
    on g.organization_id = conv.organization_id
   and g.id = conv.guest_id
  join public.receptionist_number_routes r
    on r.organization_id = conversation.organization_id
   and r.channel = 'sms'
   and r.is_enabled
  join public.organization_phone_numbers p
    on p.organization_id = r.organization_id
   and p.id = r.phone_number_id
   and p.status = 'active'
   and p.verification_status = 'verified'
  join public.phone_number_channels c
    on c.organization_id = r.organization_id
   and c.phone_number_id = r.phone_number_id
   and c.channel = 'sms'
   and c.status = 'active'
   and c.credentials_ciphertext is not null
   and c.provider_code is not null
  join public.receptionist_instances ri
    on ri.organization_id = r.organization_id
   and ri.id = r.receptionist_instance_id
   and ri.status = 'active'
  where conv.id = p_conversation_id
    and conversation.organization_id = p_organization_id
    and conv.channel = 'sms'
    and conv.actor_type = 'guest'
    and conv.status in ('open','escalated')
    and g.phone_e164 is not null
  order by r.priority asc
  limit 1;

  if v_phone_number_id is null or v_recipient_e164 is null
    or v_sender_id is null or v_provider_code is null then
    raise exception 'conversation has no active verified SMS route or guest number' using errcode = '23514';
  end if;

  insert into public.receptionist_conversation_messages (
    conversation_id, organization_id, role, content, delivery_status, metadata
  ) values (
    p_conversation_id, p_organization_id, 'assistant', btrim(p_message_text),
    'queued',
    jsonb_build_object(
      'channel','sms',
      'sender_type','owner',
      'sender_user_id',p_actor_user_id,
      'outbox_idempotency_key',p_idempotency_key
    )
  ) returning id into v_message_id;

  insert into public.sms_outbox (
    organization_id, conversation_id, message_id, phone_number_id,
    recipient_e164, sender_id, message_text, idempotency_key, provider_code,
    status, next_attempt_at
  ) values (
    p_organization_id, p_conversation_id, v_message_id, v_phone_number_id,
    v_recipient_e164, v_sender_id, btrim(p_message_text), p_idempotency_key, v_provider_code,
    'queued', now()
  ) returning id into v_outbox_id;

  update public.receptionist_conversations
    set last_message_at = now(), updated_at = now()
  where id = p_conversation_id and organization_id = p_organization_id;

  outbox_id := v_outbox_id;
  message_id := v_message_id;
  outbox_status := 'queued';
  return next;
end;
$$;

revoke all on function public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid) to service_role;

comment on function public.enqueue_owner_sms_outbox(uuid,uuid,text,text,uuid) is
  'Queues an authenticated owner/manager SMS reply. Destination, sender and provider are derived from the tenant conversation and active verified route; message and outbox are committed atomically.';
