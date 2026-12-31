import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider } from "./auth";
import { AppGate } from "./components/AppGate";
import { DesktopOnly } from "./components/DesktopOnly";
import { DevSwitch } from "./components/DevSwitch";
import { EndedAwayRedirect } from "./components/EndedAwayRedirect";
import { ErrorNote } from "./components/ErrorNote";
import { MovedNote } from "./components/MovedNote";
import { Finish } from "./screens/Finish";
import { Home } from "./screens/Home";
import { Log } from "./screens/Log";
import { Charts } from "./screens/Charts";
import { Privacy } from "./screens/Privacy";
import { Recap } from "./screens/Recap";
import { Saved } from "./screens/Saved";
import { Settings } from "./screens/Settings";
import { SignInPage } from "./screens/SignIn";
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
              {/* Public: no data needed. Keep outside AppGate. */}
              <Route path="/privacy" element={<Privacy />} />

              <Route path="/signin" element={<SignInPage />} />

              {/* The app, signed in or not (signed out keeps work in the browser). */}
              <Route element={<AppGate />}>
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
          <MovedNote />
          <EndedAwayRedirect />
          {/* Only while developing (npm run dev); left out of real builds. */}
          {import.meta.env.DEV && <DevSwitch />}
        </BrowserRouter>
      </StoreProvider>
    </AuthProvider>
  );
}
