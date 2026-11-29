-- A role has each app once (once per computer it names): two saves of Launch at the same time (the card
-- closed and opened again while the first was on its way) each deleted the executors and then each
-- inserted its own, so the job search's "search" got every app twice. The copies go (the first of each
-- kept), positions are counted again from 0, and a second copy can't be inserted any more.
delete from public.role_executors e using public.role_executors d
  where e.funnel_id = d.funnel_id and e.agent = d.agent and e.app = d.app and coalesce(e.computer, '') = coalesce(d.computer, '')
    and (e.position > d.position or (e.position = d.position and e.id > d.id));

update public.role_executors e set position = r.n - 1
  from (select id, row_number() over (partition by funnel_id, agent order by position, id) as n from public.role_executors) r
  where e.id = r.id and e.position <> r.n - 1;

create unique index if not exists role_executors_once on public.role_executors (funnel_id, agent, app, coalesce(computer, ''));
