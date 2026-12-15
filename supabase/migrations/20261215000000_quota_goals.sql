-- How far a plan's quota is to be used, set by the person by its line in the board's Limits (Oleg,
-- 15.12.2026: to leave more of Claude for themself, without turning it off for the agents):
--   plan: roles that choose evenly by the quotas spread their runs up to it, and go past it only when
--         none of their other quotas has room;
--   stop: at it no new run starts on the quota, in either mode.
-- A row a quota set by hand; none, the defaults (90 and 95). quota is the board's key, as in quota_off:
-- the app, or "antigravity:gemini" / "antigravity:claude-gpt".
create table public.quota_goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  quota text not null check (quota ~ '^[a-z]+(:[a-z0-9-]+)?$'),
  plan smallint not null default 90 check (plan between 1 and 100),
  stop smallint not null default 95 check (stop between 1 and 100),
  at timestamptz not null default now(),
  primary key (user_id, quota),
  check (plan <= stop)
);
alter table public.quota_goals enable row level security;
create policy "Own quota goals" on public.quota_goals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.quota_goals to authenticated;
grant select, insert, update, delete on public.quota_goals to service_role;
revoke all on public.quota_goals from anon;
