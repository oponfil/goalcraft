// The pace: one setting for all of a person's agents, 2^n from 1/16 to 16 (pace_changes, see
// supabase/migrations/20261130020000_pace.sql). A role's schedule stays as it was set; at a pace the
// orchestrator runs it so:
// - slower (1/2, 1/4, 1/8, 1/16): every 2nd, 4th, 8th, 16th of its times, counted on from its last run on it, so its
//   runs stay at the hours it was set to, fewer of them;
// - faster (2, 4, 8, 16): each step between two of its times split in 2, 4, 8, 16 equal ones, unless the step is
//   over twice as long as one next to it (a night, a weekend), which keeps its first time only;
// - without a schedule, the time its agent names for its next run is that much nearer or further.
// The board plays the forecast by the same rule (src/cron.js, pacedTimes).
import cronParser from 'npm:cron-parser@4.9.0'

export const PACES = [0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16]

// The person's pace now (the newest change; 1 without one).
export async function paceOf(admin: any, user: string): Promise<number> {
  const { data } = await admin.from('pace_changes').select('pace').eq('user_id', user).order('at', { ascending: false }).limit(1)
  const p = Number(data?.[0]?.pace)
  return PACES.includes(p) ? p : 1
}

// "×1/2", "×2".
export const paceLabel = (p: number) => p < 1 ? `×1/${Math.round(1 / p)}` : `×${p}`

const iter = (expr: string, tz: string, at: number) => cronParser.parseExpression(expr, { currentDate: new Date(at), tz })
const prevOf = (expr: string, tz: string, at: number): number | null => { try { return iter(expr, tz, at).prev().getTime() } catch { return null } }
const nextOf = (expr: string, tz: string, at: number): number | null => { try { return iter(expr, tz, at).next().getTime() } catch { return null } }
// The k-th time after a moment.
function nth(expr: string, tz: string, at: number, k: number): number | null {
  try { const it = iter(expr, tz, at); let t = 0; for (let i = 0; i < k; i++) t = it.next().getTime(); return t } catch { return null }
}

// The times the step of the schedule around `now` is split at, faster: from its time before now (a) to
// the one after (b).
function steps(expr: string, tz: string, pace: number, now: number): { points: number[], b: number } | null {
  const a = prevOf(expr, tz, now + 1), b = nextOf(expr, tz, now)
  if (a == null || b == null) return null
  const before = prevOf(expr, tz, a), after = nextOf(expr, tz, b)
  const near = Math.min(before != null ? a - before : Infinity, after != null ? after - b : Infinity)
  const n = b - a <= 2 * near ? Math.round(pace) : 1
  return { points: Array.from({ length: n }, (_, j) => a + j * (b - a) / n), b }
}

// The run due by now at the pace: its time, the latest up to now (null when none is due yet). `last` is
// the role's last start on the schedule; whether it already ran at that time is the caller's.
export function pacedDue(expr: string, tz: string, pace: number, now: number, last: number | null): number | null {
  if (pace < 1 && last != null) {
    const due = nth(expr, tz, last, Math.round(1 / pace))
    return due != null && due <= now ? prevOf(expr, tz, now + 1) : null
  }
  if (pace > 1) {
    const s = steps(expr, tz, pace, now)
    return s ? s.points.filter(t => t <= now).pop() ?? null : null
  }
  return prevOf(expr, tz, now + 1)
}

// Its next run after now at the pace.
export function pacedNext(expr: string, tz: string, pace: number, now: number, last: number | null): number | null {
  if (pace < 1) {
    const k = Math.round(1 / pace)
    if (last == null) return nextOf(expr, tz, now)
    const due = nth(expr, tz, last, k)
    return due != null && due > now ? due : nth(expr, tz, prevOf(expr, tz, now + 1) ?? now, k)
  }
  if (pace > 1) {
    const s = steps(expr, tz, pace, now)
    return s ? s.points.find(t => t > now) ?? s.b : null
  }
  return nextOf(expr, tz, now)
}

// A time an agent named for its next run (without a schedule), at the pace: that far from now over it.
export const pacedAt = (at: number, pace: number, now: number) => at <= now ? at : now + (at - now) / pace
