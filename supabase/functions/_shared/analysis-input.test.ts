// Tests for the numbers analyze-period sends to Claude (analysis-input.ts).
import { describe, expect, it } from "vitest";
import { comparisonWindow, getPeriod } from "../../../src/lib/periods";
import { setTimeZone } from "../../../src/lib/stats";
import { type CalendarEvent, type InputSession, Zone, buildAnalysisInput, resolvePeriod, userMessage } from "./analysis-input";

const z = new Zone("America/New_York");
const at = (m: number, d: number, h: number, min = 0) => z.time(2026, m, d, h, min);
const NOW = at(12, 16, 12); // Wednesday Dec 16 2026, noon in New York
const WEEK = at(12, 7, 0); // Mon Dec 7: last week, just finished

function session(start: number, minutes: number, project: string, outcome: InputSession["outcome"], extra: Partial<InputSession> = {}): InputSession {
  return { startedAt: start, endedAt: start + minutes * 60_000, pausedSeconds: 0, project, goal: null, output: null, outcome, ...extra };
}

// The fixture week (Dec 7–13) and the one before (Nov 30–Dec 6), New York time.
const SESSIONS: InputSession[] = [
  session(at(12, 7, 9), 60, "Thesis", "hit", { goal: "Draft the intro", output: "x".repeat(200) }), // 1 Mon morning
  session(at(12, 7, 13), 45, "Thesis", "partly"), //                                                2 Mon, right after a meeting
  session(at(12, 8, 8), 90, "Worklog", "hit", { pausedSeconds: 600 }), //                          3 Tue, 80 min worked
  session(at(12, 9, 19), 20, "Explore", "missed"), //                                               4 Wed evening
  session(at(12, 10, 22), 60, "Worklog", null), //                                                  5 Thu night, no outcome
  session(at(12, 1, 10), 120, "Thesis", "hit"), //                                                  6 last week
  session(at(12, 3, 10), 60, "Thesis", "hit"), //                                                   7 last week
  session(at(10, 20, 9), 25, "Explore", "hit"), //                                                  8 inside the 8-week baseline
  session(at(10, 12, 9), 50, "Explore", "hit"), //                                                  9 before it: ignored
];

const ev = (start: number, end: number, title: string): CalendarEvent => ({ start: new Date(start), end: new Date(end), title });
const EVENTS: CalendarEvent[] = [
  ev(at(11, 30, 11, 45), at(11, 30, 12, 45), "STRAT 1200 Strategy"),
  ev(at(12, 7, 11, 45), at(12, 7, 12, 45), "STRAT 1200 Strategy"),
  ev(at(12, 7, 12, 30), at(12, 7, 13), "Team meeting"), // overlaps the class; ends as session 2 starts
  ev(at(12, 17, 8), at(12, 17, 10), "Class"), // next week's calendar
  ev(at(12, 17, 12), at(12, 17, 13), "Lunch"),
];

const lastWeek = () => resolvePeriod("W", WEEK, z, NOW, 0)!;
const input = (events: CalendarEvent[] | null = EVENTS) => buildAnalysisInput({ period: lastWeek(), zone: z, now: NOW, sessions: SESSIONS, events });

describe("the period", () => {
  it("knows last week, what it's compared with and that it just finished", () => {
    const p = lastWeek();
    expect(p).toMatchObject({ label: "Dec 7 - 13, 2026", inProgress: false, justFinished: true, comparisonLabel: "last week", end: at(12, 14, 0) });
    expect(p.previous).toEqual({ start: at(11, 30, 0), end: WEEK });
  });

  it("compares a running week with the same days of the week before", () => {
    const p = resolvePeriod("W", at(12, 14, 0), z, NOW, 0)!;
    expect(p).toMatchObject({ inProgress: true, countedEnd: at(12, 17, 0), comparisonLabel: "the same point last week" });
    expect(p.previous).toEqual({ start: WEEK, end: at(12, 10, 0) }); // Mon–Wed
    expect(resolvePeriod("6M", at(7, 1, 0), z, NOW, 0)!.comparisonLabel).toBe("the same point in the 6 months before");
  });

  it("refuses anything that isn't the start of a period", () => {
    expect(resolvePeriod("W", at(12, 8, 0), z, NOW, 0)).toBeNull(); // a Tuesday
    expect(resolvePeriod("W", at(12, 7, 1), z, NOW, 0)).toBeNull(); // not midnight
    expect(resolvePeriod("M", at(12, 2, 0), z, NOW, 0)).toBeNull();
    expect(resolvePeriod("Y", at(2, 1, 0), z, NOW, 0)).toBeNull();
    expect(resolvePeriod("W", at(12, 21, 0), z, NOW, 0)).toBeNull(); // the future
    expect(resolvePeriod("Q" as "W", WEEK, z, NOW, 0)).toBeNull();
  });

  it("has nothing to compare with before the account existed", () => {
    expect(resolvePeriod("W", WEEK, z, NOW, WEEK)!.previous).toBeNull(); // created as the week began
    expect(resolvePeriod("W", WEEK, z, NOW, at(12, 6, 23))!.previous).not.toBeNull(); // like the charts: any overlap counts
  });

  // The charts and the analysis must agree on every boundary and label.
  it.each(["America/New_York", "Asia/Kolkata", "Pacific/Auckland", "UTC"])("matches the charts in %s", (tz) => {
    setTimeZone(tz);
    const zone = new Zone(tz);
    for (const now of [Date.UTC(2026, 11, 16, 17), Date.UTC(2026, 2, 8, 9), Date.UTC(2027, 0, 1, 2)]) {
      for (const kind of ["W", "M", "6M", "Y"] as const) {
        for (let back = 0; back < 3; back++) {
          const chart = getPeriod(kind, now, back);
          const mine = resolvePeriod(kind, chart.start, zone, now, 0)!;
          expect(mine, `${kind} ${back}`).not.toBeNull();
          expect([mine.end, mine.label, mine.inProgress]).toEqual([chart.end, chart.label, chart.partial]);
          expect(mine.previous).toEqual(comparisonWindow(chart, now, 0));
        }
      }
    }
    setTimeZone("UTC");
  });
});

describe("the numbers", () => {
  it("this period", () => {
    expect(input().this_period).toEqual({
      hours: 4.4, // 60 + 45 + 80 + 20 + 60 = 265 min
      sessions: 5,
      with_outcome: 4,
      hit: 2,
      hit_rate: 50,
      days_active: 4,
      avg_session_min: 53,
      by_day: {
        Mon: { hours: 1.8, sessions: 2 }, Tue: { hours: 1.3, sessions: 1 }, Wed: { hours: 0.3, sessions: 1 },
        Thu: { hours: 1, sessions: 1 }, Fri: { hours: 0, sessions: 0 }, Sat: { hours: 0, sessions: 0 }, Sun: { hours: 0, sessions: 0 },
      },
      time_of_day: {
        morning: { hours: 2.3, sessions: 2 }, afternoon: { hours: 0.8, sessions: 1 },
        evening: { hours: 0.3, sessions: 1 }, night: { hours: 1, sessions: 1 },
      },
      projects: [
        { name: "Worklog", hours: 2.3, share: 53 },
        { name: "Thesis", hours: 1.8, share: 40 },
        { name: "Explore", hours: 0.3, share: 8 },
      ],
    });
  });

  it("the period before, and the changes", () => {
    const x = input();
    expect(x.previous_period).toMatchObject({ hours: 3, sessions: 2, hit_rate: 100, days_active: 2, avg_session_min: 90 });
    expect(x.change_vs_previous).toEqual({ hours_pct: 47, sessions_pct: 150, hit_rate_points: -50, days_active_pct: 100, avg_session_min_pct: -41 });
  });

  it("one row per session, with what came before it", () => {
    const rows = input().sessions;
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({
      start: "Mon 2026-12-07 09:00", minutes: 60, project: "Thesis", context: "first_of_day",
      goal: "Draft the intro", output: `${"x".repeat(119)}…`, outcome: "hit",
    });
    expect(rows[1]).toMatchObject({ context: "after_event", after_event: "Team meeting", outcome: "partly" });
    expect(rows[2]).toMatchObject({ minutes: 80, context: "first_of_day" });
    expect(rows[4]).toMatchObject({ start: "Thu 2026-12-10 22:00", outcome: "none", goal: null });
  });

  it("calendar load and sessions after events", () => {
    const x = input();
    expect(x.calendar_hours).toEqual({ this_period: 1.3, previous_period: 1 }); // 11:45–13:00, overlap counted once
    expect(x.sessions_after_event).toEqual({ sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 });
  });

  it("the 8-week baseline, by length, start time and context", () => {
    expect(input().baseline).toEqual({
      span: "8 weeks", from: "2026-10-19", to: "2026-12-13",
      sessions: 8, with_outcome: 7, hit: 5, hit_rate: 71,
      by_length_min: {
        "<30": { sessions: 2, with_outcome: 2, hit: 1, hit_rate: 50 },
        "30-60": { sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 },
        "60-90": { sessions: 4, with_outcome: 3, hit: 3, hit_rate: 100 },
        "90+": { sessions: 1, with_outcome: 1, hit: 1, hit_rate: 100 },
      },
      by_start_time: {
        morning: { sessions: 5, with_outcome: 5, hit: 5, hit_rate: 100 },
        afternoon: { sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 },
        evening: { sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 },
        night: { sessions: 1, with_outcome: 0, hit: 0, hit_rate: null },
      },
      by_context: {
        after_event: { sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 },
        first_of_day: { sessions: 7, with_outcome: 6, hit: 5, hit_rate: 83 },
        open: { sessions: 0, with_outcome: 0, hit: 0, hit_rate: null },
      },
    });
  });

  it("free 90-minute blocks over the next 7 days, at most 8", () => {
    const blocks = input().next_period_open_blocks!;
    expect(blocks.slice(0, 3)).toEqual([
      { day: "Thu Dec 17", start: "10:00", end: "12:00", minutes: 120 },
      { day: "Thu Dec 17", start: "13:00", end: "21:00", minutes: 480 },
      { day: "Fri Dec 18", start: "08:00", end: "21:00", minutes: 780 },
    ]);
    expect(blocks).toHaveLength(8);
    expect(blocks.at(-1)!.day).toBe("Wed Dec 23");
  });

  it("no free blocks for an older period", () => {
    const old = buildAnalysisInput({ period: resolvePeriod("W", at(11, 23, 0), z, NOW, 0)!, zone: z, now: NOW, sessions: SESSIONS, events: EVENTS });
    expect(old).not.toHaveProperty("next_period_open_blocks");
  });

  it("without a calendar, no calendar fields at all", () => {
    const x = input(null);
    for (const k of ["calendar_hours", "sessions_after_event", "next_period_open_blocks"]) expect(x).not.toHaveProperty(k);
    expect(x.sessions[1]).toEqual(expect.objectContaining({ context: "open" }));
    expect(x.sessions[1]).not.toHaveProperty("after_event");
    expect(x.baseline.by_context).toEqual({
      first_of_day: { sessions: 7, with_outcome: 6, hit: 5, hit_rate: 83 },
      open: { sessions: 1, with_outcome: 1, hit: 0, hit_rate: 0 },
    });
  });

  it("the message gives the labels and the time zone", () => {
    const text = userMessage(lastWeek(), z, input());
    expect(text.split("\n").slice(0, 3)).toEqual(["Period: Dec 7 - 13, 2026", "Compared with: last week", "Time zone: America/New_York"]);
    expect(JSON.parse(text.split("<input>\n")[1].split("\n</input>")[0]).this_period.sessions).toBe(5);
  });
});
