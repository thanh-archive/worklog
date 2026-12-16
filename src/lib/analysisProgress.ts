// The Analyze checklist: reading analyze-period's stream (one JSON object
// per line) and turning its progress events into the four steps on screen.
// Pure, tested in analysisProgress.test.ts. Nothing here runs on a timer:
// every change on screen is an event from the server.

export type StepName = "sessions" | "calendar" | "patterns";
export type ProgressEvent =
  | { step: StepName; status: "done" | "failed"; detail: string }
  | { step: "writing"; status: "progress"; parts: number };

// One line of the stream: progress, the final result, or an error.
export type StreamLine<R> =
  | { kind: "progress"; event: ProgressEvent }
  | { kind: "result"; result: R }
  | { kind: "error"; message: string };

export const PART_COUNT = 7;
const STEPS = ["sessions", "calendar", "patterns"] as const;

// Splits the text received so far into whole lines, keeping the unfinished
// last one for the next chunk.
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts.map((l) => l.trim()).filter(Boolean), rest };
}

// One line, checked. Anything unexpected is null (ignored).
export function parseLine<R>(line: string): StreamLine<R> | null {
  let x: unknown;
  try {
    x = JSON.parse(line);
  } catch {
    return null;
  }
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if ("result" in o && o.result && typeof o.result === "object") return { kind: "result", result: o.result as R };
  if (typeof o.error === "string") return { kind: "error", message: o.error };
  if ((STEPS as readonly unknown[]).includes(o.step) && (o.status === "done" || o.status === "failed") && typeof o.detail === "string") {
    return { kind: "progress", event: { step: o.step as StepName, status: o.status, detail: o.detail } };
  }
  if (o.step === "writing" && o.status === "progress" && Number.isInteger(o.parts) && (o.parts as number) >= 0 && (o.parts as number) <= PART_COUNT) {
    return { kind: "progress", event: { step: "writing", status: "progress", parts: o.parts as number } };
  }
  return null;
}

export type StepView = {
  name: string;
  state: "waiting" | "running" | "done";
  detail: string;
};

const NAMES: Record<StepName | "writing", string> = {
  sessions: "Gathering your sessions",
  calendar: "Reading your calendar",
  patterns: "Looking for patterns",
  writing: "Writing your review",
};

// The checklist after these events. The step after the last finished one
// is running; the rest wait. Writing runs once patterns are found and shows
// how many parts are written.
export function checklist(events: ProgressEvent[]): StepView[] {
  const finished = new Map<StepName, string>();
  let parts: number | null = null;
  for (const e of events) {
    if (e.step === "writing") parts = e.parts;
    else finished.set(e.step, e.detail);
  }
  const views: StepView[] = [];
  let running = false; // one step at a time
  for (const step of STEPS) {
    // Patterns never shows a detail (older servers sent a list of kinds).
    if (finished.has(step)) views.push({ name: NAMES[step], state: "done", detail: step === "patterns" ? "" : finished.get(step)! });
    else {
      views.push({ name: NAMES[step], state: running ? "waiting" : "running", detail: "" });
      running = true;
    }
  }
  views.push({
    name: NAMES.writing,
    state: running ? "waiting" : "running",
    detail: running ? "" : parts ? `${parts} of ${PART_COUNT} parts written` : "Starting",
  });
  return views;
}
