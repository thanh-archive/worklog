import { useStore } from "../useStore";

// A small note at the bottom when loading or saving fails.
export function ErrorNote() {
  const { error, dismissError } = useStore();
  if (!error) return null;
  return (
    <div className="wl-error-note" role="alert">
      <span>{error}</span>
      <button type="button" onClick={dismissError}>Dismiss</button>
    </div>
  );
}
