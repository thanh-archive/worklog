// The app's data while it's open. In real mode it comes from Supabase
// through src/data.ts; in demo mode (dev switch, npm run dev only) from
// src/fakeData.ts, kept in memory and reset on refresh.
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as db from "./data";
import { loadData, MAX_ACTIVE_PROJECTS, PALETTE_COUNT, type Account, type AppData, type Session } from "./data";
import { applyEdit, checkTimes, withSession, withoutSession } from "./lib/sessionEdit";
import { browserTimeZone, setTimeZone } from "./lib/stats";
import { elapsedSeconds, pause, resume, type RunningSession } from "./lib/timer";
import { useAuth } from "./useAuth";
import { StoreContext, type DataMode, type Store } from "./useStore";

const EMPTY: AppData = { projects: [], sessions: [], questions: [] };

// Demo data is only bundled into `npm run dev`; real builds leave it out.
const loadDemo: () => Promise<AppData> = import.meta.env.DEV
  ? () => import("./fakeData").then((m) => m.fullData())
  : async () => EMPTY;

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [mode, setModeState] = useState<DataMode>("real");
  const [data, setData] = useState<AppData>(EMPTY);
  const [loadedFor, setLoadedFor] = useState<string | null>(null); // "<mode>:<user id>" once loaded
  const [error, setError] = useState<string | null>(null);
  const [palette, setPalette] = useState(0);
  const [running, setRunning] = useState<RunningSession | null>(null);
  const [stopped, setStopped] = useState<Session | null>(null);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);
  const [endedAway, setEndedAway] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);

  const key = user ? `${mode}:${user.id}` : null;
  const [reloads, setReloads] = useState(0);

  // Real mode: send a write to Supabase. Writes go one after another, in the
  // order they happened (start before pause before stop). If one fails, show
  // the error and reload, so the screen matches what's really saved.
  const writes = useRef<Promise<void>>(Promise.resolve());
  function persist(write: () => Promise<unknown>) {
    if (mode !== "real") return;
    writes.current = writes.current
      .then(write)
      .then(() => undefined)
      .catch((e: Error) => {
        setError(`Couldn’t save: ${e.message}`);
        setReloads((n) => n + 1);
      });
  }

  // The database says this session already ended (no ping for 3 hours,
  // or ended in another tab). Take its saved times and open Finish for it,
  // so an outcome and output can still be added.
  async function sessionEndedElsewhere(id: string) {
    const found = await db.getSession(id);
    setRunning((r) => (r?.id === id ? null : r));
    if (found && !found.open) {
      setStopped(found.session);
      setEndedAway(id);
    } else if (!found) {
      setStopped((s) => (s?.id === id ? null : s)); // discarded elsewhere
    }
  }

  // Heartbeat (real mode, while a session is open, running or paused):
  // - ping every 60 seconds, and right away when the tab comes back into view
  // - as the tab closes, ask the database to end the session (best effort)
  // Pings wait for the writes queued so far (the session's insert), so the
  // first one can't beat it. They don't join the queue themselves: a slow
  // or stuck save must not hold up the heartbeat.
  // A hidden tab may be suspended by the browser (Safari: after 8 minutes)
  // and stop pinging; the database allows 3 hours of silence, and the ping
  // on coming back into view carries the session on.
  const runningId = mode === "real" ? (running?.id ?? null) : null;
  useEffect(() => {
    if (!runningId) return;
    const saved = writes.current;
    const ping = () => {
      void saved.then(async () => {
        try {
          if (!(await db.pingSession(runningId))) await sessionEndedElsewhere(runningId);
        } catch (e) {
          // Offline or a hiccup: try again at the next ping.
          console.warn("Heartbeat ping failed:", e);
        }
      });
    };
    const onVisible = () => document.visibilityState === "visible" && ping();
    const onClose = () => db.endSessionOnClose(runningId);
    const timer = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onClose);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onClose);
    };
    // sessionEndedElsewhere only uses state setters and stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningId]);

  // Load whenever the signed-in person or the mode changes (or after a failed save).
  useEffect(() => {
    if (!key) return;
    let current = true;
    (mode === "demo"
      ? loadDemo().then((d) => ({
          ...d, running: null,
          // Demo account: made when its first session started.
          account: { userId: "demo", timeZone: browserTimeZone(), createdAt: Math.min(Date.now(), ...d.sessions.map((s) => s.startedAt)) } as Account,
        }))
      : loadData())
      .then((loaded) => {
        if (!current) return;
        setTimeZone(loaded.account.timeZone); // SPEC.md: days start at midnight in this zone
        setData({ projects: loaded.projects, sessions: loaded.sessions, questions: loaded.questions });
        setAccount(loaded.account);
        setRunning(loaded.running); // a timer still going comes back
        setLoadedFor(key);
      })
      .catch((e: Error) => {
        if (!current) return;
        setError(`Couldn’t load your data: ${e.message}`);
        setLoadedFor(key); // show the app anyway, with the error on top
      });
    return () => {
      current = false;
    };
  }, [key, mode, reloads]);

  const activeProjects = data.projects.filter((p) => p.finishedAt === null);

  const store: Store = {
    ...data,
    mode,
    // Dev switch: start over with the chosen data.
    setMode: (m) => {
      setModeState(m);
      setData(EMPTY);
      setLoadedFor(null);
      setError(null);
      setEndedAway(null);
      setAccount(null);
      setRunning(null);
      setStopped(null);
      setLastSavedId(null);
    },
    ready: key !== null && loadedFor === key,
    error,
    dismissError: () => setError(null),
    activeProjects,
    palette,
    nextPalette: () => setPalette((p) => (p + 1) % PALETTE_COUNT),

    addProject: (name) => {
      const clean = name.trim().slice(0, 60);
      if (!clean || activeProjects.length >= MAX_ACTIVE_PROJECTS) return false;
      const project = { id: crypto.randomUUID(), name: clean, createdAt: Date.now(), finishedAt: null };
      setData((d) => ({ ...d, projects: [project, ...d.projects] }));
      persist(() => db.createProject(project));
      return true;
    },
    // ✓ marks a project finished. There's no way back (SPEC.md: no reopen).
    finishProject: (id) => {
      const at = Date.now();
      setData((d) => ({ ...d, projects: d.projects.map((p) => (p.id === id && p.finishedAt === null ? { ...p, finishedAt: at } : p)) }));
      persist(() => db.finishProject(id, at));
    },
    markQuestionShown: (id) => {
      setData((d) => ({
        ...d,
        questions: d.questions.map((q) => (q.id === id ? { ...q, timesShown: q.timesShown + 1, lastShownAt: Date.now() } : q)),
      }));
      persist(() => db.markQuestionShown(id));
    },

    running,
    startSession: ({ projectId, questionId, goal }) => {
      const s = { id: crypto.randomUUID(), projectId, questionId, goal: goal.trim(), startedAt: Date.now(), pausedAt: null, pausedMs: 0 };
      setRunning(s);
      persist(() => db.startSession(s));
    },
    togglePause: () => {
      if (!running) return;
      const now = Date.now();
      const s = running.pausedAt !== null ? resume(running, now) : pause(running, now);
      setRunning(s);
      persist(async () => {
        if (!(await db.savePause(s))) await sessionEndedElsewhere(s.id);
      });
    },
    stopSession: () => {
      if (!running) return;
      const now = Date.now();
      const s = resume(running, now); // a pause still going counts as paused time
      const worked = elapsedSeconds(s, now);
      const session: Session = {
        id: s.id,
        projectId: s.projectId,
        questionId: s.questionId,
        goal: s.goal || null,
        startedAt: s.startedAt,
        endedAt: now,
        pausedSeconds: Math.round((now - s.startedAt) / 1000) - worked,
        outcome: null,
        output: null,
        endReason: "stopped",
      };
      setStopped(session);
      setRunning(null);
      persist(async () => {
        if (!(await db.stopSession(session))) await sessionEndedElsewhere(session.id);
      });
    },

    stopped,
    saveSession: (outcome, output) => {
      if (!stopped) return null;
      const session = { ...stopped, outcome, output: output.trim() || null };
      setData((d) => ({ ...d, sessions: [...d.sessions, session] }));
      persist(() => db.saveOutcome(session.id, session.outcome, session.output));
      setLastSavedId(session.id);
      setStopped(null);
      return session.id;
    },
    discardSession: () => {
      if (stopped) {
        const id = stopped.id;
        persist(() => db.deleteSession(id));
      }
      setStopped(null);
      setLastSavedId(null);
    },
    lastSavedId,

    editSession: (id, edit) => {
      const session = data.sessions.find((x) => x.id === id);
      if (!session) return "That session can’t be edited.";
      const problem = checkTimes(edit.startedAt, edit.endedAt, Date.now());
      if (problem) return problem;
      const next = applyEdit(session, edit);
      setData((d) => ({ ...d, sessions: withSession(d.sessions, next) }));
      persist(() => db.updateSession(next));
      return null;
    },
    deleteSession: (id) => {
      const session = data.sessions.find((x) => x.id === id);
      if (!session) return null;
      setData((d) => ({ ...d, sessions: withoutSession(d.sessions, id) }));
      persist(() => db.setSessionDeleted(id, true));
      return session;
    },
    undoDelete: (session) => {
      setData((d) => ({ ...d, sessions: withSession(d.sessions, session) }));
      persist(() => db.setSessionDeleted(session.id, false));
    },

    endedAway,
    ackEndedAway: () => setEndedAway(null),

    account,
    // These wait for the server and throw a readable message if it fails;
    // Settings shows it next to the control.
    saveTimeZone: async (timeZone) => {
      if (!account) return;
      if (mode === "real") await db.saveTimeZone(account.userId, timeZone);
      setTimeZone(timeZone); // every day, date and streak now uses it
      setAccount({ ...account, timeZone });
    },
    syncNow: async () => {
      if (mode !== "real") return { status: "no_change" };
      const result = await db.syncNow();
      setReloads((n) => n + 1); // new questions show up
      return result;
    },
    syncStatus: db.syncStatus, // the same function every time, so screens can fetch once
  };

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
