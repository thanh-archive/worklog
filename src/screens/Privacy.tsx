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
        <div className="wl-label wl-privacy-date">Last updated December 16, 2026</div>

        <section>
          <h2 className="wl-h2">What Worklog stores</h2>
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
            again, not even to you, and only the server can read it. When you click Analyze, the
            titles of events next to your sessions are sent to Claude (Anthropic) to write the
            analysis. Remove in Settings deletes the link.
          </p>
        </section>

        <section>
          <h2 className="wl-h2">Analyze</h2>
          <p>
            When you click Analyze in Charts, Worklog works out your numbers for that period and
            sends them to Claude (Anthropic) to write the analysis, along with each session’s
            start time, length, project, goal, outcome and what you produced (each cut to 120
            characters), and, if you’ve connected a calendar, the titles of events just before
            your sessions. The analysis is saved so it opens instantly next time.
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
