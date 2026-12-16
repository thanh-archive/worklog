// A fixed, regular history for analysis-input tests: every week from
// Oct 19 to Dec 13 2026 (New York time) is the same.
//   Mon  9–10 Thesis writing (met) · 2–3pm Worklog building (missed)
//   Tue  9–10 Thesis writing (met) · 2–3pm Worklog building (met)
//   Wed  same as Tue, plus 10:30–11:30pm Worklog building (missed)
//   Thu  9–noon Thesis writing (met) · 1–2:30pm Worklog building (partly)
//   Sat  10–11 Explore reading (met)
//   Fri and Sun off. Class every Mon and Wed 12:30–1:45pm through Dec 23.
import { type CalendarEvent, type InputSession, Zone } from "./analysis-input";

export const zone = new Zone("America/New_York");
export const at = (m: number, d: number, h: number, min = 0) => zone.time(2026, m, d, h, min);

const s = (start: number, minutes: number, project: string, workType: InputSession["workType"], outcome: InputSession["outcome"], goal: string, output: string): InputSession =>
  ({ startedAt: start, endedAt: start + minutes * 60_000, pausedSeconds: 0, project, workType, outcome, goal, output });

export function history(): InputSession[] {
  const out: InputSession[] = [];
  for (let monday = at(10, 19, 0); monday < at(12, 14, 0); monday = zone.addDays(monday, 7)) {
    const day = (n: number, h: number, min = 0) => {
      const d = zone.wall(zone.addDays(monday, n) + 12 * 3_600_000);
      return zone.time(d.y, d.m, d.d, h, min);
    };
    out.push(
      s(day(0, 9), 60, "Thesis", "writing", "hit", "Draft chapter 3", "Intro section done"),
      s(day(0, 14), 60, "Worklog", "building", "missed", "Ship the charts tab", "Got stuck on the ring"),
      s(day(1, 9), 60, "Thesis", "writing", "hit", "Draft chapter 3", "Section 3.2 done"),
      s(day(1, 14), 60, "Worklog", "building", "hit", "Fix the ring", "Ring works"),
      s(day(2, 9), 60, "Thesis", "writing", "hit", "Edit 3.2", "Edited"),
      s(day(2, 14), 60, "Worklog", "building", "hit", "Tests for periods", "Tests pass"),
      s(day(2, 22, 30), 60, "Worklog", "building", "missed", "Refactor store", "Half done"),
      s(day(3, 9), 180, "Thesis", "writing", "hit", "Write 3.3", "3.3 drafted"),
      s(day(3, 13), 90, "Worklog", "building", "partly", "Calendar import", "Parser only"),
      s(day(5, 10), 60, "Explore", "reading", "hit", "Read about RRULE", "Notes taken"),
    );
  }
  return out;
}

export function classes(): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (let monday = at(10, 19, 0); monday < at(12, 24, 0); monday = zone.addDays(monday, 7)) {
    for (const n of [0, 2]) {
      const d = zone.wall(zone.addDays(monday, n) + 12 * 3_600_000);
      if (zone.time(d.y, d.m, d.d) >= at(12, 24, 0)) continue;
      out.push({ start: new Date(zone.time(d.y, d.m, d.d, 12, 30)), end: new Date(zone.time(d.y, d.m, d.d, 13, 45)), title: "STRAT 1200 Strategy" });
    }
  }
  return out;
}
