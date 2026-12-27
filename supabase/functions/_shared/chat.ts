// A role's conversations: which app a link is in, which computer it is on, and the one a role goes on in.
// Shared by the orchestrator, which offers it to the wake script, and the MCP server, which keeps the role's
// link when its agent leaves it out. A new conversation loses what the role's own one remembers, so it is the
// last resort: only for a role that has none on that app and computer, or one that opens a new one every run.
type Row = any

// The app a conversation is in, by its link, when the wake script can go on in it (Claude Code's
// --resume, codex exec resume, a Grok Bot bot's one conversation, an Antigravity conversation named by its
// id: agentapi send-message); null for one it can't (antigravity:// alone, a web chat).
export function chatApp(url: string | null | undefined): string | null {
  if (!url) return null
  return /^claude:/i.test(url) ? 'claude' : /^codex:/i.test(url) ? 'codex' : /^grokbot:/i.test(url) ? 'grok'
    : /^antigravity:\/\/[0-9a-f-]{36}$/i.test(url) ? 'antigravity' : null
}

const CHAT_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
export const chatId = (url: string | null | undefined): string | null => CHAT_ID.exec(url ?? '')?.[0]?.toLowerCase() ?? null

// The computer a conversation of the agent is on: that of the start whose run worked in it (its link may
// be written two ways, claude://resume?session=<id> and the app's own, so it is matched by its id).
export async function chatPc(admin: any, funnelId: string, agent: string, url: string | null): Promise<string | null> {
  if (chatApp(url) === 'grok') return null  // the bot's conversation is in Grok Bot, reached from any computer
  const id = chatId(url)
  if (!id) return null
  const { data } = await admin.from('agent_runs').select('launch:role_launches!agent_runs_launch_id_fkey (computer)')
    .eq('funnel_id', funnelId).eq('agent', agent).like('chat_url', `%${id}%`).not('launch_id', 'is', null)
    .order('started_at', { ascending: false }).limit(1)
  return (data?.[0] as any)?.launch?.computer ?? null
}

// The agent's conversations by its runs, the newest first, each once, with the computer it is on when known.
async function pastChats(admin: any, funnelId: string, agent: string): Promise<{ url: string, app: string, computer: string | null }[]> {
  const { data } = await admin.from('agent_runs').select('chat_url, launch:role_launches!agent_runs_launch_id_fkey (computer)')
    .eq('funnel_id', funnelId).eq('agent', agent).not('chat_url', 'is', null).order('started_at', { ascending: false }).limit(300)
  const chats = new Map<string, { url: string, app: string, computer: string | null }>()
  for (const r of (data ?? []) as Row[]) {
    const app = chatApp(r.chat_url)
    if (!app) continue
    const key = chatId(r.chat_url) ?? r.chat_url, computer = app === 'grok' ? null : r.launch?.computer ?? null
    const c = chats.get(key)
    if (!c) chats.set(key, { url: r.chat_url, app, computer })
    else c.computer ??= computer
  }
  return [...chats.values()]
}

// The role's own conversation on an app and computer: the one its link leads to (now), else its newest there
// by its runs. The link leads to the last run's only, so a run on another app or computer (a limit used up, a
// spare computer), or one whose agent named no chat, made the next start here begin a new conversation.
export async function ownChat(admin: any, funnelId: string, agent: string, app: string, computer: string | null, now: string | null): Promise<string | null> {
  if (chatApp(now) === app) {
    const pc = await chatPc(admin, funnelId, agent, now)
    if (!pc || !computer || pc === computer) return now
  }
  const past = (await pastChats(admin, funnelId, agent)).filter(c => c.app === app)
  return (past.find(c => app === 'grok' || !computer || c.computer === computer) ?? past.find(c => !c.computer))?.url ?? null
}

// The conversation of the agent's last run that named one, on one of these apps: where a message to it goes
// on when its link is empty.
export async function lastChat(admin: any, funnelId: string, agent: string, apps: string[]): Promise<string | null> {
  return (await pastChats(admin, funnelId, agent)).find(c => apps.includes(c.app))?.url ?? null
}
