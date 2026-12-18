-- "Get key" by a computer in the spending card's scripts (18.12.2026): the person asks that computer's
-- wake script to get Claude Code's year-long key (`claude setup-token`), as `claude-key` does in a
-- terminal there. The wake function hands the ask to the script once (claude_key: true in its answer)
-- and clears it; an ask older than an hour is dropped. The board sets it as the person (the table's
-- grants and the "Own wake key" policy cover the column).
alter table public.wake_keys add column if not exists claude_key_asked_at timestamptz;
