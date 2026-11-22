import type { TodaySession } from "../data/fakeData";
import { formatClock, formatHoursMinutes, formatMinutes } from "./session";

type Props = {
  projectName: string;
  goal: string;
  elapsed: number; // seconds, paused time excluded
  startedAt: number;
  paused: boolean;
  today: TodaySession[];
  onTogglePause: () => void;
  onStop: () => void;
};

export function RunningStep({ projectName, goal, elapsed, startedAt, paused, today, onTogglePause, onStop }: Props) {
  const todayTotal = today.reduce((sum, s) => sum + s.seconds, 0) + elapsed;
  const startedLabel = new Date(startedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  return (
    <>
      <div className="wl-running-step">
        <div className="wl-running-main">
          <div className="wl-project-name">
            {projectName}
            {paused && <span className="wl-paused-badge">Paused</span>}
          </div>
          {goal && <div className="wl-goal-line">Goal: {goal}</div>}
          <div className={`wl-timer${paused ? " is-paused" : ""}`} role="timer" aria-live="off">
            {formatClock(elapsed)}
          </div>
          <div className="wl-running-actions">
            <button type="button" className="wl-btn wl-btn-primary wl-stop-button" onClick={onStop}>
              Stop
            </button>
            <button type="button" className="wl-btn wl-btn-secondary wl-pause-button" onClick={onTogglePause}>
              {paused ? "Resume" : "Pause"}
            </button>
            <div className="wl-started">Started {startedLabel}</div>
          </div>
        </div>

        <div className="wl-today">
          <div className="wl-today-head">
            <span>Today</span>
            <span className="wl-num">{formatHoursMinutes(todayTotal)}</span>
          </div>
          {today.map((s) => (
            <div key={s.id} className="wl-today-row">
              <span>{s.projectName}</span>
              <span className="wl-dim">{formatMinutes(s.seconds)}</span>
            </div>
          ))}
          <div className="wl-today-row is-live">
            <span>{projectName}</span>
            <span className="wl-num">{formatMinutes(elapsed)}</span>
          </div>
        </div>
      </div>
      <div className="wl-bottom-spacer" />
    </>
  );
}
