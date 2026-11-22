import { Link, Navigate, useParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { HeatCalendar } from "../components/HeatCalendar";
import { OutcomeBadge } from "../components/OutcomeBadge";
import { WeekBars } from "../components/WeekBars";
import type { Session } from "../fakeData";
import {
  addDays, currentStreak, formatClock, formatHM, formatHours, formatLongDate, formatTimeRange,
  lastStreakAtLeast, ordinal, sessionSeconds, sessionsBetween, sessionsOnDay, startOfDay, startOfWeek, totalSeconds,
} from "../lib/stats";
import { useSessionName, useStore } from "../useStore";
import "./recap.css";

// /recap/:id — one session, with achievements worked out when it opens.
export function Recap() {
  const { id } = useParams();
  const { sessions } = useStore();
  const nameOf = useSessionName();
  const session = sessions.find((s) => s.id === id);
  if (!session) return <Navigate to="/" replace />;

  const now = session.endedAt;
  const today = startOfDay(session.startedAt);
  const weekStart = startOfWeek(session.startedAt);
  const week = sessionsBetween(sessions, weekStart, addDays(weekStart, 7));
  const streak = currentStreak(sessions, now);
  const name = nameOf(session);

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
          <div className="wl-achievements">
            <h2 className="wl-h2">Achievements</h2>
            {achievements(session, sessions, name, streak, now).map((a) => (
              <div key={a.title} className="wl-achievement">
                <span className="wl-achievement-badge" style={{ fontSize: a.badge.length > 2 ? "var(--text-xs)" : "var(--text-sm)" }}>{a.badge}</span>
                <div>
                  <div className="wl-achievement-title">{a.title}</div>
                  <div className="wl-achievement-sub">{a.sub}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="wl-recap-cal">
            <div className="wl-recap-cal-head"><span>Last 8 weeks</span><span>Today filled in</span></div>
            <HeatCalendar
              sessions={sessions}
              now={now}
              weeks={8}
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

type Achievement = { badge: string; title: string; sub: string };

// SPEC.md "Achievements (Recap) — v1", calculated now, never stored.
function achievements(session: Session, sessions: Session[], name: string, streak: number, now: number): Achievement[] {
  const list: Achievement[] = [];
  const same = (s: Session) => (session.projectId ? s.projectId === session.projectId : s.projectId === null);
  const mine = sessions.filter(same);
  const seconds = sessionSeconds(session);

  // 1. Nth-longest session on this project, when it's in the top 3.
  const rank = mine.filter((s) => sessionSeconds(s) > seconds).length + 1;
  if (rank <= 3 && mine.length > 1) {
    list.push({ badge: ordinal(rank), title: rank === 1 ? "Longest session" : `${ordinal(rank)}-longest session`, sub: `On ${name}` });
  }

  // 2. Streak, and "longest since …".
  if (streak > 0) {
    const since = lastStreakAtLeast(sessions, streak, now);
    const sub = since ? `Your longest since ${new Date(since).toLocaleDateString("en-US", { month: "long" })}` : "Your longest yet";
    list.push({ badge: String(streak), title: `${streak}-day streak`, sub });
  }

  // 3. Nth session this week on this project, with total time.
  const weekStart = startOfWeek(session.startedAt);
  const thisWeek = mine.filter((s) => s.startedAt >= weekStart && s.startedAt <= session.startedAt);
  list.push({
    badge: ordinal(thisWeek.length),
    title: `${ordinal(thisWeek.length)} session this week`,
    sub: `${formatHM(totalSeconds(thisWeek))} on this project so far`,
  });

  return list;
}
