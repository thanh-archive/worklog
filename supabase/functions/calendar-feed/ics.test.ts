// The calendar file format (RFC 5545) built by ics.ts.
import { describe, expect, it } from "vitest";
import { buildCalendar, escapeText, fold, utc, type FeedSession } from "./ics";

const session = (over: Partial<FeedSession> = {}): FeedSession => ({
  id: "4d2c1a9e-0000-4000-8000-000000000001",
  goal: "Draft section 3.2",
  outcome: "hit",
  output: "Wrote 1,200 words; outline done",
  started_at: "2026-11-22T14:30:05.123+00:00",
  ended_at: "2026-11-22T16:05:00+00:00",
  project_name: "Thesis",
  ...over,
});

// Unfold continuation lines and split, the way a calendar app reads it.
const read = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

describe("the calendar", () => {
  it("is a complete calendar with CRLF line endings", () => {
    const ics = buildCalendar([session()]);
    const lines = read(ics);
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines).toContain("PRODID:-//Worklog//Sessions//EN");
    expect(lines.at(-2)).toBe("END:VCALENDAR");
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/); // no bare line breaks
  });

  it("with no sessions is still a valid, empty calendar", () => {
    const lines = read(buildCalendar([]));
    expect(lines).toContain("BEGIN:VCALENDAR");
    expect(lines).not.toContain("BEGIN:VEVENT");
  });

  it("has one event per session", () => {
    const ics = buildCalendar([session(), session({ id: "4d2c1a9e-0000-4000-8000-000000000002" })]);
    expect(read(ics).filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
  });
});

describe("each event", () => {
  const lines = read(buildCalendar([session()]));

  it("has a stable ID made from the session id", () => {
    expect(lines).toContain("UID:4d2c1a9e-0000-4000-8000-000000000001@worklog");
    expect(buildCalendar([session()])).toBe(buildCalendar([session()])); // same sessions → same file
  });

  it("starts and ends at the session's times, in UTC", () => {
    expect(lines).toContain("DTSTART:20261122T143005Z");
    expect(lines).toContain("DTEND:20261122T160500Z");
    expect(lines).toContain("DTSTAMP:20261122T160500Z");
  });

  it("converts other time zones to UTC", () => {
    expect(utc("2026-07-01T23:30:00-04:00")).toBe("20260702T033000Z");
  });

  it("is titled with the goal", () => {
    expect(lines).toContain("SUMMARY:Draft section 3.2");
  });

  it("falls back to the project, then Explore, when there's no goal", () => {
    expect(read(buildCalendar([session({ goal: null })]))).toContain("SUMMARY:Thesis");
    expect(read(buildCalendar([session({ goal: "  ", project_name: null })]))).toContain("SUMMARY:Explore");
  });

  it("describes the outcome and the output", () => {
    expect(lines).toContain("DESCRIPTION:Outcome: Hit\\n\\nWrote 1\\,200 words\\; outline done");
  });

  it("leaves out the description when there's no outcome or output", () => {
    expect(read(buildCalendar([session({ outcome: null, output: null })])).some((l) => l.startsWith("DESCRIPTION"))).toBe(false);
    expect(read(buildCalendar([session({ outcome: null })]))).toContain("DESCRIPTION:Wrote 1\\,200 words\\; outline done");
  });
});

describe("text and long lines", () => {
  it("escapes backslashes, semicolons, commas and line breaks", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("a goal can't add its own lines to the file", () => {
    const ics = buildCalendar([session({ goal: "Plan\r\nEND:VEVENT\r\nBEGIN:VEVENT" })]);
    expect(read(ics).filter((l) => l === "END:VEVENT")).toHaveLength(1);
  });

  it("folds lines longer than 75 bytes, continuing with a space", () => {
    const folded = fold("DESCRIPTION:" + "x".repeat(200));
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "x".repeat(200));
  });

  it("never splits a character in two (accents, emoji)", () => {
    const text = "SUMMARY:" + "Tiếng Việt 🙂 ".repeat(12);
    const folded = fold(text);
    for (const p of folded.split("\r\n")) {
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
      expect(p).not.toContain("�");
    }
    expect(folded.replace(/\r\n /g, "")).toBe(text);
  });

  it("keeps short lines as they are", () => {
    expect(fold("SUMMARY:Short")).toBe("SUMMARY:Short");
  });
});
