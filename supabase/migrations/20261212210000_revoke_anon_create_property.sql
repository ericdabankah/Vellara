-- Keep property creation behind an authenticated owner/manager session.
-- CREATE FUNCTION grants EXECUTE to PUBLIC by default unless explicitly revoked.
revoke execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text) to authenticated;
