// Reading people's own calendars from their secret iCal links (Settings →
// "Use my calendar in analysis"). Used by save-calendar to check a link and
// count its events, and by the analysis to see classes and meetings.
//
// getEvents(userId, from, to) → timed events (all-day ones skipped), with
// weekly repeats expanded: RRULE, EXDATE (cancelled dates), moved or
// cancelled single dates (RECURRENCE-ID) and time zones, via ical.js.
//
// The server only fetches links that pass calendarUrl(): https, one of the
// known calendar hosts, no other port and no user name. Redirects are
// followed by hand and every hop must pass too, so a saved link can't point
// the server anywhere else. Each link gets 10 seconds and 5 MB at most.
//
// Everything here except getEvents' default database lookup is pure, so
// it's tested with Vitest (calendar.test.ts) like the other modules.
import ICAL from "ical.js";

export const MAX_CALENDARS = 3;
export const FETCH_TIMEOUT_MS = 10_000;
const MAX_BYTES = 5_000_000;
const MAX_REDIRECTS = 3;
const MAX_OCCURRENCES = 5_000; // per repeating event, so a broken rule can't run forever
const HOSTS = ["calendar.google.com", "outlook.office365.com", "outlook.live.com"];
const ICLOUD = ".icloud.com"; // p01-caldav.icloud.com, p52-…

export type CalendarEvent = { start: Date; end: Date; title: string };

// A problem with a link, in words for the person who pasted it.
export class CalendarError extends Error {}

// ---------------------------------------------------------------- the link

// The link as it's saved and fetched: webcal:// becomes https://. Throws a
// CalendarError if it isn't an https link to a known calendar host.
export function calendarUrl(input: string): string {
  const text = input.trim().replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new CalendarError("That isn't a link. Paste the whole address, starting with https:// or webcal://.");
  }
  if (url.protocol !== "https:") throw new CalendarError("The link must start with https:// or webcal://.");
  const host = url.hostname.toLowerCase();
  const known = HOSTS.includes(host) || (host.endsWith(ICLOUD) && host.length > ICLOUD.length);
  if (!known || url.port !== "" || url.username !== "" || url.password !== "") {
    throw new CalendarError("Use the secret iCal link from Google Calendar, Outlook or Apple Calendar (iCloud).");
  }
  url.hash = "";
  return url.toString();
}

// The calendar file at `link`. Throws a CalendarError if it can't be read.
export async function fetchCalendar(
  link: string,
  { fetch: fetchFn = fetch, timeoutMs = FETCH_TIMEOUT_MS }: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<string> {
  let url = calendarUrl(link);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetchFn(url, { redirect: "manual", signal, headers: { Accept: "text/calendar, */*;q=0.1" } });
    } catch {
      throw new CalendarError(signal.aborted ? "The calendar took too long to answer." : "Couldn't reach the calendar.");
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      await res.body?.cancel();
      if (!next) throw new CalendarError("The calendar link didn't lead anywhere.");
      url = calendarUrl(new URL(next, url).toString()); // a hop off the known hosts is refused
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new CalendarError(
        res.status === 404 || res.status === 403 || res.status === 401
          ? "The calendar link doesn't work any more. It may have been reset: copy the new one."
          : `The calendar didn't answer (error ${res.status}).`,
      );
    }
    return await readText(res, signal);
  }
  throw new CalendarError("The calendar link redirects too many times.");
}

// The body as text, refusing anything over MAX_BYTES.
async function readText(res: Response, signal: AbortSignal): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new CalendarError("The calendar is too big to read (over 5 MB).");
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof CalendarError) throw e;
    throw new CalendarError(signal.aborted ? "The calendar took too long to answer." : "Couldn't read the calendar.");
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

// ---------------------------------------------------------------- the file

// The VCALENDAR in `text`. Throws a CalendarError if it isn't one (say, a
// sign-in page instead of the calendar).
export function parseCalendar(text: string): ICAL.Component {
  let root: ICAL.Component;
  try {
    const jcal = ICAL.parse(text);
    root = new ICAL.Component(Array.isArray(jcal[0]) ? jcal[0] : jcal);
  } catch {
    throw new CalendarError("The link didn't return a calendar. Check that you copied the iCal address.");
  }
  if (root.name !== "vcalendar") throw new CalendarError("The link didn't return a calendar. Check that you copied the iCal address.");
  return root;
}

const cancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

// Timed events that overlap [from, to), earliest first. All-day events are
// skipped; repeating ones are expanded, with their cancelled and moved dates.
export function eventsBetween(calendar: ICAL.Component, from: Date, to: Date): CalendarEvent[] {
  // The time zones the file defines (Google, Outlook and iCloud include them).
  for (const tz of calendar.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);

  // Repeating events, with their changed single dates attached.
  const masters: ICAL.Event[] = [];
  const changes = new Map<string, ICAL.Event[]>();
  for (const v of calendar.getAllSubcomponents("vevent")) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) changes.set(e.uid, [...(changes.get(e.uid) ?? []), e]);
    else masters.push(e);
  }
  for (const m of masters) {
    for (const c of changes.get(m.uid) ?? []) m.relateException(c);
    changes.delete(m.uid);
  }
  masters.push(...[...changes.values()].flat()); // a changed date whose series isn't in the file

  const out: CalendarEvent[] = [];
  const add = (component: ICAL.Component, start: ICAL.Time, end: ICAL.Time, title: string) => {
    if (start.isDate || cancelled(component)) return; // all-day, or cancelled
    const s = start.toJSDate();
    const e = end.toJSDate();
    if (s < to && (e > from || (+e === +s && s >= from))) out.push({ start: s, end: e, title: (title ?? "").trim() });
  };

  for (const event of masters) {
    if (event.startDate.isDate) continue; // all-day series
    if (!event.isRecurring()) {
      add(event.component, event.startDate, event.endDate, event.summary);
      continue;
    }
    const it = event.iterator();
    for (let n = 0; n < MAX_OCCURRENCES; n++) {
      const next = it.next();
      if (!next || next.toJSDate() >= to) break;
      const d = event.getOccurrenceDetails(next);
      add(d.item.component, d.startDate, d.endDate, d.item.summary);
    }
  }
  return out.sort((a, b) => +a.start - +b.start);
}

// ---------------------------------------------------------------- a person's calendars

export type Source = { id: string; url: string };
export type Failed = { id: string; reason: string };

type Deps = {
  sources?: (userId: string) => Promise<Source[]>;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

// Every event in the person's connected calendars between `from` and `to`.
// If a link fails, the others are still used, and the failed one is listed
// (by id, never by link) in `failed`.
export async function getEvents(userId: string, from: Date, to: Date, deps: Deps = {}): Promise<{ events: CalendarEvent[]; failed: Failed[] }> {
  const sources = await (deps.sources ?? savedSources)(userId);
  const results = await Promise.allSettled(
    sources.map(async (s) => eventsBetween(parseCalendar(await fetchCalendar(s.url, deps)), from, to)),
  );
  const events: CalendarEvent[] = [];
  const failed: Failed[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") events.push(...r.value);
    else failed.push({ id: sources[i].id, reason: r.reason instanceof CalendarError ? r.reason.message : "Couldn't read the calendar." });
  });
  return { events: events.sort((a, b) => +a.start - +b.start), failed };
}

// The person's saved links, read with the service role (Edge Functions only).
async function savedSources(userId: string): Promise<Source[]> {
  const { adminClient } = await import("./http.ts");
  const { data, error } = await adminClient()
    .from("calendar_sources").select("id, url").eq("user_id", userId).order("created_at");
  if (error) throw error;
  return data as Source[];
}
