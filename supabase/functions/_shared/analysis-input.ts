// What analyze-period sends to Claude: every number about a period, worked
// out here in code and written as plain English sentences under short
// headings (no JSON, no code names). Claude never does math; it only reads
// these.
//
// "Lately" is the 8 weeks ending at the period's end. Any comparison group
// with fewer than 5 sessions (5 days, for day-by-day comparisons) is left
// out before sending, and a share of goals met is only given when at least
// 5 of the group's sessions were marked.
//
// Pure: everything comes from the arguments (sessions, calendar events, the
// user's time zone, `now`), so it's tested with fixed fixtures. Period
// boundaries and the "at this point last week" rule match the charts
// (src/lib/periods.ts); analysis-input.test.ts checks they agree.
//
// Only day-level facts about `now` are used (which day it is), so the input,
// and its hash, stay the same all day until a session is added or edited.

export type PeriodType = "W" | "M" | "6M" | "Y";
export const PERIOD_TYPES: PeriodType[] = ["W", "M", "6M", "Y"];
export type Outcome = "hit" | "partly" | "missed";
export type WorkType = "writing" | "building" | "reading" | "planning" | "admin" | "other";

// A finished, not-deleted session.
export type InputSession = {
  startedAt: number; // ms
  endedAt: number;
  pausedSeconds: number;
  project: string; // project name, or "Explore"
  goal: string | null;
  output: string | null;
  outcome: Outcome | null;
  workType: WorkType | null;
};

export type CalendarEvent = { start: Date; end: Date; title: string };

const MIN = 60_000;
const HOUR = 60 * MIN;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---------------------------------------------------------------- time zone

// Wall-clock dates and midnights in one time zone (same method as
// src/lib/stats.ts, but for any zone, not a global one).
export class Zone {
  private format: Intl.DateTimeFormat;
  constructor(readonly name: string) {
    this.format = new Intl.DateTimeFormat("en-US", {
      timeZone: name, hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", weekday: "short",
      hour: "numeric", minute: "numeric", second: "numeric",
    });
  }

  wall(ms: number) {
    const p: Record<string, string> = {};
    for (const { type, value } of this.format.formatToParts(ms)) p[type] = value;
    return { y: +p.year, m: +p.month, d: +p.day, weekday: WEEKDAYS.indexOf(p.weekday), h: +p.hour, min: +p.minute, s: +p.second };
  }

  // The moment the zone shows y-m-d h:min. Months and days may overflow.
  time(y: number, m: number, d: number, h = 0, min = 0): number {
    const target = Date.UTC(y, m - 1, d, h, min);
    const offsetAt = (ms: number) => {
      const w = this.wall(ms);
      return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(ms / 1000) * 1000;
    };
    let t = target - offsetAt(target);
    t = target - offsetAt(t);
    return t;
  }

  startOfDay(ms: number): number {
    const w = this.wall(ms);
    return this.time(w.y, w.m, w.d);
  }

  addDays(dayStart: number, n: number): number {
    const w = this.wall(dayStart + 12 * HOUR);
    return this.time(w.y, w.m, w.d + n);
  }

  dayKey(ms: number): string {
    const w = this.wall(ms);
    return `${w.y}-${w.m}-${w.d}`;
  }
}

const two = (n: number) => String(n).padStart(2, "0");

// ---------------------------------------------------------------- periods

export type ResolvedPeriod = {
  type: PeriodType;
  start: number; // [start, end)
  end: number;
  label: string; // "Dec 7 - 13, 2026", like the charts' title
  inProgress: boolean; // now falls inside it
  justFinished: boolean; // the period right before the one now is in
  countedEnd: number; // end of the part that has happened: end of today while in progress
  previous: { start: number; end: number } | null; // what it's compared with; null = account didn't exist yet
  comparisonLabel: string; // "last week" · "the same point last week"
};

const PREVIOUS_LABEL: Record<PeriodType, string> = { W: "last week", M: "last month", "6M": "the 6 months before", Y: "last year" };

function periodEnd(type: PeriodType, zone: Zone, start: number): number {
  const w = zone.wall(start);
  if (type === "W") return zone.addDays(start, 7);
  if (type === "M") return zone.time(w.y, w.m + 1, 1);
  if (type === "6M") return zone.time(w.y, w.m + 6, 1);
  return zone.time(w.y + 1, 1, 1);
}

function periodBefore(type: PeriodType, zone: Zone, start: number): number {
  const w = zone.wall(start);
  if (type === "W") return zone.addDays(start, -7);
  if (type === "M") return zone.time(w.y, w.m - 1, 1);
  if (type === "6M") return zone.time(w.y, w.m - 6, 1);
  return zone.time(w.y - 1, 1, 1);
}

function periodLabel(type: PeriodType, zone: Zone, start: number, end: number): string {
  const a = zone.wall(start);
  const b = zone.wall(end - 12 * HOUR); // the last day
  if (type === "W") {
    const md = (w: typeof a) => `${MON[w.m - 1]} ${w.d}`;
    if (a.y !== b.y) return `${md(a)}, ${a.y} - ${md(b)}, ${b.y}`;
    if (a.m !== b.m) return `${md(a)} - ${md(b)}, ${b.y}`;
    return `${md(a)} - ${b.d}, ${b.y}`;
  }
  if (type === "M") return `${MONTH[a.m - 1]} ${a.y}`;
  if (type === "6M") return a.y === b.y ? `${MON[a.m - 1]} - ${MON[b.m - 1]} ${b.y}` : `${MON[a.m - 1]} ${a.y} - ${MON[b.m - 1]} ${b.y}`;
  return String(a.y);
}

// The period of this type that starts at `start`, or null if `start` isn't
// the first moment of such a period in the user's zone (or is in the future).
export function resolvePeriod(type: PeriodType, start: number, zone: Zone, now: number, createdAt: number): ResolvedPeriod | null {
  if (!PERIOD_TYPES.includes(type) || !Number.isFinite(start) || start > now) return null;
  const w = zone.wall(start);
  if (zone.time(w.y, w.m, w.d) !== start) return null; // not a midnight
  if (type === "W" && w.weekday !== 1) return null;
  if ((type === "M" || type === "6M") && w.d !== 1) return null;
  if (type === "Y" && (w.m !== 1 || w.d !== 1)) return null;

  const end = periodEnd(type, zone, start);
  const inProgress = now < end;
  const justFinished = !inProgress && now < periodEnd(type, zone, end);
  const today = zone.startOfDay(now);
  const countedEnd = inProgress ? zone.addDays(today, 1) : end;

  // Compared with the whole period before or, while this one is running,
  // the same number of days from its start (today counts as a day).
  const prevStart = periodBefore(type, zone, start);
  let prevEnd = start;
  if (inProgress) {
    const elapsed = Math.round((countedEnd - start) / (24 * HOUR));
    prevEnd = Math.min(start, zone.addDays(prevStart, elapsed));
  }
  const previous = prevEnd <= createdAt ? null : { start: prevStart, end: prevEnd };

  return {
    type, start, end, inProgress, justFinished, countedEnd, previous,
    label: periodLabel(type, zone, start, end),
    comparisonLabel: inProgress ? `the same point ${PREVIOUS_LABEL[type].replace(/^the /, "in the ")}` : PREVIOUS_LABEL[type],
  };
}

// ---------------------------------------------------------------- helpers

export const MIN_GROUP = 5;
const LATELY_DAYS = 56;
const FULL_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function sessionSeconds(s: InputSession): number {
  return Math.max(0, Math.round((s.endedAt - s.startedAt) / 1000) - s.pausedSeconds);
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
function median(xs: number[]): number {
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
const one = (x: number) => Math.round(x * 10) / 10;

// "4.4 hours" · "1 hour" · "0 hours"
function hoursText(seconds: number): string {
  const h = one(seconds / 3600);
  return `${h} ${h === 1 ? "hour" : "hours"}`;
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// "goal met in 70% of 10 marked sessions", or null with under 5 marked.
function goalsMet(list: InputSession[]): string | null {
  const marked = list.filter((s) => s.outcome !== null);
  if (marked.length < MIN_GROUP) return null;
  const met = marked.filter((s) => s.outcome === "hit").length;
  return `goal met in ${Math.round((met / marked.length) * 100)}% of ${marked.length} marked sessions`;
}

// "9am" · "11:30am" · "12pm"
function clock(zone: Zone, ms: number): string {
  const w = zone.wall(ms);
  const h = w.h % 12 === 0 ? 12 : w.h % 12;
  return `${h}${w.min ? `:${two(w.min)}` : ""}${w.h < 12 ? "am" : "pm"}`;
}
// "9 to 11:30am" · "11am to 1pm"
function clockRange(zone: Zone, a: number, b: number): string {
  const x = clock(zone, a), y = clock(zone, b);
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -2)} to ${y}` : `${x} to ${y}`;
}
const shortDate = (zone: Zone, ms: number) => {
  const w = zone.wall(ms);
  return `${MON[w.m - 1]} ${w.d}`;
};

// Free text from the person, cut to 120 characters. Underscores become
// spaces so nothing in the message looks like a code name.
function cut(text: string | null, n = 120): string | null {
  if (!text) return null;
  const t = text.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

type TimeOfDay = "morning" | "afternoon" | "evening" | "night";
// morning 5am–noon, afternoon noon–5pm, evening 5–9pm, night 9pm–5am (local)
export function timeOfDay(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}
const TIME_NAMES: Record<TimeOfDay, string> = {
  morning: "Mornings (5am to noon)", afternoon: "Afternoons (noon to 5pm)", evening: "Evenings (5 to 9pm)", night: "Nights (9pm to 5am)",
};
const TIME_WORDS: Record<TimeOfDay, string> = { morning: "in the morning", afternoon: "in the afternoon", evening: "in the evening", night: "at night" };

// Calendar events clipped to [a, b), overlaps merged.
function merged(events: CalendarEvent[], a: number, b: number): [number, number][] {
  const spans = events
    .map((e) => [Math.max(+e.start, a), Math.min(+e.end, b)] as [number, number])
    .filter(([x, y]) => y > x)
    .sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const [x, y] of spans) {
    const last = out[out.length - 1];
    if (last && x <= last[1]) last[1] = Math.max(last[1], y);
    else out.push([x, y]);
  }
  return out;
}

const FREE_FROM = 8, FREE_TO = 22, FREE_MIN = 60 * MIN;

// Gaps of an hour or more between 8am and 10pm on the day starting at `day`.
function freeGaps(events: CalendarEvent[], zone: Zone, day: number): [number, number][] {
  const w = zone.wall(day + 12 * HOUR);
  const from = zone.time(w.y, w.m, w.d, FREE_FROM);
  const to = zone.time(w.y, w.m, w.d, FREE_TO);
  const gaps: [number, number][] = [];
  let cursor = from;
  for (const [a, b] of [...merged(events, from, to), [to, to] as [number, number]]) {
    if (a - cursor >= FREE_MIN) gaps.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  return gaps;
}

const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));

// ---------------------------------------------------------------- the input

const KIND: Record<PeriodType, { this: string; last: string; word: string }> = {
  W: { this: "This week", last: "Last week", word: "week" },
  M: { this: "This month", last: "Last month", word: "month" },
  "6M": { this: "These 6 months", last: "The 6 months before", word: "6 months" },
  Y: { this: "This year", last: "Last year", word: "year" },
};
const RESULT: Record<Outcome, string> = { hit: "Goal met.", partly: "Goal partly met.", missed: "Goal missed." };
const WORK_WORDS: Record<WorkType, string> = {
  writing: "writing", building: "building", reading: "reading", planning: "planning", admin: "admin", other: "other work",
};

export type AnalysisText = {
  text: string; // the user message
  sessions: number; // in the period
  latelySessions: number; // in the 8 weeks to the period's end
  calendar: boolean; // calendar facts were included
  calendarEvents: number; // events in the period so far
  freeHours: number; // free time in the period so far, rounded
  angles: string[]; // the kinds of pattern there's enough to go on: "rhythm", "timing", …
};

// "Lately": the 8 weeks to the period's end, never before the account's
// first day, and only up to now.
function latelyWindow(period: ResolvedPeriod, zone: Zone, createdAt: number): [number, number] {
  return [Math.max(zone.addDays(period.end, -LATELY_DAYS), zone.startOfDay(createdAt)), Math.min(period.end, period.countedEnd)];
}

// Sessions in the period and lately: "17 this week, 112 in 8 weeks".
export function sessionCounts(period: ResolvedPeriod, zone: Zone, createdAt: number, sessions: InputSession[]): { period: number; lately: number } {
  const [a, b] = latelyWindow(period, zone, createdAt);
  return {
    period: sessions.filter((s) => s.startedAt >= period.start && s.startedAt < period.end).length,
    lately: sessions.filter((s) => s.startedAt >= a && s.startedAt < b).length,
  };
}

// Which kinds of pattern the text gives Claude enough to go on, by heading.
const ANGLES: [string, string][] = [
  ["Across days", "rhythm"], ["Daily limit, lately", "daily limit"], ["Switching, lately", "switching"],
  ["Timing, lately", "timing"], ["Goals by project, lately", "goals"], ["Calendar", "calendar"],
];

// The first moment sessions are needed from: a day before "lately" (for
// "the day after …"), or the previous period's start if earlier.
export function loadFrom(period: ResolvedPeriod, zone: Zone): number {
  return Math.min(zone.addDays(zone.addDays(period.end, -LATELY_DAYS), -1), period.previous?.start ?? period.start, period.start);
}

// Everything Claude is shown about the period.
//   sessions: finished, not deleted, from loadFrom() to the period's end
//   events:   timed calendar events over the same span plus the next 8
//             days, or null with no calendar (then nothing about it is said)
//   lastTry:  the previous period's "One thing to try", if there was one
export function buildAnalysisText(args: {
  period: ResolvedPeriod;
  zone: Zone;
  now: number;
  createdAt: number;
  sessions: InputSession[];
  events: CalendarEvent[] | null;
  lastTry: string | null;
}): AnalysisText {
  const { period, zone, now, events } = args;
  const k = KIND[period.type];
  const all = [...args.sessions].sort((a, b) => a.startedAt - b.startedAt);
  const between = (a: number, b: number) => all.filter((s) => s.startedAt >= a && s.startedAt < b);
  const firstDay = zone.startOfDay(args.createdAt);

  // Per local day: its sessions, and for each session what came before it that day.
  const dayOf = (ms: number) => zone.startOfDay(ms);
  const byDay = new Map<number, InputSession[]>();
  for (const s of all) {
    const d = dayOf(s.startedAt);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  const daySessions = (d: number) => byDay.get(d) ?? [];
  const daySeconds = (d: number) => sum(daySessions(d).map(sessionSeconds));
  const before = (s: InputSession) => daySessions(dayOf(s.startedAt)).filter((o) => o.startedAt < s.startedAt);

  const current = between(period.start, period.end);
  const previous = period.previous ? between(period.previous.start, period.previous.end) : null;
  const [latelyStart, latelyEnd] = latelyWindow(period, zone, args.createdAt);
  const lately = between(latelyStart, latelyEnd);
  const days = (a: number, b: number) => {
    const out: number[] = [];
    for (let d = Math.max(a, firstDay); d < b; d = zone.addDays(d, 1)) out.push(d);
    return out;
  };

  const sections: string[] = [];
  const section = (title: string, lines: (string | null | false)[]) => {
    const kept = lines.filter((l): l is string => !!l);
    if (kept.length) sections.push(`${title}\n${kept.join("\n")}`);
  };

  // When
  const periodDays = days(period.start, period.end).length;
  const elapsed = days(period.start, period.countedEnd).length;
  const city = zone.name.split("/").pop()!.replace(/_/g, " ");
  section("When", [
    `${k.this} is ${period.label}${period.inProgress ? `, still in progress: ${elapsed} of ${periodDays} days so far` : ""}.`,
    latelyStart > zone.addDays(period.end, -LATELY_DAYS)
      ? `"Lately" means since you started on ${shortDate(zone, latelyStart)}, up to ${shortDate(zone, zone.addDays(period.end, -1))}.`
      : `"Lately" means the 8 weeks from ${shortDate(zone, latelyStart)} to ${shortDate(zone, zone.addDays(period.end, -1))}.`,
    `Times are ${city} time.`,
  ]);

  // Amount
  section("Amount", [
    `${k.this}: ${hoursText(sum(current.map(sessionSeconds)))} over ${plural(current.length, "session")}.`,
    previous
      ? `${k.last}${period.inProgress ? " by the same point" : ""}: ${hoursText(sum(previous.map(sessionSeconds)))} over ${plural(previous.length, "session")}.`
      : `There is nothing to compare with from ${k.last.toLowerCase()}.`,
  ]);

  // Across days
  const counted = days(period.start, period.countedEnd);
  const worked = counted.filter((d) => daySessions(d).length > 0);
  let run = 0, bestRun = 0, gap = 0, bestGap = 0, gapStart = 0, bestGapAt: [number, number] = [0, 0];
  for (const d of counted) {
    if (daySessions(d).length) {
      run++;
      gap = 0;
    } else {
      if (gap === 0) gapStart = d;
      gap++;
      run = 0;
      if (gap > bestGap) [bestGap, bestGapAt] = [gap, [gapStart, d]];
    }
    bestRun = Math.max(bestRun, run);
  }
  const dayName = (d: number) => (period.type === "W" ? FULL_DAYS[zone.wall(d + 12 * HOUR).weekday] : shortDate(zone, d));
  const listDays = (ds: number[]) => (ds.length <= 1 ? ds.map(dayName).join("") : `${ds.slice(0, -1).map(dayName).join(", ")} and ${dayName(ds[ds.length - 1])}`);

  // The day after a day like this, lately: hours and goals met.
  const latelyDays = days(latelyStart, latelyEnd);
  const usualLine = latelyDays.length
    ? `A usual day lately had ${hoursText(sum(latelyDays.map(daySeconds)) / latelyDays.length)} of work${goalsMet(lately) ? `, with ${goalsMet(lately)}` : ""}.`
    : null;
  const nextDayLine = (what: string, trigger: (d: number) => boolean) => {
    const triggers = days(zone.addDays(latelyStart, -1), latelyEnd)
      .filter((d) => trigger(d) && zone.addDays(d, 1) >= latelyStart && zone.addDays(d, 1) < latelyEnd);
    if (triggers.length < MIN_GROUP) return null;
    const next = triggers.map((d) => zone.addDays(d, 1));
    const met = goalsMet(next.flatMap(daySessions));
    return `The day after ${what} (${triggers.length} times lately): ${hoursText(sum(next.map(daySeconds)) / next.length)} of work on average${met ? `, ${met}` : ""}.`;
  };
  const endedLate = (s: InputSession) => zone.wall(s.endedAt).h >= 23 || dayOf(s.endedAt) > dayOf(s.startedAt);

  section("Across days", [
    period.type === "W"
      ? worked.length ? `You worked on ${listDays(worked)}: ${worked.length} of ${counted.length} days.` : `You didn't work on any day ${k.this.toLowerCase()}.`
      : `You worked on ${worked.length} of ${counted.length} days.`,
    bestRun > 1 && `Longest run of days with work: ${bestRun} days in a row.`,
    bestGap > 0 && worked.length > 0 && `Longest stretch without a session: ${plural(bestGap, "day")}${bestGap > 1 ? ` (${dayName(bestGapAt[0])} to ${dayName(bestGapAt[1])})` : ` (${dayName(bestGapAt[0])})`}.`,
    usualLine,
    nextDayLine("a day of 3 hours or more", (d) => daySeconds(d) >= 3 * 3600),
    nextDayLine("a session that ended after 11pm", (d) => daySessions(d).some(endedLate)),
    nextDayLine("a day off", (d) => daySessions(d).length === 0),
  ]);

  // Within a day (this period)
  const lengths = current.map((s) => sessionSeconds(s) / 60);
  const breaks: number[] = [];
  for (const d of worked) {
    const list = daySessions(d);
    for (let i = 1; i < list.length; i++) breaks.push(Math.max(0, list[i].startedAt - list[i - 1].endedAt) / MIN);
  }
  const firstStarts = worked.map((d) => {
    const w = zone.wall(daySessions(d)[0].startedAt);
    return w.h * 60 + w.min;
  });
  const paused = current.filter((s) => s.pausedSeconds > 0);
  // The median first start, to the nearest quarter hour: "9:30am".
  const usualStart = () => {
    const m = Math.round(median(firstStarts) / 15) * 15;
    const h = Math.floor(m / 60) % 24, min = m % 60;
    return `${h % 12 === 0 ? 12 : h % 12}${min ? `:${two(min)}` : ""}${h < 12 ? "am" : "pm"}`;
  };
  section("Within a day", current.length ? [
    `On days you worked, you did ${one(current.length / worked.length)} sessions a day.`,
    `A typical session lasted ${Math.round(median(lengths))} minutes, and ${current.filter((s) => sessionSeconds(s) >= 3600).length} of ${current.length} ran an hour or more.`,
    breaks.length > 0 && `The typical break between sessions on the same day was ${Math.round(median(breaks))} minutes.`,
    `Your first session usually started around ${usualStart()}.`,
    paused.length
      ? `${paused.length} of ${current.length} sessions were paused, typically for ${Math.round(median(paused.map((s) => s.pausedSeconds / 60)))} minutes.`
      : "No session was paused.",
  ] : [`No sessions ${k.this.toLowerCase()}.`]);

  // Daily limit, lately: by hours already worked that day.
  const doneBefore = (s: InputSession) => sum(before(s).map(sessionSeconds)) / 3600;
  const limitLine = (what: string, test: (h: number) => boolean) => {
    const group = lately.filter((s) => test(doneBefore(s)));
    const met = group.length >= MIN_GROUP ? goalsMet(group) : null;
    return met && `${what}: ${met}.`;
  };
  section("Daily limit, lately", [
    limitLine("Sessions with no work yet that day", (h) => h === 0),
    limitLine("Sessions after under 2 hours of work that day", (h) => h > 0 && h < 2),
    limitLine("Sessions after 2 to 4 hours of work that day", (h) => h >= 2 && h <= 4),
    limitLine("Sessions after more than 4 hours of work that day", (h) => h > 4),
  ]);

  // Switching, lately.
  const afterEvent = (s: InputSession) => !!events && events.some((e) => +e.end <= s.startedAt && s.startedAt - +e.end <= 30 * MIN);
  const prevSession = (s: InputSession) => before(s).at(-1);
  const afterOtherProject = (s: InputSession) => !!prevSession(s) && prevSession(s)!.project !== s.project;
  const afterUnfinished = (s: InputSession) => ["partly", "missed"].includes(prevSession(s)?.outcome ?? "");
  const switchLine = (what: string, test: (s: InputSession) => boolean) => {
    const group = lately.filter(test);
    const met = group.length >= MIN_GROUP ? goalsMet(group) : null;
    return met && `${what}: ${met}.`;
  };
  section("Switching, lately", [
    events && switchLine("Sessions starting within 30 minutes after a class or meeting", afterEvent),
    switchLine("Sessions right after a session on a different project the same day", afterOtherProject),
    switchLine("Sessions right after a session the same day whose goal was partly met or missed", afterUnfinished),
    switchLine("All other sessions", (s) => !afterEvent(s) && !afterOtherProject(s) && !afterUnfinished(s)),
  ]);

  // Timing, lately.
  const groupLine = (what: string, group: InputSession[]) => {
    if (group.length < MIN_GROUP) return null;
    const met = goalsMet(group);
    return `${what}: ${hoursText(sum(group.map(sessionSeconds)))} over ${group.length} sessions${met ? `, ${met}` : ""}.`;
  };
  const tod = (s: InputSession) => timeOfDay(zone.wall(s.startedAt).h);
  const TODS: TimeOfDay[] = ["morning", "afternoon", "evening", "night"];
  const TYPES: WorkType[] = ["writing", "building", "reading", "planning", "admin", "other"];
  const weekend = (s: InputSession) => [0, 6].includes(zone.wall(s.startedAt).weekday);
  section("Timing, lately", [
    ...TODS.map((t) => groupLine(TIME_NAMES[t], lately.filter((s) => tod(s) === t))),
    ...TYPES.flatMap((w) => TODS.map((t) => {
      const name = WORK_WORDS[w];
      return groupLine(`${name.charAt(0).toUpperCase()}${name.slice(1)} sessions ${TIME_WORDS[t]}`, lately.filter((s) => s.workType === w && tod(s) === t));
    })),
    groupLine("Weekdays", lately.filter((s) => !weekend(s))),
    groupLine("Weekends", lately.filter(weekend)),
  ]);

  // Goals, lately: per project.
  const projects = [...new Set(lately.map((s) => s.project))].sort();
  section("Goals by project, lately", projects.map((p) => {
    const met = goalsMet(lately.filter((s) => s.project === p));
    return met && `${cut(p, 60)}: ${met}.`;
  }));

  // Calendar.
  let free = 0, calendarEvents = 0;
  if (events) {
    const busy = (a: number, b: number) => sum(merged(events, a, b).map(([x, y]) => y - x)) / 1000;
    let workedFree = 0;
    calendarEvents = events.filter((e) => +e.end > period.start && +e.start < period.countedEnd).length;
    for (const d of counted) {
      for (const [a, b] of freeGaps(events, zone, d)) {
        free += b - a;
        for (const s of daySessions(d)) workedFree += overlap(a, b, s.startedAt, s.endedAt);
      }
    }
    const slots: string[] = [];
    if (period.inProgress || period.justFinished) {
      const tomorrow = zone.addDays(zone.startOfDay(now), 1);
      for (let i = 0; i < 7; i++) {
        const d = zone.addDays(tomorrow, i);
        for (const [a, b] of freeGaps(events, zone, d)) slots.push(`- ${FULL_DAYS[zone.wall(d + 12 * HOUR).weekday]}, ${clockRange(zone, a, b)}`);
      }
    }
    section("Calendar", [
      `Class and meetings: ${hoursText(busy(period.start, period.countedEnd))} ${k.this.toLowerCase()}${period.previous ? `, ${hoursText(busy(period.previous.start, period.previous.end))} ${k.last.toLowerCase()}${period.inProgress ? " by the same point" : ""}` : ""}.`,
      `Free time ${k.this.toLowerCase()} (gaps of an hour or more between 8am and 10pm): about ${hoursText(free / 1000)}, and you worked in ${hoursText(workedFree / 1000)} of it${free > 0 ? ` (${Math.round((workedFree / free) * 100)}%)` : ""}.`,
      slots.length > 0 && `Free time in the next 7 days:\n${slots.join("\n")}`,
    ]);
  }

  // The sessions themselves.
  section(`Sessions ${k.this.toLowerCase()}`, current.length ? current.map((s) => {
    const w = zone.wall(s.startedAt);
    const goal = cut(s.goal);
    const output = cut(s.output);
    return [
      `- ${WEEKDAYS[w.weekday]} ${MON[w.m - 1]} ${w.d}, ${clock(zone, s.startedAt)}, ${Math.round(sessionSeconds(s) / 60)} min, ${cut(s.project, 60)}${s.workType ? `, ${WORK_WORDS[s.workType]}` : ""}.`,
      goal ? `Goal: "${goal}".` : "No goal written.",
      output ? `Output: "${output}".` : "No output written.",
      s.outcome ? RESULT[s.outcome] : "Not marked.",
    ].join(" ");
  }) : ["None."]);

  if (args.lastTry) section(`Last ${k.word}'s "One thing to try"`, [cut(args.lastTry, 600)]);

  const angles = ANGLES.filter(([title]) => sections.some((x) => x.startsWith(`${title}\n`))).map(([, a]) => a);
  if (sections.some((x) => x.startsWith("Sessions ") && !x.endsWith("\nNone."))) angles.push("output");
  return {
    text: sections.join("\n\n"), sessions: current.length, latelySessions: lately.length, calendar: !!events,
    calendarEvents, freeHours: Math.round(free / 3_600_000), angles,
  };
}
