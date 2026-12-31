// Calculations from SPEC.md §3, plus text formats. Nothing here is stored;
// it's all worked out from sessions every time.
import type { Session } from "../data";

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- time zone

// SPEC.md: "A day starts at midnight in the user's time_zone." Every day
// calculation and date format below uses this zone. The store sets it from
// the users row once data loads; until then it's the browser's zone.
let zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
let partsFormat = makePartsFormat(zone);

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function setTimeZone(tz: string) {
  try {
    partsFormat = makePartsFormat(tz);
    zone = tz;
  } catch {
    // Unknown zone name: keep the current one.
  }
}

export function getTimeZone(): string {
  return zone;
}

function makePartsFormat(tz: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", weekday: "short",
    hour: "numeric", minute: "numeric", second: "numeric",
  });
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// The wall-clock date and time at `ms` in the user's zone.
function wall(ms: number) {
  const p: Record<string, string> = {};
  for (const { type, value } of partsFormat.formatToParts(ms)) p[type] = value;
  return {
    y: +p.year, m: +p.month, d: +p.day, weekday: WEEKDAYS.indexOf(p.weekday),
    h: +p.hour, min: +p.minute, s: +p.second,
  };
}

// The moment (ms) when the user's zone shows y-m-d 00:00. Months and days
// may overflow (day 32 = next month), like Date.UTC.
function zonedMidnight(y: number, m: number, d: number): number {
  return zonedTime(y, m, d, 0, 0);
}

// The moment (ms) when the user's zone shows y-m-d h:min.
function zonedTime(y: number, m: number, d: number, h: number, min: number): number {
  const target = Date.UTC(y, m - 1, d, h, min);
  const offsetAt = (ms: number) => {
    const w = wall(ms);
    return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(ms / 1000) * 1000;
  };
  let t = target - offsetAt(target);
  t = target - offsetAt(t); // second pass settles daylight-saving changes
  return t;
}

// For <input type="datetime-local">, in the user's zone (not the browser's):
// 1795400000000 ⇄ "2026-11-22T14:30".
export function toLocalInput(ms: number): string {
  const w = wall(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${w.y}-${two(w.m)}-${two(w.d)}T${two(w.h)}:${two(w.min)}`;
}

export function fromLocalInput(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return zonedTime(+m[1], +m[2], +m[3], +m[4], +m[5]);
}

// ---------------------------------------------------------------- days

// Midnight of the day `ms` falls on, in the user's time zone.
export function startOfDay(ms: number): number {
  const w = wall(ms);
  return zonedMidnight(w.y, w.m, w.d);
}

// Midnight `n` days after the day that starts at `dayStart`.
export function addDays(dayStart: number, n: number): number {
  const w = wall(dayStart + 12 * 60 * 60 * 1000); // noon: safe on 23- and 25-hour days
  return zonedMidnight(w.y, w.m, w.d + n);
}

export function dayKey(ms: number): string {
  const w = wall(ms);
  return `${w.y}-${w.m}-${w.d}`;
}

// The calendar date `ms` falls on in the user's zone: month 1–12,
// weekday 0 = Sunday.
export function dateParts(ms: number): { y: number; m: number; d: number; weekday: number } {
  const w = wall(ms);
  return { y: w.y, m: w.m, d: w.d, weekday: w.weekday };
}

// Midnight of y-m-d in the user's zone (month 1–12). Months and days may
// overflow (month 13 = next January, day 0 = last day of the month before).
export function startOfDate(y: number, m: number, d: number): number {
  return zonedMidnight(y, m, d);
}

// Day of the month (1–31) in the user's zone.
export function dayOfMonth(ms: number): number {
  return wall(ms).d;
}

// Sunday that starts the week `ms` is in.
export function startOfWeek(ms: number): number {
  const day = startOfDay(ms);
  return addDays(day, -wall(day + 12 * 60 * 60 * 1000).weekday);
}

// Monday that starts the Monday–Sunday week `ms` is in (Recap's "Nth
// session this week"; the calendar and bars use Sunday weeks).
export function startOfWeekMonday(ms: number): number {
  const sunday = startOfWeek(ms);
  return startOfDay(ms) === sunday ? addDays(sunday, -6) : addDays(sunday, 1);
}

// ---------------------------------------------------------------- sessions

// Session length = ended − started − paused time.
export function sessionSeconds(s: Session): number {
  return Math.max(0, Math.round((s.endedAt - s.startedAt) / 1000) - s.pausedSeconds);
}

// Seconds worked per day. A session counts on the day it started.
export function secondsByDay(sessions: Session[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const s of sessions) {
    const k = dayKey(s.startedAt);
    map.set(k, (map.get(k) ?? 0) + sessionSeconds(s));
  }
  return map;
}

export function sessionsOnDay(sessions: Session[], dayStart: number): Session[] {
  const end = addDays(dayStart, 1);
  return sessions.filter((s) => s.startedAt >= dayStart && s.startedAt < end);
}

export function sessionsBetween(sessions: Session[], from: number, to: number): Session[] {
  return sessions.filter((s) => s.startedAt >= from && s.startedAt < to);
}

export function totalSeconds(sessions: Session[]): number {
  return sessions.reduce((sum, s) => sum + sessionSeconds(s), 0);
}

// ---------------------------------------------------------------- streak

const STREAK_MIN_SECONDS = 30 * 60;

// Days that count: at least one session of 30 minutes or more (as dayKey).
export function countingDays(sessions: Session[]): Set<string> {
  const set = new Set<string>();
  for (const s of sessions) if (sessionSeconds(s) >= STREAK_MIN_SECONDS) set.add(dayKey(s.startedAt));
  return set;
}

// Count back day by day. If today doesn't count yet, start from yesterday.
export function currentStreak(sessions: Session[], now: number): number {
  const days = countingDays(sessions);
  let day = startOfDay(now);
  if (!days.has(dayKey(day))) day = addDays(day, -1);
  let n = 0;
  while (days.has(dayKey(day))) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

// ---------------------------------------------------------------- calendar

// Activity level 0–4 for a day's total (colors --heat-0 … --heat-4).
export function heatLevel(seconds: number): number {
  const h = seconds / 3600;
  if (h <= 0) return 0;
  if (h < 1) return 1;
  if (h < 2) return 2;
  if (h < 3) return 3;
  return 4;
}

// `weeks` columns, each Sunday→Saturday, ending with this week.
export type CalendarDay = { start: number; future: boolean; today: boolean };
export function calendarWeeks(now: number, weeks: number): CalendarDay[][] {
  const today = startOfDay(now);
  const firstSunday = addDays(startOfWeek(now), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const start = addDays(firstSunday, w * 7 + d);
      return { start, future: start > today, today: start === today };
    }),
  );
}

// Month name above each column that holds the 1st of a month. The first
// column also gets its month, unless a new month starts within 2 columns.
export function monthLabels(columns: CalendarDay[][]): string[] {
  const month = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", timeZone: zone });
  const hasFirst = (col: CalendarDay[]) => col.find((d) => dayOfMonth(d.start + 12 * 60 * 60 * 1000) === 1);
  return columns.map((col, i) => {
    const first = hasFirst(col);
    if (first) return month(first.start);
    if (i === 0 && !columns.slice(1, 3).some(hasFirst)) return month(col[0].start);
    return "";
  });
}

// This week, Sunday→Saturday, with seconds per day.
export function weekBars(sessions: Session[], now: number) {
  const byDay = secondsByDay(sessions);
  const sunday = startOfWeek(now);
  const today = startOfDay(now);
  return ["S", "M", "T", "W", "T", "F", "S"].map((label, i) => {
    const start = addDays(sunday, i);
    return { label, start, seconds: byDay.get(dayKey(start)) ?? 0, today: start === today, future: start > today };
  });
}

// ---------------------------------------------------------------- Home stats

// The four numbers on Home, worked out from raw sessions every time
// (SPEC.md: never stored).
// - window: the calendar's weeks, up to today
// - daily average: window hours ÷ days, counted from the first day with a
//   session in the window (so a new account isn't divided by 26 weeks)
export function homeStats(sessions: Session[], now: number, weeks: number) {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const windowStart = calendarWeeks(now, weeks)[0][0].start;
  const inWindow = sessionsBetween(sessions, windowStart, tomorrow);
  const windowSeconds = totalSeconds(inWindow);
  const firstDay = inWindow.length ? startOfDay(Math.min(...inWindow.map((s) => s.startedAt))) : today;
  let days = 0;
  for (let d = firstDay; d < tomorrow; d = addDays(d, 1)) days++;
  return {
    windowSeconds,
    streakDays: currentStreak(sessions, now),
    weekSeconds: totalSeconds(sessionsBetween(sessions, startOfWeek(now), tomorrow)),
    dailyAverageSeconds: windowSeconds / days,
  };
}

// ---------------------------------------------------------------- formats

const pad = (n: number) => String(n).padStart(2, "0");

// 1:24:37
export function formatClock(sec: number): string {
  return `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
}

// 45m · 1h 05m · 2h 42m
export function formatHM(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor(sec / 60) % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m`;
}

// 45m (Track's "Today" list)
export function formatMinutes(sec: number): string {
  return `${Math.floor(sec / 60)}m`;
}

// Minutes under an hour, then hours: 12m · 12.5h · 31h · 486h (nothing yet: 0h)
export function formatHours(sec: number): string {
  if (sec > 0 && sec < 3600) return sec < 60 ? "<1m" : formatMinutes(sec);
  const h = sec / 3600;
  if (h >= 100) return `${Math.round(h)}h`;
  return `${Number(h.toFixed(1))}h`;
}

// 9:12 AM
export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
}

// 9:12 – 10:37 AM (or 11:40 AM – 12:20 PM)
export function formatTimeRange(start: number, end: number): string {
  const a = formatTime(start);
  const b = formatTime(end);
  const [aTime, aAmPm] = a.split(" ");
  return aAmPm === b.split(" ")[1] ? `${aTime} – ${b}` : `${a} – ${b}`;
}

// Thursday, November 19
export function formatLongDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: zone });
}

// Today · Yesterday · Tuesday, November 17
export function formatDayHeading(dayStart: number, now: number): string {
  const today = startOfDay(now);
  if (dayStart === today) return "Today";
  if (dayStart === addDays(today, -1)) return "Yesterday";
  return formatLongDate(dayStart);
}

// 1st 2nd 3rd 4th 11th 12th 13th 21st
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

// just now · 2 min ago · 3 h ago · Tuesday
export function formatAgo(ms: number, now: number): string {
  const min = Math.floor((now - ms) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: zone });
}

// November
export function formatMonth(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { month: "long", timeZone: zone });
}

export { DAY_MS };
