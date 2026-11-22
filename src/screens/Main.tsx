import { useState } from "react";
import { Link } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { HeatCalendar } from "../components/HeatCalendar";
import { WeekBars } from "../components/WeekBars";
import { MAX_ACTIVE_PROJECTS } from "../fakeData";
import {
  addDays, calendarWeeks, currentStreak, formatAgo, formatHours, formatLongDate,
  sessionsBetween, startOfDay, startOfWeek, totalSeconds,
} from "../lib/stats";
import { useNow, useStore } from "../useStore";
import "./main.css";

const WEEKS = 26;

export function Main() {
  const { sessions, activeProjects, lastSync, addProject, finishProject } = useStore();
  const now = useNow(30_000);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [finishing, setFinishing] = useState<string | null>(null);

  // Stats
  const today = startOfDay(now);
  const windowStart = calendarWeeks(now, WEEKS)[0][0].start;
  const sixMonths = totalSeconds(sessionsBetween(sessions, windowStart, addDays(today, 1)));
  const daysInWindow = Math.round((today - windowStart) / 86_400_000) + 1;
  const streak = currentStreak(sessions, now);
  const week = totalSeconds(sessionsBetween(sessions, startOfWeek(now), addDays(today, 1)));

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
        right={lastSync && (<><span className="wl-sync-dot" />Inbox synced {formatAgo(lastSync.finishedAt, now)}</>)}
      />
      <div className="wl-split">
        <div className="wl-split-main wl-home-main">
          <h1 className="wl-h1 wl-home-date">{formatLongDate(now)}</h1>
          <HeatCalendar sessions={sessions} now={now} weeks={WEEKS} cell={24} gap={4} radius={6} showMonths showLegend />
          <div className="wl-home-stats">
            <div><div className="wl-label">Last 6 months</div><div className="wl-stat-value">{formatHours(sixMonths)}</div></div>
            <div><div className="wl-label">Current streak</div><div className="wl-stat-value">{streak} {streak === 1 ? "day" : "days"}</div></div>
            <div><div className="wl-label">This week</div><div className="wl-stat-value">{formatHours(week)}</div></div>
            <div><div className="wl-label">Daily average</div><div className="wl-stat-value">{formatHours(sixMonths / daysInWindow)}</div></div>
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
            <Link to="/surprise" className="wl-row wl-explore-row">
              <DiceIcon />
              <span className="wl-explore-name">Explore</span>
            </Link>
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
        </div>
      </div>
    </div>
  );
}

// The dice icon from the design, used for Explore and Shuffle.
export function DiceIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="2" y="2" width="24" height="24" rx="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="9" cy="9" r="2.4" fill="currentColor" />
      <circle cx="14" cy="14" r="2.4" fill="currentColor" />
      <circle cx="19" cy="19" r="2.4" fill="currentColor" />
    </svg>
  );
}
