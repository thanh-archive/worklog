// Tests for the Charts period math (periods.ts).
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../data";
import { averageOf, barSeconds, comparisonWindow, getPeriod, maxOffset, percentChange, totalsBetween } from "./periods";
import { dateParts, setTimeZone, startOfDate } from "./stats";

// One fixed zone, so results don't depend on the computer running them.
const ZONE = "America/New_York";
const HOUR = 3_600_000;

beforeEach(() => setTimeZone(ZONE));

// y-m-d at h:00 in New York (month 1–12).
const at = (y: number, m: number, d: number, h = 0) => startOfDate(y, m, d) + h * HOUR;

// A finished session of `hours`, starting at `start`.
function session(start: number, hours: number, projectId: string | null = "p1"): Session {
  return {
    id: `s${start}`, projectId, questionId: projectId ? null : "q1", goal: null,
    startedAt: start, endedAt: start + hours * HOUR, pausedSeconds: 0,
    outcome: null, output: null, endReason: "stopped",
  };
}

const ymd = (ms: number) => {
  const p = dateParts(ms);
  return `${p.y}-${p.m}-${p.d}`;
};

describe("a partial month", () => {
  const now = at(2026, 12, 16, 12); // Wed Dec 16, noon

  it("runs Dec 1 – Dec 31 with one bar per day, the days after today in the future", () => {
    const p = getPeriod("M", now);
    expect(p.label).toBe("December 2026");
    expect([ymd(p.start), ymd(p.end)]).toEqual(["2026-12-1", "2027-1-1"]);
    expect(p.bars).toHaveLength(31);
    expect(p.partial).toBe(true);
    expect(p.unit).toBe("day");
    expect(p.bars.filter((b) => b.future)).toHaveLength(15); // Dec 17–31
    expect(p.bars[15].future).toBe(false); // today
    expect(p.bars.map((b) => b.label).filter(Boolean)).toEqual(["1", "5", "10", "15", "20", "25", "30"]);
  });

  it("is compared with the same 16 days of November", () => {
    const p = getPeriod("M", now);
    const w = comparisonWindow(p, now, at(2025, 1, 1))!;
    expect([ymd(w.start), ymd(w.end)]).toEqual(["2026-11-1", "2026-11-17"]);

    const sessions = [session(at(2026, 11, 16, 9), 2), session(at(2026, 11, 17, 9), 3), session(at(2026, 12, 2, 9), 1)];
    expect(totalsBetween(sessions, w.start, w.end).seconds).toBe(2 * 3600); // Nov 17 is past "this point"
    expect(totalsBetween(sessions, p.start, p.end).seconds).toBe(3600);
  });

  it("can't compare more days than the previous month has", () => {
    const end = at(2027, 3, 31, 12); // Mar 31: February has only 28 days
    const w = comparisonWindow(getPeriod("M", end), end, at(2025, 1, 1))!;
    expect([ymd(w.start), ymd(w.end)]).toEqual(["2027-2-1", "2027-3-1"]);
  });

  it("a finished month is compared with the whole month before", () => {
    const p = getPeriod("M", now, 1); // November
    expect(p.partial).toBe(false);
    const w = comparisonWindow(p, now, at(2025, 1, 1))!;
    expect([ymd(w.start), ymd(w.end)]).toEqual(["2026-10-1", "2026-11-1"]);
  });

  it("bars hold the hours of the day they start in, future bars hold null", () => {
    const p = getPeriod("M", now);
    const values = barSeconds([session(at(2026, 12, 1, 23), 2), session(at(2026, 12, 16, 8), 1)], p);
    expect(values[0]).toBe(2 * 3600); // starts Dec 1, runs past midnight: still Dec 1
    expect(values[1]).toBe(0);
    expect(values[15]).toBe(3600);
    expect(values[16]).toBeNull();
    expect(averageOf(values)).toBe((3 * 3600) / 16); // over the 16 days so far
  });
});

describe("a week across a month boundary", () => {
  const now = at(2026, 12, 2, 10); // Wed Dec 2

  it("runs Monday Nov 30 to Sunday Dec 6", () => {
    const p = getPeriod("W", now);
    expect(p.label).toBe("Nov 30 - Dec 6, 2026");
    expect(p.bars.map((b) => b.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(p.bars.map((b) => ymd(b.start))).toEqual(["2026-11-30", "2026-12-1", "2026-12-2", "2026-12-3", "2026-12-4", "2026-12-5", "2026-12-6"]);
    expect(p.bars[2].future).toBe(false);
    expect(p.bars[3].future).toBe(true);
  });

  it("is compared with the first 3 days of the week before", () => {
    const w = comparisonWindow(getPeriod("W", now), now, at(2025, 1, 1))!;
    expect([ymd(w.start), ymd(w.end)]).toEqual(["2026-11-23", "2026-11-26"]);
  });

  it("labels weeks inside one month and across a new year", () => {
    expect(getPeriod("W", at(2026, 12, 16)).label).toBe("Dec 14 - 20, 2026");
    expect(getPeriod("W", at(2026, 12, 30)).label).toBe("Dec 28, 2026 - Jan 3, 2027");
  });

  it("keeps 7 whole days across a daylight-saving change", () => {
    const p = getPeriod("W", at(2026, 11, 1, 12)); // clocks go back on Sun Nov 1
    expect(p.label).toBe("Oct 26 - Nov 1, 2026");
    expect(p.bars[6].end - p.bars[6].start).toBe(25 * HOUR);
    expect(ymd(p.end)).toBe("2026-11-2");
  });
});

describe("6M bars across a year boundary", () => {
  const now = at(2027, 2, 10, 12); // Wed Feb 10, 2027

  it("runs Sep 2026 – Feb 2027, one bar per Monday week, cut at the edges", () => {
    const p = getPeriod("6M", now);
    expect(p.label).toBe("Sep 2026 - Feb 2027");
    expect(p.unit).toBe("week");
    expect([ymd(p.start), ymd(p.end)]).toEqual(["2026-9-1", "2027-3-1"]);
    expect(ymd(p.bars[0].start)).toBe("2026-9-1"); // the Monday is Aug 31: cut
    expect(ymd(p.bars[0].end)).toBe("2026-9-7");
    expect(ymd(p.bars.at(-1)!.end)).toBe("2027-3-1"); // the week of Mar 1 isn't in it
    for (let i = 1; i < p.bars.length; i++) expect(p.bars[i].start).toBe(p.bars[i - 1].end); // no gaps
    expect(p.bars).toHaveLength(26);
  });

  it("keeps the week of Dec 28 – Jan 3 as one bar and labels each month once", () => {
    const p = getPeriod("6M", now);
    const i = p.bars.findIndex((b) => ymd(b.start) === "2026-12-28");
    expect(ymd(p.bars[i].end)).toBe("2027-1-4");
    const values = barSeconds([session(at(2026, 12, 31, 20), 1), session(at(2027, 1, 1, 9), 2)], p);
    expect(values[i]).toBe(3 * 3600);
    expect(p.bars.map((b) => b.label).filter(Boolean)).toEqual(["Sep", "Oct", "Nov", "Dec", "Jan", "Feb"]);
    expect(p.bars[i].label).toBe(""); // starts in December, which already has its label
  });

  it("steps back six months at a time", () => {
    expect(getPeriod("6M", now, 1).label).toBe("Mar - Aug 2026");
  });

  it("bars after this week are in the future", () => {
    const p = getPeriod("6M", now);
    const thisWeek = p.bars.findIndex((b) => now >= b.start && now < b.end);
    expect(p.bars[thisWeek].future).toBe(false);
    expect(p.bars.slice(thisWeek + 1).every((b) => b.future)).toBe(true);
  });
});

describe("a year", () => {
  it("has one bar per month, the months after this one in the future", () => {
    const now = at(2026, 12, 16, 12);
    const p = getPeriod("Y", now);
    expect(p.label).toBe("2026");
    expect(p.bars.map((b) => b.label).join("")).toBe("JFMAMJJASOND");
    expect(p.bars.some((b) => b.future)).toBe(false);
    expect(getPeriod("Y", at(2026, 3, 5)).bars.filter((b) => b.future)).toHaveLength(9);
  });
});

describe("a user with no earlier data", () => {
  const now = at(2026, 12, 16, 12);
  const createdAt = at(2026, 12, 3, 15); // signed up Thu Dec 3

  it("can't step back before the period the account was created in", () => {
    expect(maxOffset("W", now, createdAt)).toBe(2); // Dec 14, Dec 7, Nov 30 (holds Dec 3)
    expect(maxOffset("M", now, createdAt)).toBe(0);
    expect(maxOffset("6M", now, createdAt)).toBe(0);
    expect(maxOffset("Y", now, createdAt)).toBe(0);
  });

  it("has nothing to compare with in its first period", () => {
    expect(comparisonWindow(getPeriod("M", now), now, createdAt)).toBeNull();
    expect(comparisonWindow(getPeriod("W", now, 2), now, createdAt)).toBeNull();
    expect(percentChange(5 * 3600, null)).toBeNull();
  });

  it("does compare once the previous period overlaps the account", () => {
    const w = comparisonWindow(getPeriod("W", now, 1), now, createdAt)!;
    expect([ymd(w.start), ymd(w.end)]).toEqual(["2026-11-30", "2026-12-7"]);
  });
});

describe("totals and change", () => {
  it("adds hours, sessions and hours per project; Explore has its own key", () => {
    const t = totalsBetween(
      [session(at(2026, 12, 1, 9), 1), session(at(2026, 12, 2, 9), 2, null), session(at(2026, 12, 3, 9), 0.5, "p2")],
      at(2026, 12, 1), at(2026, 12, 3),
    );
    expect(t.sessions).toBe(2);
    expect(t.seconds).toBe(3 * 3600);
    expect(Object.fromEntries(t.byProject)).toEqual({ p1: 3600, explore: 7200 });
  });

  it("rounds the change to whole percent; nothing to compare with when the old value is 0", () => {
    expect(percentChange(15.9, 15.1)).toBe(5);
    expect(percentChange(9, 12)).toBe(-25);
    expect(percentChange(3, 0)).toBeNull();
  });
});
