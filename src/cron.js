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
