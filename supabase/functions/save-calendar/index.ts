// save-calendar: Settings → "Use my calendar in analysis". Signed-in people
// only (their sign-in token), and only ever about their own calendars.
//
//   { action: "save", url }  check the link, then save it. Returns the new
//                            calendar's id, date and events in the last 8 weeks.
//   { action: "status" }     your connected calendars: id, date, and events in
//                            the last 8 weeks, or why the calendar couldn't be read
//
// A link is never sent back to the app, not even to its owner. Removing a
// calendar doesn't need this function: the app deletes the row itself
// (row-level security lets people delete only their own).
//
// Links are checked by _shared/calendar.ts before anything is fetched or
// saved: https only (webcal:// becomes https://), a known calendar host, and
// the answer must be a real calendar.
import { CalendarError, MAX_CALENDARS, calendarUrl, eventsBetween, fetchCalendar, parseCalendar } from "../_shared/calendar.ts";
import { adminClient, CORS, json, signedInUser } from "../_shared/http.ts";

const RECENT_DAYS = 56; // "events in the last 8 weeks"

// Timed events in the last 8 weeks, from a calendar file.
function recentCount(text: string): number {
  const now = new Date();
  return eventsBetween(parseCalendar(text), new Date(+now - RECENT_DAYS * 86_400_000), now).length;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  try {
    const admin = adminClient();
    const user = await signedInUser(req, admin);
    if (!user) return json({ error: "Sign in first." }, 401);
    const body = await req.json().catch(() => ({}));

    const { data: saved, error } = await admin
      .from("calendar_sources").select("id, url, created_at").eq("user_id", user.id).order("created_at");
    if (error) throw error;

    if (body?.action === "status") {
      const calendars = await Promise.all(saved.map(async (s) => {
        try {
          return { id: s.id, createdAt: s.created_at, events: recentCount(await fetchCalendar(s.url)), error: null };
        } catch (e) {
          return { id: s.id, createdAt: s.created_at, events: null, error: e instanceof CalendarError ? e.message : "Couldn't read the calendar." };
        }
      }));
      return json({ calendars });
    }

    if (body?.action !== "save") return json({ error: "Unknown action." }, 400);
    if (typeof body.url !== "string" || body.url.length > 2048) return json({ error: "Paste your calendar's iCal link." }, 400);

    let url: string;
    let events: number;
    try {
      url = calendarUrl(body.url);
      if (saved.length >= MAX_CALENDARS) return json({ error: `You can connect up to ${MAX_CALENDARS} calendars.` }, 400);
      if (saved.some((s) => s.url === url)) return json({ error: "That calendar is already connected." }, 409);
      events = recentCount(await fetchCalendar(url));
    } catch (e) {
      if (e instanceof CalendarError) return json({ error: e.message }, 400);
      throw e;
    }

    const { data: row, error: insertError } = await admin
      .from("calendar_sources").insert({ user_id: user.id, url }).select("id, created_at").single();
    if (insertError) {
      if (insertError.code === "23505") return json({ error: "That calendar is already connected." }, 409);
      if (insertError.code === "23514") return json({ error: `You can connect up to ${MAX_CALENDARS} calendars.` }, 400);
      throw insertError;
    }
    return json({ id: row.id, createdAt: row.created_at, events, error: null });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e); // never the link
    return json({ error: "Something went wrong. Try again later." }, 500);
  }
});
