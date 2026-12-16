// How many of the review's 7 parts Claude has finished writing so far:
// headline, summary, made, three patterns, try. Read from the reply's text
// as it streams in, with a partial-JSON parser that leaves out any string
// that isn't closed yet, so a part counts only once it's whole.
import { Allow, parse } from "partial-json";

export const PART_COUNT = 7;

const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

export function countParts(textSoFar: string): number {
  let x: unknown;
  try {
    x = parse(textSoFar, Allow.ALL & ~Allow.STR);
  } catch {
    return 0; // not JSON at all (yet)
  }
  if (!x || typeof x !== "object" || Array.isArray(x)) return 0;
  const r = x as Record<string, unknown>;
  let n = ["headline", "summary", "made", "try"].filter((k) => filled(r[k])).length;
  if (Array.isArray(r.patterns)) {
    n += Math.min(3, r.patterns.filter((p) => p && typeof p === "object" && filled(p.title) && filled(p.body)).length);
  }
  return n;
}

// Calls `report` each time the count changes as text arrives.
export function partCounter(report: (parts: number) => void) {
  let last = 0;
  return (textSoFar: string) => {
    const n = countParts(textSoFar);
    if (n !== last) {
      last = n;
      report(n);
    }
  };
}
