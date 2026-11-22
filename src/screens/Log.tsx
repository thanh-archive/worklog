import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { OutcomeBadge } from "../components/OutcomeBadge";
import type { Session } from "../fakeData";
import {
  addDays, formatClock, formatDayHeading, formatHM, formatLongDate, formatTimeRange,
  sessionSeconds, sessionsBetween, startOfDay, startOfWeek, totalSeconds,
} from "../lib/stats";
import { useNow, useSessionName, useStore } from "../useStore";
import "./log.css";

const EXPLORE = "explore";

// Every session, newest day first. /log?session=s12 opens with that one selected.
export function Log() {
  const { sessions, projects } = useStore();
  const nameOf = useSessionName();
  const now = useNow(60_000);
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<string>("all"); // "all", a project id, or "explore"
  const [selectedId, setSelectedId] = useState<string | null>(params.get("session"));
  const selectedRow = useRef<HTMLButtonElement>(null);

  // Coming from "Open in log": scroll the chosen session into view once.
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: "center" });
  }, []);

  // Header line: this week's sessions
  const weekStart = startOfWeek(now);
  const thisWeek = sessionsBetween(sessions, weekStart, addDays(startOfDay(now), 1));

  // Filter chips: projects that have sessions (latest first), then Explore.
  const latest = new Map<string, number>();
  for (const s of sessions) if (s.projectId) latest.set(s.projectId, Math.max(latest.get(s.projectId) ?? 0, s.startedAt));
  const chips = projects
    .filter((p) => latest.has(p.id))
    .sort((a, b) => latest.get(b.id)! - latest.get(a.id)!)
    .map((p) => ({ id: p.id, label: p.name }));
  if (sessions.some((s) => s.projectId === null)) chips.push({ id: EXPLORE, label: "Explore" });

  const shown = sessions.filter((s) =>
    filter === "all" ? true : filter === EXPLORE ? s.projectId === null : s.projectId === filter,
  );

  // Group by day: newest day first, and within a day, earliest session first.
  const days = new Map<number, Session[]>();
  for (const s of [...shown].sort((a, b) => b.startedAt - a.startedAt)) {
    const day = startOfDay(s.startedAt);
    days.set(day, [s, ...(days.get(day) ?? [])]);
  }

  // Detail panel: the selected session, or the newest one in view.
  const ordered = [...days.values()].flat();
  const detail = ordered.find((s) => s.id === selectedId) ?? ordered[0];

  return (
    <div className="wl-page">
      <AppHeader current="log" border />
      <div className="wl-split" style={{ "--side-width": "420px" } as CSSProperties}>
        <div className="wl-split-main wl-log-main">
          <div>
            <h1 className="wl-h1">Session log</h1>
            <p className="wl-log-sub">
              {thisWeek.length} {thisWeek.length === 1 ? "session" : "sessions"} this week · {formatHM(totalSeconds(thisWeek))}
            </p>
          </div>

          <div role="group" aria-label="Filter by project" className="wl-log-chips">
            {[{ id: "all", label: "All" }, ...chips].map((c) => (
              <button key={c.id} type="button" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
                {c.label}
              </button>
            ))}
          </div>

          <div className="wl-log-days">
            {[...days.entries()].map(([day, list]) => (
              <div key={day} className="wl-log-day">
                <div className="wl-log-day-head">
                  <span>{formatDayHeading(day, now)}</span>
                  <span className="wl-num">{formatHM(totalSeconds(list))}</span>
                </div>
                {list.map((s) => {
                  const on = s.id === detail?.id;
                  return (
                    <button
                      key={s.id}
                      ref={on ? selectedRow : undefined}
                      type="button"
                      className="wl-log-row"
                      aria-pressed={on}
                      onClick={() => setSelectedId(s.id)}
                    >
                      <span className="wl-log-time">{formatTimeRange(s.startedAt, s.endedAt)}</span>
                      <span className="wl-log-what">
                        <span className="wl-log-name">{nameOf(s)}</span>
                        {s.goal && <span className="wl-log-goal">{s.goal}</span>}
                      </span>
                      <span>{s.outcome && <OutcomeBadge outcome={s.outcome} />}</span>
                      <span className="wl-log-dur">{formatHM(sessionSeconds(s))}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="wl-side wl-log-side">
          {detail && (
            <>
              <div>
                <div className="wl-log-detail-date">{formatLongDate(detail.startedAt)}</div>
                <div className="wl-h2 wl-log-detail-name">{nameOf(detail)}</div>
              </div>
              <div className="wl-log-detail-time">
                <div className="wl-log-detail-dur">{formatClock(sessionSeconds(detail))}</div>
                <div className="wl-log-detail-range">{formatTimeRange(detail.startedAt, detail.endedAt)}</div>
              </div>
              <div className="wl-log-detail-block">
                <div className="wl-log-detail-label-row">
                  <span className="wl-label">Goal</span>
                  <OutcomeBadge outcome={detail.outcome} />
                </div>
                <div className="wl-log-detail-goal">{detail.goal ?? "—"}</div>
              </div>
              <div className="wl-log-detail-block">
                <span className="wl-label">Output</span>
                <div className="wl-log-detail-output">{detail.output ?? "—"}</div>
              </div>
              {/* Editing and deleting need saving, which isn't built yet. */}
              <div className="wl-log-detail-actions">
                <button type="button" className="wl-log-edit" disabled title="Not built yet">Edit</button>
                <button type="button" className="wl-log-delete" disabled title="Not built yet">Delete</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
