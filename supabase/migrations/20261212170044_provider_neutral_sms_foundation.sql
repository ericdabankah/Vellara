-- Provider-neutral SMS channel foundation. No live database is changed by this file.
-- SMS providers are selected per tenant and resolved behind the shared adapter contract.

alter table public.phone_number_channels
  drop constraint if exists phone_number_channels_channel_check;
alter table public.phone_number_channels
  add constraint phone_number_channels_channel_check
  check (channel in ('voice', 'whatsapp', 'sms'));

alter table public.receptionist_number_routes
  drop constraint if exists receptionist_number_routes_channel_check;
alter table public.receptionist_number_routes
  add constraint receptionist_number_routes_channel_check
  check (channel in ('voice', 'whatsapp', 'sms'));

alter table public.receptionist_conversations
  drop constraint if exists receptionist_conversations_channel_check;
alter table public.receptionist_conversations
  add constraint receptionist_conversations_channel_check
  check (channel in ('owner_desk', 'whatsapp', 'voice', 'sms'));

alter table public.receptionist_conversations
  drop constraint if exists receptionist_conversations_channel_actor_check;
alter table public.receptionist_conversations
  add constraint receptionist_conversations_channel_actor_check check (
    (channel = 'owner_desk' and actor_type = 'owner' and created_by is not null)
    or
    (channel in ('whatsapp', 'voice', 'sms') and actor_type = 'guest')
  );

alter table public.receptionist_channel_events
  drop constraint if exists receptionist_channel_events_channel_check;
alter table public.receptionist_channel_events
  add constraint receptionist_channel_events_channel_check
  check (channel in ('whatsapp', 'voice', 'sms'));

alter table public.receptionist_channel_events
  drop constraint if exists receptionist_channel_events_provider_check;
alter table public.receptionist_channel_events
  add constraint receptionist_channel_events_provider_check
  check (provider ~ '^[a-z][a-z0-9_-]{1,39}$');

alter table public.phone_number_channels
  add column if not exists provider_code text,
  add column if not exists provider_config jsonb not null default '{}'::jsonb;

alter table public.phone_number_channels
  add constraint phone_number_channels_provider_code_format
    check (provider_code is null or provider_code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  add constraint phone_number_channels_provider_config_object
    check (jsonb_typeof(provider_config) = 'object');

-- SMS sender IDs are provider-specific and may not be phone-number IDs.
-- Reuse the encrypted credential column, but only after the server-side
-- credential encryption helper has been generalized for channel-specific AAD.
comment on column public.phone_number_channels.provider_code is
  'Non-secret adapter identifier selected for this tenant channel, e.g. mnotify, twilio, hubtel.';
comment on column public.phone_number_channels.provider_config is
  'Non-secret provider settings only. API keys, tokens and passwords must remain encrypted in credentials_ciphertext.';

-- Expose only the non-secret provider code; encrypted credentials remain server-only.
grant select (provider_code) on public.phone_number_channels to authenticated;
