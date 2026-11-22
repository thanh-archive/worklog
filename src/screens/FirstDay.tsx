import { useState } from "react";
import { Link } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { HeatCalendar } from "../components/HeatCalendar";
import { WeekBars } from "../components/WeekBars";
import { MAX_ACTIVE_PROJECTS } from "../fakeData";
import { formatLongDate } from "../lib/stats";
import { useNow, useStore } from "../useStore";
import "./firstday.css";

// Home for a brand-new user (no sessions yet): an empty calendar and 3 setup steps.
export function FirstDay() {
  const { activeProjects, addProject } = useStore();
  const now = useNow(60_000);
  const [name, setName] = useState("");

  // Show projects in the order they were added.
  const added = [...activeProjects].reverse();
  const has = added.length > 0;

  function add() {
    if (addProject(name)) setName("");
  }

  return (
    <div className="wl-page">
      <AppHeader current="home" border />
      <div className="wl-split">
        <div className="wl-split-main wl-first-main">
          <div>
            <div className="wl-first-date">{formatLongDate(now)}</div>
            <div className="wl-h1 wl-first-welcome">Welcome to Worklog</div>
          </div>
          <HeatCalendar sessions={[]} now={now} weeks={26} cell={24} gap={4} radius={6} showMonths showLegend />
          <div className="wl-first-stats">
            <div><div className="wl-label">Current streak</div><div className="wl-stat-value is-empty">0 days</div></div>
            <div><div className="wl-label">This week</div><div className="wl-stat-value is-empty">0h</div></div>
            <div><div className="wl-label">Daily average</div><div className="wl-stat-value is-empty">0h</div></div>
          </div>
          <WeekBars sessions={[]} now={now} height={90} maxBar={82} muted />
        </div>

        <div className="wl-side wl-first-side">
          <div>
            <h2 className="wl-h2">Get set up</h2>
            <div className="wl-first-hint">Three steps. About a minute.</div>
          </div>
          <ol className="wl-steps">
            <li>
              {has ? (
                <span className="wl-step-num is-done">
                  <svg width="11" height="9" viewBox="0 0 10 8" role="img" aria-label="Done">
                    <path d="M1 4l3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              ) : (
                <span className="wl-step-num is-current">1</span>
              )}
              <div className="wl-step-body">
                <div className="wl-step-title-row">
                  <div className="wl-step-title">Create your first project</div>
                  <div className="wl-step-count">{added.length} of {MAX_ACTIVE_PROJECTS}</div>
                </div>
                <div className="wl-step-sub">Name what you are working on. You can have up to 10.</div>
                <div className="wl-step-form">
                  <label htmlFor="wl-sname" className="wl-visually-hidden">Project name</label>
                  <input
                    id="wl-sname"
                    className="wl-input"
                    type="text"
                    value={name}
                    maxLength={60}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && add()}
                    placeholder="e.g. Thesis — Chapter 3"
                  />
                  <button type="button" className="wl-input-button" onClick={add}>Add</button>
                </div>
                {has && (
                  <div className="wl-step-list">
                    {added.map((p) => (
                      <div key={p.id} className="wl-in wl-step-project">
                        <span className="wl-step-dot" />
                        {p.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </li>

            <li>
              <span className="wl-step-num">2</span>
              <div className="wl-step-body">
                <div className="wl-step-title-row is-start">
                  <div className="wl-step-title">Connect your Obsidian vault</div>
                  <span className="wl-optional">Optional</span>
                </div>
                <div className="wl-step-sub">
                  Surprise me picks articles and topics from your vault’s Inbox folder. Worklog reads only that folder, through GitHub.
                </div>
                {/* Connecting GitHub needs sign-in, which isn't built yet. */}
                <button type="button" className="wl-connect" disabled title="Not built yet">Connect GitHub</button>
              </div>
            </li>

            <li>
              <span className="wl-step-num">3</span>
              <div className="wl-step-body">
                <div className="wl-step-title">Start your first session</div>
                <div className="wl-step-sub">30 minutes turns today green.</div>
                {has && (
                  <Link to={`/track?project=${added[0].id}`} className="wl-in wl-btn wl-btn-primary wl-first-start">
                    Start session
                  </Link>
                )}
              </div>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
