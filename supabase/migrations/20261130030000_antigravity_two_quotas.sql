-- Antigravity has two quotas, its Gemini models' and its Claude and GPT ones': a role may now have two
-- Antigravity executors, one a quota (Launch shows them as Antigravity Gemini and Antigravity Claude), so
-- it can run on both and Evenly uses both. Each app is still once a role (once per computer it names);
-- Antigravity once per quota, by its model as the orchestrator counts it (Claude or GPT in its name: that
-- one; else, none named too, Gemini).
drop index if exists public.role_executors_once;
create unique index role_executors_once on public.role_executors (funnel_id, agent, app, coalesce(computer, ''),
  (app = 'antigravity' and lower(coalesce(model, '')) ~ '(claude|gpt)'));
