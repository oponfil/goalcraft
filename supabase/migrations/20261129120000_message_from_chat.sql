-- The conversation an agent wrote a message from (its run's chat link): the reply wakes it there, so
-- whoever asked gets the answer in the conversation that asked, not in a newer one or a new one.
alter table public.agent_messages add column if not exists from_chat text check (char_length(from_chat) <= 500);
