-- create_property is an authenticated workspace operation, never an anonymous RPC.
revoke execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_property(uuid,text,text,text,text,text,text,text,text,text) to authenticated;
