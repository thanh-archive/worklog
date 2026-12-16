// Tests for reading analyze-period's progress stream (analysisProgress.ts).
import { describe, expect, it } from "vitest";
import { type ProgressEvent, checklist, parseLine, splitLines } from "./analysisProgress";

describe("splitLines", () => {
  it("keeps the unfinished line for the next chunk", () => {
    expect(splitLines('{"a":1}\n{"b":')).toEqual({ lines: ['{"a":1}'], rest: '{"b":' });
    expect(splitLines('{"b":2}\n\n')).toEqual({ lines: ['{"b":2}'], rest: "" });
    expect(splitLines("")).toEqual({ lines: [], rest: "" });
  });
});

describe("parseLine", () => {
  it("reads each kind of line", () => {
    expect(parseLine('{"step":"sessions","status":"done","detail":"17 this week, 112 in 8 weeks"}')).toEqual({
      kind: "progress", event: { step: "sessions", status: "done", detail: "17 this week, 112 in 8 weeks" },
    });
    expect(parseLine('{"step":"calendar","status":"failed","detail":"Couldn\'t read your calendar"}')).toMatchObject({ kind: "progress" });
    expect(parseLine('{"step":"writing","status":"progress","parts":3}')).toEqual({ kind: "progress", event: { step: "writing", status: "progress", parts: 3 } });
    expect(parseLine('{"result":{"headline":"A week."}}')).toEqual({ kind: "result", result: { headline: "A week." } });
    expect(parseLine('{"error":"Try again tomorrow.","status":429}')).toEqual({ kind: "error", message: "Try again tomorrow." });
  });

  it("ignores anything else", () => {
    for (const line of ["not json", "null", "[]", '{"step":"cooking","status":"done","detail":""}', '{"step":"writing","status":"progress","parts":8}',
      '{"step":"writing","status":"progress","parts":1.5}', '{"step":"sessions","status":"running","detail":"x"}', '{"result":null}']) {
      expect(parseLine(line), line).toBeNull();
    }
  });
});

describe("checklist", () => {
  const states = (events: ProgressEvent[]) => checklist(events).map((s) => `${s.state}${s.detail ? `: ${s.detail}` : ""}`);
  const sessions: ProgressEvent = { step: "sessions", status: "done", detail: "17 this week, 112 in 8 weeks" };
  const calendar: ProgressEvent = { step: "calendar", status: "done", detail: "46 events, 31 free hours" };
  const patterns: ProgressEvent = { step: "patterns", status: "done", detail: "Rhythm, timing, calendar, output" };

  it("runs one step at a time, in order", () => {
    expect(states([])).toEqual(["running", "waiting", "waiting", "waiting"]);
    expect(states([sessions])).toEqual(["done: 17 this week, 112 in 8 weeks", "running", "waiting", "waiting"]);
    expect(states([sessions, calendar, patterns])).toEqual([
      "done: 17 this week, 112 in 8 weeks", "done: 46 events, 31 free hours", "done: Rhythm, timing, calendar, output", "running: Starting",
    ]);
    expect(checklist([]).map((s) => s.name)).toEqual(["Gathering your sessions", "Reading your calendar", "Looking for patterns", "Writing your review"]);
  });

  it("counts parts written, including a start over", () => {
    const w = (parts: number): ProgressEvent => ({ step: "writing", status: "progress", parts });
    expect(states([sessions, calendar, patterns, w(1), w(2), w(3)])[3]).toBe("running: 3 of 7 parts written");
    expect(states([sessions, calendar, patterns, w(3), w(0)])[3]).toBe("running: Starting");
  });

  it("a calendar that couldn't be read is finished, with its note", () => {
    const failed: ProgressEvent = { step: "calendar", status: "failed", detail: "Couldn't read your calendar, going on without it" };
    expect(states([sessions, failed])[1]).toBe("done: Couldn't read your calendar, going on without it");
  });
});
