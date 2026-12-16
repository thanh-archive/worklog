// Charts: period boundaries, bar grouping and comparisons, like Apple
// Health. Pure: everything is worked out from `now` and the sessions given,
// and every day boundary comes from stats.ts, so it follows the user's
// time zone.
//
//   W   Monday–Sunday, one bar per day
//   M   a calendar month, one bar per day
//   6M  six calendar months (this month and the five before), one bar per
//       Monday-start week, cut at the period's edges
//   Y   a calendar year, one bar per month
//
// A session counts in the bar and period its start falls in (as everywhere
// else in the app). Callers pass finished, not-deleted sessions only: the
// store's `sessions` list is exactly that.
import type { Session } from "../data";
import { addDays, dateParts, sessionSeconds, startOfDate, startOfDay, startOfWeekMonday } from "./stats";

export type PeriodKind = "W" | "M" | "6M" | "Y";
export const PERIOD_KINDS: PeriodKind[] = ["W", "M", "6M", "Y"];

export type Bar = {
  start: number; // [start, end)
  end: number;
  label: string; // under the bar ("" = no label)
  title: string; // tooltip
  future: boolean; // starts after now: drawn empty, left out of the average
};

export type Period = {
  kind: PeriodKind;
  offset: number; // 0 = the period we're in, 1 = the one before, …
  start: number; // [start, end)
  end: number;
  label: string; // the page title: "Dec 7 - 13, 2026"
  unit: "day" | "week" | "month"; // what one bar is
  bars: Bar[];
  partial: boolean; // now falls inside it: not over yet
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const monthDay = (ms: number) => {
  const p = dateParts(ms);
  return `${MON[p.m - 1]} ${p.d}`;
};

// Whole days from `a` to `b` (both midnights). Rounding absorbs 23- and
// 25-hour days.
function daysBetween(a: number, b: number): number {
  return Math.round((b - a) / 86_400_000);
}

// "Dec 7 - 13, 2026" · "Nov 30 - Dec 6, 2026" · "Dec 28, 2026 - Jan 3, 2027"
function weekLabel(first: number, last: number): string {
  const a = dateParts(first);
  const b = dateParts(last);
  if (a.y !== b.y) return `${monthDay(first)}, ${a.y} - ${monthDay(last)}, ${b.y}`;
  if (a.m !== b.m) return `${monthDay(first)} - ${monthDay(last)}, ${b.y}`;
  return `${monthDay(first)} - ${b.d}, ${b.y}`;
}

// The period of this kind `offset` steps before the one `now` is in.
export function getPeriod(kind: PeriodKind, now: number, offset = 0): Period {
  const { y, m } = dateParts(now);
  const bars: Omit<Bar, "future">[] = [];
  let start: number, end: number, label: string, unit: Period["unit"];

  if (kind === "W") {
    start = addDays(startOfWeekMonday(now), -7 * offset);
    end = addDays(start, 7);
    for (let i = 0; i < 7; i++) {
      const s = addDays(start, i);
      bars.push({ start: s, end: addDays(start, i + 1), label: DOW[i], title: `${DOW[i]}, ${monthDay(s)}` });
    }
    label = weekLabel(start, addDays(start, 6));
    unit = "day";
  } else if (kind === "M") {
    start = startOfDate(y, m - offset, 1);
    end = startOfDate(y, m - offset + 1, 1);
    const days = daysBetween(start, end);
    for (let i = 0; i < days; i++) {
      const s = addDays(start, i);
      // Day 1, then every 5th day: 1 5 10 15 20 25 30
      bars.push({ start: s, end: addDays(start, i + 1), label: i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : "", title: monthDay(s) });
    }
    const p = dateParts(start);
    label = `${MONTH[p.m - 1]} ${p.y}`;
    unit = "day";
  } else if (kind === "6M") {
    end = startOfDate(y, m - 6 * offset + 1, 1);
    start = startOfDate(y, m - 6 * offset - 5, 1);
    // Monday-start weeks, the first and last cut at the period's edges. A
    // week across New Year stays one bar.
    let lastMonth = -1;
    for (let w = startOfWeekMonday(start); w < end; w = addDays(w, 7)) {
      const s = Math.max(w, start);
      const e = Math.min(addDays(w, 7), end);
      const month = dateParts(s).m;
      bars.push({ start: s, end: e, label: month !== lastMonth ? MON[month - 1] : "", title: `Week of ${monthDay(s)}` });
      lastMonth = month;
    }
    const a = dateParts(start);
    const b = dateParts(addDays(end, -1));
    label = a.y === b.y ? `${MON[a.m - 1]} - ${MON[b.m - 1]} ${b.y}` : `${MON[a.m - 1]} ${a.y} - ${MON[b.m - 1]} ${b.y}`;
    unit = "week";
  } else {
    start = startOfDate(y - offset, 1, 1);
    end = startOfDate(y - offset + 1, 1, 1);
    for (let i = 0; i < 12; i++) {
      bars.push({ start: startOfDate(y - offset, i + 1, 1), end: startOfDate(y - offset, i + 2, 1), label: MON[i][0], title: `${MONTH[i]} ${y - offset}` });
    }
    label = String(y - offset);
    unit = "month";
  }

  return {
    kind, offset, start, end, label, unit,
    bars: bars.map((b) => ({ ...b, future: b.start > now })),
    partial: now >= start && now < end,
  };
}

// How far back the ‹ button can go: the period the account was created in.
export function maxOffset(kind: PeriodKind, now: number, createdAt: number): number {
  let k = 0;
  while (k < 5000 && getPeriod(kind, now, k).start > createdAt) k++;
  return k;
}

// What the period is compared with: the whole previous period or, while
// this one isn't over, the same number of days from the previous period's
// start ("9.2h at this point last month"). Today counts as an elapsed day.
// null when the account didn't exist yet in that window: no earlier data.
export function comparisonWindow(period: Period, now: number, createdAt: number): { start: number; end: number } | null {
  const prev = getPeriod(period.kind, now, period.offset + 1);
  let end = prev.end;
  if (period.partial) {
    const elapsed = daysBetween(period.start, addDays(startOfDay(now), 1));
    end = Math.min(prev.end, addDays(prev.start, elapsed));
  }
  if (end <= createdAt) return null;
  return { start: prev.start, end };
}

export const EXPLORE_KEY = "explore";

export type Totals = {
  seconds: number;
  sessions: number;
  byProject: Map<string, number>; // seconds per project id, or EXPLORE_KEY
};

// Hours and sessions that started in [start, end).
export function totalsBetween(sessions: Session[], start: number, end: number): Totals {
  const t: Totals = { seconds: 0, sessions: 0, byProject: new Map() };
  for (const s of sessions) {
    if (s.startedAt < start || s.startedAt >= end) continue;
    const sec = sessionSeconds(s);
    const key = s.projectId ?? EXPLORE_KEY;
    t.seconds += sec;
    t.sessions += 1;
    t.byProject.set(key, (t.byProject.get(key) ?? 0) + sec);
  }
  return t;
}

// Seconds per bar; null for bars still in the future.
export function barSeconds(sessions: Session[], period: Period): (number | null)[] {
  const out: (number | null)[] = period.bars.map((b) => (b.future ? null : 0));
  for (const s of sessions) {
    if (s.startedAt < period.start || s.startedAt >= period.end) continue;
    const i = period.bars.findIndex((b) => s.startedAt >= b.start && s.startedAt < b.end);
    if (i >= 0 && out[i] !== null) out[i]! += sessionSeconds(s);
  }
  return out;
}

// Average per bar over the bars that have started (empty days count as 0).
export function averageOf(values: (number | null)[]): number {
  const real = values.filter((v): v is number => v !== null);
  return real.length ? real.reduce((a, b) => a + b, 0) / real.length : 0;
}

// Whole-percent change; null when there's nothing to compare with.
export function percentChange(current: number, previous: number | null): number | null {
  if (previous === null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
