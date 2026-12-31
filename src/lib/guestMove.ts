// Signing in after working without an account: how the browser's projects
// fit into the account. Pure, so it can be tested; data.ts does the copying.
import type { Project } from "../data";

export type MovePlan = {
  projectIds: Map<string, string>; // browser project → project in the account
  add: Project[]; // projects the account doesn't have yet
  over: number; // how many projects to finish first (0 = it all fits)
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Projects with the same name become one. A project that's active here never
// joins a finished one (finished projects can't be reopened).
export function planMove(here: Project[], account: Project[], limit: number): MovePlan {
  const projectIds = new Map<string, string>();
  const add: Project[] = [];
  for (const p of here) {
    const match =
      account.find((a) => a.id === p.id) ?? // copied already, by a try that failed halfway
      account.find((a) => a.finishedAt === null && same(a.name, p.name)) ??
      (p.finishedAt !== null ? account.find((a) => same(a.name, p.name)) : undefined);
    projectIds.set(p.id, match?.id ?? p.id);
    if (!match) add.push(p);
  }
  const active = [...account, ...add].filter((p) => p.finishedAt === null).length;
  return { projectIds, add, over: Math.max(0, active - limit) };
}

// "2 projects and 1 session"
export function countWords(projects: number, sessions: number): string {
  const n = (x: number, word: string) => `${x} ${word}${x === 1 ? "" : "s"}`;
  return [projects && n(projects, "project"), sessions && n(sessions, "session")].filter(Boolean).join(" and ");
}
