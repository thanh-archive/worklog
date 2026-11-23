// The live timer, following SPEC.md: length = now − started − paused time.
// All times are milliseconds from Date.now().

export type RunningSession = {
  id: string; // the sessions row
  projectId: string | null; // one of these two is set
  questionId: string | null;
  goal: string;
  startedAt: number;
  pausedAt: number | null; // set while paused
  pausedMs: number; // total paused time so far
};

export function pause(s: RunningSession, now: number): RunningSession {
  if (s.pausedAt !== null) return s;
  return { ...s, pausedAt: now };
}

// Resume adds the time spent paused to the total.
export function resume(s: RunningSession, now: number): RunningSession {
  if (s.pausedAt === null) return s;
  return { ...s, pausedAt: null, pausedMs: s.pausedMs + (now - s.pausedAt) };
}

// Whole seconds worked, never counting paused time.
export function elapsedSeconds(s: RunningSession, now: number): number {
  const end = s.pausedAt ?? now; // while paused, the clock stops at the pause
  return Math.max(0, Math.floor((end - s.startedAt - s.pausedMs) / 1000));
}
