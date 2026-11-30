-- The plan each reading's account is on, as its app names it (Claude "Max 20×", Codex "Plus", Antigravity
-- "Google AI Pro", Grok Bot "Super", Kimi "Basic"), sent by the wake script from 2026-11-30.1: the board
-- names it, with its price where it knows it, by the used percent in $.
alter table public.limit_readings add column if not exists plan text check (char_length(plan) <= 40);
