// "Surprise me" rules from SPEC.md:
// - pick from live (not archived) questions
// - skip anything shown in the last 24 hours
// - weights: never shown = 3, shown before = 1
import type { Question } from "../fakeData";

const DAY_MS = 24 * 60 * 60 * 1000;

export function pickQuestion(questions: Question[], now: number, random = Math.random): Question | null {
  const live = questions.filter((q) => q.archivedAt === null);
  let pool = live.filter((q) => q.lastShownAt === null || now - q.lastShownAt >= DAY_MS);
  if (pool.length === 0) pool = live; // everything was shown today: allow repeats
  if (pool.length === 0) return null;

  const weight = (q: Question) => (q.timesShown === 0 ? 3 : 1);
  let r = random() * pool.reduce((sum, q) => sum + weight(q), 0);
  for (const q of pool) {
    r -= weight(q);
    if (r < 0) return q;
  }
  return pool[pool.length - 1];
}
