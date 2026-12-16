import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider } from "./auth";
import { DesktopOnly } from "./components/DesktopOnly";
import { DevSwitch } from "./components/DevSwitch";
import { EndedAwayRedirect } from "./components/EndedAwayRedirect";
import { ErrorNote } from "./components/ErrorNote";
import { RequireSignIn } from "./components/RequireSignIn";
import { Finish } from "./screens/Finish";
import { Home } from "./screens/Home";
import { Log } from "./screens/Log";
import { Charts } from "./screens/Charts";
import { Privacy } from "./screens/Privacy";
import { Recap } from "./screens/Recap";
import { Saved } from "./screens/Saved";
import { Settings } from "./screens/Settings";
import { Surprise } from "./screens/Surprise";
import { TrackGoal } from "./screens/TrackGoal";
import { TrackRunning } from "./screens/TrackRunning";
import { StoreProvider } from "./store";

// Which address shows which screen. The flow:
// Home → Track → Running → Finish → Saved → Recap → Home
// Home's Explore → Surprise → Track (question as the goal)
export default function App() {
  return (
    <AuthProvider>
      <StoreProvider>
        <BrowserRouter>
          {/* Under 800px wide: "best on desktop" instead (not on /privacy). */}
          <DesktopOnly>
            <Routes>
              {/* Public: must work when signed out. Keep outside RequireSignIn. */}
              <Route path="/privacy" element={<Privacy />} />

              {/* Everything else needs sign-in; signed out shows the sign-in screen. */}
              <Route element={<RequireSignIn />}>
                <Route path="/" element={<Home />} />
                <Route path="/track" element={<TrackGoal />} />
                <Route path="/track/running" element={<TrackRunning />} />
                <Route path="/finish" element={<Finish />} />
                <Route path="/saved" element={<Saved />} />
                <Route path="/recap/:id" element={<Recap />} />
                <Route path="/surprise" element={<Surprise />} />
                <Route path="/log" element={<Log />} />
                <Route path="/charts" element={<Charts />} />
                <Route path="/settings" element={<Settings />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </DesktopOnly>
          <ErrorNote />
          <EndedAwayRedirect />
          {/* Only while developing (npm run dev); left out of real builds. */}
          {import.meta.env.DEV && <DevSwitch />}
        </BrowserRouter>
      </StoreProvider>
    </AuthProvider>
  );
}
