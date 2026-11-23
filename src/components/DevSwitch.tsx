import { useNavigate } from "react-router";
import { useStore, type DataMode } from "../useStore";

// Dev-only: flip between your real Supabase data and the demo data in
// src/fakeData.ts (lots of history, for checking the designs).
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
      <span>Data</span>
      <button type="button" aria-pressed={mode === "real"} onClick={() => pick("real")}>Real</button>
      <button type="button" aria-pressed={mode === "demo"} onClick={() => pick("demo")}>Demo</button>
    </div>
  );
}
