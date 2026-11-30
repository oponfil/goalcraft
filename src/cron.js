// A five-field cron's times, in a time zone, as the wake function's cron-parser counts them (a day of
// the month and of the week both set: either one). Used where the board needs them at once: an agent's
// next run when its schedule is saved, and how many runs come before a limit resets.

const MIN = 60e3;
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formats = new Map();

// The cron read: a test for a day, and the hours and minutes it fires at; null if it can't be read.
function parse(cron, tz) {
  const f = (cron || '').trim().split(/\s+/);
  if (f.length !== 5) return null;
  const values = (field, lo, hi) => {
    const out = new Set();
    for (const part of field.split(',')) {
      const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
      if (!m || m[2] === '0') return null;
      const [a, b] = m[1] === '*' ? [lo, hi] : m[1].includes('-') ? m[1].split('-').map(Number) : [+m[1], m[2] ? hi : +m[1]];
      for (let x = a; x <= b; x += Number(m[2] || 1)) out.add(x);
    }
    return out;
  };
  const [mins, hours, dom, months, dow] = [values(f[0], 0, 59), values(f[1], 0, 23), values(f[2], 1, 31), values(f[3], 1, 12), values(f[4], 0, 7)];
  if (!mins || !hours || !dom || !months || !dow) return null;
  if (dow.has(7)) dow.add(0);
  let fmt = formats.get(tz);
  if (!fmt) {
    try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric' }); } catch { return null; }
    formats.set(tz, fmt);
  }
  const dayOk = (d, w) => f[2] === '*' && f[4] === '*' ? true : f[2] === '*' ? dow.has(w) : f[4] === '*' ? dom.has(d) : dom.has(d) || dow.has(w);
  return { mins: [...mins].sort((a, b) => a - b), hours, months, dayOk, fmt };
}

// Its times after `from` up to `to` (at most `max`), walking day by day and hour by hour, minute to
// minute only within an hour it fires in.
function times(cron, tz, from, to, max) {
  const c = parse(cron, tz), out = [];
  if (!c) return out;
  for (let t = Math.floor(from / MIN) * MIN + MIN; t <= to && out.length < max;) {
    const p = Object.fromEntries(c.fmt.formatToParts(t).map(x => [x.type, x.value]));
    const h = +p.hour, m = +p.minute;
    if (!c.months.has(+p.month) || !c.dayOk(+p.day, WD[p.weekday])) { t += ((23 - h) * 60 + 60 - m) * MIN; continue; }
    if (!c.hours.has(h)) { t += (60 - m) * MIN; continue; }
    const next = c.mins.find(x => x >= m);
    if (next == null) { t += (60 - m) * MIN; continue; }
    t += (next - m) * MIN;
    if (t > to) break;
    out.push(t);
    t += MIN;
  }
  return out;
}

// The next time it fires after a moment; null if none in the next five weeks or it can't be read.
export const cronNext = (cron, tz, from = Date.now()) => times(cron, tz, from, from + 35 * 1440 * MIN, 1)[0] ?? null;

// How many times it fires after `from` up to `to`.
export const cronCount = (cron, tz, from, to) => times(cron, tz, from, to, 100000).length;

// Its times after `from` up to `to`.
export const cronTimes = (cron, tz, from, to) => times(cron, tz, from, to, 100000);

// The pace: one setting for all of the person's agents, 2^n from 1/16 to 16, apart from each role's
// schedule (see supabase/functions/_shared/pace.ts, which the orchestrator runs them by). Its times at a
// pace: slower, every 2nd, 4th, 8th, 16th of them, counted on from its last run on it (`last`; without one,
// from the first); faster, each step between two of them split in 2, 4, 8, 16, unless the step is over
// twice as long as one next to it (a night, a weekend), which keeps its first time only. At most one
// every 10 minutes.
export const PACES = [0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16];
export const paceLabel = p => (p < 1 ? `×1/${Math.round(1 / p)}` : `×${p}`);
export function pacedTimes(cron, tz, pace, from, to, last = null) {
  if (!pace || pace === 1) return times(cron, tz, from, to, 100000);
  if (pace < 1) {
    const k = Math.round(1 / pace), since = last != null && last < from && last > from - 35 * 1440 * MIN ? last : null;
    const all = times(cron, tz, since ?? from - MIN, to, 100000);
    return all.filter((t, i) => (since != null ? (i + 1) % k === 0 : i % k === 0) && t > from);
  }
  const m = Math.round(pace), W = 8 * 1440 * MIN, all = times(cron, tz, from - W, to + W, 100000), out = [];
  for (let i = 0; i + 1 < all.length && all[i] <= to; i++) {
    const a = all[i], b = all[i + 1];
    const near = Math.min(i > 0 ? a - all[i - 1] : Infinity, i + 2 < all.length ? all[i + 2] - b : Infinity);
    const n = b - a <= 2 * near ? m : 1;
    for (let j = 0; j < n; j++) {
      const t = a + j * (b - a) / n;
      if (t > from && t <= to && (!out.length || t - out[out.length - 1] >= 10 * MIN)) out.push(t);
    }
  }
  return out;
}
