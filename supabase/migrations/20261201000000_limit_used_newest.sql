-- A limit's percent used now is its newest reading, everywhere: here (the rate a $), on the board and in
-- the orchestrator's choice (limit_latest). It was the most of the last half hour's readings, against an
-- app answering with an old figure (Antigravity, before the script asked it to refresh on 19.11.2026): a
-- limit reset within its week (Claude 97% to 55% on 1.12.2026) showed its old figure half an hour more.
create or replace view public.limit_rates with (security_invoker = true) as
with recent as (
  select * from public.limit_readings where at > now() - interval '40 days' and week_resets_at is not null
), newest as (
  select distinct on (user_id, app, quota) user_id, app, quota, at, week_resets_at
  from recent order by user_id, app, quota, at desc
), win as (
  select r.* from recent r join newest n using (user_id, app, quota)
  where r.week_resets_at between n.week_resets_at - interval '1 hour' and n.week_resets_at + interval '1 hour'
), keyed as (
  select user_id, app, quota, bool_or(wake_key_id is not null and window_cost_usd is not null) as any from win group by 1, 2, 3
), per_computer as (
  select distinct on (w.user_id, w.app, w.quota, w.wake_key_id) w.user_id, w.app, w.quota, w.wake_key_id, w.window_cost_usd
  from win w join keyed k using (user_id, app, quota)
  where w.window_cost_usd is not null and w.wake_key_id is not null and k.any
  order by w.user_id, w.app, w.quota, w.wake_key_id, w.at desc
), costs as (
  select user_id, app, quota, sum(window_cost_usd) as cost, count(*) as computers from per_computer group by 1, 2, 3
  union all
  select w.user_id, w.app, w.quota, max(w.window_cost_usd), 1 from win w join keyed k using (user_id, app, quota)
  where not k.any and w.window_cost_usd is not null group by 1, 2, 3
), used as (
  select distinct on (w.user_id, w.app, w.quota) w.user_id, w.app, w.quota, w.week_percent::numeric as week_percent
  from win w order by w.user_id, w.app, w.quota, w.at desc
)
select n.user_id, n.app, n.quota, n.week_resets_at, u.week_percent, c.cost as window_cost_usd, c.computers,
  case when c.cost > 0.5 then u.week_percent / c.cost end as per_dollar
from newest n join used u using (user_id, app, quota) left join costs c using (user_id, app, quota);

grant select on public.limit_rates to authenticated;
revoke all on public.limit_rates from anon;
