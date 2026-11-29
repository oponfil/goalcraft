// What a run of an agent is, the same on its card, in the spending and in the limits' forecast.

// Whether a start is a run of its own, the same for every role. A run is what started it: on the schedule,
// Run now, and for a role without a schedule also a message to it (or a start by another agent). The
// person's answer to its question and another agent's reply to what it wrote are part of the run that
// asked (they go on in its conversation); for a role on a schedule, so are the messages to it until its
// next run. A start for a reply was a "message" one until 30.11.2026.
export const runStart = (reason, scheduled) => ['schedule', 'manual'].includes(reason) || (!scheduled && ['message', 'agent'].includes(reason));

// Of a role's starts counted by reason ({ schedule: 20, message: 41 }), how many were runs of their own.
export const runsIn = (byReason, scheduled) => Object.entries(byReason ?? {}).reduce((n, [r, c]) => n + (runStart(r, scheduled) ? c : 0), 0);
