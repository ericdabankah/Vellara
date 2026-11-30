-- Reconcile the subscription catalog privileges recorded in the live
-- Supabase migration history (20261128181613).
--
-- The catalog is intentionally readable by browser clients, but must never
-- be writable by anon or authenticated roles.

revoke all privileges on table public.subscription_plans from anon, authenticated;
revoke all privileges on table public.subscription_prices from anon, authenticated;

grant select on table public.subscription_plans to anon, authenticated;
grant select on table public.subscription_prices to anon, authenticated;
