-- Keep the Owner Desk's live subscriptions aligned with the tables
-- consumed by desk-runtime.ts. Existing publication members are left intact.
alter publication supabase_realtime add table
  public.property_media,
  public.organization_phone_numbers,
  public.phone_number_channels,
  public.receptionist_number_routes,
  public.receptionist_instances;
