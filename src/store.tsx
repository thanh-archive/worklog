// The app's memory while it's open. It starts from src/fakeData.ts and keeps
// changes (new projects, saved sessions) until you refresh. Nothing is saved.
import { useState, type ReactNode } from "react";
import { emptyData, fullData, MAX_ACTIVE_PROJECTS, PALETTE_COUNT, type AppData, type Session } from "./fakeData";
import { elapsedSeconds, pause, resume, type RunningSession } from "./lib/timer";
import { StoreContext, type DataMode, type Store } from "./useStore";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<DataMode>("full");
  const [data, setData] = useState<AppData>(fullData);
  const [palette, setPalette] = useState(0);
  const [running, setRunning] = useState<RunningSession | null>(null);
  const [stopped, setStopped] = useState<Session | null>(null);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);

  const activeProjects = data.projects.filter((p) => p.finishedAt === null);

  const store: Store = {
    ...data,
    mode,
    // Dev switch: start over with the chosen data set.
    setMode: (m) => {
      setModeState(m);
      setData(m === "full" ? fullData() : emptyData());
      setRunning(null);
      setStopped(null);
      setLastSavedId(null);
    },
    activeProjects,
    palette,
    nextPalette: () => setPalette((p) => (p + 1) % PALETTE_COUNT),

    addProject: (name) => {
      const clean = name.trim().slice(0, 60);
      if (!clean || activeProjects.length >= MAX_ACTIVE_PROJECTS) return false;
      const project = { id: `p${Date.now()}`, name: clean, createdAt: Date.now(), finishedAt: null };
      setData((d) => ({ ...d, projects: [project, ...d.projects] }));
      return true;
    },
    finishProject: (id) =>
      setData((d) => ({ ...d, projects: d.projects.map((p) => (p.id === id ? { ...p, finishedAt: Date.now() } : p)) })),
    markQuestionShown: (id) =>
      setData((d) => ({
        ...d,
        questions: d.questions.map((q) => (q.id === id ? { ...q, timesShown: q.timesShown + 1, lastShownAt: Date.now() } : q)),
      })),

    running,
    startSession: ({ projectId, questionId, goal }) =>
      setRunning({ projectId, questionId, goal: goal.trim(), startedAt: Date.now(), pausedAt: null, pausedMs: 0 }),
    togglePause: () => setRunning((s) => s && (s.pausedAt !== null ? resume(s, Date.now()) : pause(s, Date.now()))),
    stopSession: () => {
      if (!running) return;
      const now = Date.now();
      const s = resume(running, now); // a pause still going counts as paused time
      const worked = elapsedSeconds(s, now);
      setStopped({
        id: `s${now}`,
        projectId: s.projectId,
        questionId: s.questionId,
        goal: s.goal || null,
        startedAt: s.startedAt,
        endedAt: now,
        pausedSeconds: Math.round((now - s.startedAt) / 1000) - worked,
        outcome: null,
        output: null,
        endReason: "stopped",
      });
      setRunning(null);
    },

    stopped,
    saveSession: (outcome, output) => {
      if (!stopped) return null;
      const session = { ...stopped, outcome, output: output.trim() || null };
      setData((d) => ({ ...d, sessions: [...d.sessions, session] }));
      setLastSavedId(session.id);
      setStopped(null);
      return session.id;
    },
    discardSession: () => {
      setStopped(null);
      setLastSavedId(null);
    },
    lastSavedId,
  };

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

