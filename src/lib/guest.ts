// Using Worklog without signing in: everything is kept in this browser
// (localStorage). The functions match the ones in data.ts that the store
// needs, so the store can use either. Every write reads the saved copy
// first, so two open tabs don't overwrite each other.
import type { Account, EndReason, Outcome, Project, Question, Session } from "../data";
import { browserTimeZone } from "./stats";
import type { RunningSession } from "./timer";

export const GUEST_KEY = "wl-guest";
const SILENCE = 3 * 3600_000; // like the database: no ping for 3 hours ends a session

export type Views = Record<string, { timesShown: number; lastShownAt: number }>;

type SavedSession = Omit<Session, "endedAt" | "endReason"> & {
  endedAt: number | null; // null = running
  endReason: EndReason | null;
  pausedAt: number | null;
  lastPingAt: number;
  deletedAt: number | null;
};
type Saved = { createdAt: number; projects: Project[]; sessions: SavedSession[]; views: Views };

// What gets copied into an account on sign-in.
export type GuestWork = { projects: Project[]; sessions: Session[]; views: Views };

function read(): Saved {
  const text = localStorage.getItem(GUEST_KEY);
  if (!text) return { createdAt: Date.now(), projects: [], sessions: [], views: {} };
  try {
    const saved = JSON.parse(text) as Saved;
    if (!Array.isArray(saved.projects) || !Array.isArray(saved.sessions)) throw new Error("wrong shape");
    return { ...saved, views: saved.views ?? {} };
  } catch {
    // Never write over something we can't read.
    throw new Error("the work saved in this browser can’t be read.");
  }
}

function write(saved: Saved) {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(saved));
  } catch {
    throw new Error("this browser is full or blocks saving.");
  }
}

function change<T>(edit: (saved: Saved) => T): T {
  const saved = read();
  const result = edit(saved);
  write(saved);
  return result;
}

const open = (s: SavedSession) => s.endedAt === null;

// Ends a running session at `at`; a pause still going counts as paused time.
function end(s: SavedSession, at: number, reason: EndReason) {
  const endedAt = Math.max(at, s.startedAt);
  const pausing = s.pausedAt === null ? 0 : Math.max(0, Math.floor((endedAt - s.pausedAt) / 1000));
  s.pausedSeconds = Math.min(s.pausedSeconds + pausing, Math.floor((endedAt - s.startedAt) / 1000));
  s.endedAt = endedAt;
  s.pausedAt = null;
  s.endReason = reason;
}

function toSession(s: SavedSession): Session {
  return {
    id: s.id, projectId: s.projectId, questionId: s.questionId, goal: s.goal,
    startedAt: s.startedAt, endedAt: s.endedAt!, pausedSeconds: s.pausedSeconds,
    outcome: s.outcome, output: s.output, endReason: s.endReason ?? "stopped",
  };
}

const finished = (saved: Saved) =>
  saved.sessions.filter((s) => !open(s) && s.deletedAt === null).map(toSession).sort((a, b) => a.startedAt - b.startedAt);

// ---------------------------------------------------------------- reading

export function loadGuest(sharedQuestions: Question[]) {
  const saved = read();
  const stale = saved.sessions.filter((s) => open(s) && Date.now() - s.lastPingAt > SILENCE);
  if (stale.length) {
    stale.forEach((s) => end(s, s.lastPingAt, "timeout"));
    write(saved);
  }
  const r = saved.sessions.find(open);
  const running: RunningSession | null = r
    ? { id: r.id, projectId: r.projectId, questionId: r.questionId, goal: r.goal ?? "", startedAt: r.startedAt, pausedAt: r.pausedAt, pausedMs: r.pausedSeconds * 1000 }
    : null;
  const account: Account = { userId: "guest", timeZone: browserTimeZone(), createdAt: saved.createdAt };
  return {
    account,
    running,
    projects: [...saved.projects].sort((a, b) => b.createdAt - a.createdAt),
    sessions: finished(saved),
    questions: sharedQuestions.map((q) => ({ ...q, ...saved.views[q.id] })),
  };
}

// ---------------------------------------------------------------- writing (same names as data.ts)

export async function createProject(p: { id: string; name: string }) {
  change((d) => d.projects.push({ id: p.id, name: p.name, createdAt: Date.now(), finishedAt: null }));
}

export async function finishProject(id: string, at: number) {
  change((d) => d.projects.forEach((p) => { if (p.id === id) p.finishedAt ??= at; }));
}

export async function startSession(s: RunningSession) {
  change((d) => {
    if (d.sessions.some(open)) throw new Error("a session is already running in another tab.");
    d.sessions.push({
      id: s.id, projectId: s.projectId, questionId: s.questionId, goal: s.goal || null,
      startedAt: s.startedAt, endedAt: null, pausedAt: null, pausedSeconds: 0, lastPingAt: s.startedAt,
      outcome: null, output: null, endReason: null, deletedAt: null,
    });
  });
}

// Changes a running session. False if it had already ended.
function whileOpen(id: string, edit: (s: SavedSession) => void): boolean {
  return change((d) => {
    const s = d.sessions.find((x) => x.id === id && open(x));
    if (s) edit(s);
    return Boolean(s);
  });
}

export async function savePause(r: RunningSession) {
  return whileOpen(r.id, (s) => {
    s.pausedAt = r.pausedAt;
    s.pausedSeconds = Math.round(r.pausedMs / 1000);
  });
}

export async function stopSession(done: Session) {
  return whileOpen(done.id, (s) => Object.assign(s, { endedAt: done.endedAt, pausedAt: null, pausedSeconds: done.pausedSeconds, endReason: "stopped" }));
}

export async function pingSession(id: string) {
  return change((d) => {
    const s = d.sessions.find((x) => x.id === id && open(x));
    if (!s) return false;
    if (Date.now() - s.lastPingAt > SILENCE) {
      end(s, s.lastPingAt, "timeout");
      return false;
    }
    s.lastPingAt = Date.now();
    return true;
  });
}

export function endSessionOnClose(id: string) {
  try {
    whileOpen(id, (s) => end(s, Date.now(), "tab_closed"));
  } catch {
    // The tab is closing: the 3-hour rule ends it at the next visit.
  }
}

export async function getSession(id: string): Promise<{ open: boolean; session: Session } | null> {
  const s = read().sessions.find((x) => x.id === id);
  return s ? { open: open(s), session: toSession(s) } : null;
}

// Changes a finished session.
function whenDone(id: string, message: string, edit: (s: SavedSession) => void) {
  change((d) => {
    const s = d.sessions.find((x) => x.id === id && !open(x));
    if (!s) throw new Error(message);
    edit(s);
  });
}

export async function saveOutcome(id: string, outcome: Outcome | null, output: string | null) {
  whenDone(id, "that session is gone.", (s) => Object.assign(s, { outcome, output }));
}

export async function updateSession(next: Session) {
  whenDone(next.id, "That session can’t be edited.", (s) => Object.assign(s, next));
}

export async function setSessionDeleted(id: string, deleted: boolean) {
  whenDone(id, "That session can’t be deleted.", (s) => { s.deletedAt = deleted ? Date.now() : null; });
}

export async function deleteSession(id: string) {
  change((d) => { d.sessions = d.sessions.filter((s) => s.id !== id); });
}

export async function markQuestionShown(id: string) {
  change((d) => { d.views[id] = { timesShown: (d.views[id]?.timesShown ?? 0) + 1, lastShownAt: Date.now() }; });
}

// ---------------------------------------------------------------- signing in

// Everything to copy into the account, or null if there's nothing. A session
// still running (in another tab) ends now, so it's copied too.
export function guestWork(): GuestWork | null {
  if (!localStorage.getItem(GUEST_KEY)) return null;
  const saved = read();
  if (saved.sessions.some(open)) {
    saved.sessions.filter(open).forEach((s) => end(s, Date.now(), "stopped"));
    write(saved);
  }
  const work = { projects: saved.projects, sessions: finished(saved), views: saved.views };
  return work.projects.length || work.sessions.length || Object.keys(work.views).length ? work : null;
}

// Only after the copy is safely in the account.
export function clearGuest() {
  localStorage.removeItem(GUEST_KEY);
}

// ---------------------------------------------------------------- small memories
// If the browser blocks storage these just aren't remembered.

function remember(store: () => Storage, key: string) {
  return {
    get: () => { try { return store().getItem(key) === "1"; } catch { return false; } },
    set: (on: boolean) => { try { if (on) store().setItem(key, "1"); else store().removeItem(key); } catch { /* not remembered */ } },
  };
}

// Someone has signed in on this browser before: signed out, they see the
// sign-in screen first, so an empty app doesn't look like lost work…
export const signedInBefore = remember(() => localStorage, "wl-signed-in-before");
// …unless they chose "Continue without signing in" (for this tab).
export const continuedAsGuest = remember(() => sessionStorage, "wl-continue-as-guest");
// Home's "Sign in to save your progress" note was closed.
export const noteClosed = remember(() => localStorage, "wl-sign-in-note-closed");
