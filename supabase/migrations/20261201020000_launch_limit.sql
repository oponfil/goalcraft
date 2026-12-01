-- The plans differ in one thing: how many runs Goalcraft starts a week. Funnels have no limit, and every
-- plan has Pro's five stages and six agents a zone (it was 3/10 funnels, 3/5 stages, 1/6 agents a zone). A run counts when Goalcraft starts
-- it anew: on the schedule (an agent without one, at the next_run_at it named, too) or the person's Run
-- now. What goes on in a run's conversation (an answer, a message, an agent's reply) doesn't count.
-- The week is Monday 00:00 to Monday in the person's time zone (accounts.time_zone). A start counts
-- while it waits or once it began; one that never began (skipped on pause, no executor in time) doesn't.
-- Free: 100 a week; Pro: no limit (cap null).

drop trigger if exists funnels_limit on public.funnels;
drop trigger if exists stages_limit on public.stages;
drop function if exists public.funnel_limit();
drop function if exists public.stage_limit();

-- A funnel keeps one supervisor; a zone up to six agents on every plan (what the board fits; stages are
-- up to five, as the MCP server's upsert_funnel takes).
create or replace function public.presence_zone_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  other text;
begin
  if new.zone is null then
    select p.agent into other from public.presence p
      where p.funnel_id = new.funnel_id and p.zone is null and p.agent <> new.agent;
    if other is not null then
      raise exception 'This funnel already has a supervisor: %.', other using errcode = 'check_violation';
    end if;
  elsif not exists (select 1 from public.presence p
                    where p.funnel_id = new.funnel_id and p.agent = new.agent and p.zone = new.zone)
     and (select count(*) from public.presence p
          where p.funnel_id = new.funnel_id and p.zone = new.zone and p.agent <> new.agent) >= 6 then
    raise exception 'Zone % is full: up to 6 agents a zone.', new.zone using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- A person's plan (my_plan is the caller's).
create or replace function public.plan_of(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when a.plan = 'pro' and (a.pro_until is null or a.pro_until > now()) then 'pro' else 'free' end
    from public.accounts a where a.user_id = u
  ), 'free')
$$;

-- This week's runs of a person: how many, how many the plan has (null: no limit), when the week began and ends.
create or replace function public.launch_week(u uuid)
returns table (used int, cap int, week_start timestamptz, resets_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with z as (
    select coalesce((select a.time_zone from public.accounts a where a.user_id = u), 'UTC') tz
  ), w as (
    select (date_trunc('week', now() at time zone z.tz) at time zone z.tz) s, z.tz from z
  )
  select
    (select count(*)::int from public.role_launches l
      where l.user_id = u and l.reason in ('schedule', 'manual') and l.created_at >= w.s
        and (l.ended_at is null or l.started_at is not null)),
    case public.plan_of(u) when 'pro' then null else 100 end,
    w.s,
    ((w.s at time zone w.tz) + interval '7 days') at time zone w.tz
  from w
$$;

-- The caller's own (the board).
create or replace function public.my_launch_week()
returns table (used int, cap int, week_start timestamptz, resets_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from public.launch_week((select auth.uid()))
$$;

-- No new run over the week's limit: neither on the schedule (the orchestrator checks it first) nor Run now.
create or replace function public.launch_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  if new.reason in ('schedule', 'manual') then
    select * into w from public.launch_week(new.user_id);
    if w.cap is not null and w.used >= w.cap then
      raise exception 'launch_limit: the % plan starts % runs a week; this week''s are used up until %.',
        public.plan_of(new.user_id), w.cap, w.resets_at using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger role_launches_limit before insert on public.role_launches
  for each row execute function public.launch_limit();

revoke all on function public.plan_of(uuid) from public, anon, authenticated;
revoke all on function public.launch_week(uuid) from public, anon, authenticated;
revoke all on function public.launch_limit() from public, anon, authenticated;
grant execute on function public.plan_of(uuid) to service_role;
grant execute on function public.launch_week(uuid) to service_role;
revoke all on function public.my_launch_week() from public, anon;
grant execute on function public.my_launch_week() to authenticated, service_role;
