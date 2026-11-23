// Log edits and deletes (src/lib/sessionEdit.ts), and the time fields.
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../data";
import { applyEdit, checkTimes, withSession, withoutSession, type SessionEdit } from "./sessionEdit";
import { addDays, currentStreak, fromLocalInput, setTimeZone, startOfDay, toLocalInput, totalSeconds } from "./stats";

const MIN = 60_000;
let NOW: number;
beforeEach(() => {
  setTimeZone("America/New_York");
  NOW = startOfDay(Date.UTC(2026, 6, 15, 16)) + 12 * 60 * MIN; // Wed Jul 15, noon New York
});
const at = (daysAgo: number, hour: number, minute = 0) => addDays(startOfDay(NOW), -daysAgo) + (hour * 60 + minute) * MIN;

const session = (over: Partial<Session> = {}): Session => ({
  id: "s1", projectId: "p1", questionId: null, goal: "Draft", startedAt: at(0, 9), endedAt: at(0, 10),
  pausedSeconds: 600, outcome: "hit", output: "Done", endReason: "stopped", ...over,
});
const edit = (s: Session, over: Partial<SessionEdit> = {}): SessionEdit => ({
  goal: s.goal, output: s.output, outcome: s.outcome, projectId: s.projectId,
  startedAt: s.startedAt, endedAt: s.endedAt, ...over,
});

describe("time rules", () => {
  it("end must be after start", () => {
    expect(checkTimes(at(0, 9), at(0, 9), NOW)).toBe("End must be after start.");
    expect(checkTimes(at(0, 9), at(0, 8), NOW)).toBe("End must be after start.");
  });

  it("end can't be in the future (a minute's leeway for clock differences)", () => {
    expect(checkTimes(at(0, 9), NOW + 5 * MIN, NOW)).toBe("End can’t be in the future.");
    expect(checkTimes(at(0, 9), NOW + 30_000, NOW)).toBeNull();
  });

  it("good times pass", () => {
    expect(checkTimes(at(1, 9), at(1, 11), NOW)).toBeNull();
  });

  it("missing times are caught", () => {
    expect(checkTimes(NaN, at(0, 10), NOW)).toBe("Enter a start and an end time.");
  });
});

describe("paused time", () => {
  it("changing start resets paused time to 0", () => {
    const s = session();
    expect(applyEdit(s, edit(s, { startedAt: at(0, 8, 30) })).pausedSeconds).toBe(0);
  });

  it("changing end resets paused time to 0", () => {
    const s = session();
    expect(applyEdit(s, edit(s, { endedAt: at(0, 10, 30) })).pausedSeconds).toBe(0);
  });

  it("changing only goal, outcome or output keeps paused time", () => {
    const s = session();
    const next = applyEdit(s, edit(s, { goal: "  Better goal ", outcome: "partly", output: "" }));
    expect(next).toMatchObject({ pausedSeconds: 600, goal: "Better goal", outcome: "partly", output: null });
  });
});

describe("project", () => {
  it("moving an Explore session to a project drops its question", () => {
    const s = session({ projectId: null, questionId: "q1" });
    expect(applyEdit(s, edit(s, { projectId: "p2" }))).toMatchObject({ projectId: "p2", questionId: null });
  });

  it("an Explore session that stays Explore keeps its question", () => {
    const s = session({ projectId: null, questionId: "q1" });
    expect(applyEdit(s, edit(s))).toMatchObject({ projectId: null, questionId: "q1" });
  });
});

describe("delete and Undo", () => {
  // A 3-day streak: 45 minutes on each of the last three days.
  const history = (): Session[] => [2, 1, 0].map((d) => session({ id: `d${d}`, startedAt: at(d, 8), endedAt: at(d, 8, 45), pausedSeconds: 0 }));

  it("a deleted session drops out of hours and the streak", () => {
    const all = history();
    expect(totalSeconds(all)).toBe(3 * 45 * 60);
    expect(currentStreak(all, NOW)).toBe(3);
    const left = withoutSession(all, "d1"); // yesterday
    expect(totalSeconds(left)).toBe(2 * 45 * 60);
    expect(currentStreak(left, NOW)).toBe(1);
  });

  it("Undo restores it: same hours, same streak, same order", () => {
    const all = history();
    const deleted = all[1];
    const restored = withSession(withoutSession(all, deleted.id), deleted);
    expect(restored.map((s) => s.id)).toEqual(all.map((s) => s.id));
    expect(totalSeconds(restored)).toBe(totalSeconds(all));
    expect(currentStreak(restored, NOW)).toBe(3);
  });
});

describe("time fields use your time zone", () => {
  it("shows and reads times in New York, not the computer's zone", () => {
    const t = Date.UTC(2026, 10, 22, 19, 30); // 2:30 PM in New York
    expect(toLocalInput(t)).toBe("2026-11-22T14:30");
    expect(fromLocalInput("2026-11-22T14:30")).toBe(t);
  });

  it("works on a daylight-saving day", () => {
    const t = Date.UTC(2026, 2, 8, 15, 0); // March 8, 2026: 11:00 AM EDT
    expect(toLocalInput(t)).toBe("2026-03-08T11:00");
    expect(fromLocalInput(toLocalInput(t))).toBe(t);
  });

  it("rejects text that isn't a time", () => {
    expect(fromLocalInput("")).toBeNull();
  });
});
