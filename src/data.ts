// The app's real data: every read and write to Supabase goes through this
// file. Screens never call Supabase directly; they use useStore(), and the
// store calls the functions here. (src/fakeData.ts is only the dev-only
// "demo mode".)
//
// Shapes follow SPEC.md's data model, with times as milliseconds
// (Date.now() style). Totals, streaks and hours are NOT here: SPEC.md says
// they're always calculated from sessions (see src/lib/stats.ts).
import { type ProgressEvent, parseLine, splitLines } from "./lib/analysisProgress";
import type { GuestWork } from "./lib/guest";
import type { MovePlan } from "./lib/guestMove";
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
// timeout = no ping for 3 hours, ended by the database.
export type EndReason = "stopped" | "tab_closed" | "timeout";

export type AppData = {
  projects: Project[];
  sessions: Session[];
  questions: Question[]; // the shared list, with *your* times shown
};

// From the users row.
export type Account = {
  userId: string;
  timeZone: string;
  createdAt: number; // when the account was made: Charts can't go back past it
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
  account: Account; // its time zone decides when a day starts
  running: RunningSession | null; // a session with no ended_at yet
};

// Everything the signed-in person can see. Row-level security limits every
// query to their own rows, so no "where user_id = …" is needed.
export async function loadData(): Promise<Loaded> {
  const [account, projects, questions, views, sessions] = await Promise.all([
    loadAccount(),
    readAll((a, b) => supabase.from("projects").select("id, name, created_at, finished_at").order("created_at", { ascending: false }).range(a, b)),
    // The shared list (everyone sees the same questions)…
    loadQuestions(),
    // …and how often *you* have been shown each one.
    readAll((a, b) => supabase.from("question_views").select("question_id, times_shown, last_shown_at").range(a, b)),
    readAll<SessionRow>((a, b) =>
      supabase.from("sessions")
        .select("id, project_id, question_id, goal, started_at, ended_at, paused_at, paused_seconds, outcome, output, end_reason")
        .is("deleted_at", null) // deleted sessions count nowhere
        .order("started_at").range(a, b),
    ),
  ]);
  const seen = new Map(views.map((v) => [v.question_id, v]));

  return {
    account,
    projects: projects.map((p) => ({ id: p.id, name: p.name, createdAt: ms(p.created_at)!, finishedAt: ms(p.finished_at) })),
    questions: questions.map((q) => ({
      ...q,
      timesShown: seen.get(q.id)?.times_shown ?? 0,
      lastShownAt: ms(seen.get(q.id)?.last_shown_at ?? null),
    })),
    sessions: sessions.filter((s) => s.ended_at !== null).map(toSession),
    running: toRunning(sessions.find((s) => s.ended_at === null)),
  };
}

// The shared questions. Works signed out too (live ones only).
export async function loadQuestions(): Promise<Question[]> {
  const rows = await readAll((a, b) => supabase.from("questions").select("id, text, topic, archived_at").order("created_at").range(a, b));
  return rows.map((q) => ({ id: q.id, text: q.text, topic: q.topic, timesShown: 0, lastShownAt: null, archivedAt: ms(q.archived_at) }));
}

// The users row. An empty time zone means first sign-in: save the browser's.
async function loadAccount(): Promise<Account> {
  const rows = check(await supabase.from("users").select("id, time_zone, created_at").limit(1));
  const row = rows[0];
  if (!row) throw new Error("Your account row is missing.");
  const createdAt = ms(row.created_at) ?? Date.now();
  if (row.time_zone) return { userId: row.id, timeZone: row.time_zone, createdAt };
  const tz = browserTimeZone();
  check(await supabase.from("users").update({ time_zone: tz }).eq("id", row.id).select("id"));
  return { userId: row.id, timeZone: tz, createdAt };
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
  void sortWorkType(id);
}

// After a save: classify-session sets the session's kind of work (writing,
// building, …) for the analysis, from its goal and output. Not awaited, and
// a failure is ignored: the session is already saved; its kind stays empty.
async function sortWorkType(id: string) {
  await supabase.functions.invoke("classify-session", { body: { session_id: id } }).catch(() => {});
}

// Finish → Discard: the session is removed.
export async function deleteSession(id: string) {
  check(await supabase.from("sessions").delete().eq("id", id).select("id"));
}

// ---------------------------------------------------------------- questions

// Surprise me showed a question: +1 to *your* times shown, last shown = now
// (question_views; the shared questions list itself never changes here).
// The database does the +1 itself, so two tabs can't lose a count.
export async function markQuestionShown(id: string) {
  check(await supabase.rpc("mark_question_shown", { p_question_id: id }));
}

// ---------------------------------------------------------------- heartbeat

// "Still here." Sets last_ping_at to the database's clock. Returns false if
// the session has already ended (no ping for 3 hours, or ended elsewhere).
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

// ---------------------------------------------------------------- calendars for analysis

// A calendar connected in Settings → "Use my calendar in analysis". The link
// itself never comes back from the server.
export type ConnectedCalendar = {
  id: string;
  createdAt: string;
  events: number | null; // timed events in the last 8 weeks; null = couldn't read it
  error: string | null; // why it couldn't be read
};

// Checks the link on the server (save-calendar), then saves it.
export async function connectCalendar(url: string): Promise<ConnectedCalendar> {
  return callFunction<ConnectedCalendar>("save-calendar", { action: "save", url });
}

// Your connected calendars, each read again to count its events.
export async function connectedCalendars(): Promise<ConnectedCalendar[]> {
  return (await callFunction<{ calendars: ConnectedCalendar[] }>("save-calendar", { action: "status" })).calendars;
}

// Row-level security lets you delete only your own.
export async function removeCalendar(id: string) {
  check(await supabase.from("calendar_sources").delete().eq("id", id));
}

// ---------------------------------------------------------------- period analysis

// Charts → Analyze (Edge Function analyze-period). Written by Claude from
// numbers the server works out; null fields are left out of the panel.
export type PeriodAnalysis = {
  headline: string;
  summary: string | null;
  made: string | null; // "What you made"
  patterns: { title: string; body: string }[]; // up to 3
  try: string;
  label: string; // "Dec 7 - 13, 2026"
  sessions: number; // the footer: "from 12 sessions this week …
  latelySessions: number; // … and 112 over the last 8 weeks …
  calendar: boolean; // … plus your calendar."
};

// The answer streams as lines of JSON: progress events (passed to
// onProgress as they arrive), then the result or an error. `cached` is
// true when a saved analysis was used: then no progress comes first.
export async function analyzePeriod(
  periodType: "W" | "M" | "6M" | "Y",
  periodStart: number,
  onProgress: (event: ProgressEvent) => void,
): Promise<PeriodAnalysis & { cached: boolean }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Sign in again to analyze.");
  const response = await fetch(`${SUPABASE_URL}/functions/v1/analyze-period`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ period_type: periodType, period_start: new Date(periodStart).toISOString() }),
  }).catch(() => null);
  if (!response) throw new Error("The server didn't answer. Try again.");
  if (!response.ok || !response.body) {
    const message = await response.json().then((j: { error?: string; message?: string }) => j.error ?? j.message).catch(() => null);
    throw new Error(message ?? "The server didn't answer. Try again.");
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    const { lines, rest } = splitLines(done ? `${buffer}\n` : buffer + value);
    buffer = rest;
    for (const line of lines) {
      const read = parseLine<PeriodAnalysis & { cached: boolean }>(line);
      if (read?.kind === "progress") onProgress(read.event);
      else if (read?.kind === "result") return read.result;
      else if (read?.kind === "error") throw new Error(read.message);
    }
    if (done) throw new Error("The analysis stopped before it finished. Try again.");
  }
}

// ---------------------------------------------------------------- question sync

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

export type SyncResult =
  | { status: "ok"; added: number; updated: number; archived: number }
  | { status: "no_change" | "too_soon" }
  | { status: "stopped_big_change" | "failed"; message: string };

export type SyncStatus = {
  lastSync: { finished_at: string; added: number; updated: number; archived: number } | null;
  problem: { finished_at: string; status: "failed" | "stopped_big_change"; error: string | null } | null;
};

// Admin only (the server checks): sync the shared questions now, or read
// the last sync for Settings.
export function syncNow() {
  return callFunction<SyncResult>("sync-questions", {});
}

export function syncStatus() {
  return callFunction<SyncStatus>("sync-questions", { action: "status" });
}

// ---------------------------------------------------------------- settings

// Settings → Time zone. Days start at midnight in this zone (SPEC.md).
export async function saveTimeZone(userId: string, timeZone: string) {
  check(await supabase.from("users").update({ time_zone: timeZone }).eq("id", userId).select("id"));
}

// ---------------------------------------------------------------- calendar feed

// Your private calendar link is /cal/<token>.ics on this site. The token is
// long and random and lives on the server; anyone with the link can see your
// finished sessions, so it's only made when you ask for it.
export type CalendarFeed = { token: string; google: boolean };

// Your feed, or null if you haven't made one (create = make it now).
export async function myCalendarFeed(create: boolean): Promise<CalendarFeed | null> {
  const rows = check(await supabase.rpc("my_calendar_feed", { p_create: create })) as CalendarFeed[];
  return rows[0] ?? null;
}

// "Add to Google Calendar": remember you added it (for the "Showing" state).
export async function markCalendarInGoogle(): Promise<CalendarFeed> {
  const rows = check(await supabase.rpc("mark_calendar_in_google")) as CalendarFeed[];
  return rows[0];
}

// "Stop showing": a new token, so every old link returns nothing.
export async function replaceCalendarToken(): Promise<CalendarFeed> {
  const rows = check(await supabase.rpc("replace_calendar_token")) as CalendarFeed[];
  return rows[0];
}

export function calendarFeedUrl(token: string): string {
  return `${window.location.origin}/cal/${token}.ics`;
}

// Google Calendar's "add calendar from URL" page, filled in with the feed.
export function googleSubscribeUrl(feedUrl: string): string {
  const webcal = feedUrl.replace(/^https?:/, "webcal:");
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
}

// ---------------------------------------------------------------- log edits

// Log → Edit → Save. The database checks the same rules again (end after
// start, not in the future; paused time resets when start or end changes;
// a running or deleted session can't be edited).
export async function updateSession(s: Session) {
  const rows = check(await supabase.from("sessions").update({
    goal: s.goal,
    output: s.output,
    outcome: s.outcome,
    project_id: s.projectId,
    question_id: s.questionId,
    started_at: iso(s.startedAt),
    ended_at: iso(s.endedAt),
    paused_seconds: s.pausedSeconds,
  }).eq("id", s.id).not("ended_at", "is", null).is("deleted_at", null).select("id"));
  if (!rows.length) throw new Error("That session can’t be edited.");
  void sortWorkType(s.id); // the goal or output may have changed
}

// Log → Delete marks it deleted (Undo clears the mark). A daily job removes
// sessions deleted more than 30 days ago.
export async function setSessionDeleted(id: string, deleted: boolean) {
  const rows = check(await supabase.from("sessions")
    .update({ deleted_at: deleted ? new Date().toISOString() : null })
    .eq("id", id).not("ended_at", "is", null).select("id"));
  if (!rows.length) throw new Error("That session can’t be deleted.");
}

// ---------------------------------------------------------------- signing in after working without an account

// Copies the browser's work into the account. `finish` = projects the person
// chose to finish so it all fits. Safe to run again if it fails halfway: ids
// were made in the browser, so rows already copied are skipped.
export async function moveGuestWork(work: GuestWork, plan: MovePlan, finish: string[]) {
  const now = Date.now();
  if (finish.length) {
    check(await supabase.from("projects").update({ finished_at: iso(now) }).in("id", finish).is("finished_at", null).select("id"));
  }
  if (plan.add.length) {
    check(await supabase.from("projects").insert(plan.add.map((p) => {
      const finishedAt = p.finishedAt ?? (finish.includes(p.id) ? now : null);
      return { id: p.id, name: p.name, created_at: iso(p.createdAt), finished_at: finishedAt === null ? null : iso(finishedAt) };
    })).select("id"));
  }
  for (let i = 0; i < work.sessions.length; i += 500) {
    check(await supabase.from("sessions").upsert(work.sessions.slice(i, i + 500).map((s) => ({
      id: s.id,
      project_id: s.projectId === null ? null : plan.projectIds.get(s.projectId) ?? s.projectId,
      question_id: s.questionId,
      goal: s.goal,
      started_at: iso(s.startedAt),
      ended_at: iso(s.endedAt),
      last_ping_at: iso(s.endedAt),
      paused_seconds: s.pausedSeconds,
      outcome: s.outcome,
      output: s.output,
      end_reason: s.endReason,
    })), { onConflict: "id", ignoreDuplicates: true }).select("id"));
  }

  // The work is in. The rest is nice to have: a failure here must not make
  // the browser keep its copy and send everything again.
  try {
    check(await supabase.rpc("count_from_first_session")); // Charts can go back to the first one
    const shown = Object.entries(work.views);
    if (shown.length) {
      const seen = new Map(check(await supabase.from("question_views").select("question_id, times_shown")).map((v) => [v.question_id, v.times_shown as number]));
      check(await supabase.from("question_views").upsert(shown.map(([id, v]) => ({
        question_id: id, times_shown: (seen.get(id) ?? 0) + v.timesShown, last_shown_at: iso(v.lastShownAt),
      })), { onConflict: "user_id,question_id" }).select("question_id"));
    }
  } catch (e) {
    console.warn("Moved the work, but not all of its extras:", e);
  }
  // Sort the newest into kinds of work for the analysis, one at a time.
  void (async () => {
    for (const s of work.sessions.slice(-50)) if (s.goal || s.output) await sortWorkType(s.id);
  })();
}
