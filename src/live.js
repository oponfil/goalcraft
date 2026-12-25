// The person's own funnels, written by their agents through MCP, redrawn when the agents write.
import { supabase } from './auth.js?v=80c9dca3';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=80c9dca3';
import { cronNext } from './cron.js?v=80c9dca3';
import { runStart, runsIn } from './runs.js?v=80c9dca3';

const DAY = 86400e3;
const WINDOW_DAYS = 7;

// Flow of one reported value (a stage count or the results), per day: how much it grew in the last
// 24 hours. The counts are cumulative (all that ever reached a stage), so a fall is a wrong report put
// right, not items leaving: only a rise above the highest value before counts, and a value that fell
// and came back (9 → 8 → 9) adds nothing again. Until there are two reports to compare it is 0: "+0".
// Every row of a query, page by page: the database gives at most 1000 rows at a time, and the count
// reports run to thousands a week. query() builds the query afresh for each page.
// After a full first page, ten at a time: a year of spending is five pages and more, and one after
// another from far away (Japan, say) they took a long while each. Not more at once: each page is a
// connection of the database's small pool, which the wake scripts and the agents use too.
async function all(query, page = 1000, wave = 10) {
  const rows = [];
  for (let from = 0, n = 1; ; from += page * n, n = wave) {
    const got = await Promise.all(Array.from({ length: n }, (_, i) => query().range(from + i * page, from + (i + 1) * page - 1)));
    for (const { data, error } of got) {
      if (error) return { data: null, error };
      rows.push(...data);
      if (data.length < page) return { data: rows, error: null };
    }
  }
}

// What each report added: how far it rose above the highest value before it (see above).
function rises(reports) {
  const out = [];
  let high = reports[0]?.value ?? 0;
  for (let i = 1; i < reports.length; i++) {
    out.push(Math.max(0, reports[i].value - high));
    high = Math.max(high, reports[i].value);
  }
  return out;
}

// Its reports' rises in the last 24 hours added up (the reports before them are where they rose from).
function flowOf(reports, now) {
  return rises(reports).reduce((n, up, i) => (now - Date.parse(reports[i + 1].at) <= DAY ? n + up : n), 0);
}

// Rows from the database → the funnels the scene draws (same shape as the demo in src/data.js).
// MCP zones start at 0 above the first stage; the scene's start at -1.
function toScene(f, reports, now, usage = []) {
  const stages = [...f.stages].sort((a, b) => a.position - b.position);
  const series = key => reports.filter(r => r.funnel_id === f.id && r.stage_key === key);
  return {
    id: f.id,
    title: f.title,
    // Its place on the board, as the person dragged it (null: not placed yet).
    position: f.position,
    // Folded to a strip on the board (the person's «).
    folded: !!f.folded,
    // The person's tasks, most urgent first, as the supervisor keeps them; done ones are gone.
    tasks: (f.person_tasks || []).filter(x => !x.done_at).sort((a, b) => a.position - b.position)
      .map(({ id, title, detail, url, due_at }) => ({ id, title, detail, url, due_at })),
    theme: f.theme,
    result: f.result,
    source_url: f.source_url,
    guide_url: f.guide_url,
    // active: how many of them are open now (may still go on), when the agent says.
    stages: stages.map(s => ({ key: s.key, count: Number(s.count), active: s.active == null ? null : Math.min(Number(s.active), Number(s.count)), forms: s.label })),
    // Flow per day: set by the agent, or the growth between its reports.
    flowSet: [...stages.map(s => s.flow_per_day != null), f.output_flow_per_day != null],
    flows: [...stages.map(s => (s.flow_per_day != null ? Number(s.flow_per_day) : flowOf(series(s.key), now))),
      f.output_flow_per_day != null ? Number(f.output_flow_per_day) : flowOf(series(null), now)],
    // Tank fill an agent set by hand, 0-1 (null = computed).
    manualFill: stages.map(s => (s.fill_percent == null ? null : Number(s.fill_percent) / 100)),
    cubes: f.results,
    // What each result is, when the agent said (shown on hover).
    resultTitles: f.result_titles || [],
    goal: { total: f.goal_total, due: f.goal_due ? Date.parse(f.goal_due) : null },
    workers: f.presence.filter(p => p.zone != null).map(p => agentOf(f, p, now, usage)),
    // The supervisor (no zone): on the platform at the top, with what its last run found.
    supervisor: f.presence.filter(p => p.zone == null).map(p => ({ ...agentOf(f, p, now, usage), status: p.status, summary: p.summary }))[0] ?? null,
  };
}

// One agent's presence → what the scene draws by it.
// The person's computers by their wake key: its name and system. A chat in the Claude app, Codex or
// Antigravity is kept on the computer it runs on (it opens nowhere else), and the wake script there
// is the one that sends its runs: its last run says which computer that is.
let computers = new Map(), chatRuns = new Map();
// A chat by its conversation: a Claude run's link is written two ways (claude://resume?session=<id> until
// the board opens it, the app's claude://claude.ai/epitaxy/local_<id> after), so by the id in it.
const CHAT_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const chatKey = url => url?.match(CHAT_ID)?.[0].toLowerCase() ?? url;
const chatForms = url => {
  const id = /^claude:/i.test(url) && url.match(CHAT_ID)?.[0];
  return id ? [url, `claude://resume?session=${id}`, `claude://claude.ai/epitaxy/local_${id}`] : [url];
};
// A computer by its name, { name, os } (its system unknown when no wake script of that name).
const computerNamed = name => [...computers.values()].find(c => c.name === name) ?? { name, os: null };
let inventory = {}, launchComputers = [];
export const computersForLaunch = () => launchComputers;
// What the person's computers can run (their wake scripts say): { app: { models, computers } }.
export const launchApps = () => inventory;
const LOCAL_CHATS = new Set(['claude', 'codex', 'antigravity']);

function agentOf(f, p, now, usage = []) {
      // The agent's unanswered questions, oldest first. An agent asking stands and waits for the
      // answers; one that went to sleep keeps them in a bubble and picks them up on its next run.
      // Once all are answered, an asking agent is shown back at work.
      const qs = f.questions.filter(q => q.agent === p.agent && !q.answered_at)
        .sort((a, b) => Date.parse(a.asked_at) - Date.parse(b.asked_at));
      // An agent asleep whose plan's limit is used up won't run until it resets: shown on pause, with
      // the limit as the reason (Claude's and Antigravity's as last read, Codex's as it logged it).
      const mine = usage.filter(u => u.funnel_id === f.id && u.agent === p.agent);
      const lastRun = mine.reduce((a, u) => (!a || u.ended_at > a.ended_at ? u : a), null);
      const lim = lastRun && limits[limitKey(lastRun)];
      const spent = lastRun && (lastRun.app === 'codex' ? Number(lastRun.limit_percent) >= 99.5 && { resets: null } : lim?.week >= 99.5 && lim);
      const state = p.state === 'ask' && !qs.length ? 'work' : p.state === 'sleep' && spent ? 'pause' : p.state;
      return {
        agent: p.agent,
        // Its own name ("Супервайзер поиска работы"), when it gave one.
        name: p.display_name,
        zone: p.zone == null ? null : p.zone - 1,
        state,
        wakeIn: p.state === 'sleep' && p.next_run_at ? (Date.parse(p.next_run_at) - now) / 1000 : null,
        // Why it is paused, as it or its supervisor said; or the used-up limit that holds it.
        pauseReason: p.pause_reason,
        pauseLimit: state === 'pause' && p.state === 'sleep' ? { key: limitKey(lastRun), resets: spent.resets } : null,
        // Seconds since the agent last changed its state (its last word, for an overdue one).
        seenAgo: (now - Date.parse(p.updated_at)) / 1000,
        questions: qs.map(q => ({ id: q.id, question: q.question, chat: q.chat_url, computer: q.computer ? computerNamed(q.computer) : null, run: chatRuns.get(chatKey(q.chat_url)) ?? null })),
        // The agent's short replies to answers, not closed yet, oldest first.
        // Its short replies to answers and to messages ("m:" ids), not closed yet, oldest first.
        replies: [
          ...f.questions.filter(q => q.agent === p.agent && q.reply && !q.reply_seen_at)
            .map(q => ({ id: q.id, question: q.question, answer: q.answer, reply: q.reply, at: q.replied_at })),
          // (Replies to the supervisor's messages go back to it, not over the worker here.)
          ...f.agent_messages.filter(m => m.agent === p.agent && !m.from_agent && m.reply && !m.reply_seen_at)
            .map(m => ({ id: 'm:' + m.id, question: null, answer: m.text, reply: m.reply, at: m.replied_at })),
        ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
        chat: p.chat_url,
        // The run its chat was worked in (app, model, effort, computer), for the chat's icon.
        chatRun: chatRuns.get(chatKey(p.chat_url)) ?? null,
        // Which AI it is, as it said (its logo); none from agents that never sent it.
        provider: p.provider,
        // Its token use over the last week (the plans' limits are weekly), as the person's wake script read it from the agent's own
        // session files (null: not known, e.g. a web chat).
        usage: dayUsage(mine, weekStarts.get(`${f.id}|${p.agent}`), (f.role_launch ?? []).some(r => r.agent === p.agent && r.schedule && r.schedule_on)),
        // The computer its chat is on, { name, os } (null: not known), so another computer's board
        // doesn't offer to open it.
        computer: (() => {
          const here = mine.filter(u => u.wake_key_id && LOCAL_CHATS.has(u.app)).reduce((a, u) => (!a || u.ended_at > a.ended_at ? u : a), null);
          return (here && computers.get(here.wake_key_id)) ?? null;
        })(),
        // What this run added (the last run's, while the agent sleeps); null = not known.
        added: p.run_added,
        // Its start going on: taken by a computer (and begun or not), or waiting its turn; null: none.
        start: (() => {
          const open = openStarts.get(`${f.id}|${p.agent}`) ?? [];
          return open.length ? { taken: open.find(l => l.claimed_at) ?? null, waiting: open.some(l => !l.claimed_at) } : null;
        })(),
        // How Goalcraft starts it, when it does (a role of the orchestrator): its schedule and executors.
        launch: (() => {
          const l = (f.role_launch ?? []).find(r => r.agent === p.agent);
          return l ? { ...l, executors: [...(l.role_executors ?? [])].sort((x, y) => x.position - y.position) } : null;
        })(),
      };
}

// Tokens by kind added up over some runs (null for a kind the script didn't send), and their sum.
const KINDS = ['input_tokens', 'cache_read_tokens', 'cache_write_tokens', 'output_tokens'];
function kinds(rows) {
  const out = { tokens: rows.reduce((n, r) => n + Number(r.tokens), 0) };
  for (const k of KINDS) out[k] = rows.every(r => r[k] != null) ? rows.reduce((n, r) => n + Number(r[k]), 0) : null;
  out.limit_used = rows.some(r => r.limit_used != null) ? rows.reduce((n, r) => n + Number(r.limit_used ?? 0), 0) : null;
  // The plan's limit as the app last logged it (Codex): how much of it is used, over how many days.
  const last = rows.filter(r => r.limit_percent != null).sort((a, b) => Date.parse(b.ended_at) - Date.parse(a.ended_at))[0];
  out.limit = last ? Number(last.limit_percent) : null;
  out.limitDays = last?.limit_window_minutes ? Math.round(last.limit_window_minutes / 1440) : null;
  return out;
}

// The last week's runs of one agent added up: tokens, cost at API prices (when every run has one) and
// the plan's limit as its app last logged it (Codex). Its runs as its card lists them, where Goalcraft
// starts it (see runStart: what came back to a run is in its cost). Else every record the wake script
// sent (an answer in a run's conversation is a record of its own: a run's cost was its records', $1.43
// for the job search's supervisor, whose runs cost $6-30 each).
function dayUsage(rows, starts, scheduled) {
  if (!rows.length) return null;
  const runs = starts && runsIn(starts.byReason, scheduled);
  return {
    runs: runs || rows.length,
    priced: runs || rows.filter(r => r.cost_usd != null).length,  // the runs the cost is of (for its average)
    ...kinds(rows),
    // What the runs with a known price cost; a run whose model has no price doesn't hide the rest.
    cost: rows.some(r => r.cost_usd != null) ? rows.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0) : null,
    app: rows[0].app,
  };
}

// The plans' limits the wake script reads every 10 minutes (Claude's weekly limit, Antigravity's Gemini quota):
// what share of each $1 at API prices takes (the rise of the used percent over what every local
// session of that app cost meanwhile, over the last week, within one window), and how much is used
// now. Neither app logs it per run as Codex does, so a run's share is its cost times this rate.
let limits = {};
// A role's starts not over yet, by "funnel id|agent" (see loadFunnels).
let openStarts = new Map();
// A role's starts over the last week, by "funnel id|agent": by why each was made and by app (see runStart),
// so its card's cost a run is a run's with what came back to it (see dayUsage).
let weekStarts = new Map();
// The pace of all the person's agents (see src/cron.js, pacedTimes) and its last changes, newest first:
// { pace, at, agent, reason, funnel_id }, agent null for the person's own.
let pace = { now: 1, changes: [] };
// The plans' quotas the person turned off in Limits (the board's keys: "claude", "antigravity:gemini"…):
// Goalcraft starts no role on them.
let offQuotas = new Set();
let goals = new Map();  // how far each quota is to be used, where set (see quotaGoals)
// This week's runs and the plan's limit (see launchWeek); null until read.
let week = null;


// A week's starts of a role added up (see weekStarts, launchCounts): every one, and by reason and app.
const countStarts = rows => {
  const out = new Map();
  for (const l of rows) {
    const k = `${l.funnel_id}|${l.agent}`, x = out.get(k) ?? { all: 0, byReason: {}, apps: {} };
    x.all++;
    x.byReason[l.reason] = (x.byReason[l.reason] ?? 0) + 1;
    // Its last start on its schedule: a slower pace counts the schedule's times on from it.
    if (l.reason === 'schedule' && l.due_at && !(Date.parse(l.due_at) < x.lastSched)) x.lastSched = Date.parse(l.due_at);
    if (l.app) (x.apps[l.app] ??= {})[l.reason] = (x.apps[l.app][l.reason] ?? 0) + 1;
    out.set(k, x);
  }
  return out;
};
// The services Goalcraft supports (Kimi no longer): the spending card shows only theirs.
const SUPPORTED = new Set(['claude', 'codex', 'antigravity', 'grok']);
// Claude gives whole percents: wait until enough has been spent for the rate to mean something;
// Antigravity's are exact.
const LIMIT_MIN = { claude: { usd: 20, pct: 2 }, antigravity: { usd: 2, pct: 0.3 }, grok: { usd: 1, pct: 0.1 }, kimi: { usd: 2, pct: 1 } };
// How many days a plan's limit lasts: a week, but Kimi's a month.
const LIMIT_DAYS = { kimi: 30 };
// Antigravity has a quota per group of models (as its settings show): the Gemini models (its
// orchestrators too), Claude and GPT. A run counts against its model's. Gemini 4 Argon's own quota
// went on 23.11.2026: its runs count against the Gemini one, and its old readings are left out. Its Claude
// models aren't used any more, from 24.12.2026: past runs on them keep their cost, and their quota isn't shown.
const quotaOf = model => { const m = (model || '').toLowerCase(); return m.startsWith('gemini') || m.startsWith('orchestrator') ? 'gemini' : 'claude-gpt'; };
const GONE_QUOTAS = new Set(['antigravity:gemini-4-argon', 'antigravity:claude-gpt']);
const limitKey = r => (r.app === 'antigravity' ? `antigravity:${quotaOf(r.model)}` : r.app);
function limitRate(rows, min = { usd: Infinity, pct: Infinity }, server = null) {
  // A plan with no threshold here (Codex: its runs carry their own share) gets no rate, only its reading.
  let pct = 0, usd = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    const sameWindow = a.week_resets_at && b.week_resets_at && Math.abs(Date.parse(a.week_resets_at) - Date.parse(b.week_resets_at)) < 3600e3;
    if (b.cost_usd == null || !sameWindow) continue;
    pct += Math.max(0, Number(b.week_percent) - Number(a.week_percent));
    usd += Number(b.cost_usd);
  }
  const last = rows[rows.length - 1];
  // With the cost since the window began (Antigravity, Kimi, and Claude from script 2026-11-29.2): the
  // used percent over every computer's cost, worked out on the server (limit_rates). The board took one
  // computer's: two read the Gemini quota, and the one with $1.63 of runs there set the rate at 46% a $
  // where it was 0.96%, every other ten minutes, and the forecast to 121%. Claude's is its week's dearest
  // long stretch, or an earlier week's (rate_from stretch, earlier): good however little of this week is used.
  const windowRate = server?.per_dollar != null && (['stretch', 'earlier'].includes(server.rate_from) || Number(server.week_percent) >= min.pct)
    ? Number(server.per_dollar) : null;
  // Used now: its newest reading, as the orchestrator chooses by (limit_latest) and limit_rates counts. It
  // was the most of the last half hour's, against an app answering with an old figure (Antigravity did
  // before the script asked it to refresh, 19.11.2026): a limit reset within its week showed its old
  // figure half an hour more, and the board and the orchestrator went by different figures.
  const week = last ? Number(last.week_percent) : null;
  // The plan its account is on, as the newest reading that says it names it.
  const plan = [...rows].reverse().find(r => r.plan)?.plan ?? null;
  return { perDollar: windowRate ?? (usd >= min.usd && pct >= min.pct ? pct / usd : null), week, resets: last?.week_resets_at ? Date.parse(last.week_resets_at) : null, plan };
}
// A run's share of its plan's weekly limit, from its cost (Claude, Antigravity); Codex runs keep what Codex logged,
// Grok Bot's hours the share the wake script worked out from their tokens.
const withLimit = r => {
  const l = limits[limitKey(r)];
  return r.limit_used == null && r.cost_usd != null && l?.perDollar != null
    ? { ...r, limit_used: Number(r.cost_usd) * l.perDollar, limit_percent: l.week, limit_window_minutes: (LIMIT_DAYS[limitKey(r)] ?? 7) * 1440 }
    : r;
};

export async function loadFunnels() {
  const now = Date.now();
  // All of them, page by page: a week of readings from two computers is more than one page (1000), and
  // the newest, which say how much is used now, come last.
  const [readings, rates, latest] = await Promise.all([
    all(() => supabase.from('limit_readings').select('app, quota, at, week_percent, week_resets_at, cost_usd, plan')
      .gte('at', new Date(now - 8 * DAY).toISOString()).order('at').order('app').order('quota')),
    // Each quota's rate a $, from all the computers' readings together (see limitRate).
    supabase.from('limit_rates').select('app, quota, week_percent, per_dollar, rate_from'),
    // Each quota's newest reading, up to 40 days old: a plan no role ran on for a week sends none (Codex
    // says its limit only when it runs), and its line, with its switch, was gone from Limits.
    supabase.from('limit_latest').select('app, quota, at, week_percent, week_resets_at'),
  ]);
  if (!readings.error) {
    const keyOf = r => (r.quota ? `${r.app}:${r.quota}` : r.app);
    const seen = new Set(readings.data.map(keyOf)), rows = [...(latest.data ?? []).filter(r => !seen.has(keyOf(r))), ...readings.data];
    const keys = [...new Set(rows.map(keyOf))].filter(k => !GONE_QUOTAS.has(k));
    const rateOf = new Map((rates.data ?? []).map(r => [keyOf(r), r]));
    limits = Object.fromEntries(keys.map(k => [k, limitRate(rows.filter(r => keyOf(r) === k), LIMIT_MIN[k.split(':')[0]], rateOf.get(k))]));
  }
  const [funnels, reports, usage, keys, opened, started, paces, off, goalRows, weekRuns] = await Promise.all([
    supabase.from('funnels')
      .select(`id, title, position, folded, theme, source_url, guide_url, result, goal_total, goal_due, results, result_titles, output_flow_per_day,
        stages (key, position, label, count, active, fill_percent, flow_per_day),
        presence (agent, provider, display_name, zone, state, next_run_at, question_id, chat_url, run_added, status, summary, pause_reason, updated_at),
        questions (id, agent, question, answer, asked_at, answered_at, chat_url, computer, reply, replied_at, reply_seen_at),
        agent_messages (id, agent, from_agent, text, reply, replied_at, reply_seen_at),
        person_tasks (id, position, title, detail, url, due_at, done_at),
        role_launch (agent, schedule, schedule_on, time_zone, mode, quota_limit, guide_url, computer, computer_fallback,
          role_executors (id, position, enabled, app, computer, model, effort, new_chat, full_access, bot_id))`)
      // In the person's order (see saveFunnelOrder); new ones, not placed yet, after them by age.
      .order('position', { nullsFirst: false }).order('created_at'),
    all(() => supabase.from('count_reports')
      .select('funnel_id, stage_key, value, at')
      .gte('at', new Date(now - WINDOW_DAYS * DAY).toISOString())
      .order('at').order('id')),
    // A week of runs is more than one page of rows (1000): read them all.
    all(() => supabase.from('agent_usage')
      .select('funnel_id, agent, app, model, tokens, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, limit_percent, limit_used, limit_window_minutes, ended_at, wake_key_id')
      .gte('ended_at', new Date(now - 7 * DAY).toISOString()).order('ended_at').order('agent').order('run_key')),
    // The computers the runs came from (see computers).
    supabase.from('wake_keys').select('id, computer, os, inventory, last_used_at, created_at, stopped_at').order('created_at'),
    // The starts not over yet: waiting their turn, or taken by a computer.
    supabase.from('role_launches').select('funnel_id, agent, reason, claimed_at, started_at, computer').is('ended_at', null),
    // The week's starts (see weekStarts).
    all(() => supabase.from('role_launches').select('funnel_id, agent, reason, app').not('started_at', 'is', null)
      .gte('started_at', new Date(now - 7 * DAY).toISOString()).order('started_at')),
    // The pace and its last changes (see paceState).
    supabase.from('pace_changes').select('pace, at, agent, reason, funnel_id').order('at', { ascending: false }).limit(10),
    // The quotas turned off (see quotasOff).
    supabase.from('quota_off').select('quota'),
    // How far each quota is to be used, where set (see quotaGoals).
    supabase.from('quota_goals').select('quota, plan, stop'),
    // This week's runs and the plan's limit (see launchWeek).
    supabase.rpc('my_launch_week'),
  ]);
  if (funnels.error) throw funnels.error;
  openStarts = new Map();
  if (!started.error) weekStarts = countStarts(started.data);
  if (!off.error) offQuotas = new Set(off.data.map(r => r.quota));
  // One turned off keeps its line however long ago it was read last: its switch is there, to turn it on again.
  for (const k of offQuotas) if (!GONE_QUOTAS.has(k)) limits[k] ??= { perDollar: null, week: 0, resets: null, plan: null };
  if (!goalRows.error) goals = new Map(goalRows.data.map(r => [r.quota, { plan: r.plan, stop: r.stop }]));
  if (!weekRuns.error && weekRuns.data?.[0]) week = { used: weekRuns.data[0].used, cap: weekRuns.data[0].cap, resetsAt: Date.parse(weekRuns.data[0].resets_at) };
  if (!paces.error) pace = { now: paces.data.length ? Number(paces.data[0].pace) : 1, changes: paces.data.map(c => ({ ...c, pace: Number(c.pace), at: Date.parse(c.at) })) };
  for (const l of opened.data ?? []) openStarts.set(`${l.funnel_id}|${l.agent}`, [...(openStarts.get(`${l.funnel_id}|${l.agent}`) ?? []), l]);
  computers = new Map((keys.data ?? []).map(k => [k.id, { name: k.computer, os: k.os }]));
  // The run each open chat (an agent's, a question's) was worked in: its app, model, effort and computer,
  // for the chat's icon and its hint.
  const chats = [...new Set(funnels.data.flatMap(f => [...(f.presence ?? []).map(p => p.chat_url), ...(f.questions ?? []).filter(q => !q.answered_at).map(q => q.chat_url)]).filter(Boolean))];
  // The latest run in it whose app is known (a start Goalcraft made); the person's own talk there has none.
  const worked = chats.length ? await supabase.from('agent_runs').select('chat_url, app, model, launch:role_launches!agent_runs_launch_id_fkey (effort, computer)')
    .in('chat_url', [...new Set(chats.flatMap(chatForms))]).not('app', 'is', null).order('started_at', { ascending: false }) : { data: [] };
  chatRuns = new Map();
  for (const r of worked.data ?? []) if (!chatRuns.has(chatKey(r.chat_url))) chatRuns.set(chatKey(r.chat_url), { app: r.app, model: r.model, effort: r.launch?.effort ?? null, computer: r.launch?.computer ?? null });
  // What the person's computers can run for Goalcraft's launches: each app's models, from every computer.
  inventory = {};
  // The computers that run the wake script, in the order they were set up (the first is a role's main one by default).
  launchComputers = (keys.data ?? []).filter(k => k.computer).map(k => ({ name: k.computer, os: k.os, on: !k.stopped_at && k.last_used_at && now - Date.parse(k.last_used_at) < 3 * 60e3,
    // The apps it has (Grok Bot when signed in there).
    apps: Object.entries(k.inventory ?? {}).filter(([app, v]) => app !== 'grok' || v.signed_in).map(([app]) => app) }));
  for (const k of keys.data ?? []) for (const [app, v] of Object.entries(k.inventory ?? {})) {
    const have = inventory[app] ??= { models: [], computers: [], bots: [] };
    have.computers.push(k.computer);
    // Grok Bot's bots by name, for its executor (the same account's, read on any computer).
    for (const b of v.bots ?? []) if (b?.id && !have.bots.some(x => x.id === b.id)) have.bots.push(b);
    const labels = (v.models ?? []).map(m => typeof m === 'string' ? m : m.label).filter(Boolean);
    // An Antigravity orchestrator on a model it no longer offers isn't offered either: Gemini 4 Argon went
    // (6.12.2026, Antigravity's own menu has neither), but its agentapi still lists "Orchestrator (Argon)".
    const base = id => id.match(/^Orchestrator \((\w+)\)$/)?.[1];
    for (const id of labels) {
      if (base(id) && !labels.some(l => l.startsWith(`Gemini 4 ${base(id)} `))) continue;
      if (!have.models.includes(id)) have.models.push(id);
    }
  }
  if (reports.error) throw reports.error;
  // Token use is extra: without it (say, before the table exists) the board still loads.
  return funnels.data.map(f => toScene(f, reports.data, now, usage.error ? [] : usage.data.map(withLimit)));
}

// The person dragged their funnels into a new order: kept in the database, so every browser and
// computer shows it (the others redraw when the change reaches them).
export async function saveFunnelOrder(ids) {
  const { error } = await supabase.rpc('set_funnel_order', { ids });
  if (error) throw error;
}

// The person folded a funnel to a strip, or opened it: kept in the database, as its order is.
export async function saveFunnelFolded(id, folded) {
  const { error } = await supabase.from('funnels').update({ folded }).eq('id', id);
  if (error) throw error;
}

export async function answer(questionId, text) {
  const { error } = await supabase.from('questions')
    .update({ answer: text, answered_at: new Date().toISOString() })
    .eq('id', questionId);
  return error?.message;
}

// Each plan's limit as last read, for the spending card's list: how much is used and when it resets
// (a week, Kimi's a month). Only weekly or monthly ones: Claude's 5-hour window isn't kept here.
export const paceState = () => pace;
export const quotasOff = () => offQuotas;
// This week's runs Goalcraft started (on a schedule or Run now) and the plan's limit (Free 100, Pro none:
// cap null), with when the week ends (Monday 00:00 in the person's time zone).
export const launchWeek = () => week;
// A quota's switch in Limits: off, a row; on again, none.
export async function setQuotaOff(quota, isOff) {
  const { error } = isOff ? await supabase.from('quota_off').upsert({ quota }, { onConflict: 'user_id,quota' })
    : await supabase.from('quota_off').delete().eq('quota', quota);
  if (error) throw error;
  offQuotas = new Set(offQuotas); if (isOff) offQuotas.add(quota); else offQuotas.delete(quota);
}
// How far a quota is to be used, set by its line in Limits: plan, what roles choosing evenly spread their
// runs up to; stop, at which no new run starts on it. Only the quotas set by hand (the others: GOAL, dashboard.js).
export const quotaGoals = () => goals;
export async function setQuotaGoal(quota, goal) {
  const { error } = await supabase.from('quota_goals').upsert({ quota, ...goal, at: new Date().toISOString() }, { onConflict: 'user_id,quota' });
  if (error) throw error;
  goals = new Map(goals).set(quota, goal);
}
// The person sets the pace on the board (Limits): a new row, the pace from now on.
export async function setPace(p) {
  const { error } = await supabase.from('pace_changes').insert({ pace: p });
  if (error) throw error;
  pace = { now: p, changes: [{ pace: p, at: Date.now(), agent: null, reason: null, funnel_id: null }, ...pace.changes].slice(0, 10) };
}

export function planLimits() {
  return Object.entries(limits).filter(([key, l]) => l.week != null && SUPPORTED.has(key.split(':')[0]))
    .map(([key, l]) => ({ key, used: l.week, resets: l.resets, days: LIMIT_DAYS[key.split(':')[0]] ?? 7, perDollar: l.perDollar ?? null, plan: l.plan ?? null }));
}

// Stop a computer's wake script, or start it again (the Stop / Start button in the scripts list): the
// script reads it on its next check (within 10 seconds when running, a minute when stopped).
export async function stopWakeScript(id, stop) {
  const { error } = await supabase.from('wake_keys').update({ stopped_at: stop ? new Date().toISOString() : null }).eq('id', id);
  if (error) throw error;
}

// Get key by a computer in the scripts list: its wake script gets Claude Code's year-long key on its next
// check (`claude setup-token`; the browser there opens claude.ai), and the ask lapses after an hour.
export async function askClaudeKey(id) {
  const { error } = await supabase.from('wake_keys').update({ claude_key_asked_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

// The person's wake scripts, one per computer: whether each runs (it checks in every 10 seconds), its
// version against the latest, and the agents whose runs it counted over the last week (each funnel's
// agent once, with its latest run there, so the card can say how many for the hour, day or week it shows).
// The spending card shows them, since only runs on a computer with a running script are counted.
export async function wakeScripts() {
  const [keys, latest, counted] = await Promise.all([
    supabase.from('wake_keys').select('id, computer, script_version, last_used_at, problems, stopped_at, inventory, claude_key_asked_at').not('last_used_at', 'is', null).order('last_used_at', { ascending: false }),
    fetch(new URL('../wake/release.json', import.meta.url), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null),
    all(() => supabase.from('agent_usage').select('wake_key_id, funnel_id, agent, ended_at').gte('ended_at', new Date(Date.now() - 7 * DAY).toISOString()).order('ended_at')),
  ]);
  if (keys.error) throw keys.error;
  const agents = new Map();  // computer → "funnel|agent" → its latest run there
  for (const r of counted.data ?? []) {
    if (!r.wake_key_id) continue;
    const mine = agents.get(r.wake_key_id) ?? new Map(), k = `${r.funnel_id}|${r.agent}`, at = Date.parse(r.ended_at);
    if (!(mine.get(k) >= at)) mine.set(k, at);
    agents.set(r.wake_key_id, mine);
  }
  return {
    latest: latest?.version ?? null,
    computers: keys.data.map(k => ({
      id: k.id, computer: k.computer, version: k.script_version, seen: Date.parse(k.last_used_at), problems: k.problems ?? [], stopped: !!k.stopped_at,
      // Claude Code here, and its year-long key (scripts from 2026-12-18.1 on say): Get key by the computer.
      claude: !!k.inventory?.claude, claudeKey: k.inventory?.claude?.key ?? null, keyUntil: k.inventory?.claude?.key_until ?? null,
      keyAsked: k.claude_key_asked_at ? Date.parse(k.claude_key_asked_at) : null,
      agents: [...(agents.get(k.id) ?? [])].map(([k, at]) => ({ funnel: k.split('|')[0], agent: k.split('|').slice(1).join('|'), at })),
    })),
  };
}

// Every run's cost since a moment, for the spending chart: which funnel and agent, when, what it cost
// at API prices and its share of the plan's limit (Codex as logged; Claude at the measured rate).
// The starts Goalcraft made of each role over the last week, "funnel id|agent" → { all, other, apps }:
// other are those not on its schedule (answers to messages, the person's answers, Run now), apps how many
// each app took. The limits' forecast takes the role's other starts on at that pace, apart from its
// schedule's, and a run's share of a quota over the starts its app took.
export async function launchCounts() {
  const { data, error } = await all(() => supabase.from('role_launches').select('funnel_id, agent, reason, app, due_at')
    .not('started_at', 'is', null).gte('started_at', new Date(Date.now() - 7 * DAY).toISOString()).order('started_at'));
  if (error) throw error;
  // Every start, and by why it was made and by app: its runs, as the card counts them, by runsIn.
  return countStarts(data);
}

// The starts Goalcraft made since a time (that started): the spending card's runs (see runStart), by funnel,
// role and app.
export async function launches(from) {
  const { data, error } = await all(() => supabase.from('role_launches').select('funnel_id, agent, reason, app, started_at')
    .not('started_at', 'is', null).gte('started_at', new Date(from).toISOString()).order('started_at'));
  if (error) throw error;
  return data.map(l => ({ funnel: l.funnel_id, agent: l.agent, reason: l.reason, app: l.app, at: Date.parse(l.started_at) }));
}

// When the first run was spent (null for none): which periods the spending card offers, before the
// whole of it is read.
export async function spendingSince() {
  const { data, error } = await supabase.from('agent_usage').select('started_at').order('started_at').limit(1);
  if (error) throw error;
  return data[0] ? Date.parse(data[0].started_at) : null;
}

export async function spending(from) {
  const { data, error } = await all(() => supabase.from('agent_usage')
    .select('funnel_id, agent, app, model, started_at, cost_usd, limit_used')
    .gte('started_at', new Date(from).toISOString()).order('started_at'));
  if (error) throw error;
  // limit: which limit its share is of ("claude", "codex", "antigravity:gemini"…).
  // Only the four services Goalcraft supports: Claude, ChatGPT (Codex), Gemini (Antigravity), Grok.
  return data.filter(r => SUPPORTED.has(r.app)).map(withLimit).map(r => ({ funnel: r.funnel_id, agent: r.agent, app: r.app, quota: limitKey(r), at: Date.parse(r.started_at),
    cost: r.cost_usd == null ? null : Number(r.cost_usd), limit: r.limit_used == null ? null : Number(r.limit_used) }));
}

// An agent's runs in its funnel over the last week (as its spending), newest first, for its card.
export async function runs(a) {
  const week = new Date(Date.now() - 7 * DAY).toISOString();
  const { data, error } = await all(() => supabase.from('agent_runs')
    .select('zone, started_at, ended_at, added, status, summary, app, model, chat_url, launch:role_launches!agent_runs_launch_id_fkey (reason, outcome, effort, computer)')
    .eq('funnel_id', a.f.id).eq('agent', a.agent).gte('started_at', week)
    .order('started_at', { ascending: false }));
  if (error) throw error;
  // The starts Goalcraft skipped (the schedule doesn't queue: a time its computer didn't take before the
  // next one, or that came while the role still ran, or on pause): each a row of its own at its time.
  const { data: skips } = await supabase.from('role_launches').select('due_at, reason, note, computer')
    .eq('funnel_id', a.f.id).eq('agent', a.agent).eq('outcome', 'skipped').gte('due_at', week).order('due_at', { ascending: false });
  const skipped = (skips ?? []).map(l => ({ started_at: l.due_at, ended_at: l.due_at, skipped: true, members: [],
    launch: { reason: l.reason, outcome: 'skipped', note: l.note, computer: l.computer } }));
  if (!data.length) return skipped;
  // One run is a start that is a run of its own (see runStart: on the schedule, Run now; without a
  // schedule, a message too) and what came back to it: the short starts for the person's answer to its
  // question or another agent's reply to what it wrote, the messages until the next run of a role on a
  // schedule, and the person's own talk in its chat. It shows from that start, with their time, items
  // and cost added up, the last word said, and the start's own chat. The same for every role.
  // A part in a conversation an earlier run worked in (the person wrote there, in its app) belongs to
  // that run, however late: with a new conversation every start, the old one's talk is the old run's.
  // Others belong to the run going then; with one conversation for all starts, that is the run going then
  // too. Runs Goalcraft didn't start (the person's talk, the app's own scheduled tasks): of a role on a
  // schedule, part of the run whose conversation it is or the one going then; without one, each its own
  // (one conversation may hold all its runs).
  const scheduled = !!(a.launch?.schedule && a.launch?.schedule_on);
  const chatId = url => (url && (url.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? url)) || null;
  const groups = [], byChat = new Map();
  for (const r of [...data].reverse()) {
    const reason = r.launch?.reason;
    const starts = !groups.length || (reason != null ? runStart(reason, scheduled) : !scheduled);
    // The run going then: only one Goalcraft started (runs from before it started the role, as the
    // app's own scheduled tasks, stand on their own).
    const going = groups[groups.length - 1], goingOurs = going?.[0]?.launch;
    const g = starts ? null : byChat.get(chatId(r.chat_url)) ?? (goingOurs ? going : null);
    if (g) g.push(r); else groups.push([r]);
    if (chatId(r.chat_url)) byChat.set(chatId(r.chat_url), g ?? groups[groups.length - 1]);
  }
  for (const g of groups) g.sort((x, y) => Date.parse(x.started_at) - Date.parse(y.started_at));
  const merged = groups.map(g => {
    const first = g[0], last = g[g.length - 1];
    if (g.length === 1) return { ...first, members: g };
    const secs = r => ((r.ended_at ? Date.parse(r.ended_at) : Date.now()) - Date.parse(r.started_at)) / 1000;
    const said = [...g].reverse().find(r => r.status);
    // Gone wrong only when every start in it did (one that went silent, then answered, did its work).
    const bad = g.filter(r => r.launch).every(r => ['silent', 'not_started', 'failed'].includes(r.launch.outcome));
    return { ...first, members: g, ended_at: last.ended_at, took: g.reduce((n, r) => n + secs(r), 0), parts: g.length,
      added: g.reduce((n, r) => n + (r.added || 0), 0), status: said?.status ?? first.status, summary: said?.summary ?? g.find(r => r.summary)?.summary ?? first.summary,
      launch: first.launch && { ...first.launch, outcome: bad ? first.launch.outcome : 'done' } };
  });
  data.splice(0, data.length, ...merged.reverse());
  // Each run's tokens: every stretch the wake script counted goes to the one of its parts it overlaps
  // most (a few minutes' slack for the agent's first and last signal), so to the run that part is in.
  const from = data[data.length - 1].started_at;
  data.push(...skipped);
  data.sort((x, y) => Date.parse(y.started_at) - Date.parse(x.started_at));
  const parts = data.flatMap((r, i) => r.members.map(m => [m, i]));
  const bare = ({ members, ...r }) => r;
  const { data: usedRows } = await all(() => supabase.from('agent_usage').select('app, model, started_at, ended_at, tokens, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, limit_used, limit_percent, limit_window_minutes')
    .eq('funnel_id', a.f.id).eq('agent', a.agent).gte('ended_at', from).order('ended_at').order('run_key'));
  const used = usedRows?.map(withLimit);
  if (!used?.length) return data.map(bare);
  const pad = 5 * 60e3, mine = data.map(() => []);
  const span = r => [Date.parse(r.started_at) - pad, (r.ended_at ? Date.parse(r.ended_at) : Date.now()) + pad];
  for (const u of used) {
    const us = Date.parse(u.started_at), ue = Date.parse(u.ended_at);
    let best = -1, most = 0;
    for (const [r, i] of parts) {
      const [s, e] = span(r), o = Math.min(ue, e) - Math.max(us, s);
      if (o >= 0 && (best < 0 || o > most)) { best = i; most = o; }
    }
    if (best >= 0) mine[best].push(u);
  }
  return data.map(bare).map((r, i) => mine[i].length ? { ...r, usage: { ...kinds(mine[i]),
    cost: mine[i].some(u => u.cost_usd != null) ? mine[i].reduce((n, u) => n + Number(u.cost_usd ?? 0), 0) : null } } : r);
}

// A stage's history for its card: how much it grew each day (its reports' rises added up, as the
// tank's +N per day counts them), all of it, keyed by the local date "YYYY-MM-DD".
export async function history(f, j) {
  const key = j < f.stages.length ? f.stages[j].key : null;
  const { data, error } = await all(() => {
    const q = supabase.from('count_reports').select('value, at').eq('funnel_id', f.id).order('at').order('id');
    return key == null ? q.is('stage_key', null) : q.eq('stage_key', key);
  });
  if (error) throw error;
  // What each report added and when; the chart sums them by hour, day or week.
  const adds = rises(data).map((up, i) => [Date.parse(data[i + 1].at), up]);
  return { adds, since: data.length ? Date.parse(data[0].at) : null };
}

// The person changed how Goalcraft starts a role, in its card: its settings, and its executors in order.
export async function saveLaunch(a, patch, executors) {
  const role = { funnel_id: a.f.id, agent: a.agent };
  // An agent Goalcraft didn't start yet becomes a role on its first save.
  const up = await supabase.from('role_launch').upsert({ ...role, ...patch }, { onConflict: 'funnel_id,agent' });
  if (up.error) return up.error.message;
  if (executors) {
    const del = await supabase.from('role_executors').delete().match(role);
    if (del.error) return del.error.message;
    if (executors.length) {
      const ins = await supabase.from('role_executors').insert(executors.map((e, i) => ({ ...role, position: i, enabled: e.enabled !== false, app: e.app,
        computer: e.computer || null, model: e.model || null, effort: e.effort || null, new_chat: e.app === 'grok' ? false : e.new_chat !== false,
        full_access: e.full_access !== false, bot_id: e.bot_id || null })));
      if (ins.error) return ins.error.message;
    }
  }
  // The board's "wakes in" follows the new schedule at once, not at the wake function's next pass (which
  // does the same, and turns a schedule switched off into a pause): a role asleep sleeps until the new
  // schedule's next time, and one paused for its schedule being off wakes to sleep until then.
  if (patch.schedule && patch.schedule_on) {
    const at = cronNext(patch.schedule, a.launch?.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (at) {
      const next_run_at = new Date(at).toISOString();
      await supabase.from('presence').update({ next_run_at }).match(role).eq('state', 'sleep');
      if (!a.launch?.schedule_on) await supabase.from('presence').update({ state: 'sleep', pause_reason: null, next_run_at }).match(role).eq('state', 'pause').eq('pause_reason', 'расписание выключено');
    }
  }
  return null;
}

// The person pressed Run now: Goalcraft starts the role at once (after a run of it already going).
// Not while a start of it waits or goes on: one at a time.
export async function runNow(a) {
  const { data: open } = await supabase.from('role_launches').select('id').eq('funnel_id', a.f.id).eq('agent', a.agent).is('ended_at', null).limit(1);
  if (open?.length) return 'busy';
  const { error } = await supabase.from('role_launches').insert({ funnel_id: a.f.id, agent: a.agent, reason: 'manual' });
  // Over the week's runs (Free): said in the person's language, with when they start again.
  if (error && /launch_limit/.test(error.message)) return { weekOver: week?.resetsAt ?? null };
  return error?.message;
}

// The person wrote to an agent from its card; the agent reads it through MCP (get_messages).
// Voice input (Pro): a recording (WAV) written down by supabase/functions/speech, in the board's
// language. { text }, or { error } with its code (pro, sign_in, nothing_heard, failed…).
export async function dictate(wav, lang) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { error: 'sign_in' };
  const body = new FormData();
  body.append('audio', wav, 'speech.wav');
  body.append('lang', lang);
  const res = await fetch(`${SUPABASE_URL}/functions/v1/speech`, {
    method: 'POST', headers: { authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY }, body,
  }).catch(() => null);
  if (!res) return { error: 'failed' };
  const reply = await res.json().catch(() => ({}));
  return res.ok && reply.text ? { text: reply.text } : { error: reply.error || 'failed' };
}

export async function sendMessage(a, text) {
  const { error } = await supabase.from('agent_messages').insert({ funnel_id: a.f.id, agent: a.agent, text });
  return error?.message;
}

// A Claude run's resume link was opened, which brings its session into the Claude app once: from then on
// it is the app's conversation, so its card and runs keep that link instead.
export async function chatOpened(from, to) {
  await supabase.from('presence').update({ chat_url: to }).eq('chat_url', from);
  await supabase.from('agent_runs').update({ chat_url: to }).eq('chat_url', from);
  await supabase.from('questions').update({ chat_url: to }).eq('chat_url', from);
}

// The person closed the agent's replies: they stop showing. Replies to messages have "m:" ids.
export async function closeReplies(ids) {
  const now = new Date().toISOString();
  const msgs = ids.filter(id => id.startsWith('m:')).map(id => id.slice(2)), qs = ids.filter(id => !id.startsWith('m:'));
  const done = await Promise.all([
    qs.length && supabase.from('questions').update({ reply_seen_at: now }).in('id', qs),
    msgs.length && supabase.from('agent_messages').update({ reply_seen_at: now }).in('id', msgs),
  ]);
  return done.find(r => r?.error)?.error.message;
}

// Calls onChange (debounced) whenever an agent writes to this person's funnels.
export function watch(onChange) {
  let timer;
  const kick = () => { clearTimeout(timer); timer = setTimeout(onChange, 400); };
  const channel = supabase.channel('my-funnels');
  for (const table of ['funnels', 'stages', 'presence', 'questions', 'agent_messages', 'person_tasks', 'role_launch', 'role_executors', 'role_launches']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, kick);
  }
  channel.subscribe();
  return channel;
}
