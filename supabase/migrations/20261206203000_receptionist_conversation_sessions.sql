-- Durable, tenant-scoped conversation sessions for VELLARA.
-- Owner-desk sessions are private to their creator. Guest-channel sessions are
-- visible only to authorised organisation/property staff. Provider integrations
-- will write guest sessions from trusted server-side functions.

create table if not exists public.receptionist_conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid,
  guest_id uuid,
  channel text not null check (channel in ('owner_desk', 'whatsapp', 'voice')),
  actor_type text not null check (actor_type in ('owner', 'guest')),
  status text not null default 'open' check (status in ('open', 'closed', 'escalated')),
  created_by uuid references auth.users(id) on delete cascade,
  provider_thread_ref text,
  title text not null default '' check (char_length(title) <= 120),
  metadata jsonb not null default '{}'::jsonb,
  last_message_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receptionist_conversations_channel_actor_check check (
    (channel = 'owner_desk' and actor_type = 'owner' and created_by is not null)
    or
    (channel in ('whatsapp', 'voice') and actor_type = 'guest')
  ),
  constraint receptionist_conversations_org_id_id_key unique (id, organization_id),
  constraint receptionist_conversations_property_scope_fk foreign key (organization_id, property_id)
    references public.properties(organization_id, id) on delete set null (property_id),
  constraint receptionist_conversations_guest_scope_fk foreign key (organization_id, guest_id)
    references public.guests(organization_id, id) on delete set null (guest_id),
  constraint receptionist_conversations_metadata_object check (jsonb_typeof(metadata) = 'object')
);

create unique index if not exists receptionist_conversations_provider_thread_uidx
  on public.receptionist_conversations (organization_id, channel, provider_thread_ref)
  where provider_thread_ref is not null;

create index if not exists receptionist_conversations_owner_recent_idx
  on public.receptionist_conversations (organization_id, created_by, last_message_at desc)
  where channel = 'owner_desk';

create index if not exists receptionist_conversations_property_recent_idx
  on public.receptionist_conversations (organization_id, property_id, last_message_at desc)
  where channel <> 'owner_desk';

create table if not exists public.receptionist_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null check (char_length(content) between 1 and 12000),
  tool_name text,
  tool_call_id text,
  delivery_status text not null default 'stored'
    check (delivery_status in ('stored', 'queued', 'sent', 'delivered', 'failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint receptionist_conversation_messages_session_scope_fk foreign key (conversation_id, organization_id)
    references public.receptionist_conversations(id, organization_id) on delete cascade,
  constraint receptionist_conversation_messages_metadata_object check (jsonb_typeof(metadata) = 'object')
);

create index if not exists receptionist_conversation_messages_history_idx
  on public.receptionist_conversation_messages (conversation_id, created_at asc, id asc);

create index if not exists receptionist_conversation_messages_org_recent_idx
  on public.receptionist_conversation_messages (organization_id, created_at desc);

alter table public.receptionist_conversations enable row level security;
alter table public.receptionist_conversation_messages enable row level security;

drop policy if exists receptionist_conversations_member_read on public.receptionist_conversations;
create policy receptionist_conversations_member_read
  on public.receptionist_conversations
  for select to authenticated
  using (
    (select private.is_organization_member(organization_id))
    and (
      (channel = 'owner_desk' and created_by = (select auth.uid()))
      or
      (
        channel <> 'owner_desk'
        and (
          (property_id is null and (select private.has_organization_role(organization_id, array['owner','manager']::text[])))
          or
          (property_id is not null and (select private.has_property_role(
            organization_id, property_id, array['owner','manager','operations']::text[]
          )))
        )
      )
    )
  );

drop policy if exists receptionist_conversations_owner_insert on public.receptionist_conversations;
create policy receptionist_conversations_owner_insert
  on public.receptionist_conversations
  for insert to authenticated
  with check (
    channel = 'owner_desk'
    and actor_type = 'owner'
    and created_by = (select auth.uid())
    and (select private.has_organization_role(organization_id, array['owner','manager','operations']::text[]))
    and (property_id is null or (select private.has_property_role(
      organization_id, property_id, array['owner','manager','operations']::text[]
    )))
  );

drop policy if exists receptionist_conversations_owner_update on public.receptionist_conversations;
create policy receptionist_conversations_owner_update
  on public.receptionist_conversations
  for update to authenticated
  using (
    channel = 'owner_desk'
    and created_by = (select auth.uid())
    and (select private.is_organization_member(organization_id))
  )
  with check (
    channel = 'owner_desk'
    and actor_type = 'owner'
    and created_by = (select auth.uid())
    and (select private.has_organization_role(organization_id, array['owner','manager','operations']::text[]))
    and (property_id is null or (select private.has_property_role(
      organization_id, property_id, array['owner','manager','operations']::text[]
    )))
  );

drop policy if exists receptionist_conversation_messages_member_read on public.receptionist_conversation_messages;
create policy receptionist_conversation_messages_member_read
  on public.receptionist_conversation_messages
  for select to authenticated
  using (
    exists (
      select 1
      from public.receptionist_conversations conversation
      where conversation.id = conversation_id
        and conversation.organization_id = receptionist_conversation_messages.organization_id
    )
  );

drop policy if exists receptionist_conversation_messages_owner_insert on public.receptionist_conversation_messages;
create policy receptionist_conversation_messages_owner_insert
  on public.receptionist_conversation_messages
  for insert to authenticated
  with check (
    role in ('user', 'assistant')
    and exists (
      select 1
      from public.receptionist_conversations conversation
      where conversation.id = conversation_id
        and conversation.organization_id = receptionist_conversation_messages.organization_id
        and conversation.channel = 'owner_desk'
        and conversation.created_by = (select auth.uid())
    )
  );

grant select, insert on public.receptionist_conversations to authenticated;
grant update (title, status, last_message_at, updated_at) on public.receptionist_conversations to authenticated;
grant select, insert on public.receptionist_conversation_messages to authenticated;
grant all on public.receptionist_conversations to service_role;
grant all on public.receptionist_conversation_messages to service_role;

comment on table public.receptionist_conversations is
  'Tenant-scoped VELLARA conversation sessions for owner desk, WhatsApp and voice channels.';
comment on table public.receptionist_conversation_messages is
  'Ordered conversation turns. System prompts and secrets must never be stored as messages.';
