// The app's real data: every read and write to Supabase goes through this
// file. Screens never call Supabase directly; they use useStore(), and the
// store calls the functions here. (src/fakeData.ts is only the dev-only
// "demo mode".)
//
// Shapes follow SPEC.md's data model, with times as milliseconds
// (Date.now() style). Totals, streaks and hours are NOT here: SPEC.md says
// they're always calculated from sessions (see src/lib/stats.ts).
import { browserTimeZone } from "./lib/stats";
import type { RunningSession } from "./lib/timer";
import { supabase, SUPABASE_KEY, SUPABASE_URL } from "./lib/supabase";

export type Outcome = "hit" | "partly" | "missed";

export type Project = {
  id: string;
  name: string; // up to 60 characters
  createdAt: number;
  finishedAt: number | null; // null = active
};

export type Question = {
  id: string;
  text: string;
  topic: string;
  timesShown: number;
  lastShownAt: number | null;
  archivedAt: number | null; // null = live
};

// A finished session (ended_at is set).
export type Session = {
  id: string;
  projectId: string | null; // set for project sessions
  questionId: string | null; // set for Explore sessions
  goal: string | null;
  startedAt: number;
  endedAt: number;
  pausedSeconds: number;
  outcome: Outcome | null;
  output: string | null;
  endReason: EndReason;
};

// stopped = Stop pressed. tab_closed = ended as the tab closed.
// timeout = no ping for 3 minutes, ended by the database.
export type EndReason = "stopped" | "tab_closed" | "timeout";

export type SyncRun = {
  finishedAt: number;
  status: "ok" | "no_change" | "stopped_big_change" | "failed";
  added: number;
  updated: number;
  archived: number;
};

// A sync run newer than the last successful one that didn't go through.
export type SyncProblem = {
  finishedAt: number;
  status: "stopped_big_change" | "failed";
  error: string | null;
};

export type AppData = {
  projects: Project[];
  sessions: Session[];
  questions: Question[];
  lastSync: SyncRun | null; // the last successful sync (ok or no_change)
  syncProblem: SyncProblem | null;
};

// GitHub settings from the users row.
export type Account = {
  userId: string;
  githubConnected: boolean; // github_installation_id is set
  githubRepo: string | null; // "owner/name"
  questionsPath: string;
};

export const MAX_ACTIVE_PROJECTS = 10;
export const PALETTE_COUNT = 10;

// ---------------------------------------------------------------- helpers

const ms = (t: string | null) => (t === null ? null : Date.parse(t));
const iso = (t: number) => new Date(t).toISOString();

// Throw Supabase's error so the store can show it.
function check<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// Supabase returns at most 1,000 rows per request, so read in pages.
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const batch = check(await page(from, from + size - 1));
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}

// ---------------------------------------------------------------- reading

type SessionRow = {
  id: string; project_id: string | null; question_id: string | null; goal: string | null;
  started_at: string; ended_at: string | null; paused_at: string | null; paused_seconds: number;
  outcome: Outcome | null; output: string | null; end_reason: EndReason | null;
};

export type Loaded = AppData & {
  timeZone: string; // from the users row; decides when a day starts
  account: Account | null;
  running: RunningSession | null; // a session with no ended_at yet
};

// Everything the signed-in person can see. Row-level security limits every
// query to their own rows, so no "where user_id = …" is needed.
export async function loadData(): Promise<Loaded> {
  const [{ timeZone, account }, projects, questions, sessions, lastOk, lastAny] = await Promise.all([
    loadAccount(),
    readAll((a, b) => supabase.from("projects").select("id, name, created_at, finished_at").order("created_at", { ascending: false }).range(a, b)),
    readAll((a, b) => supabase.from("questions").select("id, text, topic, times_shown, last_shown_at, archived_at").order("created_at").range(a, b)),
    readAll<SessionRow>((a, b) =>
      supabase.from("sessions")
        .select("id, project_id, question_id, goal, started_at, ended_at, paused_at, paused_seconds, outcome, output, end_reason")
        .order("started_at").range(a, b),
    ),
    supabase.from("sync_runs").select("finished_at, status, added, updated, archived")
      .in("status", ["ok", "no_change"]).order("finished_at", { ascending: false }).limit(1).then(check),
    supabase.from("sync_runs").select("finished_at, status, error")
      .order("finished_at", { ascending: false }).limit(1).then(check),
  ]);
  const ok = lastOk[0];
  const latest = lastAny[0];

  return {
    timeZone,
    account,
    projects: projects.map((p) => ({ id: p.id, name: p.name, createdAt: ms(p.created_at)!, finishedAt: ms(p.finished_at) })),
    questions: questions.map((q) => ({
      id: q.id, text: q.text, topic: q.topic, timesShown: q.times_shown,
      lastShownAt: ms(q.last_shown_at), archivedAt: ms(q.archived_at),
    })),
    sessions: sessions.filter((s) => s.ended_at !== null).map(toSession),
    running: toRunning(sessions.find((s) => s.ended_at === null)),
    lastSync: ok
      ? { finishedAt: ms(ok.finished_at)!, status: ok.status, added: ok.added, updated: ok.updated, archived: ok.archived }
      : null,
    syncProblem: latest && (latest.status === "failed" || latest.status === "stopped_big_change")
      ? { finishedAt: ms(latest.finished_at)!, status: latest.status, error: latest.error }
      : null,
  };
}

// The users row: time zone and GitHub settings. An empty time zone means
// first sign-in: save the browser's.
async function loadAccount(): Promise<{ timeZone: string; account: Account }> {
  const rows = check(await supabase.from("users")
    .select("id, time_zone, github_installation_id, github_repo, questions_path").limit(1));
  const row = rows[0];
  if (!row) throw new Error("Your account row is missing.");
  const account: Account = {
    userId: row.id,
    githubConnected: row.github_installation_id !== null,
    githubRepo: row.github_repo,
    questionsPath: row.questions_path,
  };
  if (row.time_zone) return { timeZone: row.time_zone, account };
  const tz = browserTimeZone();
  check(await supabase.from("users").update({ time_zone: tz }).eq("id", row.id).select("id"));
  return { timeZone: tz, account };
}

// A session still going (only one at a time, enforced by the database).
function toRunning(s: SessionRow | undefined): RunningSession | null {
  if (!s) return null;
  return {
    id: s.id, projectId: s.project_id, questionId: s.question_id, goal: s.goal ?? "",
    startedAt: ms(s.started_at)!, pausedAt: ms(s.paused_at), pausedMs: s.paused_seconds * 1000,
  };
}

function toSession(s: SessionRow): Session {
  return {
    id: s.id, projectId: s.project_id, questionId: s.question_id, goal: s.goal,
    startedAt: ms(s.started_at)!, endedAt: ms(s.ended_at)!, pausedSeconds: s.paused_seconds,
    outcome: s.outcome, output: s.output, endReason: s.end_reason ?? "stopped",
  };
}

// ---------------------------------------------------------------- projects

// The id is made in the browser, so the screen can show the project at once.
// The database also enforces SPEC.md's rules: 1–60 characters, at most 10
// active, and a finished project can't be reopened.
export async function createProject(p: { id: string; name: string }) {
  check(await supabase.from("projects").insert({ id: p.id, name: p.name }).select("id"));
}

export async function finishProject(id: string, at: number) {
  check(await supabase.from("projects").update({ finished_at: iso(at) }).eq("id", id).is("finished_at", null).select("id"));
}

// ---------------------------------------------------------------- sessions

// Start: create the row with the goal and started_at.
export async function startSession(s: RunningSession) {
  check(await supabase.from("sessions").insert({
    id: s.id,
    project_id: s.projectId,
    question_id: s.questionId,
    goal: s.goal || null,
    started_at: iso(s.startedAt),
    last_ping_at: iso(s.startedAt),
  }).select("id"));
}

// Pause sets paused_at. Resume clears it and adds the paused time to paused_seconds.
// Returns false if the session had already ended (see sessionEndedElsewhere).
export async function savePause(s: RunningSession): Promise<boolean> {
  const rows = check(await supabase.from("sessions").update({
    paused_at: s.pausedAt === null ? null : iso(s.pausedAt),
    paused_seconds: Math.round(s.pausedMs / 1000),
  }).eq("id", s.id).is("ended_at", null).select("id"));
  return rows.length > 0;
}

// Stop: the clock stops now, so ended_at is saved right away (a refresh on
// the Finish screen can't keep the timer running). Only an open session is
// stopped: if the database already ended it, its times stay and this
// returns false.
export async function stopSession(s: Session): Promise<boolean> {
  const rows = check(await supabase.from("sessions").update({
    ended_at: iso(s.endedAt),
    paused_at: null,
    paused_seconds: s.pausedSeconds,
    end_reason: "stopped",
  }).eq("id", s.id).is("ended_at", null).select("id"));
  return rows.length > 0;
}

// Finish → Save session: how it went and what you produced.
export async function saveOutcome(id: string, outcome: Outcome | null, output: string | null) {
  check(await supabase.from("sessions").update({ outcome, output }).eq("id", id).select("id"));
}

// Finish → Discard: the session is removed.
export async function deleteSession(id: string) {
  check(await supabase.from("sessions").delete().eq("id", id).select("id"));
}

// ---------------------------------------------------------------- questions

// Surprise me showed a question: +1 to times_shown, last_shown_at = now.
// The database does the +1 itself, so two tabs can't lose a count.
export async function markQuestionShown(id: string) {
  check(await supabase.rpc("mark_question_shown", { p_question_id: id }));
}

// ---------------------------------------------------------------- heartbeat

// "Still here." Sets last_ping_at to the database's clock. Returns false if
// the session has already ended (no ping for 3 minutes, or ended elsewhere).
export async function pingSession(id: string): Promise<boolean> {
  return check(await supabase.rpc("ping_session", { p_session_id: id })) === true;
}

// One session as saved, or null if it's gone (discarded in another tab).
export async function getSession(id: string): Promise<{ open: boolean; session: Session } | null> {
  const rows = check(await supabase.from("sessions")
    .select("id, project_id, question_id, goal, started_at, ended_at, paused_at, paused_seconds, outcome, output, end_reason")
    .eq("id", id).limit(1)) as SessionRow[];
  if (!rows[0]) return null;
  return { open: rows[0].ended_at === null, session: toSession(rows[0]) };
}

// The tab is closing: ask the database to end the session now (best effort;
// the 5-minute job is the backup). A normal request would be cancelled as
// the page goes away, so this uses fetch's `keepalive`, which lets it finish
// after the tab is gone. It needs the sign-in token at hand, so it's kept
// here as it changes.
let accessToken: string | null = null;
supabase.auth.onAuthStateChange((_event, session) => {
  accessToken = session?.access_token ?? null;
});

export function endSessionOnClose(id: string) {
  if (!accessToken) return;
  fetch(`${SUPABASE_URL}/rest/v1/rpc/end_my_session`, {
    method: "POST",
    keepalive: true,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_session_id: id }),
  }).catch(() => {
    // Nothing to do: the scheduled job will end it within minutes.
  });
}

// ---------------------------------------------------------------- question sync

// Settings → Save: which repo and file the sync reads.
export async function saveGithubSettings(userId: string, repo: string | null, path: string) {
  check(await supabase.from("users").update({ github_repo: repo, questions_path: path }).eq("id", userId).select("id"));
}

// The Edge Functions answer errors as JSON { error }. Turn that into an Error
// with a readable message.
async function callFunction<T>(name: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const response = (error as { context?: Response }).context;
    const message = await response?.json?.().then((j: { error?: string; message?: string }) => j.error ?? j.message).catch(() => null);
    throw new Error(message ?? "The server didn't answer. Try again.");
  }
  return data as T;
}

// After GitHub sends you back: the server checks the installation is yours
// and saves it. Returns your GitHub account and the repos it can see.
export function connectGithub(installationId: string, code: string) {
  return callFunction<{ ok: true; account: string; repos: string[] }>("github-connect", { installation_id: installationId, code });
}

export type SyncResult =
  | { status: "ok"; added: number; updated: number; archived: number }
  | { status: "no_change" | "not_connected" | "too_soon" }
  | { status: "stopped_big_change" | "failed"; message: string };

// Sync now: runs the sync for the signed-in person only.
export function syncNow() {
  return callFunction<SyncResult>("sync-questions", {});
}
