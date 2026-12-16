// Tests for the numbers analyze-period sends to Claude (analysis-input.ts).
import { describe, expect, it } from "vitest";
import { comparisonWindow, getPeriod } from "../../../src/lib/periods";
import { setTimeZone } from "../../../src/lib/stats";
import { type CalendarEvent, Zone, buildAnalysisText, resolvePeriod, sessionCounts } from "./analysis-input";
import { classes, history } from "./analysis-fixture";

const z = new Zone("America/New_York");
const at = (m: number, d: number, h: number, min = 0) => z.time(2026, m, d, h, min);
const NOW = at(12, 16, 12); // Wednesday Dec 16 2026, noon in New York
const WEEK = at(12, 7, 0); // Mon Dec 7: last week, just finished

const lastWeek = () => resolvePeriod("W", WEEK, z, NOW, 0)!;
const ev = (start: number, end: number, title = "Busy"): CalendarEvent => ({ start: new Date(start), end: new Date(end), title });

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


// The fixture: 8 identical weeks (analysis-fixture.ts), analysed as last
// week (Dec 7–13) on Wed Dec 16. Account made Oct 1.
const CREATED = at(10, 1, 0);
const lastWeekFrom = (createdAt: number) => resolvePeriod("W", WEEK, z, NOW, createdAt)!;
type Args = Partial<Parameters<typeof buildAnalysisText>[0]>;
const text = (args: Args = {}) => buildAnalysisText({
  period: resolvePeriod("W", WEEK, z, NOW, CREATED)!, zone: z, now: NOW, createdAt: CREATED,
  sessions: history(), events: classes(), lastTry: null, ...args,
});
const section = (t: string, title: string) => t.split("\n\n").find((b) => b.startsWith(`${title}\n`)) ?? "";

describe("the analysis text", () => {
  it("amount, this week and last", () => {
    const r = text();
    expect(section(r.text, "Amount")).toBe("Amount\nThis week: 12.5 hours over 10 sessions.\nLast week: 12.5 hours over 10 sessions.");
    expect([r.sessions, r.latelySessions, r.calendar]).toEqual([10, 80, true]);
    expect([r.calendarEvents, r.freeHours]).toEqual([2, 96]); // 2 classes; 95.5 free hours
    expect(r.angles).toEqual(["rhythm", "daily limit", "switching", "timing", "goals", "calendar", "output"]);
    expect(sessionCounts(lastWeekFrom(CREATED), z, CREATED, history())).toEqual({ period: 10, lately: 80 });
    expect(text({ sessions: [], events: null }).angles).toEqual(["rhythm"]);
    expect(section(r.text, "When")).toContain('"Lately" means the 8 weeks from Oct 19 to Dec 13.');
  });

  it("across days: days worked, streak, gap, and the day after", () => {
    expect(section(text().text, "Across days").split("\n").slice(1)).toEqual([
      "You worked on Monday, Tuesday, Wednesday, Thursday and Saturday: 5 of 7 days.",
      "Longest run of days with work: 4 days in a row.",
      "Longest stretch without a session: 1 day (Friday).",
      "A usual day lately had 1.8 hours of work, with goal met in 70% of 80 marked sessions.",
      // Wed (3h) and Thu (4.5h) are big days: next days Thu 4.5h and Fri 0h.
      "The day after a day of 3 hours or more (16 times lately): 2.3 hours of work on average, goal met in 50% of 16 marked sessions.",
      // Wed's 10:30pm session ends at 11:30pm: next day Thursday.
      "The day after a session that ended after 11pm (8 times lately): 4.5 hours of work on average, goal met in 50% of 16 marked sessions.",
      // Fridays and Sundays off: next days Saturday (1h) and Monday (2h).
      "The day after a day off (16 times lately): 1.5 hours of work on average, goal met in 67% of 24 marked sessions.",
    ]);
  });

  it("within a day, with pauses when there are any", () => {
    expect(section(text().text, "Within a day").split("\n").slice(1)).toEqual([
      "On days you worked, you did 2 sessions a day.",
      "A typical session lasted 60 minutes, and 10 of 10 ran an hour or more.",
      "The typical break between sessions on the same day was 240 minutes.",
      "Your first session usually started around 9am.",
      "No session was paused.",
    ]);
    const paused = history().map((s) => (s.startedAt === at(12, 7, 9) ? { ...s, pausedSeconds: 600 } : s));
    expect(section(text({ sessions: paused }).text, "Within a day")).toContain("1 of 10 sessions were paused, typically for 10 minutes.");
  });

  it("daily limit: goals met by hours already worked that day", () => {
    expect(section(text().text, "Daily limit, lately").split("\n").slice(1)).toEqual([
      "Sessions with no work yet that day: goal met in 100% of 40 marked sessions.",
      "Sessions after under 2 hours of work that day: goal met in 67% of 24 marked sessions.",
      "Sessions after 2 to 4 hours of work that day: goal met in 0% of 16 marked sessions.",
      // nobody works over 4 hours before a session: no line
    ]);
  });

  it("switching: after class, after another project, after an unfinished session", () => {
    expect(section(text().text, "Switching, lately").split("\n").slice(1)).toEqual([
      "Sessions starting within 30 minutes after a class or meeting: goal met in 50% of 16 marked sessions.",
      "Sessions right after a session on a different project the same day: goal met in 50% of 32 marked sessions.",
      // after an unfinished session: never happens, so no line
      "All other sessions: goal met in 83% of 48 marked sessions.",
    ]);
    expect(section(text({ events: null }).text, "Switching, lately")).not.toContain("class or meeting");
  });

  it("timing: time of day, by kind of work, weekdays and weekends", () => {
    expect(section(text().text, "Timing, lately").split("\n").slice(1)).toEqual([
      "Mornings (5am to noon): 56 hours over 40 sessions, goal met in 100% of 40 marked sessions.",
      "Afternoons (noon to 5pm): 36 hours over 32 sessions, goal met in 50% of 32 marked sessions.",
      "Nights (9pm to 5am): 8 hours over 8 sessions, goal met in 0% of 8 marked sessions.",
      "Writing sessions in the morning: 48 hours over 32 sessions, goal met in 100% of 32 marked sessions.",
      "Building sessions in the afternoon: 36 hours over 32 sessions, goal met in 50% of 32 marked sessions.",
      "Building sessions at night: 8 hours over 8 sessions, goal met in 0% of 8 marked sessions.",
      "Reading sessions in the morning: 8 hours over 8 sessions, goal met in 100% of 8 marked sessions.",
      "Weekdays: 92 hours over 72 sessions, goal met in 67% of 72 marked sessions.",
      "Weekends: 8 hours over 8 sessions, goal met in 100% of 8 marked sessions.",
    ]);
  });

  it("goals met per project", () => {
    expect(section(text().text, "Goals by project, lately").split("\n").slice(1)).toEqual([
      "Explore: goal met in 100% of 8 marked sessions.",
      "Thesis: goal met in 100% of 32 marked sessions.",
      "Worklog: goal met in 40% of 40 marked sessions.",
    ]);
  });

  it("calendar: class hours, free time used, next week's free slots", () => {
    const lines = section(text().text, "Calendar").split("\n");
    expect(lines.slice(1, 4)).toEqual([
      "Class and meetings: 2.5 hours this week, 2.5 hours last week.",
      // 7 days × 14 hours − 2.5 hours of class; sessions inside those gaps (not the 10:30pm one)
      "Free time this week (gaps of an hour or more between 8am and 10pm): about 95.5 hours, and you worked in 11.5 hours of it (12%).",
      "Free time in the next 7 days:",
    ]);
    expect(lines).toContain("- Thursday, 8am to 10pm");
    expect(lines).toContain("- Monday, 1:45 to 10pm");
    expect(lines).toContain("- Monday, 8am to 12:30pm");
    // a free slot written like "Thursday, 9 to 11:30am"
    const busy = [ev(at(12, 17, 8), at(12, 17, 9)), ev(at(12, 17, 11, 30), at(12, 17, 23))];
    expect(section(text({ events: [...classes(), ...busy] }).text, "Calendar")).toContain("- Thursday, 9 to 11:30am");
  });

  it("no calendar: nothing about it", () => {
    const r = text({ events: null });
    expect(r.calendar).toBe(false);
    expect(section(r.text, "Calendar")).toBe("");
  });

  it("one line per session, goal and output cut to 120 characters", () => {
    const long = history().map((s) => (s.startedAt === at(12, 7, 9) ? { ...s, output: "y".repeat(200), workType: null } : s));
    const lines = section(text({ sessions: long }).text, "Sessions this week").split("\n");
    expect(lines).toHaveLength(11);
    expect(lines[1]).toBe(`- Mon Dec 7, 9am, 60 min, Thesis. Goal: "Draft chapter 3". Output: "${"y".repeat(119)}…". Goal met.`);
    expect(lines[9]).toBe('- Thu Dec 10, 1pm, 90 min, Worklog, building. Goal: "Calendar import". Output: "Parser only". Goal partly met.');
  });

  it("last review's one thing to try, when there was one", () => {
    expect(text({ lastTry: "Try one long block." }).text.endsWith('Last week\'s "One thing to try"\nTry one long block.')).toBe(true);
    expect(text().text).not.toContain("One thing to try");
  });

  it("drops every group with fewer than 5 sessions", () => {
    // An account 4 weeks old: 4 late nights, 4 night sessions, 4 reading sessions.
    const since = (d: number) => {
      const createdAt = at(11, d, 0);
      return { createdAt, period: resolvePeriod("W", WEEK, z, NOW, createdAt)!, sessions: history().filter((s) => s.startedAt >= createdAt) };
    };
    const t = text(since(16)).text;
    expect(t).not.toContain("ended after 11pm");
    expect(t).not.toContain("Nights");
    expect(t).not.toContain("Building sessions at night");
    expect(t).not.toContain("Explore:"); // 4 reading sessions
    expect(t).toContain('"Lately" means since you started on Nov 16, up to Dec 13.'); // never before the account
    expect(t).toContain("The day after a day off (7 times lately)"); // 4 Fridays + 3 Sundays
    // 5 is enough: a fifth week brings them back.
    expect(text(since(9)).text).toContain("The day after a session that ended after 11pm (5 times lately)");
  });

  it("is plain English: no underscores, code names or JSON", () => {
    const odd = history().map((s) => ({ ...s, project: "my_project", goal: "fix_the_bug" }));
    for (const t of [text().text, text({ sessions: odd, events: null, lastTry: "a_b" }).text, text({ sessions: [] }).text]) {
      expect(t).not.toMatch(/[_{}[\]]/);
      expect(t).not.toMatch(/\b(null|undefined|NaN|true|false|outcome|baseline|this period|work type|W|6M)\b/);
    }
  });

  it("an empty week still reads", () => {
    const t = text({ sessions: [] }).text;
    expect(section(t, "Amount")).toContain("This week: 0 hours over 0 sessions.");
    expect(section(t, "Within a day")).toBe("Within a day\nNo sessions this week.");
    expect(section(t, "Sessions this week")).toBe("Sessions this week\nNone.");
  });
});
