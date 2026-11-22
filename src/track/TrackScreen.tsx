import { useEffect, useState } from "react";
import { currentProject, defaultGoal, earlierToday, PALETTE_COUNT } from "../data/fakeData";
import { Blobs } from "./Blobs";
import { GoalStep } from "./GoalStep";
import { Header } from "./Header";
import { RunningStep } from "./RunningStep";
import { elapsedSeconds, pause, resume, startSession, type RunningSession } from "./session";
import "./track.css";

// The Track screen has two steps: set a goal, then the running timer.
export function TrackScreen() {
  const [palette, setPalette] = useState(0);
  const [goal, setGoal] = useState(defaultGoal);
  const [session, setSession] = useState<RunningSession | null>(null);
  const [today, setToday] = useState(earlierToday);
  const [now, setNow] = useState(() => Date.now());

  // While a session is running, refresh "now" a few times a second so the
  // clock ticks over exactly on each second.
  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [session]);

  const paused = session?.pausedAt != null;
  const elapsed = session ? elapsedSeconds(session, now) : 0;

  function handleStart() {
    const t = Date.now();
    setNow(t);
    setSession(startSession(goal, t));
  }

  function handleTogglePause() {
    const t = Date.now();
    setNow(t);
    setSession((s) => (s && (s.pausedAt !== null ? resume(s, t) : pause(s, t))));
  }

  // Stop ends the session. The Finish screen isn't built yet, so for now the
  // session goes into today's list (in memory only) and we go back to the goal step.
  function handleStop() {
    if (!session) return;
    const seconds = elapsedSeconds(session, Date.now());
    setToday((list) => [...list, { id: `s${Date.now()}`, projectName: currentProject.name, seconds }]);
    setSession(null);
    setGoal("");
  }

  return (
    <div className="wl-page">
      <Blobs palette={palette} paused={paused} />
      <div className="wl-content">
        <Header palette={palette} onNextPalette={() => setPalette((p) => (p + 1) % PALETTE_COUNT)} />
        {session ? (
          <RunningStep
            projectName={currentProject.name}
            goal={session.goal}
            elapsed={elapsed}
            startedAt={session.startedAt}
            paused={paused}
            today={today}
            onTogglePause={handleTogglePause}
            onStop={handleStop}
          />
        ) : (
          <GoalStep projectName={currentProject.name} goal={goal} onGoalChange={setGoal} onStart={handleStart} />
        )}
      </div>
    </div>
  );
}
