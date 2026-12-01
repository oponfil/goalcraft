-- One time zone a person, for every role's schedule (it was one a role, Asia/Ho_Chi_Minh for every role
-- whoever and wherever the person was): set in the profile menu, the browser's when there is none yet.
-- role_launch.time_zone follows it: a new role takes it, a change in the profile moves every role.
alter table public.accounts add column if not exists time_zone text check (time_zone is null or char_length(time_zone) <= 64);

-- Those with roles already: the zone their roles have (the most common).
update public.accounts a set time_zone = r.tz
from (select user_id, mode() within group (order by time_zone) as tz from public.role_launch group by user_id) r
where a.user_id = r.user_id and a.time_zone is null;

-- A role's zone is always its person's (set_launch's time_zone, or none given, can't make it another).
create or replace function public.role_time_zone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.time_zone := coalesce((select time_zone from public.accounts where user_id = new.user_id), new.time_zone);
  return new;
end $$;
create trigger role_launch_time_zone before insert or update on public.role_launch
  for each row execute function public.role_time_zone();
alter table public.role_launch alter column time_zone set default 'UTC';

-- The person sets it (a real IANA zone): every role of theirs moves to it.
create or replace function public.set_time_zone(tz text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = tz) then
    raise exception 'unknown time zone %', tz;
  end if;
  update public.accounts set time_zone = tz where user_id = (select auth.uid());
  update public.role_launch set time_zone = tz where user_id = (select auth.uid()) and time_zone <> tz;
end $$;
revoke all on function public.set_time_zone(text) from public, anon;
grant execute on function public.set_time_zone(text) to authenticated;
revoke all on function public.role_time_zone() from public, anon, authenticated;
