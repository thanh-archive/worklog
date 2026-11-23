// Editing and deleting a session from the Log. Pure, so it can be tested;
// the database checks the same time rules again (check_session_update).
import type { Outcome, Session } from "../data";

export type SessionEdit = {
  goal: string | null;
  output: string | null;
  outcome: Outcome | null;
  projectId: string | null; // null = Explore (keeps its question)
  startedAt: number;
  endedAt: number;
};

// The time rules: end after start, and not in the future (a minute's
// leeway for clock differences, like the database). Returns a message, or
// null when the times are fine.
export function checkTimes(startedAt: number, endedAt: number, now: number): string | null {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return "Enter a start and an end time.";
  if (endedAt <= startedAt) return "End must be after start.";
  if (endedAt > now + 60_000) return "End can’t be in the future.";
  return null;
}

// The session after an edit. Changing start or end resets paused time to 0
// (the new times are the time worked).
export function applyEdit(s: Session, edit: SessionEdit): Session {
  const timesChanged = edit.startedAt !== s.startedAt || edit.endedAt !== s.endedAt;
  const toProject = edit.projectId !== null;
  return {
    ...s,
    goal: edit.goal?.trim() || null,
    output: edit.output?.trim() || null,
    outcome: edit.outcome,
    projectId: toProject ? edit.projectId : s.projectId,
    questionId: toProject ? null : s.questionId,
    startedAt: edit.startedAt,
    endedAt: edit.endedAt,
    pausedSeconds: timesChanged ? 0 : s.pausedSeconds,
  };
}

// Delete takes a session out of the list (so hours, streaks and the
// calendar stop counting it); Undo puts it back in its place.
export function withoutSession(sessions: Session[], id: string): Session[] {
  return sessions.filter((s) => s.id !== id);
}

export function withSession(sessions: Session[], session: Session): Session[] {
  return [...withoutSession(sessions, session.id), session].sort((a, b) => a.startedAt - b.startedAt);
}
