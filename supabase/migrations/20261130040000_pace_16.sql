-- The pace goes to ×1/16 and ×16 too (one more step each way).
alter table public.pace_changes drop constraint if exists pace_changes_pace_check;
alter table public.pace_changes add constraint pace_changes_pace_check check (pace in (0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16));
