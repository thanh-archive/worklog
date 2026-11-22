import { useNavigate } from "react-router";
import { useStore, type DataMode } from "../useStore";

// Dev-only: flip between "has data" and "empty" (empty shows First-Day).
// App.tsx only renders this when running `npm run dev`, never in a real build.
export function DevSwitch() {
  const { mode, setMode } = useStore();
  const navigate = useNavigate();
  const pick = (m: DataMode) => {
    setMode(m);
    navigate("/");
  };
  return (
    <div className="wl-dev" role="group" aria-label="Dev data switch">
      <span>Dev data</span>
      <button type="button" aria-pressed={mode === "full"} onClick={() => pick("full")}>Has data</button>
      <button type="button" aria-pressed={mode === "empty"} onClick={() => pick("empty")}>Empty</button>
    </div>
  );
}
