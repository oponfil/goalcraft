-- Claude's rate a $ from the week's longest stretches, not the used percent over the week's whole cost.
-- Anthropic gives one percent for the whole account, and some of what spends it is never counted here:
-- claude.ai and the Claude app's chats, cloud sessions, a computer whose Claude Code is signed out (the
-- Mac from 4.12.2026). All of that only makes a percent look cheaper, so the dearest long stretch of the
-- week (the most $ a percent) is the nearest to the plan's own rate; Anthropic doesn't change a plan's
-- limit within a week. And a limit reset within its week (97% to 55% on 30.11.2026, 16:50 UTC) starts a
-- new stretch: the whole week's cost over the percent after it made a percent cost $38, not $23.
--   An hour's percent is its newest reading; its cost, every computer's readings within it (each the cost
--   since that computer's reading before, so one after a gap of more than half an hour, the script asleep,
--   is left out: it can only make a stretch look cheaper). A stretch counts from 20 points up: shorter ones
--   swing with the work (Opus' long cached sessions on 29.11 came to $40 a percent over 5 points, $23 over
--   the week). Until the week has one, the newest week that had; with none, the old way.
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
), readings as (  -- Claude's, from scripts that say which computer sent them (2026-11-29.2 on)
  select user_id, app, quota, at, week_percent::numeric as pct, coalesce(cost_usd, 0)::numeric as cost,
    date_trunc('hour', week_resets_at + interval '30 minutes') as week,
    lag(at) over (partition by wake_key_id order by at) as before
  from recent where app = 'claude' and wake_key_id is not null
), hours as (
  select user_id, app, quota, week, date_trunc('hour', at) as hour, (array_agg(pct order by at desc))[1] as pct,
    coalesce(sum(cost) filter (where before >= at - interval '30 minutes'), 0) as cost
  from readings group by 1, 2, 3, 4, 5
), resets as (
  select *, case when pct < lag(pct) over w - 2 then 1 else 0 end as reset from hours
  window w as (partition by user_id, app, quota, week order by hour)
), runs as (
  select *, sum(reset) over w as part, sum(cost) over w as spent from resets
  window w as (partition by user_id, app, quota, week order by hour)
), stretches as (
  select a.user_id, a.app, a.quota, a.week, min((b.pct - a.pct) / (b.spent - a.spent)) as per_dollar
  from runs a join runs b on b.user_id = a.user_id and b.app = a.app and b.quota = a.quota and b.week = a.week
    and b.part = a.part and b.hour > a.hour
  where b.pct - a.pct >= 20 and b.pct < 99.5 and b.spent - a.spent > 1
  group by 1, 2, 3, 4
), best as (
  select distinct on (n.user_id, n.app, n.quota) n.user_id, n.app, n.quota, s.per_dollar,
    case when s.week = date_trunc('hour', n.week_resets_at + interval '30 minutes') then 'stretch' else 'earlier' end as rate_from
  from newest n join stretches s using (user_id, app, quota)
  where s.week <= date_trunc('hour', n.week_resets_at + interval '30 minutes')
  order by n.user_id, n.app, n.quota, s.week desc
)
select n.user_id, n.app, n.quota, n.week_resets_at, u.week_percent, c.cost as window_cost_usd, c.computers,
  coalesce(b.per_dollar, case when c.cost > 0.5 then u.week_percent / c.cost end) as per_dollar,
  case when b.per_dollar is not null then b.rate_from when c.cost > 0.5 then 'week' end as rate_from
from newest n join used u using (user_id, app, quota) left join costs c using (user_id, app, quota)
  left join best b using (user_id, app, quota);

grant select on public.limit_rates to authenticated;
revoke all on public.limit_rates from anon;
