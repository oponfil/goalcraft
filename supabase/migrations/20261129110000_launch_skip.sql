-- The executors that didn't start a start: its next try is given to the others. Only that start's tries
-- leave them out (the next start tries every executor in its order again); it used to be every start
-- of the role for an hour after one failed.
alter table public.role_launches add column if not exists skip_executors uuid[] not null default '{}';
