-- A start for another agent's reply to what the role wrote ("reply"), apart from one for a message to it:
-- like an answer to its question, it goes on in the conversation that wrote and is part of that run (the
-- card and the spending count a run as its start and what came back to it), for a role with a schedule
-- or without one.
alter table public.role_launches drop constraint if exists role_launches_reason_check;
alter table public.role_launches add constraint role_launches_reason_check
  check (reason in ('schedule', 'message', 'answer', 'reply', 'manual', 'agent'));
