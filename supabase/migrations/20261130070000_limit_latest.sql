-- Each quota's newest reading (per person, app and quota), for the orchestrator to choose by. It read every
-- reading of the last two days and kept each quota's newest, but two computers send ~2,100 of them in two
-- days and a read returns at most 1,000, the oldest: it chose by readings two days old (Claude under 95%
-- when it was over, Antigravity's Claude at 3% with no 5-hour limit when that was at 100%).
create or replace view public.limit_latest with (security_invoker = true) as
select distinct on (user_id, app, quota) user_id, app, quota, at, week_percent, week_resets_at, session_percent, session_resets_at
from public.limit_readings
where at > now() - interval '40 days'
order by user_id, app, quota, at desc;

grant select on public.limit_latest to authenticated, service_role;
revoke all on public.limit_latest from anon;
