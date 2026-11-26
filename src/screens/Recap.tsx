import { Link, Navigate, useParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { HeatCalendar } from "../components/HeatCalendar";
import { OutcomeBadge } from "../components/OutcomeBadge";
import { WeekBars } from "../components/WeekBars";
import { recapAchievements } from "../lib/achievements";
import {
  addDays, currentStreak, formatClock, formatHM, formatHours, formatLongDate, formatTimeRange,
  sessionSeconds, sessionsBetween, sessionsOnDay, startOfDay, startOfWeek, totalSeconds,
} from "../lib/stats";
import { useSessionName, useStore } from "../useStore";
import "./recap.css";

// /recap/:id — one session, with achievements worked out when it opens
// (src/lib/achievements.ts).
export function Recap() {
  const { id } = useParams();
  const { sessions, projects } = useStore();
  const nameOf = useSessionName();
  const session = sessions.find((s) => s.id === id);
  if (!session) return <Navigate to="/" replace />;

  const now = session.endedAt;
  const today = startOfDay(session.startedAt);
  const weekStart = startOfWeek(session.startedAt);
  const week = sessionsBetween(sessions, weekStart, addDays(weekStart, 7));
  const streak = currentStreak(sessions, now);
  const name = nameOf(session);
  const project = projects.find((p) => p.id === session.projectId);
  const earned = recapAchievements(session, sessions, project?.name ?? null);

  return (
    <div className="wl-page">
      <AppHeader current="log" border />
      <div className="wl-split">
        <div className="wl-split-main wl-recap-main">
          <div>
            <div className="wl-recap-when">{formatLongDate(session.startedAt)} · {formatTimeRange(session.startedAt, session.endedAt)}</div>
            <h1 className="wl-h1 wl-recap-title">{session.goal ?? name}</h1>
            <div className="wl-recap-chips">
              <span className="wl-chip">{name}</span>
              <OutcomeBadge outcome={session.outcome} style={{ fontSize: "var(--text-xs)", padding: "4px 10px" }} />
            </div>
          </div>

          <div className="wl-recap-stats">
            <div><div className="wl-label">Time</div><div className="wl-stat-value">{formatClock(sessionSeconds(session))}</div></div>
            <div><div className="wl-label">Today</div><div className="wl-stat-value">{formatHM(totalSeconds(sessionsOnDay(sessions, today)))}</div></div>
            <div><div className="wl-label">This week</div><div className="wl-stat-value">{formatHours(totalSeconds(week))}</div></div>
            <div><div className="wl-label">Streak</div><div className="wl-stat-value">{streak} {streak === 1 ? "day" : "days"}</div></div>
          </div>

          {session.output && (
            <div className="wl-recap-output">
              <div className="wl-label">Output</div>
              <div>{session.output}</div>
            </div>
          )}

          <div className="wl-recap-week">
            <div className="wl-recap-week-head">
              <span>This week</span>
              <span>{formatHours(totalSeconds(week))} across {week.length} {week.length === 1 ? "session" : "sessions"}</span>
            </div>
            <WeekBars sessions={sessions} now={now} height={150} maxBar={109} showValues />
          </div>
        </div>

        <div className="wl-side wl-recap-side">
          {earned.length > 0 && (
            <div className="wl-achievements">
              <h2 className="wl-h2">Achievements</h2>
              {earned.map((a) => (
                <div key={a.kind} className="wl-achievement">
                  <span className="wl-achievement-badge" style={{ fontSize: a.badge.length > 2 ? "var(--text-xs)" : "var(--text-sm)" }}>{a.badge}</span>
                  <div>
                    <div className="wl-achievement-title">{a.title}</div>
                    <div className="wl-achievement-sub">{a.sub}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="wl-recap-cal">
            <div className="wl-recap-cal-head"><span>Last 8 weeks</span><span>Today filled in</span></div>
            <HeatCalendar
              sessions={sessions}
              now={now}
              weeks={8}
              fit
              cell={22}
              gap={5}
              radius={6}
              cellClassName={(d) => (d.start === today ? "wl-today-ring-static" : "")}
            />
          </div>

          <div className="wl-recap-actions">
            <Link to="/" className="wl-btn wl-btn-primary wl-home-button">Back to home</Link>
            <Link to={`/log?session=${session.id}`} className="wl-open-log">Open in log</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
