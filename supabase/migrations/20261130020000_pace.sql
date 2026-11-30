-- The pace: one setting for all of a person's agents, how much faster or slower than their schedules they
-- run (2^n from 1/8 to 8; see supabase/functions/_shared/pace.ts for how the orchestrator applies it).
-- Each change is a row: the newest is the pace now, and the rows are its history on the board (who set it,
-- when, why). The person sets it on the board (Limits); an agent with set_pace through the MCP server
-- (agent and funnel_id set, a reason required).
create table public.pace_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  pace numeric not null check (pace in (0.125, 0.25, 0.5, 1, 2, 4, 8)),
  funnel_id uuid references public.funnels (id) on delete set null,
  agent text,
  reason text check (char_length(reason) <= 300)
);
create index pace_changes_user_at on public.pace_changes (user_id, at desc);

alter table public.pace_changes enable row level security;
create policy "Own pace" on public.pace_changes for select to authenticated
  using ((select auth.uid()) = user_id);
-- The person sets it as themselves (no agent).
create policy "Set own pace" on public.pace_changes for insert to authenticated
  with check ((select auth.uid()) = user_id and agent is null and funnel_id is null);

grant select, insert on public.pace_changes to authenticated;
grant select, insert, update, delete on public.pace_changes to service_role;
revoke all on public.pace_changes from anon;
