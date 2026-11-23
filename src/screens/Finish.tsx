import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { Blobs } from "../components/Blobs";
import type { Outcome } from "../data";
import { formatClock, formatLongDate, formatTime, formatTimeRange, sessionSeconds } from "../lib/stats";
import { useSessionName, useStore } from "../useStore";
import "./finish.css";

const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: "hit", label: "Hit" },
  { id: "partly", label: "Partly" },
  { id: "missed", label: "Missed" },
];

// Shown right after Stop: say how it went, then save or discard.
export function Finish() {
  const { stopped, saveSession, discardSession, lastSavedId } = useStore();
  const nameOf = useSessionName();
  const navigate = useNavigate();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [output, setOutput] = useState("");

  // Nothing waiting: if it was just saved, go to Saved; otherwise home.
  if (!stopped) return <Navigate to={lastSavedId ? "/saved" : "/"} replace />;

  function save() {
    saveSession(outcome, output);
    navigate("/saved");
  }

  function discard() {
    discardSession();
    navigate("/");
  }

  return (
    <div className="wl-page is-display">
      <Blobs />
      <div className="wl-page-content">
        <AppHeader current="track" glass />
        <div className="wl-finish-layout">
          <div className="wl-finish-left">
            <div className="wl-finish-kicker">Session stopped</div>
            <div className="wl-finish-project">{nameOf(stopped)}</div>
            <div className="wl-big-time">{formatClock(sessionSeconds(stopped))}</div>
            <div className="wl-finish-when">
              {formatTimeRange(stopped.startedAt, stopped.endedAt)} · {formatLongDate(stopped.startedAt)}
            </div>
            {stopped.endReason !== "stopped" && (
              <p className="wl-finish-away" role="status">
                This session ended on its own at {formatTime(stopped.endedAt)}, the last time Worklog heard from
                this tab. You can still add how it went.
              </p>
            )}
          </div>

          <section aria-label="Session details" className="wl-finish-card">
            {stopped.goal && (
              <div>
                <div className="wl-finish-goal-label">Your goal</div>
                <div className="wl-finish-goal">{stopped.goal}</div>
              </div>
            )}
            <fieldset className="wl-outcome">
              <legend>How did it go?</legend>
              <div className="wl-segments">
                {OUTCOMES.map((o) => (
                  <button key={o.id} type="button" aria-pressed={outcome === o.id} onClick={() => setOutcome(o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="wl-output">
              <label htmlFor="wl-output">What did you produce?</label>
              <textarea id="wl-output" rows={6} value={output} onChange={(e) => setOutput(e.target.value)} />
            </div>
            <div className="wl-finish-actions">
              <button type="button" className="wl-btn wl-btn-primary wl-save-button" onClick={save}>
                Save session
              </button>
              <button type="button" className="wl-btn wl-btn-quiet wl-discard-button" onClick={discard}>
                Discard
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
