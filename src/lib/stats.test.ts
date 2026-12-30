// Tests for SPEC.md §3 "Time and days" and "Streak".
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../data";
import { addDays, currentStreak, dayKey, formatHours, secondsByDay, sessionSeconds, sessionsOnDay, setTimeZone, startOfDay } from "./stats";

const MIN = 60_000;

// Every test runs in one fixed time zone at one fixed moment, so results don't
// depend on the computer running them. Mid-July: no daylight-saving change nearby.
const ZONE = "America/New_York";
let NOW: number;

beforeEach(() => {
  setTimeZone(ZONE);
  NOW = startOfDay(Date.UTC(2026, 6, 15, 16)) + 12 * 60 * MIN; // Wed Jul 15, 12:00 noon in New York
});

// Midnight `daysAgo` days before today, plus a clock time.
function at(daysAgo: number, hour: number, minute = 0): number {
  return addDays(startOfDay(NOW), -daysAgo) + (hour * 60 + minute) * MIN;
}

// A finished session that starts at `start` and runs `minutes` of wall-clock time.
function session(start: number, minutes: number, pausedMinutes = 0): Session {
  return {
    id: `s${start}-${minutes}`,
    projectId: "p1",
    questionId: null,
    goal: null,
    startedAt: start,
    endedAt: start + minutes * MIN,
    pausedSeconds: pausedMinutes * 60,
    outcome: null,
    output: null,
    endReason: "stopped",
  };
}

describe("a day counts toward the streak only with a session of 30+ minutes", () => {
  it("counts a day with one 30-minute session", () => {
    expect(currentStreak([session(at(1, 9), 30)], NOW)).toBe(1);
  });

  it("doesn't count a day whose longest session is 29 minutes", () => {
    expect(currentStreak([session(at(1, 9), 29)], NOW)).toBe(0);
  });

  it("doesn't add short sessions together: two 20-minute sessions don't count", () => {
    expect(currentStreak([session(at(1, 9), 20), session(at(1, 14), 20)], NOW)).toBe(0);
  });

  it("a day with no sessions breaks the streak", () => {
    const sessions = [session(at(1, 9), 45), session(at(3, 9), 45)]; // nothing 2 days ago
    expect(currentStreak(sessions, NOW)).toBe(1);
  });
});

describe("paused time is excluded", () => {
  it("session length = ended − started − paused", () => {
    expect(sessionSeconds(session(at(1, 9), 50, 15))).toBe(35 * 60);
  });

  it("40 minutes with 15 paused is 25 minutes, so the day doesn't count", () => {
    expect(currentStreak([session(at(1, 9), 40, 15)], NOW)).toBe(0);
  });

  it("45 minutes with 15 paused is exactly 30, so the day counts", () => {
    expect(currentStreak([session(at(1, 9), 45, 15)], NOW)).toBe(1);
  });

  it("day totals leave out paused time", () => {
    expect(secondsByDay([session(at(1, 9), 60, 20)]).get(dayKey(at(1, 0)))).toBe(40 * 60);
  });
});

describe("a session crossing midnight counts on its start day", () => {
  const crossing = () => session(at(2, 23, 30), 60); // 11:30 PM two days ago → 12:30 AM yesterday

  it("all of its time goes to the start day", () => {
    const byDay = secondsByDay([crossing()]);
    expect(byDay.get(dayKey(at(2, 0)))).toBe(60 * 60);
    expect(byDay.has(dayKey(at(1, 0)))).toBe(false);
  });

  it("it's listed on the start day only", () => {
    expect(sessionsOnDay([crossing()], startOfDay(at(2, 0)))).toHaveLength(1);
    expect(sessionsOnDay([crossing()], startOfDay(at(1, 0)))).toHaveLength(0);
  });

  it("it makes the start day count toward the streak, not the next day", () => {
    // Start day (2 days ago) counts; yesterday has nothing else, so the streak
    // counting back from yesterday finds no day: 0.
    expect(currentStreak([crossing()], NOW)).toBe(0);
    // Add a real session yesterday: yesterday + the start day = 2.
    expect(currentStreak([crossing(), session(at(1, 10), 30)], NOW)).toBe(2);
  });
});

describe("the streak counts back from yesterday if today isn't done yet", () => {
  const history = () => [session(at(1, 9), 30), session(at(2, 9), 30), session(at(3, 9), 30)];

  it("nothing today yet: the streak stays at 3, not 0", () => {
    expect(currentStreak(history(), NOW)).toBe(3);
  });

  it("a short session today doesn't count yet, and doesn't drop the streak", () => {
    expect(currentStreak([...history(), session(at(0, 8), 10)], NOW)).toBe(3);
  });

  it("once today has 30+ minutes, today counts too", () => {
    expect(currentStreak([...history(), session(at(0, 8), 30)], NOW)).toBe(4);
  });

  it("if yesterday doesn't count either, the streak is 0", () => {
    expect(currentStreak([session(at(2, 9), 30), session(at(3, 9), 30)], NOW)).toBe(0);
  });
});

describe("days follow the user's time zone (SPEC.md: a day starts at midnight in time_zone)", () => {
  it("the same moment is a different day in New York and Tokyo", () => {
    const lateEvening = at(1, 23); // 11 PM yesterday in New York = afternoon today in Tokyo
    setTimeZone("America/New_York");
    const ny = dayKey(lateEvening);
    setTimeZone("Asia/Tokyo");
    expect(dayKey(lateEvening)).not.toBe(ny);
  });
});

describe("showing hours", () => {
  it("under an hour is shown in minutes, matching Saved's “12m today”", () => {
    expect([0, 59, 60, 774, 3599].map(formatHours)).toEqual(["0h", "<1m", "1m", "12m", "59m"]);
  });
  it("an hour or more is shown in hours", () => {
    expect([3600, 45_000, 486 * 3600].map(formatHours)).toEqual(["1h", "12.5h", "486h"]);
  });
});
