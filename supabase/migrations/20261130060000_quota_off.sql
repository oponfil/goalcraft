-- A plan's quota turned off by the person (the switch by its line in the board's Limits): Goalcraft starts
-- no role on it, with any executor whose quota it is (Claude, Codex, Antigravity's Gemini or its Claude,
-- Grok Bot), until it is turned on again. A row a quota that is off; none, every one on (the default).
-- quota is the board's key: the app, or "antigravity:gemini" / "antigravity:claude-gpt".
create table public.quota_off (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  quota text not null check (quota ~ '^[a-z]+(:[a-z0-9-]+)?$'),
  at timestamptz not null default now(),
  primary key (user_id, quota)
);
alter table public.quota_off enable row level security;
create policy "Own quotas off" on public.quota_off for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, delete on public.quota_off to authenticated;
grant select, insert, update, delete on public.quota_off to service_role;
revoke all on public.quota_off from anon;
