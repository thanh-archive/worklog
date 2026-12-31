import { countWords } from "../lib/guestMove";
import { useStore } from "../useStore";

// After signing in: what was copied from this browser into the account.
export function MovedNote() {
  const { moved, dismissMoved } = useStore();
  if (!moved) return null;
  return (
    <div className="wl-error-note wl-moved-note" role="status">
      <span><b>Saved to your account:</b> {countWords(moved.projects, moved.sessions)} from this browser.</span>
      <button type="button" onClick={dismissMoved}>OK</button>
    </div>
  );
}
