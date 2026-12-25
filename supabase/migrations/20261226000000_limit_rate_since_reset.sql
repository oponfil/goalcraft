-- A quota reset within its week: the rate a $ from what was spent since, not the whole week's cost.
-- Google emptied Antigravity's Gemini quota on 25.12.2026 (23.73% to 0.04% between 06:42 and 07:23 in
-- Vietnam) and left the week's end where it was. The cost went on from the week's start: $690 over the
-- 7.41% used since made the whole week $9,300, where it is ~$2,300 ($512 over 23.73% before the reset,
-- $170 over 7.37% after it, $2,231 over 97% the week before), so roles were given four times the runs
-- the quota has. (Claude's already went by stretches between resets.)
--   A reset: a reading more than 5 points under the one before it, or 2 points and less than half of it
--   (Google also corrects its figure down by a point or two). A part, from one to the next, is measured
--   by each computer's cost growing within it; the newest part of 3 points or more counts, so just after
--   a reset it is the part before. A week with no reset is worked out as before.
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
), dropped as (  -- every quota's but Claude's
  select w.user_id, w.app, w.quota, w.wake_key_id, w.at, w.week_percent::numeric as pct, w.window_cost_usd::numeric as cost,
    lag(w.week_percent::numeric) over (partition by w.user_id, w.app, w.quota order by w.at) as was
  from win w where w.app <> 'claude'
), parted as (
  select *, sum(case when pct < was - 5 or (pct <= was - 2 and pct < was / 2) then 1 else 0 end)
      over (partition by user_id, app, quota order by at) as part,
    (pct < was - 5 or (pct <= was - 2 and pct < was / 2)) is true as reset,
    cost - lag(cost) over (partition by user_id, app, quota, wake_key_id order by at) as grown
  from dropped where cost is not null
), parts as (  -- the reading that shows a reset holds what was spent before it: its cost isn't the new part's
  select user_id, app, quota, part, max(part) over (partition by user_id, app, quota) as last_part,
    (array_agg(pct order by at desc))[1] - case when part = 0 then 0 else (array_agg(pct order by at))[1] end as gained,
    coalesce(sum(greatest(coalesce(grown, case when part = 0 then cost end), 0)) filter (where not reset), 0) as spent
  from parted group by 1, 2, 3, 4
), since_reset as (
  select distinct on (user_id, app, quota) user_id, app, quota, gained / spent as per_dollar,
    case when gained < 3 then 'week' when part = last_part then 'stretch' else 'earlier' end as rate_from
  from parts where last_part > 0 and spent > 0.5 and gained > 0
  order by user_id, app, quota, (gained >= 3) desc, part desc
)
select n.user_id, n.app, n.quota, n.week_resets_at, u.week_percent, c.cost as window_cost_usd, c.computers,
  coalesce(b.per_dollar, s.per_dollar, case when c.cost > 0.5 then u.week_percent / c.cost end) as per_dollar,
  case when b.per_dollar is not null then b.rate_from when s.per_dollar is not null then s.rate_from when c.cost > 0.5 then 'week' end as rate_from
from newest n join used u using (user_id, app, quota) left join costs c using (user_id, app, quota)
  left join best b using (user_id, app, quota) left join since_reset s using (user_id, app, quota);

grant select on public.limit_rates to authenticated;
revoke all on public.limit_rates from anon;
