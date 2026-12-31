// Read the app's memory from any screen: const { sessions } = useStore();
import { createContext, useContext, useEffect, useState } from "react";
import type { Account, AppData, Outcome, Project, Session, SyncResult, SyncStatus } from "./data";
import type { SessionEdit } from "./lib/sessionEdit";
import type { RunningSession } from "./lib/timer";

// "real" = your Supabase data. "demo" = src/fakeData.ts, dev-only.
export type DataMode = "real" | "demo";

// Signing in with work from this browser that would make too many projects:
// `need` of these must be finished first.
export type Choosing = { need: number; here: Project[]; account: Project[]; hours: Map<string, number> /* project → seconds */ };
export type Moved = { projects: number; sessions: number };

export type Store = AppData & {
  guest: boolean; // nobody signed in: everything stays in this browser
  choosing: Choosing | null;
  finishAndMove: (projectIds: string[]) => Promise<void>;
  moved: Moved | null; // just copied into the account, for the note
  dismissMoved: () => void;
  mode: DataMode;
  setMode: (m: DataMode) => void;
  ready: boolean; // false while the first load is in progress
  error: string | null; // last failed read or write, shown to the user
  dismissError: () => void;
  activeProjects: AppData["projects"];
  palette: number;
  nextPalette: () => void;
  addProject: (name: string) => boolean;
  finishProject: (id: string) => void;
  markQuestionShown: (id: string) => void;
  running: RunningSession | null;
  startSession: (s: { projectId: string | null; questionId: string | null; goal: string }) => void;
  togglePause: () => void;
  stopSession: () => void;
  stopped: Session | null; // stopped, waiting on the Finish screen
  saveSession: (outcome: Outcome | null, output: string) => string | null;
  discardSession: () => void;
  lastSavedId: string | null;
  // Log: edit a finished session (returns an error message, or null), delete
  // it, and undo a delete.
  editSession: (id: string, edit: SessionEdit) => string | null;
  deleteSession: (id: string) => Session | null;
  undoDelete: (session: Session) => void;
  // Set when the database ended the open session on its own (no ping for 3
  // minutes, e.g. the laptop slept). The app then opens Finish for it.
  endedAway: string | null;
  ackEndedAway: () => void;
  account: Account | null; // null until loaded
  saveTimeZone: (timeZone: string) => Promise<void>;
  // Admin only (the server checks): sync the shared questions.
  syncNow: () => Promise<SyncResult>;
  syncStatus: () => Promise<SyncStatus>;
};

export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}

// The current time, refreshed every `ms` milliseconds.
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// Name to show for a session: its project, or "Explore".
export function useSessionName() {
  const { projects } = useStore();
  return (s: { projectId: string | null }) => projects.find((p) => p.id === s.projectId)?.name ?? "Explore";
}
