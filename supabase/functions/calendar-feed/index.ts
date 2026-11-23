// calendar-feed: serves /cal/<token>.ics (Vercel forwards that address here
// as ?token=…). Returns the token owner's finished sessions as a calendar
// file, or 404 for a wrong or replaced token.
//
// The token is the only key: the database looks up whose it is and returns
// that person's sessions and nobody else's (calendar_feed_sessions). No
// sign-in, because calendar apps can't sign in; that's why the token is long
// and random, and why "Stop showing" replaces it.
import { adminClient } from "../_shared/http.ts";
import { buildCalendar, type FeedSession } from "./ics.ts";

const TOKEN = /^[0-9a-f]{64}$/;

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Use GET.", { status: 405 });

  const url = new URL(req.url);
  const token = (url.searchParams.get("token") ?? url.pathname.split("/").pop() ?? "").replace(/\.ics$/, "");
  if (!TOKEN.test(token)) return notFound();

  try {
    const { data, error } = await adminClient().rpc("calendar_feed_sessions", { p_token: token });
    if (error) throw error;
    if (data === null) return notFound();
    const body = buildCalendar(data as FeedSession[]);
    return new Response(req.method === "HEAD" ? null : body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="worklog.ics"',
        "Cache-Control": "private, max-age=300",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (e) {
    console.error(e);
    return new Response("The calendar couldn't be loaded. Try again later.", { status: 500 });
  }
});

function notFound() {
  return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
