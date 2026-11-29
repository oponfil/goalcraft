-- A limit's rate a $ worked out here, from every computer's readings together. Each reading now says which
-- computer's script sent it (wake_key_id, set by the wake function from its key). With its percent, a
-- script sends what the plan's models cost on its computer since the limit's window began (a week before
-- it resets; Kimi's month): the rate is the percent used now over the sum of those costs, the newest of
-- each computer in this window. The board took one computer's: two read Antigravity's Gemini quota, and
-- the one with $1.63 of runs there made it 46% a $ where it was 0.96%, every other reading.
alter table public.limit_readings add column if not exists wake_key_id uuid references public.wake_keys (id) on delete set null;

-- Per user and quota (app, quota): the window of its newest reading, the percent used now (the most of
-- this window's readings in the half hour before the newest: one from an app that answered with an old
-- figure doesn't pull it back), the cost there of all its computers, how many, and the rate (percent per $,
-- when they cost over $0.50). Readings from before computers were told apart (no wake_key_id) count only
-- while a window has none that are, and then their largest cost (the computer where most was spent).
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
  select w.user_id, w.app, w.quota, max(w.week_percent) as week_percent
  from win w join newest n using (user_id, app, quota) where w.at >= n.at - interval '30 minutes' group by 1, 2, 3
)
select n.user_id, n.app, n.quota, n.week_resets_at, u.week_percent, c.cost as window_cost_usd, c.computers,
  case when c.cost > 0.5 then u.week_percent / c.cost end as per_dollar
from newest n join used u using (user_id, app, quota) left join costs c using (user_id, app, quota);

grant select on public.limit_rates to authenticated;
revoke all on public.limit_rates from anon;
