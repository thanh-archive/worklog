// Recap achievements (SPEC.md §3), from src/lib/achievements.ts.
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../data";
import { nthLongest, nthThisWeek, recapAchievements, streakRecord } from "./achievements";
import { addDays, setTimeZone, startOfDay } from "./stats";

const MIN = 60_000;

// Fixed zone and moment: Wednesday July 15, 2026, noon in New York.
// That week runs Monday July 13 – Sunday July 19.
let NOW: number;
beforeEach(() => {
  setTimeZone("America/New_York");
  NOW = startOfDay(Date.UTC(2026, 6, 15, 16)) + 12 * 60 * MIN;
});

// Midnight `daysAgo` days before today (New York), plus a clock time.
const at = (daysAgo: number, hour: number, minute = 0) => addDays(startOfDay(NOW), -daysAgo) + (hour * 60 + minute) * MIN;

let n = 0;
function s(start: number, minutes: number, projectId: string | null = "p1", paused = 0): Session {
  return {
    id: `s${++n}`, projectId, questionId: projectId ? null : "q1", goal: null,
    startedAt: start, endedAt: start + minutes * MIN, pausedSeconds: paused * 60,
    outcome: null, output: null, endReason: "stopped",
  };
}

// One 45-minute session a day (counts toward a streak) for days a…b ago.
const days = (from: number, to: number, projectId = "p9") => {
  const out: Session[] = [];
  for (let d = from; d >= to; d--) out.push(s(at(d, 8), 45, projectId));
  return out;
};

describe("1. Nth-longest session", () => {
  it("the first-ever session on a project: nothing", () => {
    const only = s(at(0, 9), 50);
    expect(nthLongest(only, [only], "Thesis")).toBeNull();
  });

  it("needs at least 3 finished sessions on the project", () => {
    const a = s(at(2, 9), 30);
    const b = s(at(1, 9), 90);
    expect(nthLongest(b, [a, b], "Thesis")).toBeNull();
    const c = s(at(0, 9), 120);
    expect(nthLongest(c, [a, b, c], "Thesis")).toMatchObject({ badge: "1st", title: "Longest session", sub: "On Thesis" });
  });

  it("2nd and 3rd place, and nothing below the top 3", () => {
    const base = [s(at(4, 9), 100), s(at(3, 9), 80), s(at(2, 9), 60)];
    const second = s(at(0, 9), 90);
    expect(nthLongest(second, [...base, second], "Thesis")).toMatchObject({ badge: "2nd", title: "2nd-longest session" });
    const third = s(at(0, 9), 70);
    expect(nthLongest(third, [...base, third], "Thesis")).toMatchObject({ badge: "3rd", title: "3rd-longest session" });
    const fourth = s(at(0, 9), 55);
    expect(nthLongest(fourth, [...base, fourth], "Thesis")).toBeNull();
  });

  it("ties share a place: equal to the longest is 1st", () => {
    const base = [s(at(3, 9), 90), s(at(2, 9), 40)];
    const tie = s(at(0, 9), 90);
    expect(nthLongest(tie, [...base, tie], "Thesis")).toMatchObject({ badge: "1st" });
  });

  it("ties share a place: three longer sessions push a tie out of the top 3", () => {
    const base = [s(at(3, 9), 60), s(at(2, 9), 60), s(at(1, 9), 60)];
    const shorter = s(at(0, 9), 30);
    expect(nthLongest(shorter, [...base, shorter], "Thesis")).toBeNull();
    const tied = s(at(0, 9), 60);
    expect(nthLongest(tied, [...base, tied], "Thesis")).toMatchObject({ badge: "1st" });
  });

  it("uses worked time: paused time doesn't make a session longer", () => {
    const base = [s(at(3, 9), 60), s(at(2, 9), 50)];
    const paused = s(at(0, 9), 100, "p1", 60); // 40 worked
    expect(nthLongest(paused, [...base, paused], "Thesis")).toMatchObject({ badge: "3rd" });
  });

  it("other projects and Explore sessions don't count; Explore never gets it", () => {
    const others = [s(at(3, 9), 200, "p2"), s(at(2, 9), 200, null), s(at(1, 9), 10)];
    const mine = s(at(0, 9), 20);
    expect(nthLongest(mine, [...others, mine], "Thesis")).toBeNull(); // only 2 on p1
    const explore = s(at(0, 10), 300, null);
    expect(nthLongest(explore, [...others, explore], null)).toBeNull();
  });
});

describe("2. Streak record", () => {
  it("the first-ever streak: nothing to compare against", () => {
    const run = days(4, 0);
    expect(streakRecord(run.at(-1)!, run)).toBeNull();
  });

  it("beats every earlier streak: 'Your longest yet'", () => {
    const earlier = days(10, 9); // 2 days
    const current = days(3, 0); // 4 days
    expect(streakRecord(current.at(-1)!, [...earlier, ...current])).toMatchObject({
      badge: "4", title: "4-day streak", sub: "Your longest yet",
    });
  });

  it("a longer streak in March, shorter ones since: 'Your longest since March'", () => {
    const march = days(125, 115); // 11 days ending March 22
    const may = days(60, 59); // 2 days
    const current = days(4, 0); // 5 days
    expect(streakRecord(current.at(-1)!, [...march, ...may, ...current])?.sub).toBe("Your longest since March");
  });

  it("only longer streaks before it: nothing shorter to compare against", () => {
    const march = days(125, 115);
    const current = days(4, 0);
    expect(streakRecord(current.at(-1)!, [...march, ...current])).toBeNull();
  });

  it("ties: an earlier streak of the same length is the 'since'", () => {
    const tie = days(125, 121); // 5 days in March
    const shorter = days(40, 40); // 1 day in June
    const current = days(4, 0); // 5 days
    expect(streakRecord(current.at(-1)!, [...tie, ...shorter, ...current])?.sub).toBe("Your longest since March");
  });

  it("today doesn't count yet: counts back from yesterday", () => {
    const earlier = days(20, 20);
    const run = days(3, 1); // 3 days, up to yesterday
    const shortToday = s(at(0, 9), 10); // 10 minutes: today doesn't count
    expect(streakRecord(shortToday, [...earlier, ...run, shortToday])).toMatchObject({ badge: "3" });
  });

  it("no streak when neither today nor yesterday counts", () => {
    const earlier = days(20, 20);
    const old = days(5, 3);
    const today = s(at(0, 9), 10);
    expect(streakRecord(today, [...earlier, ...old, today])).toBeNull();
  });

  it("only sessions of 30+ minutes make a day count (paused time excluded)", () => {
    const earlier = days(20, 20); // a 1-day streak to compare against
    const twoDaysAgo = s(at(2, 8), 45, "p9");
    const today = s(at(0, 8), 45, "p9");
    // Yesterday 45 minutes worked: a 3-day streak, a record.
    const fullYesterday = s(at(1, 8), 45, "p9");
    expect(streakRecord(today, [...earlier, twoDaysAgo, fullYesterday, today])).toMatchObject({ badge: "3" });
    // Yesterday 45 minutes with 20 paused (25 worked): yesterday doesn't
    // count, so today starts a new 1-day streak, which isn't a record.
    const pausedYesterday = s(at(1, 8), 45, "p9", 20);
    expect(streakRecord(today, [...earlier, twoDaysAgo, pausedYesterday, today])).toBeNull();
  });

  it("a session crossing midnight counts on its start day", () => {
    const earlier = days(20, 20);
    const before = days(3, 2); // 2 days
    // 11:30 PM yesterday → 12:30 AM today: counts for yesterday, not today
    const crossing = s(at(1, 23, 30), 60, "p9");
    expect(streakRecord(crossing, [...earlier, ...before, crossing])).toMatchObject({ badge: "3", title: "3-day streak" });
  });
});

describe("3. Nth session this week (Monday–Sunday)", () => {
  // Today is Wednesday: Monday is 2 days ago, Sunday before it 3 days ago.
  it("counts this project's sessions since Monday, with total time", () => {
    const monday = s(at(2, 9), 90);
    const tuesday = s(at(1, 9), 95);
    const today = s(at(0, 9), 60);
    expect(nthThisWeek(today, [monday, tuesday, today])).toMatchObject({
      badge: "3rd", title: "3rd session this week", sub: "4h 05m on this project so far",
    });
  });

  it("the Sunday before belongs to last week", () => {
    const lastSunday = s(at(3, 20), 60);
    const today = s(at(0, 9), 30);
    expect(nthThisWeek(today, [lastSunday, today])).toMatchObject({ badge: "1st", sub: "30m on this project so far" });
  });

  it("a Sunday session counts with the Monday before it", () => {
    const thisWeekMonday = at(2, 9);
    const sunday = s(at(-4, 18), 30); // Sunday July 19
    const monday = s(thisWeekMonday, 45);
    expect(nthThisWeek(sunday, [monday, sunday])).toMatchObject({ badge: "2nd" });
  });

  it("a session crossing midnight into Monday counts in the week it started", () => {
    const sundayNight = s(at(3, 23, 30), 60); // Sunday 11:30 PM → Monday 12:30 AM
    expect(nthThisWeek(sundayNight, [s(at(9, 9), 30), sundayNight])).toMatchObject({ badge: "2nd" }); // with the Monday 9 days ago
    const mondayMorning = s(at(2, 9), 30);
    expect(nthThisWeek(mondayMorning, [sundayNight, mondayMorning])).toMatchObject({ badge: "1st" });
  });

  it("weeks follow your time zone", () => {
    // Sunday 11 PM in New York is Monday 3 AM UTC: still last week here.
    const sundayLate = s(at(3, 23), 20);
    const today = s(at(0, 9), 30);
    expect(nthThisWeek(today, [sundayLate, today])).toMatchObject({ badge: "1st" });
  });

  it("only this project, and never Explore", () => {
    const other = s(at(1, 9), 60, "p2");
    const today = s(at(0, 9), 30);
    expect(nthThisWeek(today, [other, today])).toMatchObject({ badge: "1st" });
    const explore = s(at(0, 10), 30, null);
    expect(nthThisWeek(explore, [explore])).toBeNull();
  });
});

describe("all together", () => {
  it("the first-ever session: just '1st session this week'", () => {
    const first = s(at(0, 9), 50);
    expect(recapAchievements(first, [first], "Thesis").map((a) => a.kind)).toEqual(["week"]);
  });

  it("when none apply there are no achievements at all", () => {
    const explore = s(at(0, 9), 20, null);
    expect(recapAchievements(explore, [explore], null)).toEqual([]);
  });

  it("all three at once", () => {
    const history = [...days(30, 29, "p1"), ...days(4, 1, "p1")];
    const today = s(at(0, 9), 120, "p1");
    expect(recapAchievements(today, [...history, today], "Thesis").map((a) => a.kind)).toEqual(["longest", "streak", "week"]);
  });

  it("as of the session: later sessions don't change an old Recap", () => {
    const a = s(at(3, 9), 30);
    const b = s(at(2, 9), 40);
    const old = s(at(1, 9), 50);
    const later = [s(at(0, 9), 500), s(at(0, 14), 400)];
    const earned = recapAchievements(old, [a, b, old, ...later], "Thesis");
    expect(earned.find((x) => x.kind === "longest")).toMatchObject({ badge: "1st" });
    expect(earned.find((x) => x.kind === "week")).toMatchObject({ badge: "2nd" });
  });
});
