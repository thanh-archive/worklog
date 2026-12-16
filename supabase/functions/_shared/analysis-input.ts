// What analyze-period sends to Claude: every number about a period, worked
// out here in code. Claude never does math; it only reads these.
//
// Pure: everything comes from the arguments (sessions, calendar events, the
// user's time zone and `now`), so it's tested with fixed fixtures. Period
// boundaries and the "at this point last week" rule match the charts
// (src/lib/periods.ts); analysis-input.test.ts checks they agree.
//
// Only day-level facts about `now` are used (which day it is), so the input,
// and its hash, stay the same all day until a session is added or edited.

export type PeriodType = "W" | "M" | "6M" | "Y";
export const PERIOD_TYPES: PeriodType[] = ["W", "M", "6M", "Y"];
export type Outcome = "hit" | "partly" | "missed";

// A finished, not-deleted session.
export type InputSession = {
  startedAt: number; // ms
  endedAt: number;
  pausedSeconds: number;
  project: string; // project name, or "Explore"
  goal: string | null;
  output: string | null;
  outcome: Outcome | null;
};

export type CalendarEvent = { start: Date; end: Date; title: string };

const MIN = 60_000;
const HOUR = 60 * MIN;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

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

// The pattern window: the longer of 8 weeks or the period itself, ending at
// the period's end.
export function baselineWindow(period: ResolvedPeriod, zone: Zone): { start: number; end: number; span: string } {
  const eightWeeks = zone.addDays(period.end, -56);
  if (period.start <= eightWeeks) {
    return { start: period.start, end: period.end, span: period.type === "6M" ? "6 months" : period.type === "Y" ? "12 months" : "8 weeks" };
  }
  return { start: eightWeeks, end: period.end, span: "8 weeks" };
}

// ---------------------------------------------------------------- numbers

const round1 = (x: number) => Math.round(x * 10) / 10;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

export function sessionSeconds(s: InputSession): number {
  return Math.max(0, Math.round((s.endedAt - s.startedAt) / 1000) - s.pausedSeconds);
}

type TimeOfDay = "morning" | "afternoon" | "evening" | "night";
// morning 5–12, afternoon 12–17, evening 17–21, night 21–5 (local)
export function timeOfDay(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

type LengthBucket = "<30" | "30-60" | "60-90" | "90+";
function lengthBucket(minutes: number): LengthBucket {
  if (minutes < 30) return "<30";
  if (minutes < 60) return "30-60";
  if (minutes < 90) return "60-90";
  return "90+";
}

// How sessions with a goal turned out.
export type HitCount = { sessions: number; with_outcome: number; hit: number; hit_rate: number | null };
function hitCount(list: InputSession[]): HitCount {
  const withOutcome = list.filter((s) => s.outcome !== null).length;
  const hit = list.filter((s) => s.outcome === "hit").length;
  return { sessions: list.length, with_outcome: withOutcome, hit, hit_rate: pct(hit, withOutcome) };
}

function groupHits<K extends string>(list: InputSession[], keys: readonly K[], keyOf: (s: InputSession) => K): Record<K, HitCount> {
  const out = {} as Record<K, HitCount>;
  for (const k of keys) out[k] = hitCount(list.filter((s) => keyOf(s) === k));
  return out;
}

export type PeriodStats = {
  hours: number;
  sessions: number;
  with_outcome: number;
  hit: number;
  hit_rate: number | null; // % of sessions with an outcome that hit
  days_active: number;
  avg_session_min: number | null;
  by_day: Record<(typeof DAYS_MON_FIRST)[number], { hours: number; sessions: number }>;
  time_of_day: Record<TimeOfDay, { hours: number; sessions: number }>;
  projects: { name: string; hours: number; share: number }[]; // share: % of hours
};

function periodStats(list: InputSession[], zone: Zone): PeriodStats {
  const seconds = list.reduce((a, s) => a + sessionSeconds(s), 0);
  const hits = hitCount(list);
  const byDay = Object.fromEntries(DAYS_MON_FIRST.map((d) => [d, { hours: 0, sessions: 0 }])) as PeriodStats["by_day"];
  const tod = { morning: { hours: 0, sessions: 0 }, afternoon: { hours: 0, sessions: 0 }, evening: { hours: 0, sessions: 0 }, night: { hours: 0, sessions: 0 } };
  const byProject = new Map<string, number>();
  for (const s of list) {
    const w = zone.wall(s.startedAt);
    const sec = sessionSeconds(s);
    const day = byDay[WEEKDAYS[w.weekday] as keyof typeof byDay];
    day.hours += sec / 3600;
    day.sessions += 1;
    const t = tod[timeOfDay(w.h)];
    t.hours += sec / 3600;
    t.sessions += 1;
    byProject.set(s.project, (byProject.get(s.project) ?? 0) + sec);
  }
  for (const v of [...Object.values(byDay), ...Object.values(tod)]) v.hours = round1(v.hours);
  return {
    hours: round1(seconds / 3600),
    sessions: list.length,
    with_outcome: hits.with_outcome,
    hit: hits.hit,
    hit_rate: hits.hit_rate,
    days_active: new Set(list.map((s) => zone.dayKey(s.startedAt))).size,
    avg_session_min: list.length ? Math.round(seconds / 60 / list.length) : null,
    by_day: byDay,
    time_of_day: tod,
    projects: [...byProject]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, sec]) => ({ name, hours: round1(sec / 3600), share: pct(sec, seconds) ?? 0 })),
  };
}

const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

// Hours of calendar events in [start, end), overlaps counted once.
function busyHours(events: CalendarEvent[], start: number, end: number): number {
  const spans = events
    .map((e) => [Math.max(+e.start, start), Math.min(+e.end, end)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let curA = -1, curB = -1;
  for (const [a, b] of spans) {
    if (a > curB) {
      total += curB - curA;
      [curA, curB] = [a, b];
    } else curB = Math.max(curB, b);
  }
  total += curB - curA;
  return round1(total / HOUR);
}

// ---------------------------------------------------------------- context

export type SessionContext = "after_event" | "first_of_day" | "open";
const AFTER_EVENT_MS = 30 * MIN;

// What came just before each session: a calendar event that ended 30
// minutes or less before it started, else the day's first session, else
// nothing in particular. Without a calendar, never "after_event".
function contextOf(s: InputSession, earlierSameDay: boolean, events: CalendarEvent[] | null): { context: SessionContext; event?: string } {
  if (events) {
    let best: CalendarEvent | null = null;
    for (const e of events) {
      const end = +e.end;
      if (end <= s.startedAt && s.startedAt - end <= AFTER_EVENT_MS && (!best || end > +best.end)) best = e;
    }
    if (best) return { context: "after_event", event: best.title };
  }
  return { context: earlierSameDay ? "open" : "first_of_day" };
}

// ---------------------------------------------------------------- open blocks

const DAY_FROM = 8, DAY_TO = 21, MIN_BLOCK = 90, MAX_BLOCKS = 8;

// Free stretches of 90+ minutes between 8:00 and 21:00 on the next 7 days
// (tomorrow on), around calendar events. At most 8, earliest first.
function openBlocks(events: CalendarEvent[], zone: Zone, now: number) {
  const out: { day: string; start: string; end: string; minutes: number }[] = [];
  const tomorrow = zone.addDays(zone.startOfDay(now), 1);
  for (let i = 0; i < 7 && out.length < MAX_BLOCKS; i++) {
    const day = zone.addDays(tomorrow, i);
    const w = zone.wall(day + 12 * HOUR);
    const from = zone.time(w.y, w.m, w.d, DAY_FROM);
    const to = zone.time(w.y, w.m, w.d, DAY_TO);
    const busy = events
      .map((e) => [Math.max(+e.start, from), Math.min(+e.end, to)] as const)
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    let cursor = from;
    for (const [a, b] of [...busy, [to, to] as const]) {
      if (a - cursor >= MIN_BLOCK * MIN && out.length < MAX_BLOCKS) {
        const s = zone.wall(cursor), e = zone.wall(a);
        out.push({ day: `${WEEKDAYS[w.weekday]} ${MON[w.m - 1]} ${w.d}`, start: `${two(s.h)}:${two(s.min)}`, end: `${two(e.h)}:${two(e.min)}`, minutes: Math.round((a - cursor) / MIN) });
      }
      cursor = Math.max(cursor, b);
    }
  }
  return out;
}

// ---------------------------------------------------------------- the input

const cut = (text: string | null, n = 120) => {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || null;
};

export type AnalysisInput = ReturnType<typeof buildAnalysisInput>;

// Everything Claude is shown about the period.
//   sessions: every session that could matter, any order (from the baseline
//             start, or the previous period's start if earlier, to the
//             period's end)
//   events:   timed calendar events over the same span plus the next 7
//             days, or null when no calendar is connected (or none could be
//             read): then no calendar fields are sent at all
export function buildAnalysisInput(args: {
  period: ResolvedPeriod;
  zone: Zone;
  now: number;
  sessions: InputSession[];
  events: CalendarEvent[] | null;
}) {
  const { period, zone, now, events } = args;
  const all = [...args.sessions].sort((a, b) => a.startedAt - b.startedAt);
  const between = (a: number, b: number) => all.filter((s) => s.startedAt >= a && s.startedAt < b);

  const current = between(period.start, period.end);
  const previous = period.previous ? between(period.previous.start, period.previous.end) : null;
  const baseline = baselineWindow(period, zone);
  const base = between(baseline.start, baseline.end);

  // `all` is sorted by start, so the day's first session is the one whose
  // neighbour before it started on another day.
  const context = new Map(all.map((s, i) => [s, contextOf(s, i > 0 && zone.dayKey(all[i - 1].startedAt) === zone.dayKey(s.startedAt), events)]));
  const thisStats = periodStats(current, zone);
  const prevStats = previous ? periodStats(previous, zone) : null;

  const w = (ms: number) => zone.wall(ms);
  const localStart = (ms: number) => {
    const x = w(ms);
    return `${WEEKDAYS[x.weekday]} ${x.y}-${two(x.m)}-${two(x.d)} ${two(x.h)}:${two(x.min)}`;
  };

  return {
    this_period: thisStats,
    previous_period: prevStats,
    change_vs_previous: prevStats && {
      hours_pct: change(thisStats.hours, prevStats.hours),
      sessions_pct: change(thisStats.sessions, prevStats.sessions),
      hit_rate_points: thisStats.hit_rate !== null && prevStats.hit_rate !== null ? thisStats.hit_rate - prevStats.hit_rate : null,
      days_active_pct: change(thisStats.days_active, prevStats.days_active),
      avg_session_min_pct: thisStats.avg_session_min !== null && prevStats.avg_session_min ? change(thisStats.avg_session_min, prevStats.avg_session_min) : null,
    },
    sessions: current.map((s) => {
      const c = context.get(s)!;
      return {
        start: localStart(s.startedAt),
        minutes: Math.round(sessionSeconds(s) / 60),
        project: s.project,
        context: c.context,
        ...(c.event !== undefined ? { after_event: cut(c.event) } : {}),
        goal: cut(s.goal),
        output: cut(s.output),
        outcome: s.outcome ?? "none",
      };
    }),
    ...(events && {
      calendar_hours: {
        this_period: busyHours(events, period.start, period.countedEnd),
        previous_period: period.previous ? busyHours(events, period.previous.start, period.previous.end) : null,
      },
      sessions_after_event: hitCount(current.filter((s) => context.get(s)!.context === "after_event")),
    }),
    baseline: {
      span: baseline.span,
      from: localStart(baseline.start).slice(4, 14),
      to: localStart(zone.addDays(baseline.end, -1)).slice(4, 14),
      ...hitCount(base),
      by_length_min: groupHits(base, ["<30", "30-60", "60-90", "90+"] as const, (s) => lengthBucket(sessionSeconds(s) / 60)),
      by_start_time: groupHits(base, ["morning", "afternoon", "evening", "night"] as const, (s) => timeOfDay(w(s.startedAt).h)),
      by_context: events
        ? groupHits(base, ["after_event", "first_of_day", "open"] as const, (s) => context.get(s)!.context)
        : groupHits(base, ["first_of_day", "open"] as const, (s) => context.get(s)!.context as "first_of_day" | "open"),
    },
    ...(events && (period.inProgress || period.justFinished) && { next_period_open_blocks: openBlocks(events, zone, now) }),
  };
}

// The user message: labels, time zone, then the numbers as JSON.
export function userMessage(period: ResolvedPeriod, zone: Zone, input: AnalysisInput): string {
  return [
    `Period: ${period.label}${period.inProgress ? " (still in progress)" : ""}`,
    `Compared with: ${period.previous ? period.comparisonLabel : "nothing (no earlier data)"}`,
    `Time zone: ${zone.name}`,
    "",
    "<input>",
    JSON.stringify(input),
    "</input>",
  ].join("\n");
}
