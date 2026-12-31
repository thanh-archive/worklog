import { useState } from "react";
import { MAX_ACTIVE_PROJECTS, type Project } from "../data";
import { continuedAsGuest } from "../lib/guest";
import { formatHours } from "../lib/stats";
import { useAuth } from "../useAuth";
import { useStore, type Choosing } from "../useStore";
import "./chooseprojects.css";

// Signing in with work from this browser that would make more than 10
// active projects: pick which to finish. Nothing is copied before that.
export function ChooseProjects({ choosing }: { choosing: Choosing }) {
  const { finishAndMove } = useStore();
  const { signOutHere } = useAuth();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { need, here, account, hours } = choosing;
  const chosen = picked.filter((id) => [...here, ...account].some((p) => p.id === id));
  const enough = chosen.length >= need;
  const what = `${need} ${need === 1 ? "project" : "projects"}`;

  async function go(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  // Back to working without an account. Everything here stays as it was.
  function notNow() {
    continuedAsGuest.set(true);
    return signOutHere();
  }

  const row = (p: Project) => {
    const on = chosen.includes(p.id);
    const off = busy || (enough && !on);
    return (
      <label key={p.id} className={`wl-choose-row${on ? " is-on" : off ? " is-off" : ""}`}>
        <input
          type="checkbox"
          checked={on}
          disabled={off}
          onChange={() => setPicked(on ? chosen.filter((id) => id !== p.id) : [...chosen, p.id])}
        />
        <span className="wl-choose-name">{p.name}</span>
        <span className="wl-choose-hours">{formatHours(hours.get(p.id) ?? 0)}</span>
      </label>
    );
  };

  return (
    <div className="wl-page is-display">
      <div className="wl-header"><div className="wl-logo">Worklog</div></div>
      <main className="wl-choose">
        <div className="wl-choose-left">
          <h1>Choose {what} to finish</h1>
          <p>
            You can have {MAX_ACTIVE_PROJECTS} active projects. Adding the {here.length} from this browser makes{" "}
            {MAX_ACTIVE_PROJECTS + need}. Finished projects keep all their hours.
          </p>
          <div className="wl-choose-actions">
            <button type="button" className="wl-btn wl-btn-primary" disabled={!enough || busy} onClick={() => go(() => finishAndMove(chosen))}>
              Finish {need} and continue
            </button>
            <span className="wl-choose-count" role="status">{chosen.length} of {need} chosen</span>
          </div>
          {error && <p className="wl-choose-error" role="alert">Couldn’t save: {error}</p>}
          <button type="button" className="wl-choose-later" disabled={busy} onClick={() => go(notNow)}>Not now</button>
        </div>
        <div className="wl-choose-list">
          <div className="wl-choose-group">From this browser</div>
          {here.map(row)}
          <div className="wl-choose-group">In your account</div>
          {account.map(row)}
        </div>
      </main>
    </div>
  );
}
