// The timer, following SPEC.md: length = now − started − paused time.
// All times are milliseconds from Date.now().

export type RunningSession = {
  goal: string;
  startedAt: number;
  pausedAt: number | null; // set while paused
  pausedMs: number; // total paused time so far
};

export function startSession(goal: string, now: number): RunningSession {
  return { goal: goal.trim(), startedAt: now, pausedAt: null, pausedMs: 0 };
}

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

const pad = (n: number) => String(n).padStart(2, "0");

// 1:24:37
export function formatClock(sec: number): string {
  return `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
}

// 45m
export function formatMinutes(sec: number): string {
  return `${Math.floor(sec / 60)}m`;
}

// 1h 35m
export function formatHoursMinutes(sec: number): string {
  return `${Math.floor(sec / 3600)}h ${pad(Math.floor(sec / 60) % 60)}m`;
}
