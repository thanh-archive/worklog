import { useState } from "react";
import { Link } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { HeatCalendar } from "../components/HeatCalendar";
import { ExploreRow } from "../components/ExploreRow";
import { SignInLine } from "../components/SignInLine";
import { WeekBars } from "../components/WeekBars";
import { MAX_ACTIVE_PROJECTS } from "../data";
import { formatHours, formatLongDate, homeStats, totalSeconds } from "../lib/stats";
import { noteClosed } from "../lib/guest";
import { useNow, useStore } from "../useStore";
import "./main.css";

const WEEKS = 26; // the "Last 6 months" stats
const CALENDAR_MAX_WEEKS = 52; // the calendar shows as many weeks as fit, up to a year

export function Main() {
  const { sessions, activeProjects, addProject, finishProject, guest, running } = useStore();
  const now = useNow(30_000);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [note, setNote] = useState(() => !noteClosed.get());
  const [finishing, setFinishing] = useState<string | null>(null);

  // Stats, all worked out from raw sessions (src/lib/stats.ts)
  const stats = homeStats(sessions, now, WEEKS);
  const streak = stats.streakDays;

  // Projects
  const full = activeProjects.length >= MAX_ACTIVE_PROJECTS;
  const hoursFor = (id: string) => formatHours(totalSeconds(sessions.filter((s) => s.projectId === id)));

  function add() {
    if (addProject(newName)) {
      setNewName("");
      setAdding(false);
    }
  }

  // Tick: strike through, fade out, then mark finished.
  function finish(id: string) {
    if (finishing) return;
    setFinishing(id);
    setTimeout(() => {
      finishProject(id);
      setFinishing(null);
    }, 760);
  }

  return (
    <div className="wl-page">
      <AppHeader
        current="home"
        border
      />
      <div className="wl-split">
        <div className="wl-split-main wl-home-main">
          <h1 className="wl-h1 wl-home-date">{formatLongDate(now)}</h1>
          <HeatCalendar sessions={sessions} now={now} weeks={CALENDAR_MAX_WEEKS} fit cell={24} gap={4} radius={6} showMonths />
          <div className="wl-home-stats">
            <div><div className="wl-label">Last 6 months</div><div className="wl-stat-value">{formatHours(stats.windowSeconds)}</div></div>
            <div><div className="wl-label">Current streak</div><div className="wl-stat-value">{streak} {streak === 1 ? "day" : "days"}</div></div>
            <div><div className="wl-label">This week</div><div className="wl-stat-value">{formatHours(stats.weekSeconds)}</div></div>
            <div><div className="wl-label">Daily average</div><div className="wl-stat-value">{formatHours(stats.dailyAverageSeconds)}</div></div>
          </div>
          <WeekBars sessions={sessions} now={now} height={90} maxBar={82} />
        </div>

        <div className="wl-side wl-home-side">
          <div className="wl-home-projects-head">
            <h2 className="wl-h2">Projects</h2>
            <button
              type="button"
              className="wl-new-project"
              onClick={() => !full && setAdding(true)}
              disabled={full}
              title={full ? "Finish a project to add a new one" : "Add a project"}
            >
              + New project
            </button>
          </div>

          {adding && !full && (
            <div className="wl-in wl-add-row">
              <label htmlFor="wl-newp" className="wl-visually-hidden">New project name</label>
              <input
                id="wl-newp"
                className="wl-input"
                type="text"
                value={newName}
                maxLength={60}
                autoFocus
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                  if (e.key === "Escape") setAdding(false);
                }}
                placeholder="Name your project"
              />
              <button type="button" className="wl-input-button" onClick={add}>Add</button>
            </div>
          )}
          {full && <div className="wl-in wl-full-note">10 of 10. Tick a project to finish it and free a slot.</div>}

          <div className="wl-project-list">
            <ExploreRow />
            <div className="wl-list-divider" />
            {activeProjects.map((p, i) => {
              const on = finishing === p.id;
              return (
                <div key={p.id} className={`wl-row wl-project-row${on ? " wl-finish" : ""}${i ? " has-border" : ""}`}>
                  <Link to={`/track?project=${p.id}`} title="Start a session" className="wl-project-link">
                    <span className={`wl-proj-name${on ? " is-struck" : ""}`}>{p.name}</span>
                    <span className="wl-project-hours">{hoursFor(p.id)}</span>
                  </Link>
                  <button
                    type="button"
                    className={`wl-tick${on ? " is-on" : ""}`}
                    onClick={() => finish(p.id)}
                    aria-label={`Mark ${p.name} finished`}
                    title="Mark finished"
                  >
                    <svg width="12" height="10" viewBox="0 0 10 8" aria-hidden="true">
                      <path d="M1 4l3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
          {guest && note && !running && (
            <div className="wl-home-note">
              <SignInLine />
              <button type="button" aria-label="Hide this note" title="Hide" onClick={() => { noteClosed.set(true); setNote(false); }}>×</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

