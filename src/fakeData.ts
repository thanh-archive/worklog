// ALL fake data lives in this file. Every screen gets its data from here
// (through src/store.tsx). Later, this file gets swapped for the real database.
//
// Shapes follow SPEC.md's data model. Times are milliseconds (Date.now() style).
// Streaks, hours and totals are NOT stored here: SPEC.md says they're always
// calculated from sessions (see src/lib/stats.ts). The day-by-day history
// below is what creates the sessions, and so the streak.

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
  endReason: "stopped" | "tab_closed";
};

export type SyncRun = {
  finishedAt: number;
  status: "ok" | "no_change" | "stopped_big_change" | "failed";
  added: number;
  updated: number;
  archived: number;
};

export type AppData = {
  projects: Project[];
  sessions: Session[];
  questions: Question[];
  lastSync: SyncRun | null;
};

// ---------------------------------------------------------------- helpers

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// A day at a given clock time, `daysAgo` days before today.
function at(daysAgo: number, hour: number, minute: number): number {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

// Same "random" numbers every time, so the fake data doesn't change on reload.
function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- projects

const projects: Project[] = [
  { id: "p1", name: "Thesis — Chapter 3", createdAt: at(200, 9, 0), finishedAt: null },
  { id: "p2", name: "Japanese N3 prep", createdAt: at(200, 9, 0), finishedAt: null },
  { id: "p3", name: "Portfolio redesign", createdAt: at(150, 9, 0), finishedAt: null },
  { id: "p4", name: "Rust async runtime", createdAt: at(120, 9, 0), finishedAt: null },
  { id: "p5", name: "Ledger side project", createdAt: at(100, 9, 0), finishedAt: null },
  { id: "p6", name: "Distributed systems reading", createdAt: at(90, 9, 0), finishedAt: null },
  { id: "p7", name: "Grant application", createdAt: at(60, 9, 0), finishedAt: null },
  // Finished: gone from Home, still in the Log.
  { id: "p8", name: "Literature review", createdAt: at(200, 9, 0), finishedAt: at(70, 18, 0) },
];

// ---------------------------------------------------------------- questions
// Wording from design/Surprise.html. "topic" is the heading it sits under.

const questions: Question[] = [
  { id: "q1", text: "How Postgres stores a row on disk", topic: "Article", timesShown: 1, lastShownAt: at(5, 14, 0), archivedAt: null },
  { id: "q2", text: "Why do transformers need positional encoding?", topic: "Topic", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q3", text: "The economics of cross-border payments", topic: "Article", timesShown: 2, lastShownAt: at(12, 10, 0), archivedAt: null },
  { id: "q4", text: "Learn the basics of Docker", topic: "Topic", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q5", text: "A field guide to CRDTs", topic: "Article", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q6", text: "What does a venture fund's carry actually pay?", topic: "Topic", timesShown: 1, lastShownAt: at(20, 9, 0), archivedAt: null },
  { id: "q7", text: "How index funds rebalance", topic: "Article", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q8", text: "How does a bond's price move with rates?", topic: "Topic", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q9", text: "The history of the shipping container", topic: "Article", timesShown: 3, lastShownAt: at(30, 9, 0), archivedAt: null },
  { id: "q10", text: "How do vaccines train the immune system?", topic: "Topic", timesShown: 0, lastShownAt: null, archivedAt: null },
  { id: "q11", text: "Old reading list item", topic: "Article", timesShown: 4, lastShownAt: at(60, 9, 0), archivedAt: at(40, 9, 0) },
];

// ---------------------------------------------------------------- sessions

// The last three days, word for word from design/Log.html.
// [daysAgo, start h, start m, minutes, projectId, questionId, goal, outcome, output]
type Row = [number, number, number, number, string | null, string | null, string, Outcome, string];
const recent: Row[] = [
  [0, 9, 12, 85, "p1", null, "Draft section 3.2 — the methods paragraph", "partly", "Wrote 640 words of 3.2. The methods paragraph is done. The sampling argument still needs a source."],
  [0, 11, 5, 45, "p2", null, "Finish grammar unit 7", "hit", "Unit 7 done. Added 32 cards to Anki."],
  [0, 14, 20, 32, null, "q1", "How Postgres stores a row on disk", "hit", "Rows live in 8 kB pages. Each row has a header that says which transactions can see it. Wrote a one-page summary."],
  [1, 8, 40, 50, "p3", null, "Pick the case study for the hero section", "hit", "Chose the checkout redesign. Wrote the first two lines of hero copy."],
  [1, 16, 10, 90, "p1", null, "Outline chapter 3", "hit", "Full outline with 5 sections. Section 3.2 is the weakest."],
  [2, 10, 0, 25, "p4", null, "Read the chapter on executors", "missed", "Got through a third of it. Stopped for a call."],
  [2, 19, 30, 75, "p2", null, "Mock test, listening section", "partly", "Scored 21 of 30. Weak on fast casual speech."],
];

// Goals and outputs for the older, generated sessions.
const GOALS: Record<string, [string, string][]> = {
  p1: [["Edit section 2.4", "Cut 300 words. The argument reads cleaner."], ["Find sources for the sampling argument", "Found two papers. One is a strong fit."], ["Rewrite the chapter intro", "New intro drafted. Still too long."]],
  p2: [["Kanji set 12", "Learned 20 new kanji. Reviewed 80 cards."], ["Reading practice", "Read two graded stories."], ["Listening drills", "Did three drills. Getting faster."]],
  p3: [["Sketch the new home page", "Three layout sketches. Picked the second."], ["Write the about page", "First draft done."]],
  p4: [["Build a toy executor", "It runs futures in a loop. No wakers yet."], ["Read about pinning", "Finally understand Pin. Wrote notes."]],
  p5: [["Set up the database schema", "Tables for accounts and entries."], ["Import CSV transactions", "Import works for one bank."]],
  p6: [["Read the Raft paper", "Read sections 1 to 5."], ["Notes on consistent hashing", "One page of notes."]],
  p7: [["Draft the budget section", "Budget table done."], ["Write the project summary", "Summary is under the word limit."]],
  p8: [["Summarize five papers", "Five summaries written."], ["Build the literature table", "Table has 30 rows."]],
};
const OUTCOMES: Outcome[] = ["hit", "hit", "hit", "partly", "partly", "missed"];

function buildSessions(): Session[] {
  const rand = seededRandom(42);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const out: Session[] = [];
  let n = 0;

  const add = (daysAgo: number, h: number, m: number, minutes: number, projectId: string | null, questionId: string | null, goal: string, outcome: Outcome, output: string) => {
    const startedAt = at(daysAgo, h, m);
    const endedAt = startedAt + minutes * MIN + Math.floor(rand() * 59) * 1000;
    if (endedAt > Date.now()) return; // don't show sessions later than "now"
    out.push({ id: `s${++n}`, projectId, questionId, goal, startedAt, endedAt, pausedSeconds: 0, outcome, output, endReason: "stopped" });
  };

  // Older days: about 26 weeks back, up to 3 days ago.
  for (let daysAgo = 182; daysAgo >= 3; daysAgo--) {
    const date = new Date(at(daysAgo, 12, 0));
    const inStreak = daysAgo <= 11; // last 11 days + today = 12-day streak
    const breakDay = daysAgo === 12 || daysAgo === 63 || daysAgo === 80; // ends runs
    const septemberRun = date.getMonth() === 8 && date.getDate() >= 1 && date.getDate() <= 18;
    const active = !breakDay && (inStreak || septemberRun || rand() < 0.62);
    if (!active) continue;

    const count = 1 + Math.floor(rand() * 3);
    let hour = 8 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i++) {
      const pool = projects.filter((p) => p.createdAt <= date.getTime() && (!p.finishedAt || p.finishedAt >= date.getTime()));
      const project = pick(pool);
      const minutes = i === 0 ? 35 + Math.floor(rand() * 80) : 20 + Math.floor(rand() * 70);
      if (rand() < 0.12) {
        const q = pick(questions);
        add(daysAgo, hour, Math.floor(rand() * 50), minutes, null, q.id, q.text, pick(OUTCOMES), "Read it and wrote a short summary.");
      } else {
        const [goal, output] = pick(GOALS[project.id]);
        add(daysAgo, hour, Math.floor(rand() * 50), minutes, project.id, null, goal, pick(OUTCOMES), output);
      }
      hour += 2 + Math.floor(rand() * 4);
      if (hour > 21) break;
    }
  }

  for (const r of recent) add(...r);
  return out.sort((a, b) => a.startedAt - b.startedAt);
}

// ---------------------------------------------------------------- the two data sets

// "Has data": a regular user, about six months in.
export function fullData(): AppData {
  return {
    projects: projects.map((p) => ({ ...p })),
    sessions: buildSessions(),
    questions: questions.map((q) => ({ ...q })),
    lastSync: { finishedAt: Date.now() - 2 * MIN, status: "ok", added: 2, updated: 1, archived: 0 },
  };
}

// "Empty": a brand-new user. Home shows First-Day.
export function emptyData(): AppData {
  return { projects: [], sessions: [], questions: [], lastSync: null };
}

export const MAX_ACTIVE_PROJECTS = 10;
export const PALETTE_COUNT = 10;
export { DAY };
