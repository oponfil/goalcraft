// What set_agent_state means for a role the orchestrator starts (see supabase/functions/wake/orchestrator.ts):
// work begins the start the wake script took for it, sleep and pause end it; with a schedule the role
// wakes on it, not when its agent says, and without one an agent that names no time goes on pause.
import cronParser from 'npm:cron-parser@4.9.0'
import { chatApp, chatId, ownChat } from '../_shared/chat.ts'

type Db = any

export function cronNext(expr: string, tz: string, at = new Date()): string | null {
  try { return cronParser.parseExpression(expr, { currentDate: at, tz }).next().toDate().toISOString() } catch { return null }
}

// The shortest time between two starts of a cron, in minutes, from its minute field (a role runs at
// most every 10 minutes): its minutes in an hour, and the next hour's first after the last.
export function cronMinGap(cron: string) {
  const field = (cron || '').trim().split(/\s+/)[0];
  if (!field) return 60;
  const mins = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) return 60;
    const [a, b] = m[1] === '*' ? [0, 59] : m[1].split('-').map(Number).concat(m[1].includes('-') ? [] : [m[2] ? 59 : Number(m[1])]);
    for (let x = a; x <= b; x += Number(m[2] || 1)) mins.add(x);
  }
  const list = [...mins].sort((x, y) => x - y);
  if (!list.length) return 60;
  let gap = 60 - list[list.length - 1] + list[0];
  for (let i = 1; i < list.length; i++) gap = Math.min(gap, list[i] - list[i - 1]);
  return gap;
}
export const MIN_GAP = 10;

// The role's launch settings, or null for an agent the orchestrator doesn't start.
export async function roleOf(admin: Db, funnelId: string, agent: string) {
  // Every agent has Launch; it is a role Goalcraft starts only with an executor on.
  const [{ data }, { count }] = await Promise.all([
    admin.from('role_launch').select('schedule, schedule_on, time_zone').eq('funnel_id', funnelId).eq('agent', agent).maybeSingle(),
    admin.from('role_executors').select('agent', { count: 'exact', head: true }).eq('funnel_id', funnelId).eq('agent', agent).eq('enabled', true),
  ])
  return data && count ? data : null
}

// The agent begins a run: the start a script took for it and the agent has not begun yet is this one.
export async function beginLaunch(admin: Db, funnelId: string, agent: string, runId: number | null) {
  const { data } = await admin.from('role_launches').select('id, app, model').eq('funnel_id', funnelId).eq('agent', agent)
    .not('claimed_at', 'is', null).is('started_at', null).is('ended_at', null).order('claimed_at', { ascending: false }).limit(1)
  const l = data?.[0]
  if (!l) return
  await admin.from('role_launches').update({ started_at: new Date().toISOString(), ...(runId != null && { run_id: runId }) }).eq('id', l.id)
  if (runId != null) await admin.from('agent_runs').update({ app: l.app, model: l.model, launch_id: l.id }).eq('id', runId)
}

// Which app the role's start now going runs on (begun, not ended), if Goalcraft started it.
export const LAUNCH_PROVIDER: Record<string, string> = { claude: 'claude', codex: 'chatgpt', antigravity: 'gemini', grok: 'grok' }
// A start the script took and its agent has not begun yet counts too (fresh): its first call begins it,
// a run of its own, even if the last run's agent never said it was done.
// With Grok Bot, the bot it was given to (bot): its one conversation is the run's chat. With Antigravity,
// the conversation it opened or goes on in (chat: antigravity://<id>), which its agent can't name itself.
// With any app, the conversation Goalcraft had it go on in (goesOn): its agent often leaves chat_url out there,
// and without it the role's link was cleared, so the next message to it began a new conversation (the job-search
// supervisor, 27.12.2026).
export async function launchedApp(admin: Db, funnelId: string, agent: string): Promise<{ app: string, fresh: boolean, bot: string | null, chat: string | null, goesOn: string | null } | null> {
  const { data } = await admin.from('role_launches').select('app, started_at, executor_id, chat_url, opened_chat, computer, run_id').eq('funnel_id', funnelId).eq('agent', agent)
    .not('claimed_at', 'is', null).is('ended_at', null).order('claimed_at', { ascending: false }).limit(1)
  const l = data?.[0]
  if (!l?.app) return null
  const { data: ex } = l.executor_id ? await admin.from('role_executors').select('bot_id, new_chat').eq('id', l.executor_id).maybeSingle() : { data: null }
  const bot: string | null = l.app === 'grok' ? ex?.bot_id ?? null : null
  const chat = l.app !== 'antigravity' ? null : l.opened_chat ?? (/^antigravity:\/\/[0-9a-f-]{36}$/i.test(l.chat_url ?? '') ? l.chat_url : null)
  return { app: l.app, fresh: !l.started_at, bot, chat, goesOn: await goesOnIn(admin, funnelId, agent, l, ex?.new_chat === false) }
}

// The conversation a start goes on in, as the orchestrator offers it (dispatch): the one it is for (an answer, a
// message), else the role's own when its executor doesn't open a new one each time. The role's link is taken as it
// is now when it is the same conversation (the board may have put the app's own link in the resume one's place).
async function goesOnIn(admin: Db, funnelId: string, agent: string, l: any, own: boolean): Promise<string | null> {
  const { data: p } = await admin.from('presence').select('chat_url').eq('funnel_id', funnelId).eq('agent', agent).maybeSingle()
  if (!p) return null
  // Its run has named one already (a new one too, when the script didn't find the role's): it stays.
  const { data: run } = l.run_id ? await admin.from('agent_runs').select('chat_url').eq('id', l.run_id).maybeSingle() : { data: null }
  if (chatApp(run?.chat_url) === l.app) return run.chat_url
  if (chatApp(l.chat_url) === l.app) return chatId(p.chat_url) && chatId(p.chat_url) === chatId(l.chat_url) ? p.chat_url : l.chat_url
  return own ? await ownChat(admin, funnelId, agent, l.app, l.computer, p.chat_url ?? null) : null
}

// A Claude run Goalcraft started from the command line is not in the Claude app until its resume link
// (claude://resume?session=<id>) brings it in, once; after that the app knows it as local_<id>, and the
// board, having opened the resume link, keeps that link instead. Its agent may send either (or the app's
// link it makes from its session itself, as the instructions say for the app's own runs): until the board
// has opened it, the link is the resume one, so "Open" finds the conversation.
const CLAUDE_RUN_CHAT = /^claude:\/\/(?:claude\.ai\/epitaxy\/local_|resume\?session=)([0-9a-f-]{36})$/
export async function claudeRunChat(db: Db, funnelId: string, agent: string, sent: string | undefined) {
  const id = sent && CLAUDE_RUN_CHAT.exec(sent)?.[1]
  if (!id) return sent
  const opened = `claude://claude.ai/epitaxy/local_${id}`
  const { data } = await db.from('presence').select('chat_url').eq('funnel_id', funnelId).eq('agent', agent).maybeSingle()
  if (data?.chat_url === opened) return opened
  // The role's link may lead to another conversation since (a run on another app): a past run's says it too.
  const { data: past } = await db.from('agent_runs').select('id').eq('funnel_id', funnelId).eq('agent', agent).eq('chat_url', opened).limit(1)
  return past?.length ? opened : `claude://resume?session=${id}`
}

// The computer a chat of the agent is on, when Goalcraft started the run worked in it (its start says).
export async function chatComputer(admin: Db, funnelId: string, agent: string, chat: string | null | undefined): Promise<string | null> {
  if (!chat) return null
  const { data } = await admin.from('agent_runs').select('launch:role_launches!agent_runs_launch_id_fkey (computer)')
    .eq('funnel_id', funnelId).eq('agent', agent).eq('chat_url', chat).not('launch_id', 'is', null)
    .order('started_at', { ascending: false }).limit(1)
  const known = (data?.[0] as any)?.launch?.computer
  if (known) return known
  // Asked before its run named the chat: the start now going.
  const { data: now } = await admin.from('role_launches').select('computer').eq('funnel_id', funnelId).eq('agent', agent)
    .not('started_at', 'is', null).is('ended_at', null).order('started_at', { ascending: false }).limit(1)
  return now?.[0]?.computer ?? null
}

// The run is over (sleep, pause, the agent left): its start ends as done. Before its run ends (call it
// first). A start the orchestrator already ended as silent, ten minutes without a word, whose run the
// agent now ends as it should, was a long step, not silence: done after all, at its real end (search in
// job-search, Orchestrator (Neon) on 6.12.2026: quiet 11:16-11:26, five jobs found and asleep at 12:00,
// and the board said it had gone quiet).
export async function endLaunches(admin: Db, funnelId: string, agent: string) {
  const now = new Date().toISOString()
  const { data: run } = await admin.from('agent_runs').select('launch_id').eq('funnel_id', funnelId).eq('agent', agent)
    .is('ended_at', null).not('launch_id', 'is', null).order('started_at', { ascending: false }).limit(1)
  const late = run?.[0]?.launch_id
  if (late) await admin.from('role_launches').update({ ended_at: now, outcome: 'done' }).eq('id', late).eq('outcome', 'silent')
  await admin.from('role_launches').update({ ended_at: now, outcome: 'done' })
    .eq('funnel_id', funnelId).eq('agent', agent).not('started_at', 'is', null).is('ended_at', null)
}
