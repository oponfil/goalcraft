-- The conversation a start opened, when its app says which (Google Antigravity's agentapi prints it): the
-- wake script sends it once the conversation is there, and the agent's chat_url is that conversation's
-- link (antigravity://<id>), so an answer or a message later goes on in it (agentapi send-message).
alter table public.role_launches add column if not exists opened_chat text;
