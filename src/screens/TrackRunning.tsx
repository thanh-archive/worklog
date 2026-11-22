import { Navigate, useNavigate } from "react-router";
import { AppHeader, PaletteButton } from "../components/AppHeader";
import { Blobs } from "../components/Blobs";
import { formatClock, formatHM, formatMinutes, formatTime, sessionSeconds, sessionsOnDay, startOfDay, totalSeconds } from "../lib/stats";
import { elapsedSeconds } from "../lib/timer";
import { useNow, useSessionName, useStore } from "../useStore";
import "./track.css";

export function TrackRunning() {
  const { running, stopped, sessions, togglePause, stopSession } = useStore();
  const nameOf = useSessionName();
  const navigate = useNavigate();
  const now = useNow(250); // a few times a second, so the clock turns over on time

  // No session running: if one was just stopped, go to Finish; otherwise pick a goal.
  if (!running) return <Navigate to={stopped ? "/finish" : "/track"} replace />;

  const paused = running.pausedAt !== null;
  const elapsed = elapsedSeconds(running, now);
  const name = nameOf(running);
  const today = sessionsOnDay(sessions, startOfDay(now));

  function stop() {
    stopSession();
    navigate("/finish");
  }

  return (
    <div className="wl-page is-display">
      <Blobs paused={paused} />
      <div className="wl-page-content">
        <AppHeader current="track" glass right={<PaletteButton />} />
        <div className="wl-running-step">
          <div className="wl-running-main">
            <div className="wl-project-name">
              {name}
              {paused && <span className="wl-paused-badge">Paused</span>}
            </div>
            {running.goal && <div className="wl-goal-line">Goal: {running.goal}</div>}
            <div className={`wl-timer${paused ? " is-paused" : ""}`} role="timer">
              {formatClock(elapsed)}
            </div>
            <div className="wl-running-actions">
              <button type="button" className="wl-btn wl-btn-primary wl-stop-button" onClick={stop}>
                Stop
              </button>
              <button type="button" className="wl-btn wl-btn-secondary wl-pause-button" onClick={togglePause}>
                {paused ? "Resume" : "Pause"}
              </button>
              <div className="wl-started">Started {formatTime(running.startedAt)}</div>
            </div>
          </div>

          <div className="wl-today">
            <div className="wl-today-head">
              <span>Today</span>
              <span className="wl-num">{formatHM(totalSeconds(today) + elapsed)}</span>
            </div>
            {today.map((s) => (
              <div key={s.id} className="wl-today-row">
                <span>{nameOf(s)}</span>
                <span className="wl-dim">{formatMinutes(sessionSeconds(s))}</span>
              </div>
            ))}
            <div className="wl-today-row is-live">
              <span>{name}</span>
              <span className="wl-num">{formatMinutes(elapsed)}</span>
            </div>
          </div>
        </div>
        <div className="wl-bottom-spacer" />
      </div>
    </div>
  );
}
