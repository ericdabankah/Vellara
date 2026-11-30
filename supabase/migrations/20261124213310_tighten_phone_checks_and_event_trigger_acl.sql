alter table public.profiles
  drop constraint profiles_phone_e164_format,
  add constraint profiles_phone_e164_format
    check (phone_e164 is null or phone_e164 ~ '^\\+[1-9][0-9]{7,14}$');

alter table public.business_profiles
  drop constraint business_profiles_contact_phone_format,
  add constraint business_profiles_contact_phone_format
    check (contact_phone_e164 is null or contact_phone_e164 ~ '^\\+[1-9][0-9]{7,14}$');

-- RLS is enabled explicitly by the version-controlled migrations on each
-- application table. Do not revoke a function that is not created by this
-- migration history: fresh database replays must not depend on dashboard-only
-- DDL event triggers or manually installed functions.
