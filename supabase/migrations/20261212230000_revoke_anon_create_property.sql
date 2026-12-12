-- CREATE FUNCTION grants EXECUTE to PUBLIC by default. Keep property
-- creation behind the authenticated owner/manager authorization checks.
revoke execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text)
  from public, anon;

grant execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text)
  to authenticated;
