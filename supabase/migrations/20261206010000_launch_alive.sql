-- When the conversation a start opened last moved, as the wake script sees it (Google Antigravity: a new
-- step in it). A start whose agent hasn't called set_agent_state(work) yet but whose conversation is
-- working is not given to another executor: apply in job-search (6.12.2026) read its notes for ten
-- minutes first, and Claude, given the start meanwhile, applied for the same job.
alter table public.role_launches add column if not exists alive_at timestamptz;
