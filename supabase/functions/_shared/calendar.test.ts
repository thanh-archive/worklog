// Tests for reading connected calendars (calendar.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CalendarError, calendarUrl, eventsBetween, fetchCalendar, getEvents, parseCalendar } from "./calendar";

// A Google Calendar export: STRAT 1200 every Tuesday and Thursday 10:30–11:45
// New York time, Sep 1 – Dec 10 2026; no class on Thanksgiving (EXDATE);
// Oct 6 moved to 1:00 PM; an all-day "Thanksgiving break"; a one-off
// "Coffee chat".
const FIXTURE = readFileSync(join(import.meta.dirname, "fixtures", "class-schedule.ics"), "utf8");
const calendar = () => parseCalendar(FIXTURE);
const utc = (iso: string) => new Date(iso);
const iso = (d: Date) => d.toISOString().replace(":00.000Z", "Z");

describe("the link", () => {
  it("turns webcal:// into https:// and keeps the rest", () => {
    expect(calendarUrl("  webcal://p52-caldav.icloud.com/published/2/MTIz  ")).toBe("https://p52-caldav.icloud.com/published/2/MTIz");
    expect(calendarUrl("https://calendar.google.com/calendar/ical/a%40b.c/private-x/basic.ics#x"))
      .toBe("https://calendar.google.com/calendar/ical/a%40b.c/private-x/basic.ics");
    expect(calendarUrl("https://outlook.office365.com/owa/calendar/1/2/reachcalendar.ics")).toMatch(/^https:\/\/outlook\.office365\.com\//);
    expect(calendarUrl("https://outlook.live.com/owa/calendar/1/2/calendar.ics")).toMatch(/^https:\/\/outlook\.live\.com\//);
  });

  it.each([
    ["http (not https)", "http://calendar.google.com/calendar/ical/x/basic.ics"],
    ["another site", "https://example.com/calendar.ics"],
    ["a look-alike host", "https://calendar.google.com.evil.example/x.ics"],
    ["a look-alike iCloud", "https://evilicloud.com/x.ics"],
    ["bare icloud.com", "https://icloud.com/x.ics"],
    ["another port", "https://calendar.google.com:8443/x.ics"],
    ["a user name", "https://me@calendar.google.com/x.ics"],
    ["an IP address", "https://169.254.169.254/latest/meta-data"],
    ["a file", "file:///etc/passwd"],
    ["not a link", "my calendar"],
  ])("refuses %s", (_why, link) => {
    expect(() => calendarUrl(link)).toThrow(CalendarError);
  });
});

describe("the file", () => {
  it("must be a calendar", () => {
    expect(() => parseCalendar("<!doctype html><title>Sign in</title>")).toThrow(CalendarError);
    expect(() => parseCalendar("BEGIN:VCARD\nVERSION:4.0\nFN:Ann\nEND:VCARD")).toThrow(CalendarError);
    expect(parseCalendar(FIXTURE).name).toBe("vcalendar");
  });
});

describe("events", () => {
  it("expands the weekly class, with the right time on each side of the clock change", () => {
    const week = eventsBetween(calendar(), utc("2026-10-26T00:00Z"), utc("2026-11-08T00:00Z"));
    expect(week.map((e) => `${iso(e.start)} ${e.title}`)).toEqual([
      "2026-10-27T14:30Z STRAT 1200 Strategy", // 10:30 EDT
      "2026-10-29T14:30Z STRAT 1200 Strategy",
      "2026-10-29T19:00Z Coffee chat",
      "2026-11-03T15:30Z STRAT 1200 Strategy", // 10:30 EST, after Nov 1
      "2026-11-05T15:30Z STRAT 1200 Strategy",
    ]);
    expect(iso(week[0].end)).toBe("2026-10-27T15:45Z");
  });

  it("leaves out the cancelled date and the all-day event", () => {
    const thanksgiving = eventsBetween(calendar(), utc("2026-11-23T00:00Z"), utc("2026-11-30T00:00Z"));
    expect(thanksgiving.map((e) => iso(e.start))).toEqual(["2026-11-24T15:30Z"]); // Tuesday only; no Thursday, no break
  });

  it("uses the moved time for the one changed class", () => {
    const week = eventsBetween(calendar(), utc("2026-10-05T00:00Z"), utc("2026-10-07T00:00Z"));
    expect(week.map((e) => `${iso(e.start)} ${e.title}`)).toEqual(["2026-10-06T17:00Z STRAT 1200 Strategy (moved)"]);
  });

  it("counts the whole term: 30 classes less Thanksgiving, plus the coffee chat", () => {
    const term = eventsBetween(calendar(), utc("2026-08-01T00:00Z"), utc("2027-01-01T00:00Z"));
    expect(term.filter((e) => e.title.startsWith("STRAT"))).toHaveLength(29);
    expect(term).toHaveLength(30);
  });

  it("includes events that overlap the edges of the range", () => {
    const from = utc("2026-10-27T15:00Z"); // halfway through Tuesday's class
    const events = eventsBetween(calendar(), from, utc("2026-10-27T16:00Z"));
    expect(events.map((e) => iso(e.start))).toEqual(["2026-10-27T14:30Z"]);
  });
});

// A fake fetch that answers each URL from a table.
function fakeFetch(routes: Record<string, () => Response>) {
  return vi.fn(async (url: string | URL | Request) => {
    const route = routes[String(url)];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    return route();
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}
const ok = (body: string) => () => new Response(body, { status: 200 });
const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });

describe("fetching", () => {
  const A = "https://p01-caldav.icloud.com/published/2/abc";
  const B = "https://p52-caldav.icloud.com/published/2/abc";

  it("follows a redirect to another iCloud server", async () => {
    const f = fakeFetch({ [A]: redirect(B), [B]: ok(FIXTURE) });
    expect(await fetchCalendar(A, { fetch: f })).toBe(FIXTURE);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("won't follow a redirect anywhere else", async () => {
    const f = fakeFetch({ [A]: redirect("http://169.254.169.254/latest/meta-data") });
    await expect(fetchCalendar(A, { fetch: f })).rejects.toThrow(CalendarError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("says when a link no longer works", async () => {
    const f = fakeFetch({ [A]: () => new Response("gone", { status: 404 }) });
    await expect(fetchCalendar(A, { fetch: f })).rejects.toThrow(/doesn’t work any more|doesn't work any more/);
  });

  it("gives up after the time limit", async () => {
    const hang = (async (_u: unknown, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    await expect(fetchCalendar(A, { fetch: hang, timeoutMs: 20 })).rejects.toThrow(/too long/);
  });

  it("never fetches a link that isn't allowed", async () => {
    const f = fakeFetch({});
    await expect(fetchCalendar("https://example.com/x.ics", { fetch: f })).rejects.toThrow(CalendarError);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("getEvents", () => {
  const GOOD = "https://calendar.google.com/calendar/ical/a/private-1/basic.ics";
  const BAD = "https://outlook.office365.com/owa/calendar/1/2/reachcalendar.ics";

  it("uses the calendars that work and reports the ones that failed", async () => {
    const result = await getEvents("user-1", utc("2026-10-26T00:00Z"), utc("2026-11-08T00:00Z"), {
      sources: async () => [{ id: "good", url: GOOD }, { id: "bad", url: BAD }],
      fetch: fakeFetch({ [GOOD]: ok(FIXTURE), [BAD]: () => new Response("nope", { status: 500 }) }),
    });
    expect(result.events).toHaveLength(5);
    expect(result.failed).toEqual([{ id: "bad", reason: "The calendar didn't answer (error 500)." }]);
    expect(JSON.stringify(result)).not.toContain("outlook"); // links are never reported back
  });
});
