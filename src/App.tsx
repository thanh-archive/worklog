import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DevSwitch } from "./components/DevSwitch";
import { Finish } from "./screens/Finish";
import { Home } from "./screens/Home";
import { Log } from "./screens/Log";
import { Privacy } from "./screens/Privacy";
import { Recap } from "./screens/Recap";
import { Saved } from "./screens/Saved";
import { Surprise } from "./screens/Surprise";
import { TrackGoal } from "./screens/TrackGoal";
import { TrackRunning } from "./screens/TrackRunning";
import { StoreProvider } from "./store";

// Which address shows which screen. The flow:
// Home → Track → Running → Finish → Saved → Recap → Home
// Home's Explore → Surprise → Track (question as the goal)
export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/track" element={<TrackGoal />} />
          <Route path="/track/running" element={<TrackRunning />} />
          <Route path="/finish" element={<Finish />} />
          <Route path="/saved" element={<Saved />} />
          <Route path="/recap/:id" element={<Recap />} />
          <Route path="/surprise" element={<Surprise />} />
          <Route path="/log" element={<Log />} />
          {/* Public: must work when signed out. Keep outside any sign-in check. */}
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {/* Only while developing (npm run dev); left out of real builds. */}
        {import.meta.env.DEV && <DevSwitch />}
      </BrowserRouter>
    </StoreProvider>
  );
}
