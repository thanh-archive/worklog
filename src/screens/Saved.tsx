import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { SignInLine } from "../components/SignInLine";
import { HeatCalendar } from "../components/HeatCalendar";
import {
  currentStreak, dayKey, formatClock, formatHM, heatLevel,
  secondsByDay, sessionSeconds, sessionsOnDay, startOfDay, totalSeconds,
} from "../lib/stats";
import { useSessionName, useStore } from "../useStore";
import "./saved.css";

// Right after "Save session": a short celebration, then on to the Recap.
export function Saved() {
  const { sessions, lastSavedId } = useStore();
  const [replay, setReplay] = useState(0); // bump to play the animation again
  const session = sessions.find((s) => s.id === lastSavedId);
  if (!session) return <Navigate to="/" replace />;
  // `key` makes React rebuild the content, which restarts every animation.
  return <SavedContent key={replay} sessionId={session.id} onReplay={() => setReplay((n) => n + 1)} />;
}

function SavedContent({ sessionId, onReplay }: { sessionId: string; onReplay: () => void }) {
  const { sessions, guest } = useStore();
  const nameOf = useSessionName();
  const session = sessions.find((s) => s.id === sessionId)!;
  const now = session.endedAt;
  const seconds = sessionSeconds(session);
  const shown = useCountUp(seconds);

  const todayTotal = totalSeconds(sessionsOnDay(sessions, startOfDay(session.startedAt)));
  const streak = currentStreak(sessions, now);

  // Today's square: the level before this session, then pops to the new level.
  const before = sessions.filter((s) => s.id !== session.id);
  const today = startOfDay(session.startedAt);
  const newLevel = heatLevel(secondsByDay(sessions).get(dayKey(today)) ?? 0);

  return (
    <div className="wl-page is-display">
      <AppHeader current="track" />
      <div className="wl-saved">
        <div className="wl-saved-left">
          <div className="wl-in wl-saved-project">{nameOf(session)}</div>
          <div className="wl-big-time">{formatClock(shown)}</div>
          <div className="wl-saved-today">
            {/* Wording chosen after design/Saved.html, which still has the old text. */}
            You’ve worked a total of {formatHM(todayTotal)} today
            {streak > 0 && ` · ${streak}-day streak`}
          </div>
          <div className="wl-saved-actions">
            <Link to={`/recap/${session.id}`} className="wl-btn wl-btn-primary wl-recap-button">See recap</Link>
            {guest ? <SignInLine /> : <button type="button" className="wl-replay" onClick={onReplay}>
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13 8a5 5 0 1 1-1.5-3.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M12 1.5v3.2H8.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Replay
            </button>}
          </div>
        </div>

        <div className="wl-saved-right">
          <div className="wl-saved-cal">
            <div className="wl-saved-days" aria-hidden="true">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}
            </div>
            <HeatCalendar
              sessions={before}
              now={now}
              weeks={8}
              fit
              cell={36}
              gap={8}
              radius={9}
              columnStyle={(i) => ({ animation: "wl-up .6s cubic-bezier(.2,.8,.2,1) both", animationDelay: `${0.1 + i * 0.05}s` })}
              renderCell={(day) =>
                day.start === today && (
                  <>
                    <div aria-hidden="true" className={`wl-today-pop wl-heat-${newLevel}`} />
                    <div aria-hidden="true" className="wl-today-ring" />
                    <div className="wl-today-added">+{formatHM(seconds)}</div>
                  </>
                )
              }
            />
          </div>
          <div className="wl-saved-caption">Last 8 weeks</div>
        </div>
      </div>
    </div>
  );
}

// Counts from 0 up to `target` seconds: starts after 0.25s, takes 0.9s, slows at the end.
function useCountUp(target: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    let frame = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0 - 250) / 900));
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

