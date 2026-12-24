// The orchestrator: Goalcraft starts a funnel's roles itself, on the person's subscriptions, through the
// wake script on their computers (see supabase/migrations/20261123000000_orchestrator.sql).
//
// Every check of every script runs dispatch() for its person: it ends the starts that are over, puts a
// start in line for each role that is due (its schedule, the time its agent named, a message or an answer
// for it), one at a time per role, chooses who works it, and hands the computer that asks the starts it
// can do. The script takes one (claim), starts the app, and says when the app has finished (done); the
// agent itself says when it begins and ends its run (set_agent_state, see the MCP server).
import cronParser from 'npm:cron-parser@4.9.0'
import { paceLabel, paceOf, pacedDue, pacedNext } from '../_shared/pace.ts'

const MIN_GAP_MS = 10 * 60e3      // a role starts on its schedule at most this often
export const SILENT = 10 * 60e3  // the board's amber triangle: this long without a word, a run is over
const ONLINE = 3 * 60e3          // a computer whose script asked this recently is on

// Which AI each app is on the board (its logo and shirt), and which plan quota a run there uses.
// A role on pause because its schedule was turned off (and back to sleep when it is turned on again).
export const SCHEDULE_OFF = 'расписание выключено'
export const PROVIDER: Record<string, string> ={ claude: 'claude', codex: 'chatgpt', antigravity: 'gemini', grok: 'grok' }
// An executor's quota as the board names it: the app, or Antigravity's group ("antigravity:gemini").
const quotaKey = (ex: Row) => { const [app, quota] = quotaOf(ex.app, ex.model); return quota ? `${app}:${quota}` : app }
function quotaOf(app: string, model: string | null): [string, string] {
  if (app !== 'antigravity') return [app, '']
  const m = (model ?? '').toLowerCase()
  // Gemini 4 Argon's own quota went on 23.11.2026: it counts against the Gemini one. No executor is on its
  // Claude models any more (24.12.2026): past runs on them are told apart, not counted against Gemini's.
  return ['antigravity', /claude|gpt/.test(m) ? 'claude-gpt' : 'gemini']
}

// The cron's times in the role's time zone: the last one up to now, and the next one after a moment.
export function cronPrev(expr: string, tz: string, at = new Date()): Date | null {
  try { return cronParser.parseExpression(expr, { currentDate: at, tz }).prev().toDate() } catch { return null }
}
export function cronNext(expr: string, tz: string, at = new Date()): Date | null {
  try { return cronParser.parseExpression(expr, { currentDate: at, tz }).next().toDate() } catch { return null }
}

type Row = Record<string, any>

// What a computer can run, as its script last said (inventory), and whether it is on now.
function canRun(key: Row, ex: Row, now: number) {
  if (!key.last_used_at || now - Date.parse(key.last_used_at) > ONLINE) return false
  if (key.stopped_at) return false  // stopped from the board: it runs nothing until started again
  if (ex.computer && ex.computer !== key.computer) return false
  const inv = key.inventory?.[ex.app]
  if (!inv) return false
  if (ex.app === 'antigravity' && !inv.running) return false
  if (ex.app === 'grok' && !inv.signed_in) return false
  if (ex.app === 'claude' && signedOut(key)) return false
  return true
}

// Claude Code signed out there, as its script says with every check (claude_signed_out): nothing is given
// to Claude on it until the person signs in, and then the waiting starts go at once.
const signedOut = (key: Row | null | undefined) => Array.isArray(key?.problems) && key!.problems.some((p: Row) => p?.code === 'claude_signed_out')

// The latest reading of each plan's quota: app|quota → { used (0-100), resets_at, session_used, session_resets_at }.
function quotas(readings: Row[]) {
  const out = new Map<string, Row>()
  for (const r of readings) {
    const k = `${r.app}|${r.quota ?? ''}`
    if (!out.has(k) || Date.parse(out.get(k)!.at) < Date.parse(r.at)) out.set(k, r)
  }
  return out
}

// How far a quota is to be used, where the person set nothing by its line in Limits (quota_goals): plan,
// what roles choosing evenly spread their runs up to; stop, at which no new run starts on it.
export const GOAL = { plan: 90, stop: 95 }

// Who works the role's next start: of its enabled executors that a computer on now can run and whose
// quota is under its stop (and the role's own limit, where one under 95 was set for it), the first (mode
// priority), or the one whose quota would go unused soonest before the role's next start (mode even):
// all its rest if its quota resets before then, else the rest times the share of the time to its reset
// that passes until then. Ties go by order.
// Evenly, a quota's rest is what is left of the week up to its plan, past what the roles bound to it
// (reserved) will want of it until its reset: a role that can go elsewhere leaves that room to those that
// can't. Only when every one of its quotas is down to that does it take of the room kept, and only when
// every one is at its plan does it go past a plan, up to the stop (rather than not run). The 5-hour
// window counts against the stop alone.
export function choose(role: Row, executors: Row[], keys: Row[], q: Map<string, Row>, now: number, horizonMs: number, skip = new Set<string>(),
  reserved: (quota: string) => number = () => 0, goals = new Map<string, { plan: number, stop: number }>()) {
  const used = (ex: Row) => {
    const r = q.get(quotaOf(ex.app, ex.model).join('|'))
    if (!r) return { week: 0, session: 0, resets: null as number | null }
    const resets = r.week_resets_at ? Date.parse(r.week_resets_at) : null
    const week = resets != null && resets <= now ? 0 : Number(r.week_percent ?? 0)
    const sResets = r.session_resets_at ? Date.parse(r.session_resets_at) : null
    const session = sResets != null && sResets <= now ? 0 : Number(r.session_percent ?? 0)
    return { week, session, resets }
  }
  const goal = (ex: Row) => {
    const g = goals.get(quotaKey(ex)) ?? GOAL, own = Number(role.quota_limit ?? 95)
    const stop = own < 95 ? Math.min(g.stop, own) : g.stop  // a role's 95 is the column's default: not its own
    return { plan: Math.min(g.plan, stop), stop }
  }
  // What is left of a quota up to a percent of its week (and of its 5-hour window up to the stop).
  const left = (ex: Row, to: number) => Math.min(to - used(ex).week, goal(ex).stop - used(ex).session)
  const ok = executors.filter(ex => ex.enabled && !skip.has(ex.id) && keys.some(k => canRun(k, ex, now)) && left(ex, goal(ex).stop) > 0)
  if (!ok.length) return null
  if (role.mode === 'priority') return ok[0]
  // Its rest: up to the plan past the room kept; with none there, up to the plan; with none, up to the stop.
  const rests = [(ex: Row) => left(ex, goal(ex).plan - reserved(quotaKey(ex))), (ex: Row) => left(ex, goal(ex).plan), (ex: Row) => left(ex, goal(ex).stop)]
  const restOf = rests.find(r => ok.some(ex => r(ex) > 0))!
  const score = (ex: Row) => {
    const { resets } = used(ex), rest = restOf(ex)
    if (resets == null || resets - now <= horizonMs) return rest
    return rest * horizonMs / (resets - now)
  }
  return ok.filter(ex => restOf(ex) > 0).reduce((best, ex) => score(ex) > score(best) + 1e-9 ? ex : best)
}

// What each quota is kept for: the roles bound to it (in order, the first of their executors; evenly,
// those whose executors are all on it) will take that much of it until its next reset: as many starts as
// they had in the last week (on every app: a schedule's runs and the messages and answers between them),
// times the share of a week left until then, each what a start of theirs took of that quota (their share
// of it over their starts there; on a quota they didn't run on, an average start there of the roles that
// did). One that didn't start in the last week: its schedule's runs until then at the pace. A start's
// share of a quota is its limit_used, else its $ at the quota's % per $ (limit_rates), as the board
// counts it. The board's forecast keeps the same room (src/dashboard.js, simulate). Returns, for a role,
// each quota's room kept for the others.
const WEEK_MS = 7 * 86400e3
export function reserves(roles: Row[], execs: Row[], usage: Row[], starts: Row[], rates: Row[], q: Map<string, Row>, offQuotas: Set<string>, now: number, pace: number) {
  const perDollar = new Map(rates.map((r: Row) => [`${r.app}|${r.quota ?? ''}`, Number(r.per_dollar)]))
  const took = new Map<string, number>(), ran = new Map<string, number>()  // role|quota → % and starts in the last week
  const sum = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n)
  for (const u of usage) {
    const [app, g] = quotaOf(u.app, u.model), pd = perDollar.get(`${app}|${g}`)
    const pct = u.limit_used != null ? Number(u.limit_used) : u.cost_usd != null && pd ? Number(u.cost_usd) * pd : 0
    if (pct) sum(took, `${u.funnel_id}|${u.agent}|${quotaKey(u)}`, pct)
  }
  for (const l of starts) if (l.app) sum(ran, `${l.funnel_id}|${l.agent}|${quotaKey(l)}`, 1)
  // An average start on each quota, of the roles that ran on it.
  const avg = new Map<string, { pct: number, n: number }>()
  for (const [k, pct] of took) {
    const n = ran.get(k)
    if (!n) continue
    const quota = k.split('|')[2], a = avg.get(quota) ?? { pct: 0, n: 0 }
    a.pct += pct; a.n += n; avg.set(quota, a)
  }
  const perStart = (rk: string, quota: string) => {
    const n = ran.get(`${rk}|${quota}`), a = avg.get(quota)
    return n ? (took.get(`${rk}|${quota}`) ?? 0) / n : a?.n ? a.pct / a.n : 0
  }
  const resetOf = (quota: string) => {
    const [app, g] = quota.split(':'), r = q.get(`${app}|${g ?? ''}`)
    const t = r?.week_resets_at ? Date.parse(r.week_resets_at) : null
    return t != null && t > now ? t : now + WEEK_MS
  }
  const runsUntil = (role: Row, until: number) => {
    let n = 0
    try { const it = cronParser.parseExpression(role.schedule, { currentDate: new Date(now), tz: role.time_zone }); while (n < 5000 && it.next().getTime() <= until) n++ } catch { return 0 }
    return n * pace
  }
  const mine = new Map<string, [string, number]>(), total = new Map<string, number>()
  for (const role of roles) {
    const rk = `${role.funnel_id}|${role.agent}`
    const qs = [...new Set(execs.filter((e: Row) => e.funnel_id === role.funnel_id && e.agent === role.agent && e.enabled && e.app)
      .map(quotaKey).filter((k: string) => !offQuotas.has(k)))]
    const bound = role.mode === 'priority' ? qs[0] : qs.length === 1 ? qs[0] : null
    if (!bound) continue
    const until = resetOf(bound), week = [...ran].reduce((n, [k, m]) => k.startsWith(`${rk}|`) ? n + m : n, 0)
    const pct = perStart(rk, bound) * (week ? week * Math.min(1, (until - now) / WEEK_MS) : role.schedule && role.schedule_on ? runsUntil(role, until) : 0)
    if (!pct) continue
    mine.set(rk, [bound, pct])
    total.set(bound, (total.get(bound) ?? 0) + pct)
  }
  return (rk: string) => (quota: string) => (total.get(quota) ?? 0) - (mine.get(rk)?.[0] === quota ? mine.get(rk)![1] : 0)
}

// A Basic Memory web link (app.basicmemory.com/notes?id=cloud|<workspace>|<project>|<note>) with how to
// read it: its tools take the note's own id and the project's, not the link's whole id, which they answer
// NOT_FOUND (an agent took that for a broken note and stopped, run after run).
const BM_LINK = /basicmemory\.com\/notes\?id=cloud(?:%7C|\|)[^%|&]+(?:%7C|\|)([^%|&]+)(?:%7C|\|)([^%|&]+)/i
export function noteLink(url: string): string {
  const m = BM_LINK.exec(url)
  return m ? `${url} (in Basic Memory: bm_read with identifier "${decodeURIComponent(m[2])}" and project "${decodeURIComponent(m[1])}", not the link's whole id)` : url
}

// The note an executor starts with: who the role is and where its instructions are; the rest is in them.
export function prompt(role: Row, funnel: Row, presence: Row | null, ex: Row, reason: string, pace = 1) {
  const zone = presence?.zone == null ? '"supervisor"' : String(presence.zone)
  const name = presence?.display_name ? ` ("${presence.display_name}")` : ''
  const why = { schedule: 'a scheduled run', message: 'a message for you', answer: 'the person answered your question', reply: 'another agent replied to your message', manual: 'the person pressed Run now' }[reason] ?? 'a run'
  const scheduled = role.schedule && role.schedule_on
  const lines = [
    `Goalcraft starts you for ${why}. You are the role "${role.agent}"${name} of the funnel "${funnel.title}" (funnel_id ${funnel.key}) in Goalcraft, zone ${zone}.`,
    ...(ex.app === 'claude' ? [
      // A tool loaded mid-run changes the tool list, and the whole conversation's cache is written again
      // (on 28-30.11.2026 ~19% of what the roles' runs cost): load them all at once, while it is short.
      'Load tools at most twice, each time with ONE ToolSearch call listing everything (select: with a comma-separated list): before step 1, the Goalcraft tools you use every run (set_agent_state, get_messages, get_answer, reply, send_message, report_counts, add_result, set_tasks, close_question) and Basic Memory\'s (bm_read, bm_edit, bm_search, bm_write); right after step 3, every other tool your instructions need (the browser, Sheets, Gmail…). Each later load writes the whole conversation\'s cache again, the costliest part of a run: don\'t load one by one as you go.',
    ] : []),
    // Before it the start is one that never began, and ten minutes on Goalcraft gives it to another executor:
    // apply in job-search on Antigravity (6.12.2026) read its notes and the table first, called it at 13:11,
    // and Claude, given the start at 13:10, applied for the same job.
    `1. Your very first Goalcraft call, before you read any note, file or table or make a plan: set_agent_state(work) with funnel_id "${funnel.key}", agent "${role.agent}", zone ${zone}, provider "${PROVIDER[ex.app]}". Until it, Goalcraft takes this run for one that never began and soon gives it to another executor, which then does the same work alongside you. Again every 5 minutes while you work.`,
    funnel.guide_url ? `2. Read the funnel's guide (the part common to all its roles): ${noteLink(funnel.guide_url)}` : `2. The funnel has no guide yet: list_funnels with funnel_id "${funnel.key}" shows it.`,
    role.guide_url ? `3. Read your own instructions and follow them for this run: ${noteLink(role.guide_url)}` : '3. You have no instructions of your own yet: work as the funnel\'s guide says for your zone.',
    `4. Call get_messages and take the answers to your questions (get_answer); reply to each in one short line. When you need the funnel's state, call list_funnels with funnel_id "${funnel.key}" (not every funnel).`,
    `5. At the end write what this run did into the "last run" block of your instructions, then set_agent_state(sleep) with summary, what this run did in one short line${scheduled ? ' (no next_run_at: Goalcraft starts you on the role\'s schedule)' : ' with next_run_at, when you should run next'}.`,
    ...(pace !== 1 ? [`The person's agents run at pace ${paceLabel(pace)} now (one setting for all of them, apart from each role's schedule: set_pace, see list_funnels): ${scheduled ? `your schedule "${role.schedule}" runs ${pace < 1 ? `only every ${Math.round(1 / pace)}th of its times` : `${pace} times as often`}` : `the next_run_at you name is ${pace < 1 ? `${Math.round(1 / pace)} times further` : `${pace} times nearer`}`}.`] : []),
  ]
  return lines.join('\n')
}

// The note for a start that goes on in the role's own conversation (an answer, a message, another
// agent's reply): its guide and instructions are already in it, so it doesn't read them again (until
// 1.12.2026 it got the whole note above and read both once more). The wake script sends it only when it
// does go on in that conversation (resume_prompt); in a new one it sends the whole note.
export function goOnPrompt(role: Row, funnel: Row, presence: Row | null, ex: Row, reason: string, pace = 1) {
  const zone = presence?.zone == null ? '"supervisor"' : String(presence.zone)
  const why = { message: 'a message for you', answer: 'the person answered your question', reply: 'another agent replied to your message' }[reason] ?? 'a run'
  const scheduled = role.schedule && role.schedule_on
  const lines = [
    `Goalcraft goes on with you in this conversation for ${why}. Your funnel's guide and your instructions are above: don't read them again.`,
    `1. Call set_agent_state(work) with funnel_id "${funnel.key}", agent "${role.agent}", zone ${zone}, provider "${PROVIDER[ex.app]}"; again every 5 minutes while you work.`,
    '2. Call get_messages and get_answer, do what they ask as your instructions say, and reply to each in one short line.',
    `3. At the end write what you did into the "last run" block of your instructions, then set_agent_state(sleep) with summary, one short line${scheduled ? ' (no next_run_at: Goalcraft starts you on the role\'s schedule)' : ' with next_run_at, when you should run next'}.`,
    ...(pace !== 1 && !scheduled ? [`The person's agents run at pace ${paceLabel(pace)} now: the next_run_at you name is ${pace < 1 ? `${Math.round(1 / pace)} times further` : `${pace} times nearer`}.`] : []),
  ]
  return lines.join('\n')
}

// The app a conversation is in, by its link, when the wake script can go on in it (Claude Code's
// --resume, codex exec resume, a Grok Bot bot's one conversation, an Antigravity conversation named by its
// id: agentapi send-message); null for one it can't (antigravity:// alone, a web chat).
export function chatApp(url: string | null | undefined): string | null {
  if (!url) return null
  return /^claude:/i.test(url) ? 'claude' : /^codex:/i.test(url) ? 'codex' : /^grokbot:/i.test(url) ? 'grok'
    : /^antigravity:\/\/[0-9a-f-]{36}$/i.test(url) ? 'antigravity' : null
}
const CHAT_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
// The computer a conversation of the agent is on: that of the start whose run worked in it (its link may
// be written two ways, claude://resume?session=<id> and the app's own, so it is matched by its id).
async function chatPc(admin: any, funnelId: string, agent: string, url: string | null): Promise<string | null> {
  if (chatApp(url) === 'grok') return null  // the bot's conversation is in Grok Bot, reached from any computer
  const id = url?.match(CHAT_ID)?.[0]
  if (!id) return null
  const { data } = await admin.from('agent_runs').select('launch:role_launches!agent_runs_launch_id_fkey (computer)')
    .eq('funnel_id', funnelId).eq('agent', agent).like('chat_url', `%${id}%`).not('launch_id', 'is', null)
    .order('started_at', { ascending: false }).limit(1)
  return (data?.[0] as any)?.launch?.computer ?? null
}

// One pass for one person (see above). Returns the starts this computer (key) may take now.
export async function dispatch(admin: any, user: string, key: Row) {
  const now = Date.now(), iso = (t: number) => new Date(t).toISOString()
  const [roles, execs, open, keys, readings, presence, funnels, unread, answered, replied, pace, off, week, goalRows] = await Promise.all([
    admin.from('role_launch').select('*').eq('user_id', user),
    admin.from('role_executors').select('*').eq('user_id', user).order('position'),
    admin.from('role_launches').select('*').eq('user_id', user).is('ended_at', null),
    admin.from('wake_keys').select('id, computer, last_used_at, inventory, created_at, stopped_at, problems').eq('user_id', user),
    // Each quota's newest reading (limit_latest). Not every reading of two days: they are ~2,100 from two
    // computers, a read returns 1,000, the oldest, and it chose by two-day-old figures.
    admin.from('limit_latest').select('app, quota, at, week_percent, week_resets_at, session_percent, session_resets_at').eq('user_id', user),
    admin.from('presence').select('funnel_id, agent, zone, state, next_run_at, pause_reason, updated_at, display_name, provider, chat_url').eq('user_id', user),
    admin.from('funnels').select('id, key, title, guide_url').eq('user_id', user),
    admin.from('agent_messages').select('id, funnel_id, agent, sent_at').eq('user_id', user).is('read_at', null).is('woken_at', null).gte('sent_at', iso(now - 86400e3)),
    admin.from('questions').select('id, funnel_id, agent, answered_at, chat_url, computer').eq('user_id', user).not('answered_at', 'is', null).is('replied_at', null).is('woken_at', null).gte('answered_at', iso(now - 86400e3)),
    // Another agent's reply to what a role wrote to it: the role reads it in the conversation it wrote from.
    admin.from('agent_messages').select('id, funnel_id, from_agent, from_chat, replied_at').eq('user_id', user).not('from_agent', 'is', null)
      .not('replied_at', 'is', null).is('reply_read_at', null).is('reply_woken_at', null).gte('replied_at', iso(now - 86400e3)),
    paceOf(admin, user),
    // The quotas the person turned off (Limits): no executor on one of them is chosen.
    admin.from('quota_off').select('quota').eq('user_id', user),
    // This week's runs and the plan's limit (Free 100, Pro none; launch_week, 20261201020000_launch_limit.sql).
    admin.rpc('launch_week', { u: user }),
    // How far each quota is to be used, where the person set it (Limits); none, GOAL.
    admin.from('quota_goals').select('quota, plan, stop').eq('user_id', user),
  ])
  // The last week's runs on the quotas and each quota's % per $: the room kept for the roles bound to one.
  const usage: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('agent_usage').select('funnel_id, agent, app, model, cost_usd, limit_used')
      .eq('user_id', user).gte('started_at', iso(now - WEEK_MS)).order('started_at').range(from, from + 999)
    if (error || !data?.length) break
    usage.push(...data)
    if (data.length < 1000) break
  }
  const ran: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('role_launches').select('funnel_id, agent, app, model')
      .eq('user_id', user).gte('started_at', iso(now - WEEK_MS)).order('started_at').range(from, from + 999)
    if (error || !data?.length) break
    ran.push(...data)
    if (data.length < 1000) break
  }
  const { data: rates } = await admin.from('limit_rates').select('app, quota, per_dollar').eq('user_id', user)
  if (roles.error || execs.error || open.error || keys.error) throw new Error('orchestrator: read failed')
  if (!roles.data?.length) return []
  const q = quotas(readings.data ?? [])
  const offQuotas = new Set<string>((off.data ?? []).map((r: Row) => r.quota))
  const goals = new Map<string, { plan: number, stop: number }>((goalRows.data ?? []).map((r: Row) => [r.quota, { plan: Number(r.plan), stop: Number(r.stop) }]))
  const keptFor = reserves(roles.data, execs.data ?? [], usage, ran, rates ?? [], q, offQuotas, now, pace)
  const pres = new Map((presence.data ?? []).map((p: Row) => [`${p.funnel_id}|${p.agent}`, p]))
  const fun = new Map((funnels.data ?? []).map((f: Row) => [f.id, f]))
  const offer: Row[] = []
  // New runs (on the schedule) the plan still starts this week; over it they wait for the next week (an
  // answer, a message or a reply goes on as before: it doesn't count).
  const w = week.data?.[0]
  let weekLeft = w && w.cap != null ? w.cap - w.used : Infinity

  for (const role of roles.data) {
    const rk = `${role.funnel_id}|${role.agent}`
    const p = pres.get(rk) ?? null
    // Its executors, but those on a quota the person turned off: as if they weren't there (a start on the
    // schedule goes to another, an answer in a conversation on it doesn't start; its next run reads it).
    const mine = (execs.data ?? []).filter((e: Row) => e.funnel_id === role.funnel_id && e.agent === role.agent && !offQuotas.has(quotaKey(e)))
    // Every agent has Launch; Goalcraft starts only those with an executor on (the others run as before,
    // in their own apps).
    if (!mine.some((e: Row) => e.enabled)) continue
    let starts = (open.data ?? []).filter((l: Row) => l.funnel_id === role.funnel_id && l.agent === role.agent)
    // Whether this pass ended it: every computer's script runs this pass, and two at the same moment both
    // ended one start and both put in its next try (job-search apply, 6.12.2026 12:10 and 13:10: two runs more).
    const end = async (l: Row, outcome: string, note?: string) => {
      const { data } = await admin.from('role_launches').update({ ended_at: iso(now), outcome, ...(note ? { note } : {}) }).eq('id', l.id).is('ended_at', null).select('id')
      starts = starts.filter((s: Row) => s.id !== l.id)
      return !!data?.length
    }
    // A start the agent has begun: it reported work after the script took it (the MCP server marks this
    // too, as the agent calls; here it is seen on the next check). Its run in the history gets the executor.
    for (const l of starts) {
      if (!l.claimed_at || l.started_at || !p || (p.state !== 'work' && p.state !== 'ask') || Date.parse(p.updated_at) < Date.parse(l.claimed_at)) continue
      const { data: runs } = await admin.from('agent_runs').select('id, started_at').eq('funnel_id', role.funnel_id).eq('agent', role.agent)
        .gte('started_at', l.claimed_at).order('started_at', { ascending: true }).limit(1)
      const run = runs?.[0]
      l.started_at = run?.started_at ?? p.updated_at
      await admin.from('role_launches').update({ started_at: l.started_at, ...(run && { run_id: run.id }) }).eq('id', l.id).is('started_at', null)
      if (run) await admin.from('agent_runs').update({ app: l.app, model: l.model, launch_id: l.id }).eq('id', run.id)
      // Its shirt is the one who took the start, whatever its agent says it is.
      if (PROVIDER[l.app] && p.provider !== PROVIDER[l.app]) await admin.from('presence').update({ provider: PROVIDER[l.app] }).eq('funnel_id', role.funnel_id).eq('agent', role.agent)
    }
    // The starts that are over: taken but the agent never began within 10 minutes (the next executor
    // gets it), or begun and silent for 10 minutes (it ended without saying). Ten minutes from when the
    // conversation it opened last moved, if the script says (alive_at): its agent is at work, only late
    // to say so.
    for (const l of [...starts]) {
      if (l.claimed_at && !l.started_at && now - Math.max(Date.parse(l.claimed_at), l.alive_at ? Date.parse(l.alive_at) : 0) > SILENT) {
        if (!await end(l, 'not_started', 'the agent did not report work within 10 minutes')) continue
        // One in a conversation isn't given to another executor (that would be a new conversation): what
        // it was for waits for the role's next run, which reads it.
        if (chatApp(l.chat_url)) continue
        // The same start again, for the executors that haven't failed it.
        const { data: again } = await admin.from('role_launches').insert({ funnel_id: l.funnel_id, agent: l.agent, user_id: user, reason: l.reason, due_at: iso(now),
          chat_url: l.chat_url ?? null, chat_computer: l.chat_computer ?? null, skip_executors: skipAfter(l) }).select('*').single()
        if (again) starts.push(again)
      } else if (l.started_at && (!p || now - Date.parse(p.updated_at) > SILENT || p.state !== 'work' && p.state !== 'ask' && saidSince(p, l))) {
        // A run that ended on a question (Antigravity's agentapi says nothing of its end: the role asks and
        // stays asking) ended as it should, not silent (search in job-search, 5.12.2026).
        await end(l, p && (p.state === 'sleep' || p.state === 'pause' || p.state === 'ask') && saidSince(p, l) ? 'done' : 'silent')
      }
    }
    const scheduled = role.schedule && role.schedule_on
    // A schedule turned off: the role goes on pause (no time of its own to wake at).
    if (role.schedule && !role.schedule_on && p && p.state === 'sleep') {
      await admin.from('presence').update({ state: 'pause', pause_reason: SCHEDULE_OFF, next_run_at: null }).eq('funnel_id', role.funnel_id).eq('agent', role.agent)
      p.state = 'pause'
    }
    // Turned on again: the pause that came of it ends, and the role sleeps until its next time.
    const lastDue = async (reason: string) => {
      const { data } = await admin.from('role_launches').select('due_at, created_at').eq('funnel_id', role.funnel_id).eq('agent', role.agent)
        .eq('reason', reason).order('due_at', { ascending: false }).limit(1)
      return data?.[0] ?? null
    }
    // The role's last start on its schedule (a slower pace counts its times on from it).
    const lastSched = await lastDue('schedule')
    let lastAt: number | null = lastSched ? Date.parse(lastSched.due_at) : null
    const nextAt = () => { const t = pacedNext(role.schedule, role.time_zone, pace, now, lastAt); return t == null ? null : iso(t) }
    if (scheduled && p && p.state === 'pause' && p.pause_reason === SCHEDULE_OFF) {
      const at = nextAt()
      await admin.from('presence').update({ state: 'sleep', pause_reason: null, next_run_at: at }).eq('funnel_id', role.funnel_id).eq('agent', role.agent)
      Object.assign(p, { state: 'sleep', pause_reason: null, next_run_at: at })
    }
    // Paused: nothing starts it but the person's Run now.
    const paused = p?.state === 'pause'
    let queued = starts.find((l: Row) => !l.claimed_at)
    // Due now: the schedule's last time (not before the role was set up or last changed), the time the
    // agent named (without a schedule), a message or an answer (at most every 10 minutes on the schedule).
    // The schedule doesn't queue: a time missed is missed. A start still waiting when the next time comes
    // (its computer asleep) is skipped, and a time that comes while the role still runs is skipped too; the
    // next run reads all there is anyway. Each hour's start queued up while DESKTOP-BSN8FMA slept, and woken
    // it ran them one after another, a minute apart, each finding nothing new (search in job-search,
    // 5.12.2026: 56 runs, about $40). A message or an answer waits only when nothing does.
    // A time that comes while the role only answers a message, an answer or a reply (a start of those
    // taken, none on the schedule or Run now) is not missed: its start waits until that is over. The
    // supervisor in job-search (8.12.2026) missed its 10:00 run to a 24-second answer to a message.
    let due: { reason: string, at: number } | null = null
    const running = starts.some((l: Row) => l.claimed_at) || (p && (p.state === 'work' || p.state === 'ask') && now - Date.parse(p.updated_at) < SILENT)
    const taken = starts.filter((l: Row) => l.claimed_at)
    const answering = taken.length > 0 && taken.every((l: Row) => l.reason !== 'schedule' && l.reason !== 'manual')
    if (!paused) {
      if (scheduled) {
        // At the pace (see _shared/pace.ts): its time due by now, if it hasn't run at it.
        const prev = pacedDue(role.schedule, role.time_zone, pace, now, lastAt)
        if (prev != null && prev > Date.parse(role.updated_at) && (lastAt == null || lastAt < prev)
          && (lastAt == null || prev - lastAt >= MIN_GAP_MS)) {
          for (const l of starts.filter((l: Row) => !l.claimed_at && l.reason === 'schedule')) await end(l, 'skipped', 'missed: its next time came before a computer took it')
          queued = starts.find((l: Row) => !l.claimed_at)
          if (!running || answering) due = { reason: 'schedule', at: prev }
          else if (weekLeft > 0) {
            // The time is passed (a start ended as it is added: it doesn't count against the week), so the
            // role doesn't start at it once its run is over.
            const { error } = await admin.from('role_launches').insert({ funnel_id: role.funnel_id, agent: role.agent, user_id: user, reason: 'schedule',
              due_at: iso(prev), ended_at: iso(now), outcome: 'skipped', note: 'missed: the role was still running' })
            if (!error) lastAt = prev
          }
        }
      } else if (!queued && p?.state === 'sleep' && p.next_run_at && Date.parse(p.next_run_at) <= now) {
        if (lastAt == null || lastAt < Date.parse(p.next_run_at)) due = { reason: 'schedule', at: Date.parse(p.next_run_at) }
      }
      if (due && weekLeft <= 0) due = null
      const msgs = (unread.data ?? []).filter((m: Row) => m.funnel_id === role.funnel_id && m.agent === role.agent)
      const ans = (answered.data ?? []).filter((a: Row) => a.funnel_id === role.funnel_id && a.agent === role.agent)
      const reps = (replied.data ?? []).filter((m: Row) => m.funnel_id === role.funnel_id && m.from_agent === role.agent)
      let chat: { chat_url: string, chat_computer: string | null } | null = null
      if (!due && !queued && (msgs.length || ans.length || reps.length)) {
        // Everything said to the role goes on in a conversation of its, never a new one: an answer (the
        // person's to its question, another agent's to what it wrote) in the conversation that asked; a
        // message in the one of its last run. One conversation a start: the person's answers first, then
        // the agents' replies, then messages; the rest go on in theirs after it. Only a role that never ran
        // (no conversation yet) starts as a scheduled run does.
        const last = p?.chat_url ?? null
        const replyChat = (m: Row) => m.from_chat ?? last
        const pick = [...ans].sort((a: Row, b: Row) => Date.parse(b.answered_at) - Date.parse(a.answered_at))[0]?.chat_url
          ?? [...reps].sort((a: Row, b: Row) => Date.parse(b.replied_at) - Date.parse(a.replied_at)).map(replyChat)[0] ?? last
        const these = { ans: ans.filter((a: Row) => (a.chat_url ?? last) === pick), reps: reps.filter((m: Row) => replyChat(m) === pick), msgs: pick === last ? msgs : [] }
        const t = iso(now)
        if (these.msgs.length) await admin.from('agent_messages').update({ woken_at: t }).in('id', these.msgs.map((m: Row) => m.id))
        if (these.ans.length) await admin.from('questions').update({ woken_at: t }).in('id', these.ans.map((a: Row) => a.id))
        if (these.reps.length) await admin.from('agent_messages').update({ reply_woken_at: t }).in('id', these.reps.map((m: Row) => m.id))
        // Why: the person's answer, else a message to it, else another agent's reply to what it wrote (an
        // answer and a reply are part of the run that asked; a message, without a schedule, a run of its own).
        const reason = these.ans.length ? 'answer' : these.msgs.length ? 'message' : 'reply'
        if (!pick) due = { reason, at: now }
        else if (chatApp(pick) && mine.some((e: Row) => e.enabled && e.app === chatApp(pick))) {
          const asked = these.ans.find((a: Row) => a.chat_url === pick)
          chat = { chat_url: pick, chat_computer: asked?.computer ?? await chatPc(admin, role.funnel_id, role.agent, pick) }
          due = { reason, at: now }
        }
        // A conversation the script can't go on in (Antigravity), or on an app off for the role: nothing
        // starts, and the role's next run reads it.
      }
      if (due) {
        const { data } = await admin.from('role_launches').insert({ funnel_id: role.funnel_id, agent: role.agent, user_id: user, reason: due.reason, due_at: iso(due.at), ...chat }).select('*').single()
        if (data) starts.push(data)
        if (data && due.reason === 'schedule') { lastAt = due.at; weekLeft-- }
      }
    }
    // A paused role's waiting starts go, except the person's Run now.
    for (const l of starts.filter((l: Row) => !l.claimed_at && paused && l.reason !== 'manual')) await end(l, 'skipped', 'the role is on pause')

    // How far ahead the even mode looks: to the role's next start after this one (a day without a schedule).
    const horizon = (scheduled && pacedNext(role.schedule, role.time_zone, pace, now, lastAt)) || now + 86400e3
    // Busy: a start taken and not over, or the agent at work by itself (reporting): the waiting one waits.
    const busy = starts.some((l: Row) => l.claimed_at) || (p && (p.state === 'work' || p.state === 'ask') && now - Date.parse(p.updated_at) < SILENT)
    // The one whose turn it is: the oldest waiting.
    const waiting = starts.filter((l: Row) => !l.claimed_at).sort((a: Row, b: Row) => Date.parse(a.due_at) - Date.parse(b.due_at))[0]
    if (waiting && !busy) {
      // Only the executors that didn't start this very start are left out (its tries carry them): it goes
      // to the next one at once, and the next start tries them in their order again. (Those that failed
      // within the last hour were left out of every start for that hour: a role every 3 h whose Grok Bot
      // missed one went to Claude for the messages after it too.)
      const skip = new Set<string>((waiting.skip_executors ?? []).filter(Boolean))
      // The role's computer (none chosen: the first one set up) takes its starts; another one only with
      // a spare allowed (computer_fallback), while that one is off. Without it the start waits for it.
      const all = keys.data ?? []
      const home = role.computer ?? [...all].sort((a: Row, b: Row) => Date.parse(a.created_at) - Date.parse(b.created_at))[0]?.computer
      // A start that goes on in a conversation (an answer, a message): on that conversation's app and
      // computer, where it is, and on no other. With that app off for the role, it doesn't start (the
      // role's next run reads what it was for).
      const goOn = chatApp(waiting.chat_url) ? waiting : null
      const off = !!goOn && !mine.some((e: Row) => e.enabled && e.app === chatApp(goOn.chat_url))
      if (off) await end(waiting, 'skipped', `its conversation is on ${chatApp(goOn!.chat_url)}, off for this role: its next run reads it`)
      const there = goOn?.chat_computer ?? null
      const allowed = there ? all.filter((k: Row) => k.computer === there) : role.computer_fallback ? all : all.filter((k: Row) => k.computer === home)
      const ex = off ? null : choose(role, goOn ? mine.filter((e: Row) => e.app === chatApp(goOn.chat_url)) : mine, allowed, q, now, horizon - now, skip, keptFor(rk), goals)
      if (!ex && goOn && !off && starts.some((l: Row) => !l.claimed_at && l.id !== waiting.id)) {
        // One in a conversation that can't be reached now (its computer or app is off, say Antigravity
        // closed) doesn't hold up the starts behind it: the role's next run reads what it was for.
        await end(waiting, 'skipped', `its conversation can't be reached now${there ? ` (on ${there})` : ''}: the next run reads what it was for`)
      } else if (!ex) {
        // Why it waits (one ended above, its app off, needs none).
        const note = there ? `waiting for ${there}, where its conversation is, or quotas used up`
          : role.computer_fallback ? 'no executor can take it now (computers off, quotas used up)' : `waiting for ${home} (no spare computer allowed), or quotas used up`
        if (!off && waiting.note !== note) await admin.from('role_launches').update({ note }).eq('id', waiting.id)
      } else {
        if (waiting.executor_id !== ex.id) {
          await admin.from('role_launches').update({ executor_id: ex.id, app: ex.app, model: ex.model, effort: ex.effort, note: null }).eq('id', waiting.id)
          Object.assign(waiting, { executor_id: ex.id, app: ex.app, model: ex.model, effort: ex.effort })
        }
        // The role's computer takes it whenever it is on and can run it; with a spare allowed, else the
        // next one that can, in the order the scripts were set up.
        const main = (k: Row) => k.computer === home
        const able = allowed.filter((k: Row) => canRun(k, ex, now))
          .sort((a: Row, b: Row) => Number(main(b)) - Number(main(a)) || Date.parse(a.created_at) - Date.parse(b.created_at))
        // Its conversation: the one it goes on in; for a start on the schedule or Run now, the agent's own
        // when its executor doesn't open a new one each time (and it is on this app and computer).
        const own = !goOn && ex.new_chat === false && chatApp(p?.chat_url) === ex.app ? p!.chat_url : null
        const ownPc = own ? await chatPc(admin, role.funnel_id, role.agent, own) : null
        const resume = goOn?.chat_url ?? (own && (!ownPc || ownPc === key.computer) ? own : null)
        if (able[0]?.id === key.id) {
          const f = fun.get(role.funnel_id)
          offer.push({ resume,
            launch: waiting.id, funnel_id: f?.key, agent: role.agent, app: ex.app, model: ex.model, effort: ex.effort,
            new_chat: ex.new_chat, full_access: ex.full_access, bot_id: ex.bot_id, prompt: prompt(role, f ?? {}, p, ex, waiting.reason, pace),
            ...(goOn ? { resume_prompt: goOnPrompt(role, f ?? {}, p, ex, waiting.reason, pace) } : {}),
            // The conversation's name in its app (a run from the command line has none: the app shows its folder).
            title: p?.display_name || role.agent,
          })
        }
      }
    }
    // While nobody works it, the role sleeps as the one who worked it last (its shirt and its chat, so the
    // person can open what it did); the next start wakes it as the one who takes that start.
    if (!busy && p && (p.state === 'sleep' || p.state === 'pause')) {
      const patch: Row = {}
      if (scheduled && p.state === 'sleep') {
        const at = nextAt()
        if (at && p.next_run_at !== at && Date.parse(p.next_run_at ?? '0') !== Date.parse(at)) patch.next_run_at = at
      }
      if (Object.keys(patch).length) await admin.from('presence').update(patch).eq('funnel_id', role.funnel_id).eq('agent', role.agent)
    }
  }
  return offer
}

// The script took a start: it is its, unless another computer took it first.
export async function claimLaunch(admin: any, user: string, keyId: string, computer: string | null, id: string) {
  const { data } = await admin.from('role_launches').update({ claimed_at: new Date().toISOString(), claimed_by: keyId, computer })
    .eq('id', id).eq('user_id', user).is('claimed_at', null).is('ended_at', null).select('id')
  return !!data?.length
}

// A start's next try leaves out the executors that didn't start it: the one that just failed and those before it.
const skipAfter = (l: Row) => [...new Set([...(l.skip_executors ?? []), l.executor_id].filter(Boolean))]

// The role's state was said after its start began: the MCP server marks a start begun (started_at) a
// moment before it writes the agent's work, and a check in between saw the last run's sleep and ended the
// start as done as it began (about 100 starts a week, ended within 2 s; an Antigravity conversation lost its
// id with it). 2 s for the two clocks: the server's started_at, the database's updated_at.
const saidSince = (p: Row, l: Row) => Date.parse(p.updated_at) >= Date.parse(l.started_at) - 2000

// The conversation a start opened (Antigravity's id, as agentapi printed it): the agent's chat from now
// on, so what is said to it later goes on there. Its run's and the role's link too, if the agent already
// named the app alone (antigravity://) before the script said which conversation.
export async function launchChat(admin: any, user: string, id: string, url: string) {
  if (!/^antigravity:\/\/[0-9a-f-]{36}$/i.test(url)) return
  const { data: l } = await admin.from('role_launches').update({ opened_chat: url }).eq('id', id).eq('user_id', user)
    .select('funnel_id, agent, run_id').maybeSingle()
  if (!l) return
  if (l.run_id) await admin.from('agent_runs').update({ chat_url: url }).eq('id', l.run_id).or('chat_url.is.null,chat_url.eq.antigravity://')
  if (l.run_id) await admin.from('presence').update({ chat_url: url }).eq('funnel_id', l.funnel_id).eq('agent', l.agent).or('chat_url.is.null,chat_url.eq.antigravity://')
}

// The conversation a start opened is working (the script saw it move: Antigravity, a new step), whether or
// not its agent has said so yet: a start not yet begun waits ten minutes from now (alive_at, see dispatch).
export async function launchAlive(admin: any, user: string, id: string, working = false) {
  const { data } = await admin.from('role_launches').update({ alive_at: new Date().toISOString() }).eq('id', id).eq('user_id', user).is('ended_at', null)
    .select('funnel_id, agent, started_at')
  // A start in a Claude app chat whose agent works there without saying so (launchRan): the script's look
  // at its chat is its heartbeat, so the run isn't ended as silent while it works.
  const l = data?.[0]
  if (working && l?.started_at) await admin.from('presence').update({ state: 'work' }).eq('funnel_id', l.funnel_id).eq('agent', l.agent).eq('state', 'work')
}

// A start handed to an agent's wait in its own chat in the Claude app (goalcraft-wake.py listen), which
// the script saw it take up: the agent answered the note in that chat's log. Begun then, whether or not
// its agent said so: a Claude agent that goes on in a long chat there often does the note's work but not
// its set_agent_state (the job-search supervisor, 14.12.2026: 21 of 62 starts "not begun", each holding
// the next one back 10 minutes, its runs missing from its card). What set_agent_state(work) does for a
// new run: the last one ends, a new one in the card, the role at work. Not if its agent said so first.
export async function launchRan(admin: any, user: string, id: string, began: string | null) {
  const { data: l } = await admin.from('role_launches').select('*').eq('id', id).eq('user_id', user).maybeSingle()
  if (!l || l.ended_at || l.started_at || !l.claimed_at) return
  const now = Date.now(), t = began ? Date.parse(began) : NaN
  const at = new Date(t >= Date.parse(l.claimed_at) && t <= now ? t : now).toISOString()
  const { data: said } = await admin.from('agent_runs').select('id').eq('funnel_id', l.funnel_id).eq('agent', l.agent).gte('started_at', l.claimed_at).limit(1)
  if (said?.length) return  // its agent began it itself: dispatch links that run
  const { data: p } = await admin.from('presence').select('zone, state').eq('funnel_id', l.funnel_id).eq('agent', l.agent).maybeSingle()
  const { data: mine } = await admin.from('role_launches').update({ started_at: at, alive_at: new Date(now).toISOString() })
    .eq('id', id).is('started_at', null).is('ended_at', null).select('id')
  if (!mine?.length) return
  await admin.from('agent_runs').update({ ended_at: at }).eq('funnel_id', l.funnel_id).eq('agent', l.agent).is('ended_at', null)
  const { data: run } = await admin.from('agent_runs').insert({ funnel_id: l.funnel_id, agent: l.agent, user_id: user, zone: p?.zone ?? null,
    started_at: at, app: l.app, model: l.model, launch_id: l.id, chat_url: l.chat_url ?? null }).select('id').single()
  if (run) await admin.from('role_launches').update({ run_id: run.id }).eq('id', id)
  if (p && p.state !== 'ask') await admin.from('presence').update({ state: 'work', next_run_at: null, pause_reason: null, ...(PROVIDER[l.app] && { provider: PROVIDER[l.app] }) })
    .eq('funnel_id', l.funnel_id).eq('agent', l.agent)
}

// Such a start's end, as the script saw it: the agent started its wait again (the note's last step) or its
// chat went quiet. Done, with what it said last as its run's summary, unless the agent ended it itself;
// the role sleeps until its next time, as set_agent_state(sleep) would put it.
async function ranDone(admin: any, user: string, l: Row, note: string | null, said: string | null) {
  const now = new Date().toISOString()
  const { data: ended } = await admin.from('role_launches').update({ ended_at: now, outcome: 'done', ...(note && { note: note.slice(0, 300) }) })
    .eq('id', l.id).is('ended_at', null).select('id')
  if (!ended?.length) return
  if (l.run_id) await admin.from('agent_runs').update({ ended_at: now, ...(said && { summary: said.slice(0, 300) }) }).eq('id', l.run_id).is('ended_at', null)
  const { data: role } = await admin.from('role_launch').select('schedule, schedule_on, time_zone').eq('funnel_id', l.funnel_id).eq('agent', l.agent).maybeSingle()
  let next: string | null = null
  if (role?.schedule && role.schedule_on) {
    const pace = await paceOf(admin, user)
    const { data } = await admin.from('role_launches').select('due_at').eq('funnel_id', l.funnel_id).eq('agent', l.agent).eq('reason', 'schedule').order('due_at', { ascending: false }).limit(1)
    const t = pacedNext(role.schedule, role.time_zone, pace, Date.now(), data?.[0] ? Date.parse(data[0].due_at) : null)
    next = t == null ? cronNext(role.schedule, role.time_zone)?.toISOString() ?? null : new Date(t).toISOString()
  }
  await admin.from('presence').update(next ? { state: 'sleep', next_run_at: next, pause_reason: null } : { state: 'pause', next_run_at: null, pause_reason: 'нет расписания, время следующего запуска не названо' })
    .eq('funnel_id', l.funnel_id).eq('agent', l.agent).eq('state', 'work')
}

// The app the script started has finished: a start the agent never began failed (the next executor gets
// the role); one it began ends when the agent says so (or goes silent).
export async function launchDone(admin: any, user: string, id: string, ok: boolean, note: string | null, said: string | null = null, ran = false) {
  const { data: l } = await admin.from('role_launches').select('*').eq('id', id).eq('user_id', user).maybeSingle()
  // One in a Claude app chat the script saw begin and end (launchRan): it ends here.
  if (ran && l && l.started_at && !l.ended_at) return ranDone(admin, user, l, note, said)
  // What the agent said last, as its app printed it: its run's summary, unless the agent gave one itself.
  if (l?.run_id && said) await admin.from('agent_runs').update({ summary: said.slice(0, 300) }).eq('id', l.run_id).is('summary', null)
  if (!l || l.ended_at) return
  if (!l.started_at) {
    // Not if a pass ended it meanwhile: that one put in its next try.
    const { data: ended } = await admin.from('role_launches').update({ ended_at: new Date().toISOString(), outcome: ok ? 'not_started' : 'failed', note: (note ?? '').slice(0, 300) || null })
      .eq('id', id).is('ended_at', null).is('started_at', null).select('id')
    if (!ended?.length) return
    // One in a conversation isn't given to another executor (a new conversation): the role's next run reads it.
    if (chatApp(l.chat_url)) return
    // One that Claude didn't start only because Claude Code is signed out there keeps Claude for its next
    // try (signedOut holds it back meanwhile). Left out, the starts waiting on 21.12.2026 stayed so after the
    // person had signed in, until each role's next time.
    const { data: by } = l.app === 'claude' && l.claimed_by ? await admin.from('wake_keys').select('problems').eq('id', l.claimed_by).maybeSingle() : { data: null }
    await admin.from('role_launches').insert({ funnel_id: l.funnel_id, agent: l.agent, user_id: user, reason: l.reason, due_at: new Date().toISOString(),
      chat_url: l.chat_url ?? null, chat_computer: l.chat_computer ?? null, skip_executors: signedOut(by) ? l.skip_executors ?? [] : skipAfter(l) })
  } else if (note) {
    await admin.from('role_launches').update({ note: note.slice(0, 300) }).eq('id', id)
  }
}
