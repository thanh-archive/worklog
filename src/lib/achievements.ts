// Recap achievements (SPEC.md §3 "Achievements (Recap) — v1"), worked out
// from raw sessions every time Recap opens. Nothing is stored.
//
// Everything is "as of" the session on screen: only sessions that started
// up to it count, so an old Recap (opened from the Log) shows what that
// session earned, not what changed later.
//
// 1. Nth-longest: the project has at least 3 finished sessions, and this one
//    is in the top 3 by worked time. Ties share a place (two equal longest
//    sessions are both 1st).
// 2. Streak record: the current streak beats every streak since some point,
//    and at least one earlier, shorter streak exists to compare against.
//    "Your longest since <month>" when an earlier streak was as long or
//    longer; "Your longest yet" when none was.
// 3. Nth session this week: this project's sessions in the Monday–Sunday
//    week (your time zone), up to this one, with their total time.
// Explore sessions aren't a project, so 1 and 3 don't apply to them.
import type { Session } from "../data";
import {
  addDays, countingDays, dayKey, formatHM, formatMonth, ordinal, sessionSeconds,
  startOfDay, startOfWeekMonday, totalSeconds,
} from "./stats";

export type Achievement = { kind: "longest" | "streak" | "week"; badge: string; title: string; sub: string };

export function recapAchievements(session: Session, allSessions: Session[], projectName: string | null): Achievement[] {
  // Sessions up to and including this one.
  const asOf = allSessions.filter((s) => s.id === session.id || s.startedAt < session.startedAt);
  if (!asOf.some((s) => s.id === session.id)) asOf.push(session);

  const list: Achievement[] = [];
  const longest = nthLongest(session, asOf, projectName);
  if (longest) list.push(longest);
  const streak = streakRecord(session, asOf);
  if (streak) list.push(streak);
  const week = nthThisWeek(session, asOf);
  if (week) list.push(week);
  return list;
}

// 1 ------------------------------------------------------------------------
export function nthLongest(session: Session, asOf: Session[], projectName: string | null): Achievement | null {
  if (!session.projectId) return null;
  const project = asOf.filter((s) => s.projectId === session.projectId);
  if (project.length < 3) return null;
  const mine = sessionSeconds(session);
  const rank = 1 + project.filter((s) => sessionSeconds(s) > mine).length;
  if (rank > 3) return null;
  return {
    kind: "longest",
    badge: ordinal(rank),
    title: rank === 1 ? "Longest session" : `${ordinal(rank)}-longest session`,
    sub: `On ${projectName ?? "this project"}`,
  };
}

// 2 ------------------------------------------------------------------------
type Run = { start: number; end: number; length: number }; // day starts

// Every streak (run of counting days) up to `lastDay`, oldest first.
export function streakRuns(sessions: Session[], lastDay: number): Run[] {
  if (!sessions.length) return [];
  const days = countingDays(sessions);
  const runs: Run[] = [];
  let run: Run | null = null;
  const first = startOfDay(Math.min(...sessions.map((s) => s.startedAt)));
  for (let day = first; day <= lastDay; day = addDays(day, 1)) {
    if (days.has(dayKey(day))) {
      if (run) {
        run.end = day;
        run.length++;
      } else run = { start: day, end: day, length: 1 };
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);
  return runs;
}

export function streakRecord(session: Session, asOf: Session[]): Achievement | null {
  // SPEC.md: count back from the day the session ended; if that day doesn't
  // count yet, from the day before.
  const day = startOfDay(session.endedAt);
  const runs = streakRuns(asOf, day);
  const current = runs.at(-1);
  if (!current || (current.end !== day && current.end !== addDays(day, -1))) return null;

  const earlier = runs.slice(0, -1);
  let lastAsLong = -1; // latest earlier streak at least as long as this one
  for (let i = earlier.length - 1; i >= 0; i--) {
    if (earlier[i].length >= current.length) {
      lastAsLong = i;
      break;
    }
  }
  const shorterSince = earlier.slice(lastAsLong + 1); // all shorter than current
  if (shorterSince.length === 0) return null; // nothing shorter to compare against

  const sub = lastAsLong >= 0 ? `Your longest since ${formatMonth(earlier[lastAsLong].end)}` : "Your longest yet";
  return { kind: "streak", badge: String(current.length), title: `${current.length}-day streak`, sub };
}

// 3 ------------------------------------------------------------------------
export function nthThisWeek(session: Session, asOf: Session[]): Achievement | null {
  if (!session.projectId) return null;
  const monday = startOfWeekMonday(session.startedAt);
  const nextMonday = addDays(monday, 7);
  const week = asOf.filter((s) => s.projectId === session.projectId && s.startedAt >= monday && s.startedAt < nextMonday);
  const n = week.length;
  return {
    kind: "week",
    badge: ordinal(n),
    title: `${ordinal(n)} session this week`,
    sub: `${formatHM(totalSeconds(week))} on this project so far`,
  };
}
