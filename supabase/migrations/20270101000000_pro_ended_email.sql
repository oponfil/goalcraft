-- An email when Pro has ended (supabase/functions/billing/ended.ts). On 1 January 2027 the Pro given
-- for the free launch ended, agents stopped starting over Free's 100 runs a week, and nobody was told.
-- Each end a person was told about is kept here, so it is told once. Only the billing function uses it.
create table public.pro_ended_emails (
  user_id uuid not null references auth.users on delete cascade,
  pro_until timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, pro_until)
);
alter table public.pro_ended_emails enable row level security;
revoke all on public.pro_ended_emails from public, anon, authenticated;
grant select, insert, delete on public.pro_ended_emails to service_role;

-- Those not seen since 2026 whose launch Pro has ended already are not written to now.
insert into public.pro_ended_emails (user_id, pro_until)
select a.user_id, a.pro_until from public.accounts a
join auth.users u on u.id = a.user_id
where a.plan = 'pro' and a.pro_until <= now() and u.last_sign_in_at < '2026-11-01';

-- Every hour, at five past. The route takes no input and only sends what is due, so it needs no key.
create extension if not exists pg_net;
select cron.schedule('pro-ended-emails', '5 * * * *', $$
  select net.http_post(url := 'https://wbnmtecgahwzwvcqenlk.supabase.co/functions/v1/billing/ended', timeout_milliseconds := 30000)
$$);
