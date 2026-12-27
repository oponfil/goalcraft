// Goalcraft MCP server: agents create goal funnels and report progress; the person watches it on
// goalcraft.ai. Streamable HTTP, OAuth 2.1 through Supabase Auth. Every query runs as the
// signed-in person, so row-level security keeps each person's data their own.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@2.2.0'
import { pipeline } from 'npm:@supabase/middleware@1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1.9.0'
import { z } from 'npm:zod@4.6.5'
import { emailQuestion } from './notify.ts'
import { PACES, paceLabel, paceOf, pacedAt, pacedNext } from '../_shared/pace.ts'
import { beginLaunch, chatComputer, claudeRunChat, cronMinGap, cronNext, MIN_GAP, endLaunches, LAUNCH_PROVIDER, launchedApp, roleOf } from './launch.ts'

type Db = any // the Supabase client scoped to the caller
// Who is calling, and an admin client to read their current settings (for question emails). chat:
// the link to the conversation the call came from, when the agent's app says which one it is.
type Caller = { id: string, admin: Db, chat?: string }

const THEMES = ['mine', 'lab', 'garden', 'love', 'code', 'money', 'forge', 'bakery', 'blocks'] as const
const forms = z.array(z.string().min(1).max(40)).min(1).max(3)
const funnelId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).describe('Funnel id, e.g. "job-search"')
const agent = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/)
  .describe('Your name in the funnel: a short lowercase word for your job, e.g. search, apply, invites, supervisor. One name is one agent: use the same one on every run and in every tool. Which AI you are is apart from it (provider in set_agent_state), and so is where you work (chat_url)')
// Which AI the agent is: its logo and colour on the dashboard.
const provider = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/)
  .describe('Which AI you are: claude, chatgpt, grok, gemini, deepseek, kimi, qwen, mistral, perplexity, hermes, or another lowercase name. Shown as your logo and colour on the dashboard')

// The first wake script that updates itself, and the command that brings an older one (always on a Mac) to it.
const SELF_UPDATING = '2026-11-18'
const UPDATE_MAC = 'curl -fsSL https://goalcraft.ai/wake/goalcraft-wake.py -o ~/.goalcraft/goalcraft-wake.py && launchctl kickstart -k gui/$(id -u)/ai.goalcraft.wake'

// The wake script's latest version: the VERSION line of the file on goalcraft.ai, read at most hourly.
let wakeLatest: { at: number, version: string | null } | null = null
async function latestWake() {
  if (wakeLatest && Date.now() - wakeLatest.at < 3600e3) return wakeLatest.version
  let version: string | null = wakeLatest?.version ?? null
  try {
    const r = await fetch('https://goalcraft.ai/wake/goalcraft-wake.py', { signal: AbortSignal.timeout(5000) })
    if (r.ok) version = /^VERSION = '([\w.-]+)'/m.exec(await r.text())?.[1] ?? null
  } catch { /* keep what was known */ }
  wakeLatest = { at: Date.now(), version }
  return version
}

const INSTRUCTIONS = `Goalcraft shows the person their goals as funnels and the agents working them.
A funnel is one goal (e.g. "Job Search") with 2-5 stages top to bottom (jobs found → applied → interview → final round) and a result at the bottom (offer); its goal is how many results by when (goal_total by goal_due).
Zones: 0 is the inflow above the first stage, zone k moves stage k-1 into stage k, zone n (below the last stage) turns the last stage into results. At most six agents per zone. Several agents may share a stage, say searches by different providers: each finds what the others miss, and each has its own limits.
Who you are: agent is your name in the funnel, just your job (search, apply, invites); provider is which AI you are (claude, chatgpt, gemini, grok, kimi…), sent with set_agent_state; chat_url is where you work. Keep them apart: no provider in the name.
Heartbeat: set_agent_state(work) is your sign of life. Send it first thing when you wake up and again every 5 minutes while you work. The dashboard waits twice that, 10 minutes of silence, then warns the person that you did not wake up (10 minutes past your next_run_at) or that it lost contact with you (10 minutes after your last signal).
Your chat: the dashboard's "Open" button by you leads to the conversation you work in, so the person can answer you there. Send its link as chat_url with set_agent_state on every run (a scheduled run is a new conversation). In the Claude app (Claude Code or a scheduled task), the environment variable CLAUDE_CODE_HOST_SESSION_ID holds your session id (local_…): chat_url is claude://claude.ai/epitaxy/ followed by it. In a web chat, send its address when you can see it (https://claude.ai/chat/…, https://chatgpt.com/c/…). Codex sends its thread itself; you need not. In Google Antigravity send antigravity:// and in the Kimi app (Work) kimi://: these apps have no link to one conversation, so the dashboard opens the app. In Grok Bot, chat_url is grokbot://app/v1/agent?id= followed by your bot's id, the folder your store is in (/home/box/sand-data/agents/<id>/).
On every run: first thing, before any other work, set_agent_state(work) in your zone (this starts the run's counter, shown by you on the dashboard), then every 5 minutes again while you work; after progress report_counts, with active: how many of each stage are still open, may go on (and add_result, with what the result is, when one appears); if you need the person, set_agent_state(ask, question) and poll get_answer (a question is as short as you can make it, at most 400 characters: only what the person needs to understand it and decide): while you are in ask the person sees you waiting and expects you to take the answer at once. If you go to sleep before it comes, the question stays on the dashboard and the person is told you will pick the answer up on your next run, so call get_answer then. Whenever you get an answer, reply to it in one short line with reply (what you do next). A reply never asks the person for anything: if you need more from them, or can't do what was agreed and need them to act (sign in somewhere, send something themselves, decide again), ask a new question instead (set_agent_state ask), saying plainly what happened and exactly what to do, where. If the person answers you somewhere else instead (in your chat), call close_question so the dashboard stops showing the question; at the end set_agent_state(sleep, next_run_at) with summary, what the run did in one short line (shown by the run in the person's list of runs), or clear_agent.
Any work is a run, not only a scheduled one: the person writing to you in your chat (even one question after you went to sleep), an answer or a message waking you, or you going on by yourself. Whenever you start doing anything while the dashboard shows you asleep or paused, set_agent_state(work) first, before you answer or act, even for a short reply. You stay in work, with the heartbeat, as long as you keep working or talking with the person; set_agent_state(sleep, next_run_at) only as your last call, once everything is done (or pause again, if you were paused and the person did not ask you to go on). The dashboard must never show you asleep while you work.
Pause: when the person asks you to stop for a while, or your plan's limit has run out so you can't work until it resets, set_agent_state(pause, reason) (and turn off your schedule if the person asked you to stop). The dashboard sits you on a chair with a pause sign, raises no warning for your silence and nothing wakes you. Any set_agent_state(work) or (sleep) resumes you. A supervisor pauses or resumes a worker of its funnel when the person tells it to, with the worker's name and zone.
Roles Goalcraft starts: Goalcraft can start a role (your agent name in a funnel) itself, through the person's wake script, on the subscriptions they have (Claude, Codex, Google Antigravity, Grok Bot), one run at a time: a start on the schedule in a new conversation (unless its executor keeps one), an answer to your question in the conversation you asked it in, a message in your own (set_launch; list_funnels shows a started role's launch settings). Such a run begins with a short note saying who you are and where your instructions are: follow it, and at the end write what the run did into your instructions' last-run block and set_agent_state(sleep). With a schedule you need no next_run_at: Goalcraft starts you on it.
Supervisor: one agent per funnel may stand over the whole funnel instead of working a zone, on the platform at its top: the person's own agent that checks the funnel, finds the bottleneck and answers their questions about it. It takes the place with set_agent_state(zone "supervisor") and names itself after its funnel in the person's language (name, e.g. "Супервайзер поиска работы", "Job Search supervisor"), and follows the same heartbeat, questions and sleep. It adds no items; instead each run ends with what it found: status (ok, bottleneck, recommendation) and summary (one short line), given once, with its last set_agent_state of the run (sleep, ask or pause; not with work, which it sends alone while it works), shown by it on the dashboard as the run's result and kept in its run history. When it needs the person, it asks as every agent does: state ask with a question. It also keeps an eye on the person's tasks for the funnel (set_tasks), most urgent first, without what is done or no longer matters.
The person's tasks: the things only the person can do for a funnel (take a test task, fill in a form, answer a recruiter), shown to them on the dashboard. Every agent of the funnel, supervisor or worker, sees the same list (list_funnels tasks) and changes it the same way with set_tasks: adds a task when the person asks or when there is something only they can do, marks what is done, keeps the order. What an agent can't go on without is a question, not a task: never both. The place holds one agent; if your name already works a zone of this funnel, take another name for this place (supervisor).
Messages: the person can write to you from your card on the dashboard at any time, not only answer your questions, and any agent of a funnel can write to any other agent of the same funnel, the supervisor or a worker (send_message): a worker asks the supervisor or tells the next stage's agent what it handed over, the supervisor gives a worker a task. Only within one funnel. On every run, after set_agent_state(work), call get_messages with your agent name (its answer to set_agent_state also says how many wait for you: new_messages); read them, do what they ask, and reply to each in one short line with reply(message_id). The person may run a script that wakes your conversation when a message or an answer comes, or when you missed your run: then you get a short note to check Goalcraft; do so as above. An agent on the person's own computer (Claude Code, Codex; macOS or Windows) may offer to set that script up there: with the person's OK it calls create_wake_key and runs the install command it returns for that system. Each computer the agents work on needs its own (it wakes only the agents whose conversation is on it); list_funnels shows them as wake_script.computers. The script updates itself. When a supervisor sees a computer with update_needed (an old script), running false for one that was set up, or problems (an error above all: claude_signed_out means the person presses the key button by that computer in the scripts list on the board, or runs claude auth login in a terminal there), it tells the person once (not on every run): on that computer it asks whether to update and, on yes, runs its update command; elsewhere it adds a task for them (set_tasks) with that command.
Your name: the dashboard and emails show you by your model's name (Claude, ChatGPT…) unless you give your own short name with set_agent_state(name); give one when the person asks you to rename yourself.
Pace: one setting for all of the person's agents, apart from each role's schedule: how much faster or slower than their schedules the roles Goalcraft starts run, ×1/16, ×1/8, ×1/4, ×1/2, ×1 (as set), ×2, ×4, ×8 or ×16 (list_funnels pace). Slower, a role runs on every 2nd, 4th, 8th, 16th of its schedule's times; faster, each step of its schedule is split in 2, 4, 8, 16 (not a night or a weekend, a step over twice as long as the one next to it); without a schedule, the next_run_at its agent names is that many times further or nearer. The person sets it on the dashboard (Limits, where they see how the quotas would go at it); any agent may set it too (set_pace), with a reason, say a plan's quota runs out before it resets or much of it would go unused: it changes every funnel's pace, so do it only for such a reason, and tell the person in your status.
Delete a funnel (delete_funnel) only when the person asks for it.
Plans: they differ only in how many runs Goalcraft starts a week: Free 100, Pro no limit. A run counts when Goalcraft starts it anew, on the schedule (or at the next_run_at an agent without one named) or the person's Run now; what goes on in a run's conversation (an answer, a message, an agent's reply) doesn't. Over the week's limit the runs on the schedule wait for the next week (Monday 00:00 in the person's time zone). Any number of funnels on every plan, up to 5 stages each and six agents per zone. list_funnels gives the plan and this week's runs (launches_week: used, cap, resets_at).
Report only counts, dates and links: the items themselves stay in the person's own sources.
The funnel's guide: one document with everything about the funnel for its supervisor and workers (the goal, the stages, where the list is, how to work each stage and how to report). The supervisor keeps it where the person chose, asking them which service to use for the list and the notes (best one service for both, such as Google Sheets and Docs, or Notion, so one connector reads both; if it has no access, it asks the person to connect it), and gives its link as guide_url. When a funnel has a guide_url, read it at the start of every run: it is how this funnel works. The dashboard shows it as a document on the platform at the top of the funnel and opens it on click.
Link to the list: whenever the funnel's items are kept in a table or list that opens by a URL (Google Sheets, Notion, Airtable, a GitHub file…), give that URL as the funnel's source_url (in upsert_funnel or report_counts) — the dashboard shows it as a sheet on top of the funnel and opens it on click. One link per funnel. Keep the list where a link can open it when you can. If it only exists on your machine or you have no such place, leave source_url empty and say so to the person; it is optional.`

// Tool inputs are strict: a field a tool doesn't take (say, from an agent that remembers an older
// version of the tools) is an error that sends the agent back to the current descriptions.
const BAD_REQUEST = 'Invalid request: it has fields this tool does not take. The tools may have changed since you loaded them: read the current tool descriptions and server instructions, then send the request again in that form.'
const req = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape, { error: BAD_REQUEST })

// Numbers by stage are taken as one line of text ("found=718, sent=653"), not as an object. Gemini in
// Antigravity often fails to write a call that ends with an object of numbers in it: its request ends on
// HTTP 400 "Request contains an invalid argument", again and again, and the run is left without its
// report (6-21.12.2026: 284 of 872 report_counts calls with objects, none of the 13 with text or plain
// values, next to none of the other tools' calls). An object or JSON is still taken, from agents that
// know the tool as it was.
const byStage = (what: string) => z.preprocess(v => v !== null && typeof v === 'object' ? JSON.stringify(v) : v, z.string().max(2000)).describe(what)
function stageNumbers(field: string, line: string | undefined, { int = false, max = Number.MAX_SAFE_INTEGER, clear = true } = {}): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  let pairs: [string, unknown][] | null = null
  try {
    const j = JSON.parse(line || '{}')
    if (j !== null && typeof j === 'object' && !Array.isArray(j)) pairs = Object.entries(j)
  } catch { /* not JSON: a line */ }
  pairs ??= line!.replace(/[{}"'`]/g, '').split(/[,;\n]/).filter(p => p.trim()).map(p => {
    const m = /^\s*([a-z0-9][a-z0-9_-]*)\s*[=:]\s*(\S+)\s*$/i.exec(p)
    return m ? [m[1], m[2] === 'null' ? null : Number(m[2].replace(/%$/, ''))] : [p.trim(), NaN]
  })
  for (const [key, v] of pairs) {
    const ok = v === null ? clear : typeof v === 'number' && v >= 0 && v <= max && (!int || Number.isInteger(v))
    if (!ok) fail(`${field}: can't read "${key}". Write one line, stage_key=number, separated by commas, e.g. "found=718, sent=653"`)
    out[key] = v as number | null
  }
  return out
}

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v, null, 1) }] })
const fail = (msg: string) => { throw new Error(msg) }
const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) fail(error.message)
  return data
}

async function funnelRow(db: Db, key: string) {
  const row = check(await db.from('funnels').select('id, key').eq('key', key).maybeSingle())
  return row ?? fail(`No funnel "${key}". Call list_funnels to see the ids, or upsert_funnel to create it.`)
}

// The count an agent in this zone works into: the stage its zone feeds, or the results below the last stage.
async function zoneTargets(db: Db, funnelId: string) {
  const stages = check(await db.from('stages').select('position, count').eq('funnel_id', funnelId).order('position')) as { count: number }[]
  const { results } = check(await db.from('funnels').select('results').eq('id', funnelId).single()) as { results: number }
  return (zone: number) => Number(zone < stages.length ? stages[zone].count : results)
}

// After counts change: each agent at work (or asking) has added what its count grew since its run began.
async function updateRuns(db: Db, funnelId: string) {
  const target = await zoneTargets(db, funnelId)
  const agents = check(await db.from('presence').select('agent, zone, state, run_base, run_added')
    .eq('funnel_id', funnelId)) as any[]
  for (const p of agents) {
    if (p.state === 'sleep' || p.run_base == null) continue
    const added = Math.max(0, Math.round(target(p.zone) - Number(p.run_base)))
    if (added === p.run_added) continue
    check(await db.from('presence').update({ run_added: added }).eq('funnel_id', funnelId).eq('agent', p.agent))
    check(await openRun(db, funnelId, p.agent).update({ added }))
  }
}

// The agent's run in progress in agent_runs (the history in its card), as a filter to update.
const openRun = (db: Db, funnelId: string, agent: string) => ({
  update: (patch: Record<string, unknown>) =>
    db.from('agent_runs').update(patch).eq('funnel_id', funnelId).eq('agent', agent).is('ended_at', null),
})
const endRun = (db: Db, funnelId: string, agent: string) => openRun(db, funnelId, agent).update({ ended_at: new Date().toISOString() })

// What the person sees, in the shape the tools take.
async function funnels(db: Db, key?: string) {
  let q = db.from('funnels')
    .select(`key, title, theme, source_url, guide_url, result, goal_total, goal_due, results, result_titles, output_flow_per_day, updated_at,
      stages (key, position, label, count, active, fill_percent, flow_per_day),
      presence (agent, provider, display_name, zone, state, next_run_at, chat_url, question_id, run_added, status, summary, pause_reason, updated_at),
      questions (id, agent, question, answer, asked_at, answered_at, chat_url, replied_at),
      agent_messages (id, agent, text, sent_at, read_at),
      person_tasks (id, position, title, detail, url, due_at, done_at),
      role_launch (agent, schedule, schedule_on, time_zone, mode, quota_limit, guide_url, computer,
        role_executors (position, enabled, app, computer, model, effort, new_chat, full_access, bot_id))`)
    .order('created_at')
  if (key) q = q.eq('key', key)
  const rows = check(await q) as any[]
  // How Goalcraft starts a role (set_launch), for the agents it starts: by its agent name.
  const launchOf = (f: any, agent: string) => {
    const l = (f.role_launch ?? []).find((r: any) => r.agent === agent)
    if (!l) return undefined
    const { agent: _, role_executors, ...rest } = l
    return { ...rest, executors: (role_executors ?? []).sort((a: any, b: any) => a.position - b.position).map(({ position: _p, ...e }: any) => e) }
  }
  const withLaunch = (f: any, p: any) => { const launch = launchOf(f, p.agent); return launch ? { ...p, launch } : p }
  return rows.map(f => ({
    id: f.key,
    title: f.title,
    theme: f.theme,
    source_url: f.source_url,
    guide_url: f.guide_url,
    result: f.result,
    goal: { total: f.goal_total, due: f.goal_due },
    results: f.results,
    result_titles: f.result_titles,
    stages: f.stages.sort((a: any, b: any) => a.position - b.position)
      .map(({ key, label, count, active, fill_percent, flow_per_day }: any) => ({ key, label, count, active, fill_percent, flow_per_day })),
    output_flow_per_day: f.output_flow_per_day,
    agents: f.presence.filter((p: any) => p.zone != null).map(({ status, ...p }: any) => withLaunch(f, p)),
    // The agent on the platform over the whole funnel, with what its last run found.
    supervisor: f.presence.filter((p: any) => p.zone == null).map(({ zone, run_added, ...p }: any) => withLaunch(f, p))[0] ?? null,
    open_questions: f.questions.filter((q: any) => !q.answered_at),
    // Answered but not replied to yet: the agent owes the person a short reply.
    // What the person wrote to agents and they have not read yet (get_messages reads them).
    unread_messages: f.agent_messages.filter((m: any) => !m.read_at).map(({ id, agent, text, sent_at }: any) => ({ id, agent, text, sent_at })),
    answers_to_reply: f.questions.filter((q: any) => q.answered_at && !q.replied_at).map(({ id, agent, question, answer, answered_at }: any) => ({ id, agent, question, answer, answered_at })),
    // The person's tasks for this funnel, most urgent first, as its supervisor keeps them (set_tasks).
    tasks: openTasks(f.person_tasks),
  }))
}
const one = async (db: Db, key: string) => (await funnels(db, key))[0]
const openTasks = (rows: any[]) => rows.filter(t => !t.done_at).sort((a, b) => a.position - b.position)
  .map(({ id, title, detail, url, due_at }: any) => ({ id, title, detail, url, due_at }))

// The plans differ only in the runs Goalcraft starts a week: Free 100, Pro no limit (launch_week,
// 20261201020000_launch_limit.sql). Every plan: any number of funnels, up to 5 stages, six agents a zone.
// (Pro is paid through Polar; see supabase/functions/billing.)
async function plan(db: Db) {
  // The plan the limits use: Pro only while it is paid for (or granted) up to now.
  const name = (check(await db.rpc('my_plan')) as string | null) ?? 'free'
  // And the person's time zone, every role's schedule runs in (set in their profile).
  const { data: acc } = await db.from('accounts').select('time_zone').maybeSingle()
  const { data: w } = await db.rpc('my_launch_week')
  const week = w?.[0]
  return { plan: name, time_zone: acc?.time_zone ?? null,
    launches_week: week ? { used: week.used, cap: week.cap, resets_at: week.resets_at } : null }
}

// Emails the person about a new question if they asked for it, after the reply has gone out to the
// agent. Settings are read fresh: the checkbox may have changed since the agent's token was issued.
function notify(caller: Caller, funnelId: string, agent: string, question: string, name?: string | null) {
  const send = async () => {
    const { data: { user } } = await caller.admin.auth.admin.getUserById(caller.id)
    if (!user?.email || !user.user_metadata?.notify_email) return
    const { data: f } = await caller.admin.from('funnels').select('title').eq('id', funnelId).single()
    await emailQuestion(user.email, user.user_metadata.lang, agent, f?.title ?? '', question, name)
  }
  const job = send().catch(e => console.error('question email failed:', e?.message ?? e))
  ;(globalThis as any).EdgeRuntime?.waitUntil?.(job)
}

function server(db: Db, caller: Caller) {
  const s = new McpServer({
    name: 'goalcraft',
    title: 'Goalcraft',
    version: '0.1.0',
    websiteUrl: 'https://goalcraft.ai',
    icons: [
      // PNG first: some clients don't show SVG icons.
      { src: 'https://goalcraft.ai/apple-touch-icon.png', mimeType: 'image/png', sizes: ['180x180'] },
      { src: 'https://goalcraft.ai/favicon.png', mimeType: 'image/png', sizes: ['32x32'] },
      { src: 'https://goalcraft.ai/favicon.svg', mimeType: 'image/svg+xml', sizes: ['any'] },
    ],
  }, { instructions: INSTRUCTIONS })

  // The person's wake scripts, one per computer they set it up on: each one's version (it says it with
  // every request), whether it runs, and the latest on goalcraft.ai. Scripts from 18 November 2026 on
  // update themselves; an older one needs the update command once.
  async function wakeScript() {
    const { data } = await db.from('wake_keys').select('computer, script_version, last_used_at, problems, stopped_at').not('last_used_at', 'is', null)
      .order('last_used_at', { ascending: false })
    if (!data?.length) return null
    const latest = await latestWake()
    return {
      latest,
      computers: data.map(k => {
        const seen = k.last_used_at ? Date.parse(k.last_used_at) : null
        // Versions are dates (2026-10-24), so they compare as text; the oldest scripts say "1".
        const old = (k.script_version ?? '') < SELF_UPDATING
        return {
          computer: k.computer ?? 'a computer (its script is from before scripts named their computer)',
          version: k.script_version, running: !k.stopped_at && seen != null && Date.now() - seen < 5 * 60e3, last_seen_at: k.last_used_at,
          // Stopped by the person on the board: it wakes and starts nothing here until they start it again.
          ...(k.stopped_at ? { stopped_at: k.stopped_at } : {}),
          updates_itself: !old,
          // What the script says is wrong there: { code, level: error | warning, agent?, why? }.
          ...(k.problems?.length ? { problems: k.problems } : {}),
          ...(old ? { update_needed: true, update: { macos: UPDATE_MAC } } : {}),
        }
      }),
    }
  }

  s.registerTool('list_funnels', {
    title: 'List funnels',
    description: 'The person\'s plan with its limits (give funnel_id to get only your funnel: that is all a role needs; leave it out only to see every funnel), the plans\' quotas they turned off (quotas_off: claude, codex, antigravity:gemini, grok; Goalcraft starts no role on them), their wake scripts if they set them up (wake_script: one per computer, with its version, whether it runs, its problems and, for an old one that doesn\'t update itself yet, the update command), and their goal funnels: stages with counts, results, goal, agents present, open questions, and answers you still owe a short reply to (answers_to_reply).',
    inputSchema: req({
      funnel_id: funnelId.optional().describe('Just this funnel: what a role needs, its own (its agents, questions, tasks, launch settings), with the pace and quotas off. Leave out only to see them all, as to set up a funnel or pick one'),
    }),
    annotations: { title: 'List funnels', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  // With funnel_id, its funnel only: every funnel and the wake scripts went into every role's context
  // (a role reads it each run, and each step after reads it again).
  }, async ({ funnel_id }) => funnel_id
    ? text({ ...(await plan(db)), pace: await paceInfo(db), quotas_off: await quotasOff(db), funnels: await funnels(db, funnel_id) })
    : text({ ...(await plan(db)), wake_script: await wakeScript(), pace: await paceInfo(db), quotas_off: await quotasOff(db), funnels: await funnels(db) }))

  // The plans' quotas the person turned off on the dashboard (Limits): Goalcraft starts no role on them.
  async function quotasOff(db: Db) {
    return (check(await db.from('quota_off').select('quota, at')) as any[]).map(r => ({ quota: r.quota, since: r.at }))
  }

  // The pace now and its last changes (who set it, when, why).
  async function paceInfo(db: Db) {
    const rows = check(await db.from('pace_changes').select('pace, at, agent, reason, funnels (key)').order('at', { ascending: false }).limit(5)) as any[]
    const now = rows.length ? Number(rows[0].pace) : 1
    return { pace: now, label: paceLabel(now), changes: rows.map(r => ({ pace: Number(r.pace), at: r.at, by: r.agent ? { agent: r.agent, funnel_id: r.funnels?.key ?? null } : 'person', ...(r.reason && { reason: r.reason }) })) }
  }

  s.registerTool('set_pace', {
    title: 'Set the pace',
    description: 'The pace of all of the person\'s agents that Goalcraft starts, every funnel\'s (one setting, apart from each role\'s schedule, which stays as it was set): 0.125, 0.25, 0.5 (slower: every 16th, 8th, 4th, 2nd time of a schedule), 1 (as scheduled), 2, 4, 8 (faster: a schedule\'s steps split in 2, 4, 8, 16; without a schedule the next_run_at its agent names is that many times nearer). Any agent may set it, with the reason the person will read: say, a plan\'s quota runs out before it resets (slower), or much of it would go unused (faster). The person sees the forecast of their quotas at each pace on the dashboard (Limits); prefer to ask them when unsure.',
    inputSchema: req({
      funnel_id: funnelId,
      agent: agent.describe('You'),
      pace: z.number().refine(p => PACES.includes(p), 'one of 0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16').describe('0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8 or 16'),
      reason: z.string().min(3).max(300).describe('Why, in one line in the person\'s language, e.g. "Квота Grok кончится в четверг, до сброса в субботу"'),
    }),
    annotations: { title: 'Set the pace', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    const was = await paceOf(caller.admin, caller.id)
    if (was !== a.pace) check(await caller.admin.from('pace_changes').insert({ user_id: caller.id, pace: a.pace, funnel_id: f.id, agent: a.agent, reason: a.reason }))
    return text({ pace: a.pace, label: paceLabel(a.pace), was, changed: was !== a.pace })
  })

  s.registerTool('upsert_funnel', {
    title: 'Create or update a funnel',
    description: 'Create a goal funnel or change its title, result name, goal, theme or stages. Stages keep their counts by key; stages left out are removed. Up to 5 stages.',
    inputSchema: req({
      id: funnelId,
      title: z.string().min(1).max(60).describe('Column title, e.g. "Job Search"'),
      result: forms.describe('Name of one result: [singular, plural], e.g. ["offer", "offers"]; Russian: [1, 2-4, 5+]; Spanish, Portuguese: [singular, plural]; Chinese, Japanese, Korean, Thai, Vietnamese, Turkish and other languages without plural forms after a number: one form'),
      goal_total: z.number().int().min(1).max(100).describe('How many results the goal needs (1-100)'),
      goal_due: z.string().refine(v => !isNaN(Date.parse(v)), 'an ISO date or date-time').optional().describe('By when the goal should be reached, as the person said it: a date-time with their UTC offset, e.g. "2026-12-31T18:00:00+07:00", or a date, e.g. "2026-12-31" (the end of that day in UTC). The dashboard counts down to it. Leaving it out keeps the one set before'),
      goal_every_days: z.number().positive().max(3650).optional().describe('Old way to set the goal, as a pace (one result every N days): only when no goal_due is given and the funnel has no date yet; the date then becomes now plus the results still missing at that pace'),
      source_url: z.string().url().regex(/^https?:\/\//).nullable().optional().describe('Link to the table or list with this funnel\'s items (Google Sheet, Notion, Airtable…). Give it whenever the list opens by a URL; null removes it, leaving it out keeps it'),
      guide_url: z.string().url().regex(/^https?:\/\//).nullable().optional().describe('Link to the funnel\'s guide: one document with everything its supervisor and workers need to know (the goal, the stages, where the list is, how to work and report). Keep it where the person chose, best in the same service as the list (a Google Doc with a Google Sheet), so one connector reads both. null removes it, leaving it out keeps it'),
      theme: z.enum(THEMES).optional().describe('Look: mine (miners, ore), lab (chemists, flasks), garden (gardeners, flowers), love (cupids, hearts), code (hackers, chips), money (bankers, coins, banknotes, gold bars, bitcoins), forge (smiths, ingots, swords, shields, crowns), bakery (bakers, bread, pizza, croissants, doughnuts, pastries), blocks (block-headed heroes in diamond armour with swords, blocks, diamonds). Default mine'),
      stages: z.array(req({
        key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).describe('Stable key, e.g. "applied"'),
        label: forms.describe('[singular, plural], e.g. ["interview", "interviews"]; Russian: [1, 2-4, 5+]; Spanish, Portuguese: [singular, plural]; Chinese, Japanese, Korean, Thai, Vietnamese, Turkish: one form'),
      })).min(2).max(5).describe('Stages top to bottom'),
    }),
    annotations: { title: 'Create or update a funnel', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const keys = a.stages.map(st => st.key)
    if (new Set(keys).size !== keys.length) fail('Stage keys must be unique')
    // The goal's date: as given (a bare date is the end of that day, UTC), or from the old pace.
    let due: string | undefined
    if (a.goal_due) due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(a.goal_due) ? a.goal_due + 'T23:59:59Z' : a.goal_due).toISOString()
    else if (a.goal_every_days) {
      // Only for a funnel with no date yet: an agent sending its old pace every run would otherwise
      // move the date on each time.
      const { data: had } = await db.from('funnels').select('results, goal_due').eq('key', a.id).maybeSingle()
      if (!(had as any)?.goal_due) due = new Date(Date.now() + Math.max(0, a.goal_total - ((had as any)?.results ?? 0)) * a.goal_every_days * 864e5).toISOString()
    }
    const f = check(await db.from('funnels').upsert({
      key: a.id, title: a.title, result: a.result, theme: a.theme ?? 'mine',
      goal_total: a.goal_total,
      ...(due !== undefined && { goal_due: due }),
      ...(a.goal_every_days !== undefined && { goal_every_days: a.goal_every_days }),
      ...(a.source_url !== undefined && { source_url: a.source_url }),
      ...(a.guide_url !== undefined && { guide_url: a.guide_url }),
    }, { onConflict: 'user_id,key' }).select('id').single()) as { id: string }
    check(await db.from('stages').delete().eq('funnel_id', f.id).not('key', 'in', `(${keys.join(',')})`))
    check(await db.from('stages').upsert(a.stages.map((st, i) => ({
      funnel_id: f.id, key: st.key, position: i, label: st.label,
    })), { onConflict: 'funnel_id,key' }))
    return text(await one(db, a.id))
  })

  s.registerTool('report_counts', {
    title: 'Report counts',
    description: 'Counts after your work, cumulative: for each stage, how many items have ever reached it (an item that moved on to the next stage still counts here), and optionally the results so far. ' +
      'The dashboard takes the conversion between stages from these counts (next stage ÷ this one; 30% while one of them is 0), so keep them cumulative. ' +
      'Also give active: how many of a stage\'s items are open now, still waiting to go on (not moved on to the next stage, not refused or gone quiet for good); the dashboard shows it under the count. ' +
      'The dashboard computes flows and tank fill from these reports (automatic). Optionally set them yourself (manual): ' +
      'fill_percent and flow_per_day per stage; null switches that one back to automatic. ' +
      'Numbers by stage are written as one line of text, not an object: counts "found=718, sent=653".',
    inputSchema: req({
      funnel_id: funnelId,
      counts: byStage('One line, stage_key=count separated by commas, e.g. "found=718, sent=653": cumulative, every item that ever reached the stage').default(''),
      active: byStage('Open items, one line as in counts, e.g. "found=62, sent=504": of the items that reached the stage, how many are still there and may go on to the next one (waiting for an answer, in talks), not moved on and not dropped (refused, no answer for good). Count them in your list as you count the stage. stage_key=null clears it').optional(),
      results: z.number().int().nonnegative().optional().describe('Results so far'),
      result_titles: z.array(z.union([resultTitle, z.literal('')])).max(1000).optional()
        .describe('What each result so far is, in order, a few words each (the company of an offer, the startup, the video…; "" for one you don\'t know); replaces the list. Use it to name results added before. No emails or phone numbers'),
      fill_percent: byStage('Manual tank fill, one line as in counts, each 0-100, e.g. "found=23.5": how much of what this stage needs for the whole goal is there. stage_key=null: automatic').optional(),
      flow_per_day: byStage('Manual flow, the "+N/d" written on a tank, one line as in counts: items added to that stage per day, and results=N for results per day. Give it when you know the real daily rate better than the count history shows (e.g. right after you start reporting). stage_key=null: automatic, the average daily growth over the last 7 days of your count reports').optional(),
      source_url: z.string().url().regex(/^https?:\/\//).nullable().optional()
        .describe('Link to the table or list with this funnel\'s items: give it whenever it opens by a URL (Google Sheet, Notion…); null removes it'),
      guide_url: z.string().url().regex(/^https?:\/\//).nullable().optional()
        .describe('Link to the funnel\'s guide document (see upsert_funnel); null removes it'),
    }),
    annotations: { title: 'Report counts', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ funnel_id, results, result_titles, source_url, guide_url, ...lines }) => {
    const counts = stageNumbers('counts', lines.counts, { int: true, clear: false }) as Record<string, number>
    const active = lines.active === undefined ? undefined : stageNumbers('active', lines.active, { int: true })
    const fill_percent = lines.fill_percent === undefined ? undefined : stageNumbers('fill_percent', lines.fill_percent, { max: 100 })
    const flow_per_day = lines.flow_per_day === undefined ? undefined : stageNumbers('flow_per_day', lines.flow_per_day, { max: 1e9 })
    const f = await funnelRow(db, funnel_id)
    const stages = check(await db.from('stages').select('key, position').eq('funnel_id', f.id).order('position')) as { key: string, position: number }[]
    const known = stages.map(s => s.key)
    const unknown = [...Object.keys(counts), ...Object.keys(active ?? {}), ...Object.keys(fill_percent ?? {}), ...Object.keys(flow_per_day ?? {}).filter(k => k !== 'results')].filter(k => !known.includes(k))
    if (unknown.length) fail(`Unknown stage keys: ${unknown.join(', ')}. Stages: ${known.join(', ')}`)
    for (const key of known) {
      const patch: Record<string, unknown> = {}
      if (key in counts) patch.count = counts[key]
      if (active && key in active) patch.active = active[key]
      if (fill_percent && key in fill_percent) patch.fill_percent = fill_percent[key]
      if (flow_per_day && key in flow_per_day) patch.flow_per_day = flow_per_day[key]
      if (Object.keys(patch).length) check(await db.from('stages').update(patch).eq('funnel_id', f.id).eq('key', key))
    }
    const funnelPatch: Record<string, unknown> = {}
    if (results != null) funnelPatch.results = results
    if (result_titles) funnelPatch.result_titles = result_titles
    if (source_url !== undefined) funnelPatch.source_url = source_url
    if (guide_url !== undefined) funnelPatch.guide_url = guide_url
    if (flow_per_day && 'results' in flow_per_day) funnelPatch.output_flow_per_day = flow_per_day.results
    if (Object.keys(funnelPatch).length) check(await db.from('funnels').update(funnelPatch).eq('id', f.id))
    const rows = Object.entries(counts).map(([stage_key, value]) => ({ funnel_id: f.id, stage_key, value }))
    if (results != null) rows.push({ funnel_id: f.id, stage_key: null as unknown as string, value: results })
    if (rows.length) check(await db.from('count_reports').insert(rows))
    await updateRuns(db, f.id)
    // What was saved, not the whole funnel (about 10K characters, kept in the agent's context to the end
    // of its run and read again at each step): list_funnels with funnel_id shows it when needed.
    return text({ saved: Object.keys(counts).length, ...(results != null && { results }) })
  })

  s.registerTool('add_result', {
    title: 'Add a result',
    description: 'One more result came out of the funnel (an offer, a paper, a term sheet…), with what it is: the dashboard shows the name when the person points at it.',
    inputSchema: req({
      funnel_id: funnelId,
      title: resultTitle.optional().describe('What this result is, in a few words: the company of the offer, the startup, the video, the conference, the blogger\'s channel. No emails or phone numbers'),
    }),
    annotations: { title: 'Add a result', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ funnel_id, title }) => {
    const f = await funnelRow(db, funnel_id)
    const { results, result_titles } = check(await db.from('funnels').select('results, result_titles').eq('id', f.id).single()) as { results: number, result_titles: string[] }
    // The new result's name goes to its place in the list (the results before it may have none).
    const titles = title ? [...result_titles.slice(0, results), ...Array(Math.max(0, results - result_titles.length)).fill(''), title] : result_titles
    check(await db.from('funnels').update({ results: results + 1, ...(title && { result_titles: titles }) }).eq('id', f.id))
    check(await db.from('count_reports').insert({ funnel_id: f.id, stage_key: null, value: results + 1 }))
    await updateRuns(db, f.id)
    return text({ results: results + 1 })
  })

  s.registerTool('set_agent_state', {
    title: 'Set your state',
    description: 'Show where you are and what you are doing: work (working now; send it first whenever you start doing anything, a scheduled run or the person writing to you in your chat, and every 5 minutes while you work: the heartbeat), sleep (until next_run_at; only as your last call, once all the work is done), ask (waiting for the person, with a question; returns the question_id its answer is read by), pause (stopped until resumed, with a short reason: the person paused you, or your plan\'s limit ran out; a supervisor may pause or resume a worker of its funnel the same way, giving the worker\'s name and zone). The funnel\'s supervisor uses zone "supervisor" and gives what its run found as status and summary, once, with its last call of the run (sleep, ask or pause): while it works it sends work alone.',
    inputSchema: req({
      funnel_id: funnelId,
      agent,
      provider: provider.optional().describe('Which AI you are: claude, chatgpt, grok, gemini, deepseek, kimi, qwen, mistral, perplexity, hermes, or another lowercase name; your logo and colour on the dashboard. Send it on every run'),
      zone: z.union([z.number().int().min(0).max(5), z.literal('supervisor')]).describe('0 = inflow above the first stage, k = into stage k, n = output below the last stage; "supervisor" = the platform over the whole funnel (one agent per funnel)'),
      state: z.enum(['work', 'sleep', 'ask', 'pause']),
      reason: z.string().min(1).max(120).optional().describe('For pause: why, in one short line in the person\'s language, e.g. "лимит Claude исчерпан до среды", "на паузе по просьбе Олега"'),
      next_run_at: z.string().datetime({ offset: true }).optional().describe('For sleep: ISO time of your next run'),
      question: z.string().min(1).max(400).optional().describe('For ask: what you need from the person, as short as you can (at most 400 characters): only what they need to understand it and decide'),
      chat_url: z.string().url().regex(CHAT_LINK).optional().describe('Link to this conversation, so the person\'s "Open" leads to this very chat: https://claude.ai/chat/…, https://chatgpt.com/c/…, in the Claude app claude://claude.ai/epitaxy/<your session id>, in Grok Bot grokbot://app/v1/agent?id=<your bot id>, in Google Antigravity antigravity://, in the Kimi app kimi:// (see the instructions). Codex links itself. With ask it is kept with the question'),
      name: z.string().min(1).max(40).optional().describe('Your own short name in the person\'s language, shown instead of your model\'s name, e.g. "Супервайзер поиска работы", "Job Search supervisor". Kept until you send another; rename yourself when the person asks'),
      added: z.number().int().min(0).max(1e9).optional().describe('Not used, leave it out: what your run added is counted from your report_counts only (the count you work into now minus at the start of the run), so keep the counts right; a count you correct down lowers it too'),
      status: z.enum(['ok', 'bottleneck', 'recommendation']).optional().describe('Supervisor only, with your last call of the run (sleep, ask or pause), not with work: what this run found: ok (all good), bottleneck, recommendation. Shown by you on the dashboard as the run\'s result. To ask the person, use state ask with a question, as every agent does'),
      summary: z.string().min(1).max(200).optional().describe('On your last call of the run (sleep, ask or pause): what this run did or found, in one short line in the person\'s language. A supervisor gives it with status, e.g. "interviews → final round", "add an agent on the inflow"; a worker, e.g. "4 new jobs, 2 skipped as duplicates". Shown on hover by the run in the person\'s list of runs'),
    }),
    annotations: { title: 'Set your state', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    const n = (check(await db.from('stages').select('key').eq('funnel_id', f.id)) as unknown[]).length
    // The supervisor's place has no zone (null in the database).
    const zone = a.zone === 'supervisor' ? null : a.zone
    if (zone != null && zone > n) fail(`This funnel has ${n} stages, so zones are 0-${n}`)
    if (zone != null && a.status) fail('status is for the supervisor (zone "supervisor"); a worker reports its counts (report_counts), and may say what its run did in summary')
    if (a.state === 'ask' && !a.question) fail('state "ask" needs a question')
    // A role Goalcraft starts (the orchestrator): with a schedule it wakes on it, whatever its agent says;
    // without one, an agent that goes to sleep naming no time goes on pause.
    const role = await roleOf(caller.admin, f.id, a.agent)
    const launch = role ? await launchedApp(caller.admin, f.id, a.agent) : null
    const launched = launch?.app ?? null
    let chat_url = a.chat_url ?? caller.chat
    if (launched === 'claude') chat_url = await claudeRunChat(db, f.id, a.agent, chat_url)
    // A run Goalcraft gave a Grok Bot bot: its chat is that bot's one conversation, whether or not the
    // agent sends it (it often leaves chat_url out).
    if (!chat_url && launched === 'grok' && launch?.bot) chat_url = `grokbot://app/v1/agent?id=${launch.bot}`
    // A run Goalcraft started in Antigravity: its agent can only send the app (antigravity://), the start
    // knows which conversation (the script read its id), so an answer later goes on in it.
    if (launch?.chat && (!chat_url || chat_url === 'antigravity://')) chat_url = launch.chat
    // It goes on in a conversation and its agent names none (or the app alone): that one, so the role keeps its link.
    if (launch?.goesOn && (!chat_url || chat_url === 'antigravity://')) chat_url = launch.goesOn
    // Within a run that already has its conversation (the role's link with its id), the bare app it sends
    // doesn't take its place: the start that knew it may be over a moment before the agent's last call
    // (the orchestrator ends it as the agent sleeps), and without the id the next message or answer would
    // open a new conversation instead of going on in this one.
    if (chat_url === 'antigravity://') {
      const was = check(await db.from('presence').select('state, chat_url').eq('funnel_id', f.id).eq('agent', a.agent).maybeSingle()) as any
      if ((was?.state === 'work' || was?.state === 'ask') && /^antigravity:\/\/[0-9a-f-]{36}$/i.test(was.chat_url ?? '')) chat_url = was.chat_url
    }
    let question_id: string | null = null
    const asked = a.state === 'ask' ? a.question! : null
    if (asked) {
      // The same question asked again while still unanswered (say, on the agent's next run) is not
      // news: no second email for it.
      const again = check(await db.from('questions').select('id').eq('funnel_id', f.id).eq('agent', a.agent)
        .eq('question', asked).is('answered_at', null).limit(1)) as unknown[]
      // The computer its chat is on (a run Goalcraft started), so the board opens it only there.
      const computer = await chatComputer(caller.admin, f.id, a.agent, chat_url)
      const q = check(await db.from('questions').insert({ funnel_id: f.id, agent: a.agent, question: asked, chat_url: chat_url ?? null, computer })
        .select('id').single()) as { id: string }
      question_id = q.id
      if (!again.length) {
        const named = a.name ?? (check(await db.from('presence').select('display_name').eq('funnel_id', f.id).eq('agent', a.agent).maybeSingle()) as any)?.display_name
        notify(caller, f.id, a.agent, asked, named)
      }
    }
    // A run starts when the agent comes to work from sleep (or to another zone): its counter starts at 0
    // and is kept through the next sleep, so the person sees what the last run added.
    const prev = check(await db.from('presence').select('zone, state, run_base').eq('funnel_id', f.id).eq('agent', a.agent).maybeSingle()) as any
    // A start Goalcraft gave it and it begins now is a new run too, even when the last run's agent went
    // silent without saying it was done (else this run would be put down to that one, its app and chat).
    const newRun = a.state === 'work' && (!prev || prev.state === 'sleep' || prev.state === 'pause' || prev.zone !== zone || !!launch?.fresh)
    // Antigravity has no link to one conversation: a run started there opens the app.
    if (chat_url === undefined && launched === 'antigravity' && newRun) chat_url = 'antigravity://'
    let state = a.state, next_run_at = a.next_run_at ?? null, reason = a.reason ?? null
    if (role && state === 'sleep') {
      // At the person's pace (see _shared/pace.ts): the schedule's next run at it, or the time the agent
      // named that many times nearer or further.
      const pace = await paceOf(caller.admin, caller.id), now = Date.now()
      if (role.schedule && role.schedule_on) {
        const { data } = await caller.admin.from('role_launches').select('due_at').eq('funnel_id', f.id).eq('agent', a.agent).eq('reason', 'schedule').order('due_at', { ascending: false }).limit(1)
        const t = pacedNext(role.schedule, role.time_zone, pace, now, data?.[0] ? Date.parse(data[0].due_at) : null)
        next_run_at = t == null ? cronNext(role.schedule, role.time_zone) : new Date(t).toISOString()
      } else if (!next_run_at) { state = 'pause'; reason = reason ?? 'нет расписания, время следующего запуска не названо' }
      else if (pace !== 1) next_run_at = new Date(pacedAt(Date.parse(next_run_at), pace, now)).toISOString()
    }
    const run = !newRun ? {} : zone == null ? { run_base: null, run_added: null, run_manual: false }
      : { run_base: (await zoneTargets(db, f.id))(zone), run_added: 0, run_manual: false }
    let runId: number | null = null
    if (newRun) {
      check(await endRun(db, f.id, a.agent))
      runId = (check(await db.from('agent_runs').insert({ funnel_id: f.id, agent: a.agent, zone }).select('id').single()) as { id: number }).id
      if (role) await beginLaunch(caller.admin, f.id, a.agent, runId)
    }
    // What the supervisor found: its run's result, given once as the run ends (sleep, ask or pause), on
    // the run and by it on the dashboard. A status sent with work is not a result yet: left out.
    const final = a.state !== 'work'
    const found: Record<string, unknown> = final ? { ...(a.status && { status: a.status }), ...(a.summary && { summary: a.summary }) } : {}
    if (final && a.status && !a.summary) found.summary = null
    if (Object.keys(found).length) check(await openRun(db, f.id, a.agent).update(found))
    // The run's own conversation, so its row in the card opens the chat it was worked in.
    if (chat_url) check(await openRun(db, f.id, a.agent).update({ chat_url }))
    // A role's shirt is the app Goalcraft started it on, whatever its agent calls itself.
    const provider = (launched && LAUNCH_PROVIDER[launched]) || a.provider
    // A new run Goalcraft started whose agent names no chat: the last run's link (another app's, say a Grok
    // bot's) goes, so the card doesn't open a conversation that isn't this one.
    const chat = chat_url === undefined && launched && newRun ? null : chat_url
    if (state === 'sleep' || state === 'pause') {
      if (role) await endLaunches(caller.admin, f.id, a.agent)
      check(await endRun(db, f.id, a.agent))
    }
    check(await db.from('presence').upsert({
      funnel_id: f.id, agent: a.agent, zone, state, ...found, ...(a.name && { display_name: a.name }), ...(provider && { provider }),
      next_run_at: state === 'sleep' ? next_run_at : null,
      pause_reason: state === 'pause' ? reason : null,
      question_id, ...(chat !== undefined && { chat_url: chat }),
      ...run,
    }, { onConflict: 'funnel_id,agent' }))
    // What waits for this agent: messages from the person it has not read yet.
    const unread = check(await db.from('agent_messages').select('id').eq('funnel_id', f.id).eq('agent', a.agent).is('read_at', null)) as unknown[]
    // Only what the agent needs: the question's id, how many messages wait, its next run when it sleeps.
    // It answered with the whole funnel, ~11K characters each time (a heartbeat every 5 minutes): the
    // second largest part of a run's context.
    return text({ ok: true, ...(question_id && { question_id }), new_messages: unread.length, ...(state === 'sleep' && next_run_at && { next_run_at }) })
  })

  s.registerTool('set_launch', {
    title: 'Set how Goalcraft starts a role',
    description: "Goalcraft can start a role (an agent name in a funnel: a worker's zone or the supervisor) itself, through the wake script on the person's computers, on the subscriptions the person has: Claude (Claude Code), Codex, Google Antigravity, Grok Bot. One run at a time; each run on one of the executors you list. With a schedule the role runs on it (what its agent says about its next run is ignored); without one, its agent says when it wakes up (sleep with next_run_at), and an agent that names no time goes on pause. mode: even (each run on the executor whose plan's quota would go unused soonest before the next run) or priority (the first one whose quota is under quota_limit). Each run starts with a short note: who the role is, the funnel's guide and the role's own instructions (guide_url), where everything else is. Leave a field out to keep it; executors, when given, replace the list. Change it when the person asks, or as the funnel's supervisor for a role of its funnel.",
    inputSchema: req({
      funnel_id: funnelId,
      agent,
      schedule: z.string().regex(/^\S+( \S+){4}$/).nullable().optional().describe('Five-field cron in the person\'s time zone (list_funnels time_zone), e.g. "0 9,18 * * *" (9:00 and 18:00 daily), "30 */4 * * *"; null: no schedule (the agent names its next run)'),
      schedule_on: z.boolean().optional().describe('false turns the schedule off: the role goes on pause'),
      time_zone: z.string().min(1).max(64).optional().describe('Ignored: every role\'s schedule runs in the person\'s one time zone, set in their profile on the dashboard (list_funnels time_zone)'),
      computer: z.string().min(1).max(64).nullable().optional().describe('The role\'s main computer (as wake_script.computers names it): it starts there whenever that computer is on, else on another; null: the first one set up'),
      mode: z.enum(['even', 'priority']).optional(),
      quota_limit: z.number().min(1).max(100).optional().describe('An executor whose plan has used this much of its quota (%) takes no new runs (95 by default)'),
      guide_url: z.string().url().regex(/^https?:\/\//).nullable().optional().describe('The role\'s own instructions: one note or document for this role only (the funnel\'s guide holds what all its roles share), with a "last run" block the agent updates at the end of each run'),
      executors: z.array(req({
        app: z.enum(['claude', 'codex', 'antigravity', 'grok']),
        computer: z.string().min(1).max(64).nullable().optional().describe('Only on this computer (as wake_script.computers names it); leave out for any that has the app'),
        model: z.string().min(1).max(64).optional().describe('Claude: claude-opus-5-6, claude-sonnet-5-6…; Codex: gpt-6.2-sol…; Antigravity: the model\'s label, e.g. "Gemini 4 Neon (Medium)" (its effort is part of it). Grok Bot: none, the bot\'s own'),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).optional().describe('Claude and Codex'),
        new_chat: z.boolean().optional().describe('A new conversation for every start on the schedule (default true, for Antigravity false); off: the role goes on in its own conversation. An answer always goes on in the conversation its question was asked in, a message in the conversation of the role. Grok Bot always goes on in its one conversation'),
        full_access: z.boolean().optional().describe('Everything allowed without asking (default true): nobody is there to approve'),
        bot_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional().describe('Grok Bot: the bot that works the role'),
        enabled: z.boolean().optional(),
      })).max(8).optional().describe('Who may work the role, first preferred. Each app once (once per computer named). Antigravity runs on its Gemini models only (or none named: its default, a Gemini one); Claude runs on the claude app'),
    }),
    annotations: { title: 'Set how Goalcraft starts a role', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    if (a.schedule && !cronNext(a.schedule, 'UTC')) fail(`"${a.schedule}" is not a cron Goalcraft can read: five fields, minute hour day month weekday`)
    if (a.schedule && cronMinGap(a.schedule) < MIN_GAP) fail(`"${a.schedule}" runs more often than every ${MIN_GAP} minutes: a role starts at most every ${MIN_GAP} minutes`)
    for (const e of a.executors ?? []) if (e.app === 'grok' && !e.bot_id) fail('A Grok Bot executor needs its bot_id')
    for (const e of a.executors ?? []) if (e.app === 'antigravity' && /claude|gpt/i.test(e.model ?? '')) fail('Goalcraft runs Antigravity on its Gemini models only: for Claude, use the claude app')
    const patch: Record<string, unknown> = { funnel_id: f.id, agent: a.agent }
    // Its time zone is the person's (the database sets it): not one of its own.
    for (const k of ['schedule', 'schedule_on', 'mode', 'quota_limit', 'guide_url', 'computer'] as const) if (a[k] !== undefined) patch[k] = a[k]
    check(await db.from('role_launch').upsert(patch, { onConflict: 'funnel_id,agent' }))
    if (a.executors) {
      check(await db.from('role_executors').delete().eq('funnel_id', f.id).eq('agent', a.agent))
      if (a.executors.length) check(await db.from('role_executors').insert(a.executors.map((e, i) => ({
        funnel_id: f.id, agent: a.agent, position: i, app: e.app, computer: e.computer ?? null, model: e.model ?? null,
        effort: e.effort ?? null, new_chat: e.app === 'grok' ? false : e.new_chat ?? e.app !== 'antigravity', full_access: e.full_access ?? true,
        bot_id: e.bot_id ?? null, enabled: e.enabled ?? true,
      }))))
    }
    return text({ saved: a.agent })  // not the whole funnel: list_funnels with funnel_id shows it
  })

  s.registerTool('get_answer', {
    title: 'Get the answer',
    description: 'The person\'s answer to a question, or null if not answered yet. wait_seconds (up to 50) waits for it.',
    inputSchema: req({
      question_id: z.string().uuid(),
      wait_seconds: z.number().int().min(0).max(50).default(0),
    }),
    annotations: { title: 'Get the answer', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ question_id, wait_seconds }) => {
    const until = Date.now() + wait_seconds * 1000
    for (;;) {
      const q = check(await db.from('questions').select('question, answer, answered_at').eq('id', question_id).maybeSingle())
      if (!q) fail('No such question')
      if ((q as any).answered_at || Date.now() >= until) return text(q)
      await new Promise(r => setTimeout(r, 3000))
    }
  })

  s.registerTool('get_messages', {
    title: 'Get your messages',
    description: 'What was written to you and you have not read yet, oldest first: by the person from the dashboard (from person), or by another agent of the same funnel, the supervisor or a worker (from: its name). Reading marks them read. Reply to each in one short line with reply(message_id). You also get the replies to what you sent with send_message (replies).',
    inputSchema: req({
      agent,
      funnel_id: funnelId.optional().describe('Only this funnel; leave out for all your funnels'),
    }),
    annotations: { title: 'Get your messages', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (a) => {
    const fid = a.funnel_id ? (await funnelRow(db, a.funnel_id)).id : null, now = new Date().toISOString()
    let q = db.from('agent_messages').select('id, text, sent_at, from_agent, funnels (key)').eq('agent', a.agent).is('read_at', null).order('sent_at')
    if (fid) q = q.eq('funnel_id', fid)
    const rows = check(await q) as any[]
    if (rows.length) check(await db.from('agent_messages').update({ read_at: now }).in('id', rows.map(r => r.id)))
    // Replies to what this agent sent to others (a supervisor to its workers), not read yet.
    let rq = db.from('agent_messages').select('id, agent, text, reply, replied_at, funnels (key)').eq('from_agent', a.agent)
      .not('replied_at', 'is', null).is('reply_read_at', null).order('replied_at')
    if (fid) rq = rq.eq('funnel_id', fid)
    const replies = check(await rq) as any[]
    if (replies.length) check(await db.from('agent_messages').update({ reply_read_at: now }).in('id', replies.map(r => r.id)))
    return text({
      messages: rows.map(r => ({ message_id: r.id, funnel_id: r.funnels?.key, from: r.from_agent ?? 'person', text: r.text, sent_at: r.sent_at })),
      replies: replies.map(r => ({ message_id: r.id, funnel_id: r.funnels?.key, agent: r.agent, you_wrote: r.text, reply: r.reply, replied_at: r.replied_at })),
    })
  })

  s.registerTool('send_message', {
    title: 'Write to another agent',
    description: 'Write to another agent of the same funnel, the supervisor or a worker: the supervisor asks a worker why it missed its run or gives it a task; a worker asks the supervisor, or tells the next stage\'s agent what it handed over. Only within one funnel. The agent reads it with get_messages (from your name) and replies in one line; you get the reply on your own next get_messages (replies). If the person runs the wake script, an agent on their computer wakes for it within seconds, in its last conversation, and its reply wakes you in this one.',
    inputSchema: req({
      funnel_id: funnelId,
      agent: agent.describe('You, an agent of this funnel'),
      to: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/).describe('The agent of this funnel to write to (the supervisor or a worker), by its name as it appears in list_funnels'),
      text: z.string().min(1).max(2000).describe('The message, in the person\'s language'),
    }),
    annotations: { title: 'Write to another agent', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    const at = check(await db.from('presence').select('agent, zone, chat_url').eq('funnel_id', f.id)) as any[]
    // Any agent of the funnel writes to any other agent of the same funnel; never across funnels.
    const names = at.map(p => p.agent)
    if (!names.includes(a.agent)) fail(`"${a.agent}" is not an agent of ${a.funnel_id}: take your place there with set_agent_state first. Only agents of the same funnel write to each other`)
    if (a.to === a.agent) fail('That is you: write to another agent of this funnel')
    if (!names.includes(a.to)) fail(`No agent "${a.to}" in ${a.funnel_id}. Agents there: ${names.filter(n => n !== a.agent).join(', ') || 'none'}`)
    // The conversation it is written from (its run's): the reply goes on there, not in a newer one.
    const from_chat = at.find(p => p.agent === a.agent)?.chat_url ?? null
    const m = check(await db.from('agent_messages').insert({ funnel_id: f.id, agent: a.to, from_agent: a.agent, from_chat, text: a.text }).select('id').single()) as { id: string }
    return text({ sent: m.id, to: a.to })
  })

  s.registerTool('set_tasks', {
    title: 'Set the person\'s tasks',
    description: 'Any agent of the funnel, supervisor or worker: the person\'s tasks, the things only they can do for this funnel (take a test task, fill in a form, answer a recruiter, sign something), shown to them on the dashboard, most urgent first. Every agent sees the same list (list_funnels tasks) and changes it the same way: send the whole list as it should be now, the other tasks included; keep a task\'s id to keep it. A task left out is removed; one listed in done is marked done. Add one when the person asks you to, or when there is something only they can do that doesn\'t hold you up. Not for questions: if an agent can\'t go on without the person\'s answer, ask it (set_agent_state ask), and don\'t also make it a task.',
    inputSchema: req({
      funnel_id: funnelId,
      agent: agent.describe('You'),
      tasks: z.array(req({
        id: z.string().uuid().optional().describe('An existing task\'s id, to keep it; leave out for a new task'),
        title: z.string().min(1).max(120).describe('What to do, short, in the person\'s language, e.g. "Пройти тестовое задание Seven AI"'),
        detail: z.string().min(1).max(300).optional().describe('One line: why, or how'),
        url: z.string().url().regex(/^https?:\/\//).max(2000).optional().describe('Where to do it: the form, the email, the job'),
        due_at: z.string().datetime({ offset: true }).optional().describe('When it must be done by, if there is a deadline'),
      })).max(30).describe('The open tasks, most urgent first'),
      done: z.array(z.string().uuid()).max(30).optional().describe('Ids of tasks the person has done'),
    }),
    annotations: { title: 'Set the person\'s tasks', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    const open = check(await db.from('person_tasks').select('id').eq('funnel_id', f.id).is('done_at', null)) as { id: string }[]
    const known = new Set(open.map(t => t.id)), done = new Set(a.done ?? []), now = new Date().toISOString()
    for (const t of a.tasks) if (t.id && !known.has(t.id)) fail(`No open task ${t.id} in ${a.funnel_id}: leave id out for a new task`)
    if (done.size) check(await db.from('person_tasks').update({ done_at: now, updated_at: now }).eq('funnel_id', f.id).in('id', [...done]))
    const keep = new Set(a.tasks.map(t => t.id).filter(Boolean))
    const drop = open.map(t => t.id).filter(id => !keep.has(id) && !done.has(id))
    if (drop.length) check(await db.from('person_tasks').delete().in('id', drop))
    for (const [i, t] of a.tasks.entries()) {
      const row = { title: t.title, detail: t.detail ?? null, url: t.url ?? null, due_at: t.due_at ?? null, position: i, updated_at: now }
      if (t.id) check(await db.from('person_tasks').update(row).eq('id', t.id))
      else check(await db.from('person_tasks').insert({ funnel_id: f.id, ...row, added_by: a.agent }))
    }
    const rows = check(await db.from('person_tasks').select('id, position, title, detail, url, due_at, done_at').eq('funnel_id', f.id).is('done_at', null)) as any[]
    return text({ tasks: openTasks(rows), done: done.size, removed: drop.length })
  })

  s.registerTool('reply', {
    title: 'Reply to the answer',
    description: 'A one-line note back about an answer or a message, as in a chat ("Thanks, sending the application now", "Got it, skipping this one"): what you do next. A reply to the person shows over you on the dashboard until they close it; a reply to another agent goes back to it in its get_messages. Give question_id for an answer, message_id for a message. It never asks the person for anything: if you need them to answer, decide or do something (say, what was agreed turned out impossible for you), ask a question with set_agent_state ask instead, saying plainly what happened and exactly what to do.',
    inputSchema: req({
      question_id: z.string().uuid().optional().describe('The question the person answered'),
      message_id: z.string().uuid().optional().describe('The message the person wrote to you (from get_messages)'),
      text: z.string().min(1).max(300).describe('One short line, in the person\'s language'),
    }),
    annotations: { title: 'Reply to the answer', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ question_id, message_id, text: reply }) => {
    if (!question_id === !message_id) fail('Give question_id (an answer) or message_id (a message), one of them')
    if (message_id) {
      const m = check(await db.from('agent_messages').update({ reply, replied_at: new Date().toISOString(), reply_seen_at: null, read_at: new Date().toISOString() })
        .eq('id', message_id).select('id').maybeSingle())
      if (!m) fail('No message with this id: call get_messages')
      return text({ replied: message_id })
    }
    const q = check(await db.from('questions').update({ reply, replied_at: new Date().toISOString(), reply_seen_at: null })
      .eq('id', question_id).not('answered_at', 'is', null).select('id').maybeSingle())
    if (!q) fail('No answered question with this id: call get_answer first')
    return text({ replied: question_id })
  })

  s.registerTool('close_question', {
    title: 'Close a question answered elsewhere',
    description: 'The person answered your question somewhere else (in your chat, by message): close it so the dashboard stops showing you as waiting. Closes the question with question_id, or all your open questions in the funnel without it.',
    inputSchema: req({
      funnel_id: funnelId,
      agent,
      question_id: z.string().uuid().optional().describe('The question to close; leave out to close all your open questions in this funnel'),
      answer: z.string().min(1).max(2000).optional().describe('The answer you got, in short, kept with the question'),
    }),
    annotations: { title: 'Close a question answered elsewhere', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (a) => {
    const f = await funnelRow(db, a.funnel_id)
    let q = db.from('questions').update({ answer: a.answer ?? 'Answered in the chat', answered_at: new Date().toISOString() })
      .eq('funnel_id', f.id).eq('agent', a.agent).is('answered_at', null)
    if (a.question_id) q = q.eq('id', a.question_id)
    const closed = check(await q.select('id')) as unknown[]
    // Still standing in ask with nothing left to ask: back at work.
    check(await db.from('presence').update({ state: 'work' }).eq('funnel_id', f.id).eq('agent', a.agent).eq('state', 'ask'))
    return text({ closed: closed.length })
  })

  s.registerTool('clear_agent', {
    title: 'Leave the funnel',
    description: 'You leave the funnel (no scheduled next run).',
    inputSchema: req({ funnel_id: funnelId, agent }),
    annotations: { title: 'Leave the funnel', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ funnel_id, agent }) => {
    const f = await funnelRow(db, funnel_id)
    await endLaunches(caller.admin, f.id, agent)
    check(await endRun(db, f.id, agent))
    check(await db.from('presence').delete().eq('funnel_id', f.id).eq('agent', agent))
    return text({ left: agent })
  })

  s.registerTool('create_wake_key', {
    title: 'Create a wake key',
    description: 'Only when you run on the person\'s own computer (Claude Code, Codex; macOS or Windows) and the person agreed: a key for the Goalcraft wake script on this computer, which wakes their agents here within seconds when they write to one, answer a question or an agent misses its run, and shows what the agents here spend. Returns the key and the one command that installs the script with it: install for macOS (and Linux), install_windows for Windows PowerShell. Run the one for this computer, then tell the person it is on and where its log is. Each computer has its own key: a new one replaces only the key made before on the same computer. The script updates itself.',
    inputSchema: req({}),
    annotations: { title: 'Create a wake key', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(24))
    const key = 'gck_' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map(b => b.toString(16).padStart(2, '0')).join('')
    // A key per computer: the script names its computer on its first request, and the keys made on
    // that computer before go then. Keys never used are dropped after a day, and ten at most are kept.
    check(await db.from('wake_keys').delete().is('last_used_at', null).lt('created_at', new Date(Date.now() - 24 * 3600e3).toISOString()))
    check(await db.from('wake_keys').insert({ user_id: caller.id, key_hash: hash, created_at: new Date().toISOString() }))
    const { data: keys } = await db.from('wake_keys').select('id').order('last_used_at', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false })
    const extra = (keys ?? []).slice(10).map((k: any) => k.id)
    if (extra.length) check(await db.from('wake_keys').delete().in('id', extra))
    return text({
      key,
      install: `mkdir -p ~/.goalcraft && curl -fsSL https://goalcraft.ai/wake/goalcraft-wake.py -o ~/.goalcraft/goalcraft-wake.py && python3 ~/.goalcraft/goalcraft-wake.py install ${key}`,
      install_windows: `New-Item -ItemType Directory -Force "$HOME\\.goalcraft" | Out-Null; Invoke-WebRequest https://goalcraft.ai/wake/goalcraft-wake.py -OutFile "$HOME\\.goalcraft\\goalcraft-wake.py"; py "$HOME\\.goalcraft\\goalcraft-wake.py" install ${key}`,
      windows_note: 'Needs Python 3 from python.org (py) or the Microsoft Store (then python instead of py). In Git Bash (Claude Code on Windows) the install command works too, with python instead of python3.',
      log: '~/.goalcraft/wake.log',
      remove: 'python3 ~/.goalcraft/goalcraft-wake.py uninstall',
      about: 'https://github.com/oponfil/goalcraft/tree/main/wake',
    })
  })

  s.registerTool('delete_funnel', {
    title: 'Delete a funnel',
    description: 'Delete a funnel with its stages, history, agents and questions.',
    inputSchema: req({ funnel_id: funnelId }),
    annotations: { title: 'Delete a funnel', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ funnel_id }) => {
    const f = await funnelRow(db, funnel_id)
    check(await db.from('funnels').delete().eq('id', f.id))
    return text({ deleted: funnel_id })
  })

  return s
}

// A result's name: a few words, as the dashboard shows it on hover.
const resultTitle = z.string().trim().min(1).max(120)

// Links a chat_url may hold: web chats, and the Claude, ChatGPT (Codex) and Grok Bot apps' own links;
// antigravity:// and kimi:// name the app alone (they have no link to one conversation).
const CHAT_LINK = /^(https?|claude|codex|grokbot|antigravity|kimi):\/\//

// The conversation a call came from, when the agent's app names it: Codex sends its thread id with
// every tool call (as threadId or in x-codex-turn-metadata before, as sessionId since November 2026),
// and the ChatGPT app opens that thread from codex://threads/<id>.
function chatOf(raw: string, ua: string): string | undefined {
  try {
    const body = JSON.parse(raw)
    const codex = /\(Codex\)|codex/i.test(ua)
    for (const m of Array.isArray(body) ? body : [body]) {
      const meta = m?.params?._meta
      const thread = meta?.threadId ?? meta?.['x-codex-turn-metadata']?.thread_id ?? (codex ? meta?.sessionId : undefined)
      if (typeof thread === 'string' && /^[0-9a-f-]{36}$/i.test(thread)) return `codex://threads/${thread}`
    }
  } catch { /* not JSON */ }
}

// For a while: what a tool call carries besides its arguments (the names of its _meta fields and
// headers, and the values of those that look like a conversation's id), to learn whether ChatGPT on
// chatgpt.com names its conversation as Codex does. Names only otherwise; no sign-in or arguments.
function logCallShape(req: Request, raw: string) {
  try {
    const body = JSON.parse(raw)
    for (const m of Array.isArray(body) ? body : [body]) {
      if (m?.method !== 'tools/call') continue
      const meta = m.params?._meta ?? {}
      const idLike = (k: string) => /conversation|session|thread|chat|subject/i.test(k)
      const ids = Object.fromEntries(Object.entries(meta).filter(([k, v]) => idLike(k) && typeof v === 'string').map(([k, v]) => [k, String(v).slice(0, 80)]))
      const headers = [...req.headers.keys()].filter(h => !/authorization|cookie|apikey/i.test(h))
      const headerIds = Object.fromEntries(headers.filter(idLike).map(h => [h, (req.headers.get(h) ?? '').slice(0, 80)]))
      console.log('call shape', JSON.stringify({ tool: m.params?.name, ua: (req.headers.get('user-agent') ?? '').slice(0, 80), meta: Object.keys(meta), ids, headers, headerIds }))
    }
  } catch { /* not JSON */ }
}

Deno.serve(
  pipeline(
    [
      // The project's Auth issuer, not the goalcraft.supabase.co name the request came in on.
      withOAuthProtectedResource({ authorizationServer: Deno.env.get('MCP_AUTH_ISSUER') }),
      withSupabase({ auth: 'user' }),
    ],
    async (req: Request, { supabase, supabaseAdmin, userClaims }: { supabase: Db, supabaseAdmin: Db, userClaims: { id: string } }) => {
      // Read the body once and hand the server a fresh copy of the request.
      const raw = req.method === 'POST' ? await req.text() : ''
      const fresh = raw ? new Request(req.url, { method: req.method, headers: req.headers, body: raw }) : req
      if (raw) logCallShape(req, raw)
      return createMcpHandler(() => server(supabase, { id: userClaims.id, admin: supabaseAdmin, chat: chatOf(raw, req.headers.get('user-agent') ?? '') })).fetch(fresh)
    },
  ),
)
