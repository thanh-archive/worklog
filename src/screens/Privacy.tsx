import { Link } from "react-router";
import "./privacy.css";

const CONTACT = "thanhhoang.works@gmail.com";

// Privacy page. Public: it must stay readable when signed out, so keep it
// outside any sign-in check, and keep the header free of signed-in parts
// (no Home / Track / Log tabs, no sync status).
export function Privacy() {
  return (
    <div className="wl-page wl-privacy-page">
      <header className="wl-header has-border">
        <Link to="/" className="wl-logo wl-privacy-logo">Worklog</Link>
      </header>

      <main className="wl-privacy">
        <h1 className="wl-h1">Privacy</h1>
        <div className="wl-label wl-privacy-date">Last updated December 30, 2026</div>

        <section>
          <h2 className="wl-h2">Without signing in</h2>
          <p>
            Your projects and sessions are kept only in this browser, not on Worklog’s server.
            Clearing your browser’s data erases them. When someone signs in on this browser, they
            are copied into that person’s account and removed from the browser.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">What Worklog stores when you sign in</h2>
          <p>
            Your name and email, and the projects and sessions you log, including the goals
            you set and what you write about what you produced. It also keeps your time zone
            and which Explore questions you’ve been shown.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">Calendar link</h2>
          <p>
            If you turn on the calendar in Settings, Worklog makes a private link to your finished
            sessions (their times, goals, outcomes and what you produced) so your calendar app can
            show them. Anyone who has that link can see those sessions. Stop showing in Settings
            replaces the link, and the old one stops working right away.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">Your calendar in analysis</h2>
          <p>
            If you connect a calendar in Settings, Worklog keeps its secret iCal link (up to five)
            and reads the times of your events to find when you work best. The link is never shown
            again, not even to you, and only the server can read it. When you click Analyze, only
            totals from your calendar (hours of events, free time and when it falls) are sent to
            Claude (Anthropic), never event titles. Remove in Settings deletes the link.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">Analyze</h2>
          <p>
            When you click Analyze in Charts, Worklog works out your numbers for that period and
            the 8 weeks before it, and sends them to Claude (Anthropic) to write the analysis,
            along with each session’s start time, length, project, kind of work, goal, outcome
            and what you produced (goal and output cut to 120 characters), and the previous
            analysis’s “One thing to try”. The analysis is saved so it opens instantly next time.
          </p>
          <p>
            When you save or edit a session, its goal and what you produced are sent to Claude
            (Anthropic) once to sort it into a kind of work: writing, building, reading,
            planning, admin or other. Only the kind is kept.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">What it doesn’t do</h2>
          <p>Worklog doesn’t sell or share your data.</p>
        </section>

        <section>
          <h2 className="wl-h2">Deleting your account</h2>
          <p>
            You can ask me to delete your account at <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        </section>
      </main>
    </div>
  );
}
