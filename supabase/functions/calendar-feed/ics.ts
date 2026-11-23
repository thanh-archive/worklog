// Builds the calendar file (iCalendar, RFC 5545) for one person's finished
// sessions. Pure: no network, no Deno APIs, so the tests can run it.
//
// Each session becomes one event:
//   UID          <session id>@worklog: stable, so calendars update an event
//                instead of adding a copy
//   DTSTART/END  started_at / ended_at, in UTC
//   DTSTAMP      ended_at, so the same sessions always give the same file
//   SUMMARY      the goal (or the project, or "Explore", if there's no goal)
//   DESCRIPTION  the outcome and what you produced

export type FeedSession = {
  id: string;
  goal: string | null;
  outcome: "hit" | "partly" | "missed" | null;
  output: string | null;
  started_at: string;
  ended_at: string;
  project_name: string | null;
};

const OUTCOME = { hit: "Hit", partly: "Partly", missed: "Missed" } as const;

export function buildCalendar(sessions: FeedSession[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Worklog//Sessions//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Worklog",
    "X-WR-CALDESC:Your finished Worklog sessions",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const s of sessions) lines.push(...event(s));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function event(s: FeedSession): string[] {
  const title = s.goal?.trim() || s.project_name || "Explore";
  const description = [
    s.outcome ? `Outcome: ${OUTCOME[s.outcome]}` : null,
    s.output?.trim() || null,
  ].filter(Boolean).join("\n\n");
  return [
    "BEGIN:VEVENT",
    `UID:${s.id}@worklog`,
    `DTSTAMP:${utc(s.ended_at)}`,
    `DTSTART:${utc(s.started_at)}`,
    `DTEND:${utc(s.ended_at)}`,
    `SUMMARY:${escapeText(title)}`,
    ...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
    "TRANSP:TRANSPARENT", // past focus time: don't show you as busy
    "END:VEVENT",
  ];
}

// 2026-11-22T14:30:05.123+00:00 → 20261122T143005Z
export function utc(timestamp: string): string {
  return new Date(timestamp).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// RFC 5545 §3.3.11: \ ; , and line breaks are escaped in text.
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

// RFC 5545 §3.1: lines over 75 bytes continue on the next line, which
// starts with a space. Never splits a character in the middle.
export function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}
